import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { ClaudeCliClient, findClaudeCli } from '../src/server/llm/claude-cli.ts';
import { NotReadyError, type ChatRequest } from '../src/server/llm/client.ts';
import { readConfig } from '../src/server/config.ts';

/** Claude CLI のふりをするスクリプトで、呼び出し方と返事の読み方を確かめる。 */

const dir = mkdtempSync(join(tmpdir(), 'claude-cli-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const request: ChatRequest = {
  messages: [{ role: 'system', content: '脚本家です' }, { role: 'user', content: '森へ行く？🌲' }],
  schemaName: 'goal', schema: { type: 'object' }, maxTokens: 50, temperature: 0.5,
};
const never = new AbortController().signal;

function fake(name: string, body: string): ClaudeCliClient {
  const script = join(dir, `${name}.mjs`);
  writeFileSync(script, `const args = process.argv.slice(2);
let input = ''; process.stdin.setEncoding('utf8'); for await (const part of process.stdin) input += part;
${body}`);
  return new ClaudeCliClient({ model: 'haiku', path: process.execPath, prefix: [script] });
}

test('指示は引数、本文は標準入力で渡し、形の決まった返事を受け取る。ツールは使わせない', async () => {
  const client = fake('ok', `const at = (flag) => args[args.indexOf(flag) + 1];
console.log(JSON.stringify({ is_error: false, usage: { output_tokens: 9 },
  structured_output: { input, system: at('--system-prompt'), tools: at('--tools'), model: at('--model'), safe: args.includes('--safe-mode') } }));`);
  const reply = await client.chat(request, never);
  assert.deepEqual(JSON.parse(reply.text), { input: '森へ行く？🌲', system: '脚本家です', tools: '', model: 'haiku', safe: true });
  assert.equal(reply.outputTokens, 9);
});

test('CLI がエラーを返したら失敗にする。ログインしていなければ未接続にする', async () => {
  await assert.rejects(fake('error', `console.log(JSON.stringify({ is_error: true, result: '利用枠の上限' })); process.exit(1);`).chat(request, never), /利用枠の上限/);
  assert.equal(await fake('out', `console.log('{"loggedIn":false}');`).check(), 'offline');
  assert.equal(await fake('in', `console.log('{"loggedIn":true}');`).check(), 'ready');
});

test('中止すると、CLI を止めて終わる', async () => {
  const client = fake('slow', `setTimeout(() => {}, 30000);`);
  const controller = new AbortController();
  const reply = client.chat(request, controller.signal);
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(reply);
});

test('CLI が見つからなければ未接続。拡張機能の中は、新しい版を選ぶ', async () => {
  const missing = new ClaudeCliClient({ model: 'haiku', path: join(dir, 'none') });
  assert.equal(await missing.check(), 'offline');
  await assert.rejects(missing.chat(request, never), NotReadyError);

  const exe = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const extensions = join(dir, '.vscode', 'extensions');
  for (const version of ['2.9.0', '2.10.0']) {
    const bin = join(extensions, `anthropic.claude-code-${version}`, 'resources', 'native-binary');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, exe), '');
  }
  assert.match(findClaudeCli('', dir, '')!, /2\.10\.0/);
});

test('設定：claude を選ぶと、LM Studio 用のモデル名は使わない', () => {
  const { config } = readConfig({ LLM_PROVIDER: 'claude', LLM_MODEL: 'google/gemma-4-e4b' });
  assert.deepEqual(config.llm, { provider: 'claude', model: 'haiku', path: '' });
});
