import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Command, Frame, Hello } from '../src/shared/protocol.ts';
import { Api, parseCommand } from '../src/server/api.ts';
import { readConfig } from '../src/server/config.ts';
import { LlmService } from '../src/server/llm/service.ts';
import { Session } from '../src/server/session.ts';

const cleanups: (() => void)[] = [];
after(() => cleanups.reverse().forEach((f) => f()));

const dir = mkdtempSync(join(tmpdir(), 'civ-api-'));
cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
const path = join(dir, 'world.db');
const llm = new LlmService({ client: null, concurrency: 1 });
let api: Api;
const open = () => new Session({ path, maxDays: 3, dailyLimit: 24, llm, emit: (e, d) => api.emit(e, d) });

test('設定：危ない値は範囲内に直し、何も書かなければ LM Studio を使う', () => {
  const plain = readConfig({});
  assert.deepEqual(plain.warnings, []);
  assert.equal(plain.config.llm?.provider, 'lmstudio');
  assert.equal((plain.config.llm as { baseUrl: string }).baseUrl, 'http://127.0.0.1:1234/v1');
  assert.deepEqual([plain.config.concurrency, plain.config.maxDays, plain.config.dailyLimit], [1, 10, 24]);
  const wild = readConfig({ LLM_CONCURRENCY: '50', MAX_DAYS: '99999', LLM_DAILY_LIMIT: '-1', PORT: 'abc', LLM_PROVIDER: 'ollama' });
  assert.deepEqual([wild.config.concurrency, wild.config.maxDays, wild.config.dailyLimit, wild.config.port], [2, 100, 0, 8780]);
  assert.equal((wild.config.llm as { baseUrl: string }).baseUrl, 'http://127.0.0.1:11434/v1');
  assert.equal(wild.warnings.length, 5);
  assert.equal(readConfig({ LLM_PROVIDER: 'off' }).config.llm, null);
  assert.equal(readConfig({ LLM_PROVIDER: 'cloud' }).config.llm, null);
});

test('操作の形式を確かめる', () => {
  assert.deepEqual(parseCommand('{"type":"pause","extra":1}'), { type: 'pause' });
  assert.deepEqual(parseCommand('{"type":"notice","text":"やあ"}'), { type: 'notice', text: 'やあ' });
  for (const bad of ['', 'null', '[]', '{"type":"notice"}', '{"type":"notice","text":5}', '{"type":"constructor"}', '{"type":"rm"}']) {
    assert.equal(parseCommand(bad), null, bad);
  }
});

test('通信：状態が届き、操作が効き、よそのサイトからは操作できない', async () => {
  const session = open();
  const viewers: number[] = [];
  api = new Api({
    webRoot: join(dir, 'none'),
    hello: () => session.hello(),
    memories: (id) => session.memories(id),
    command: (c: Command) => (c.type === 'restart' ? 'なし' : session.run(c)),
    onViewers: (n) => void viewers.push(n),
  });
  cleanups.push(() => api.close());
  assert.throws(open, /locked/, '同じセーブデータは、同時に2つ開けない');
  await new Promise<void>((done) => api.server.listen(0, '127.0.0.1', done));
  const { port } = api.server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/command`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  const abort = new AbortController();
  const stream = await fetch(`${base}/api/stream`, { signal: abort.signal });
  const reader = stream.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const next = async (name: string): Promise<unknown> => {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (block.startsWith(`event: ${name}\n`)) return JSON.parse(block.slice(block.indexOf('data: ') + 6));
      } else {
        buffer += decoder.decode((await reader.read()).value, { stream: true });
      }
    }
  };
  const hello = (await next('hello')) as Hello;
  assert.equal(hello.people.length, 5);
  assert.equal(hello.frame.llm.state, 'off');
  assert.deepEqual(viewers, [1]);

  session.loop.start();
  assert.equal((await post({ type: 'resume' })).status, 200);
  let frame = (await next('frame')) as Frame;
  while (!frame.agents.some((a) => a.activity === 'walking')) frame = (await next('frame')) as Frame;

  assert.equal((await post({ type: 'crisis' })).status, 200);
  assert.equal((await post({ type: 'notice', text: '<b>宝</b>がある' })).status, 200);
  assert.equal((await post({ type: 'notice', text: '  ' })).status, 409);
  assert.equal((await post({ type: 'unknown' })).status, 400);
  assert.equal((await post({ type: 'pause' })).status, 200);
  while (frame.paused !== 'user') frame = (await next('frame')) as Frame;
  assert.equal(frame.crisis, true);
  assert.equal(frame.notices[0]!.text, '<b>宝</b>がある');

  const memories = (await (await fetch(`${base}/api/memories/haru`)).json()) as { text: string }[];
  assert.ok(memories.some((m) => m.text.includes('枯れて')));
  assert.equal((await fetch(`${base}/api/memories/nobody`)).status, 404);

  // よそのサイトのページや、名前をすり替えたアドレスからの操作
  assert.equal((await post({ type: 'resume' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ type: 'resume' }, { Origin: 'null' })).status, 403);
  assert.equal((await post({ type: 'resume' }, { Origin: 'http://localhost:5180' })).status, 200);
  assert.equal((await fetch(`${base}/api/command`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"type":"pause"}' })).status, 415);
  const spoofed = await new Promise<number>((done) =>
    httpRequest({ port, host: '127.0.0.1', path: '/api/stream', headers: { Host: 'evil.example' } }, (r) => done(r.statusCode!)).end(),
  );
  assert.equal(spoofed, 403);
  for (const path of ['/../package.json', '/%2e%2e/%2e%2e/package.json', '/..%5c..%5cpackage.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }

  abort.abort();
  while (viewers.at(-1) !== 0) await new Promise((done) => setTimeout(done, 5));
  session.close();
});

test('閉じて開き直すと、続きから始まる', () => {
  const again = open();
  try {
    assert.equal(again.loop.world.crisisUntil, 3);
    assert.equal(again.loop.world.notices.length, 1);
    assert.ok(again.memories('mina')!.length > 0);
    assert.ok(again.hello().logs.some((l) => l.text.startsWith('食料危機')));
  } finally {
    again.close();
  }
});
