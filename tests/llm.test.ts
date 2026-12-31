import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import { LlmClient, NotReadyError, type ChatRequest } from '../src/server/llm/client.ts';
import { LlmService } from '../src/server/llm/service.ts';

/** LM Studio / Ollama のふりをするサーバーで、通信の部分を確かめる。 */

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const request: ChatRequest = {
  messages: [{ role: 'user', content: 'こんにちは' }], schemaName: 'goal', schema: { type: 'object' }, maxTokens: 50, temperature: 0.5,
};
const servers: (() => void)[] = [];
after(() => servers.forEach((close) => close()));

interface Fake {
  state: 'loaded' | 'not-loaded';
  bodies: Record<string, unknown>[];
  chat: (body: Record<string, unknown>, res: ServerResponse) => void | Promise<void>;
  closedEarly: number;
}

async function start(chat: Fake['chat'], state: Fake['state'] = 'loaded') {
  const fake: Fake = { state, bodies: [], chat, closedEarly: 0 };
  const server = createServer(async (req: IncomingMessage, res) => {
    if (req.url === '/api/v0/models') {
      res.end(JSON.stringify({ data: [{ id: 'big-model', state: 'not-loaded' }, { id: 'my-model', state: fake.state }] }));
    } else if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'my-model:latest' }] }));
    } else {
      let raw = '';
      for await (const part of req) raw += part;
      const body = JSON.parse(raw) as Record<string, unknown>;
      fake.bodies.push(body);
      res.on('close', () => {
        if (!res.writableEnded) fake.closedEarly += 1;
      });
      await fake.chat(body, res);
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  servers.push(() => {
    server.close();
    server.closeAllConnections();
  });
  return { fake, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

const delta = (d: Record<string, string>) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
const answer = (text: string): Fake['chat'] => (_, res) => {
  // 日本語の文字の途中で区切れて届いても、文字化けしないこと
  const bytes = Buffer.from(`${delta({ content: text })}data: {"choices":[],"usage":{"completion_tokens":7}}\n\ndata: [DONE]\n\n`);
  for (let i = 0; i < bytes.length; i += 5) res.write(bytes.subarray(i, i + 5));
  res.end();
};
const client = (baseUrl: string, provider: 'lmstudio' | 'ollama' = 'lmstudio', model = 'my-model') =>
  new LlmClient({ provider, baseUrl, model, apiKey: '' });
const never = new AbortController().signal;

test('返事をつなげて受け取り、形式の指定と「思考なし」を送る', async () => {
  const { fake, baseUrl } = await start(answer('{"say":"森へ行こう🌲"}'));
  const result = await client(baseUrl).chat(request, never);
  assert.equal(result.text, '{"say":"森へ行こう🌲"}');
  assert.equal(result.outputTokens, 7);
  const body = fake.bodies[0]!;
  assert.equal((body.response_format as { type: string }).type, 'json_schema');
  assert.equal(body.reasoning_effort, 'none');
  assert.equal(body.model, 'my-model');
});

test('LM Studio：読み込んでいないモデルには、依頼を送らない（勝手に読み込ませない）', async () => {
  const { fake, baseUrl } = await start(answer('{}'), 'not-loaded');
  assert.equal(await client(baseUrl).check(), 'not_loaded');
  await assert.rejects(client(baseUrl).chat(request, never), (e: unknown) => e instanceof NotReadyError && e.readiness === 'not_loaded');
  assert.equal(await client(baseUrl, 'lmstudio', 'typo').check(), 'no_model');
  assert.equal(await client(baseUrl, 'lmstudio', '').check(), 'no_model');
  assert.equal(fake.bodies.length, 0);
});

test('Ollama：「:latest」を省いた名前でも見つかる。つながらなければ offline', async () => {
  const { baseUrl } = await start(answer('{}'));
  assert.equal(await client(baseUrl, 'ollama').check(), 'ready');
  assert.equal(await client('http://127.0.0.1:9/v1', 'ollama').check(), 'offline');
});

test('「思考なし」を受け付けない接続先では、外して送り直す', async () => {
  const { fake, baseUrl } = await start((body, res) => {
    if (!('reasoning_effort' in body)) return answer('{"ok":true}')(body, res);
    res.statusCode = 400;
    res.end('{"error":"reasoning_effort is not supported"}');
  });
  const c = client(baseUrl);
  assert.equal((await c.chat(request, never)).text, '{"ok":true}');
  await c.chat(request, never);
  assert.equal(fake.bodies.length, 3, '2回目からは、最初から外して送る');
});

test('JSON が思考の欄に入って届いても読み取る', async () => {
  const { baseUrl } = await start((_, res) => void res.end(`${delta({ reasoning_content: '{"a":1}' })}data: [DONE]\n\n`));
  const result = await client(baseUrl).chat(request, never);
  assert.deepEqual([result.text, result.reasoned], ['{"a":1}', true]);
});

test('中断すると、サーバーとの通信が切れる', async () => {
  const { fake, baseUrl } = await start(async (_, res) => {
    for (let i = 0; i < 100 && !res.destroyed; i += 1) {
      res.write(delta({ content: 'あ' }));
      await wait(5);
    }
  });
  const abort = new AbortController();
  const running = client(baseUrl).chat(request, abort.signal);
  await wait(60);
  abort.abort();
  await assert.rejects(running);
  await wait(30);
  assert.equal(fake.closedEarly, 1);
});

test('サーバーのエラーや、終わらない返事は、例外になる', async () => {
  const failing = await start((_, res) => void res.end('data: {"error":{"message":"メモリ不足"}}\n\n'));
  await assert.rejects(client(failing.baseUrl).chat(request, never), /メモリ不足/);
  const endless = await start((_, res) => void res.end(delta({ content: 'あ'.repeat(7000) })));
  await assert.rejects(client(endless.baseUrl).chat(request, never), /長すぎる/);
});

function service(baseUrl: string) {
  const s = new LlmService({ client: client(baseUrl), concurrency: 1, gapMs: 0, recheckMs: 60 });
  servers.push(() => s.close());
  return s;
}
const task = (key: string, log: string[]) => ({
  key, priority: 1, label: key, request, maxWaitMs: 5000,
  settle: (r: { ok: boolean; reason?: string }) => void log.push(r.ok ? 'ok' : r.reason!),
});

test('3回続けて失敗したら切り離し、しばらくして自動で戻る', async () => {
  let broken = true;
  const { fake, baseUrl } = await start((body, res) => {
    if (!broken) return answer('{}')(body, res);
    res.statusCode = 500;
    res.end('boom');
  });
  const s = service(baseUrl);
  await s.recheck();
  assert.equal(s.ready, true);
  const log: string[] = [];
  for (let i = 0; i < 5; i += 1) s.submit(task(`t${i}`, log));
  while (log.length < 5) await wait(5);
  assert.deepEqual(log.toSorted(), ['failed', 'failed', 'failed', 'unavailable', 'unavailable']);
  assert.equal(fake.bodies.length, 3, '切り離した後は送らない');
  assert.equal(s.view().state, 'tripped');
  assert.equal(s.submit(task('no', log)), false);
  broken = false;
  await wait(120);
  assert.equal(s.view().state, 'ready');
});

test('使えない返事が3回続いても切り離す。間に使える返事があれば数え直す', async () => {
  const { baseUrl } = await start(answer('{}'));
  const s = service(baseUrl);
  await s.recheck();
  for (const usable of [false, false, true, false, false]) s.report(usable);
  assert.equal(s.ready, true);
  s.report(false);
  assert.equal(s.view().state, 'tripped');
  assert.equal(s.view().badReplies, 5);
});

test('途中でモデルが外されたら、依頼をやめて状態を知らせる', async () => {
  const { fake, baseUrl } = await start(answer('{}'));
  const s = service(baseUrl);
  await s.recheck();
  fake.state = 'not-loaded';
  const log: string[] = [];
  s.submit(task('a', log));
  s.submit(task('b', log));
  while (log.length < 2) await wait(5);
  assert.equal(s.view().state, 'not_loaded');
  assert.equal(fake.bodies.length, 0);
});

test('LLM なしの設定では、依頼を受け付けない', async () => {
  const s = new LlmService({ client: null, concurrency: 1 });
  await s.recheck();
  assert.equal(s.view().state, 'off');
  assert.equal(s.submit(task('a', [])), false);
});
