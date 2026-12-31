import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ChatReply, ChatRequest } from '../src/server/llm/client.ts';
import { LlmQueue, type LlmTask, type QueueOptions, type TaskResult } from '../src/server/llm/queue.ts';

const request: ChatRequest = { messages: [], schemaName: 't', schema: {}, maxTokens: 1, temperature: 0 };
const reply: ChatReply = { text: '{}', ms: 1, outputTokens: 1, reasoned: false };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** 条件を満たすまで待つ。PC が重い時でも、待ち時間の長さで結果が変わらないようにする */
async function until(condition: () => boolean): Promise<void> {
  const limit = performance.now() + 5000;
  while (!condition()) {
    if (performance.now() > limit) throw new Error('5秒待っても条件を満たしませんでした');
    await wait(2);
  }
}

/** 中断できる、ms ミリ秒かかる偽の推論 */
function fakeRun(ms: number, stats: { now: number; max: number; started: number; startedAt: number[] }) {
  return (_: ChatRequest, signal: AbortSignal) =>
    new Promise<ChatReply>((done, fail) => {
      stats.now += 1;
      stats.started += 1;
      stats.startedAt.push(performance.now());
      stats.max = Math.max(stats.max, stats.now);
      const finish = (act: () => void) => {
        stats.now -= 1;
        act();
      };
      const timer = setTimeout(() => finish(() => done(reply)), ms);
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        // 通信の後片付けに少し時間がかかる様子をまねる
        setTimeout(() => finish(() => fail(new Error('aborted'))), 5);
      });
    });
}

function setup(ms: number, options: Partial<QueueOptions> = {}) {
  const stats = { now: 0, max: 0, started: 0, startedAt: [] as number[] };
  const results: Record<string, TaskResult[]> = {};
  const order: string[] = [];
  const queue = new LlmQueue({
    concurrency: 1, gapMs: 0, maxWaiting: 200, timeoutMs: 1000, firstTimeoutMs: 1000, run: fakeRun(ms, stats), ...options,
  });
  const submit = (key: string, extra: Partial<LlmTask> = {}) =>
    queue.submit({
      key, priority: 1, label: key, request, maxWaitMs: 5000,
      settle: (r) => {
        (results[key] ??= []).push(r);
        order.push(key);
      },
      ...extra,
    });
  return { queue, stats, results, order, submit };
}

const reasonOf = (r: TaskResult | undefined) => (r ? (r.ok ? 'ok' : r.reason) : 'なし');

for (const [setting, expected] of [[1, 1], [2, 2], [50, 2], [0, 1], [NaN, 1]] as const) {
  test(`100件を一度に頼んでも、同時実行数は上限を超えない（設定 ${setting} → ${expected}）`, async () => {
    const { queue, stats, results, submit } = setup(1, { concurrency: setting });
    for (let i = 0; i < 100; i += 1) submit(`t${i}`);
    await until(() => queue.waiting === 0 && queue.running.length === 0);
    assert.equal(stats.max, expected);
    assert.equal(Object.values(results).filter((r) => r.length === 1 && r[0]!.ok).length, 100);
  });
}

test('優先度の高い依頼が先。同じ優先度なら、頼んだ順', async () => {
  const { order, submit } = setup(5);
  submit('最初');
  submit('要約', { priority: 2 });
  submit('目標1', { priority: 1 });
  submit('会話', { priority: 0 });
  submit('目標2', { priority: 1 });
  await until(() => order.length === 5);
  assert.deepEqual(order, ['最初', '会話', '目標1', '目標2', '要約']);
});

test('同じ key の依頼は、新しい方だけが残る', async () => {
  const { results, submit } = setup(10);
  submit('先客');
  submit('goal:a');
  submit('goal:a');
  await until(() => results['goal:a']?.length === 2);
  assert.deepEqual(results['goal:a']!.map(reasonOf), ['cancelled', 'ok']);
});

test('待ち行列があふれたら、優先度の低い依頼から外す', async () => {
  const { queue, results, submit } = setup(30, { maxWaiting: 2 });
  submit('実行中');
  submit('要約', { priority: 2 });
  submit('目標', { priority: 1 });
  submit('会話', { priority: 0 });
  assert.equal(queue.waiting, 2);
  assert.equal(reasonOf(results['要約']?.[0]), 'dropped');
  queue.clear('cancelled');
});

test('順番を待てる時間を過ぎた依頼は、実行せずに返す', async () => {
  const { stats, results, submit } = setup(60);
  submit('先客');
  submit('短気', { maxWaitMs: 15 });
  await until(() => results['短気'] !== undefined);
  assert.equal(reasonOf(results['短気']?.[0]), 'expired');
  assert.equal(stats.started, 1);
});

test('制限時間を過ぎた依頼は、打ち切って次へ進む', async () => {
  const { stats, results, submit } = setup(500, { timeoutMs: 20, firstTimeoutMs: 20 });
  submit('長い');
  submit('次');
  await until(() => stats.started === 2);
  assert.equal(reasonOf(results['長い']?.[0]), 'timeout');
  assert.equal(stats.started, 2);
  assert.equal(stats.max, 1);
});

test('一時停止すると実行中の依頼も止まり、再開するとやり直す', async () => {
  const { queue, stats, results, submit } = setup(150);
  submit('a');
  submit('b');
  await wait(10);
  queue.pause();
  await until(() => stats.now === 0);
  await wait(60);
  assert.equal(stats.now, 0, '止まっている間は、1件も実行しない');
  assert.equal(stats.started, 1);
  assert.equal(queue.waiting, 2);
  assert.deepEqual(results, {});
  queue.resume();
  await until(() => results.a !== undefined && results.b !== undefined);
  assert.deepEqual([reasonOf(results.a?.[0]), reasonOf(results.b?.[0])], ['ok', 'ok']);
  assert.equal(stats.max, 1);
});

test('止めてすぐ再開しても、同時実行数を超えない', async () => {
  const { queue, stats, results, submit } = setup(15);
  for (const key of ['a', 'b', 'c']) submit(key);
  for (let i = 0; i < 6; i += 1) {
    await wait(3);
    queue.pause();
    queue.resume();
  }
  await until(() => Object.keys(results).length === 3);
  assert.equal(stats.max, 1);
  assert.deepEqual(Object.values(results).map((r) => r.map(reasonOf)), [['ok'], ['ok'], ['ok']]);
});

test('1件終わってから、決めた間隔を空ける', async () => {
  const { stats, submit } = setup(1, { gapMs: 60 });
  submit('a');
  submit('b');
  await until(() => stats.started === 2);
  assert.ok(stats.startedAt[1]! - stats.startedAt[0]! >= 60);
});
