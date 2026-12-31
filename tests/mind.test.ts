import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DAY_SECONDS, NIGHT_MIN_SECONDS, PROMPT_MAX_CHARS } from '../src/shared/balance.ts';
import type { LlmTask } from '../src/server/llm/queue.ts';
import { digestDay } from '../src/server/mind/digest.ts';
import { Director, type LlmPort } from '../src/server/mind/director.ts';
import { MemoryBook } from '../src/server/mind/memory.ts';
import { goalPrompt, talkPrompt } from '../src/server/mind/prompts.ts';
import { councilPrompt, diaryPrompt } from '../src/server/mind/night-prompts.ts';
import { GOAL_KINDS, readCouncil, readDiaries, readGoal, readTalk } from '../src/server/mind/replies.ts';
import { joinSentences, tidy } from '../src/server/mind/text.ts';
import { postNotice, startCrisis } from '../src/server/sim/god-events.ts';
import type { Experience } from '../src/server/sim/state.ts';
import { openMotions } from '../src/server/sim/laws.ts';
import { stepWorld } from '../src/server/sim/step.ts';
import { startTalk } from '../src/server/sim/talks.ts';
import { createWorld } from '../src/server/sim/world.ts';
import { SaveFile } from '../src/server/store/db.ts';

const event = (text: string, extra: Partial<Experience> = {}): Experience => ({
  agentId: 'haru', kind: 'event', source: 'self', text, importance: 3, about: [], topic: null, ...extra,
});

/** すぐに決まった返事をする、偽の LLM */
class FakeLlm implements LlmPort {
  ready = true;
  waiting = 0;
  tasks: LlmTask[] = [];
  reports: boolean[] = [];
  answer: (task: LlmTask) => string | null = () => null;
  auto = true;
  submit(task: LlmTask): boolean {
    this.tasks.push(task);
    if (this.auto) this.reply(task);
    return true;
  }
  reply(task: LlmTask): void {
    const text = this.answer(task);
    task.settle(text === null ? { ok: false, reason: 'failed' } : { ok: true, reply: { text, ms: 1, outputTokens: 1, reasoned: false } });
  }
  cancel(key: string): void {
    for (const t of this.tasks.filter((x) => x.key === key)) t.settle({ ok: false, reason: 'cancelled' });
  }
  report(usable: boolean): void {
    this.reports.push(usable);
  }
}

function village(limit = 24) {
  const world = createWorld(12);
  const book = new MemoryBook(new SaveFile(':memory:'));
  const llm = new FakeLlm();
  const logs: { kind: string; by: string | null }[] = [];
  const director = new Director(world, book, llm, limit, { log: (l) => void logs.push(l), thought: () => {}, memory: () => {} });
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 10; i += 1) {
      director.applyReplies();
      director.handle(stepWorld(world, 0.1));
    }
  };
  return { world, book, llm, logs, director, run };
}
const goalAnswer = (goal: string, target = '') => JSON.stringify({ reason: '今のうちに備えておきたい。', goal, target, say: 'さあ、行きましょう。' });
const talkAnswer = (a: string, b: string, extra = {}) =>
  JSON.stringify({
    lines: [a, b, a, b].map((speaker) => ({ speaker, text: `${speaker}のせりふだよ` })), trustA: 5, trustB: 2,
    trade: { agreed: false, giveItem: 'food', giveAmount: 0, takeItem: 'wood', takeAmount: 0 }, memoryA: '話せてよかった', memoryB: '元気そうだった', ...extra,
  });

test('記憶は60日たっても増え続けず、プロンプトは上限の長さに収まる', () => {
  const { world, book } = village();
  for (let day = 1; day <= 60; day += 1) {
    for (let i = 0; i < 45; i += 1) {
      for (const agentId of ['haru', 'mina']) {
        book.record(event(`${day}日目の${i}番目の出来事。${'とても長い説明が続く。'.repeat(6)}`, { agentId, importance: 1 + (i % 10), about: ['mina'] }), day, 400 + i);
      }
    }
    assert.ok(book.save.eventsOfDay('haru', day).length <= 30);
    for (const agentId of ['haru', 'mina']) digestDay(book, agentId, day);
  }
  const active = book.save.activeMemories('haru', 8, 57);
  assert.ok(active.filter((m) => m.level === 1).length <= 5);
  assert.equal(active.filter((m) => m.level === 2).length, 1);
  const recall = book.recall('haru', 60, 'mina');
  assert.ok(recall.events.length <= 8);
  assert.ok([...recall.longTerm!].length <= 200);
  for (const m of recall.days) assert.ok([...m.text].length <= 120);

  world.day = 60;
  world.crisisUntil = 61;
  const [haru, mina] = [world.agents[0]!, world.agents[1]!];
  startTalk(world, haru, mina, []);
  const side = (agent: typeof haru) => ({ agent, recall: book.recall(agent.id, 60), news: recall.events[0]! });
  const size = (messages: { content: string }[]) => messages.reduce((n, m) => n + m.content.length, 0);
  const goal = size(goalPrompt(world, haru, recall).request.messages);
  const talk = size(talkPrompt(world, world.talks[0]!, side(haru), side(mina)).messages);
  assert.ok(goal <= PROMPT_MAX_CHARS, `目標のプロンプトが ${goal} 文字`);
  assert.ok(talk <= PROMPT_MAX_CHARS, `会話のプロンプトが ${talk} 文字`);
  assert.ok(goal > 1200 && talk > 1200, '記憶が入っていない');

  // いちばん長くなる夜：掟が4つあり、5人全員に30件の長い出来事がある
  world.laws = (['reserve', 'limit', 'rate', 'ration'] as const).map((kind) => ({ kind, level: 1, day: 1, proposerId: 'haru' }));
  const people = world.agents.map((agent) => {
    for (let i = 0; i < 30; i += 1) book.record(event(`${'長い出来事が続く。'.repeat(8)}${i}`, { agentId: agent.id, importance: 5 }), 61, i);
    return { agent, events: book.save.eventsOfDay(agent.id, 61) };
  });
  const diary = diaryPrompt(61, people).messages;
  const council = councilPrompt(world, 'haru', openMotions(world), (id) => book.recall(id, 61)).messages;
  assert.ok(size(diary) <= PROMPT_MAX_CHARS, `日記のプロンプトが ${size(diary)} 文字`);
  assert.ok(size(council) <= PROMPT_MAX_CHARS, `集まりのプロンプトが ${size(council)} 文字`);
  const each = diary[1]!.content.split('\n# ').slice(0, 5).map((part) => part.split('\n- ').length - 1);
  assert.ok(Math.min(...each) >= 2 && Math.max(...each) - Math.min(...each) <= 1, `出来事の数が偏っている（${each}）`);
});

test('要約しても元の記憶は残り、どの要約に入ったかをたどれる', () => {
  const { book } = village();
  book.record(event('大事な約束をした', { importance: 9 }), 1, 400);
  book.record(event('石をけった', { importance: 1 }), 1, 401);
  digestDay(book, 'haru', 1);
  const all = book.save.listMemories('haru', 10);
  const summary = all.find((m) => m.level === 1)!;
  assert.match(summary.text, /大事な約束をした。/);
  assert.deepEqual(all.filter((m) => m.level === 0).map((m) => m.digestedBy), [summary.id, summary.id]);
  assert.ok(book.recall('haru', 2).events.some((m) => m.text === '大事な約束をした'), '印象の強い出来事は、次の日も個別に思い出せる');
  assert.ok(!book.recall('haru', 5).events.some((m) => m.text === '大事な約束をした'));
});

test('同じ話題は二度覚えない。相手が知らない話題だけを伝える', () => {
  const { book } = village();
  assert.equal(book.record(event('森に宝がある', { topic: 'notice:1', importance: 7 }), 1, 1), true);
  assert.equal(book.record(event('森に宝がある', { topic: 'notice:1', importance: 7 }), 1, 2), false);
  assert.equal(book.newsFor('haru', 'mina', 1)?.topic, 'notice:1');
  book.record(event('森に宝がある', { agentId: 'mina', topic: 'notice:1', importance: 7 }), 1, 3);
  assert.equal(book.newsFor('haru', 'mina', 1), null);
});

test('保存した所まで戻る：確定前の記憶は、落ちた時に残らない', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'civ-'));
  try {
    const path = join(dir, 'w.db');
    const first = new SaveFile(path);
    new MemoryBook(first).record(event('保存前'), 1, 1);
    first.save('{"day":1}', 1);
    new MemoryBook(first).record(event('保存後'), 1, 2);
    first.close();
    const second = new SaveFile(path);
    assert.equal(second.loadState(), '{"day":1}');
    assert.deepEqual(second.listMemories('haru', 9).map((m) => m.text), ['保存前']);
    second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('返事の検査：目標', () => {
  const others = [{ id: 'mina', name: 'ミナ' }];
  const read = (raw: string) => readGoal(raw, GOAL_KINDS, others);
  assert.deepEqual(read(`前置き ${goalAnswer('socialize', 'ミナ')} 後書き`), {
    kind: 'socialize', targetId: 'mina', reason: '今のうちに備えておきたい。', say: 'さあ、行きましょう。',
  });
  assert.equal(read(goalAnswer('gather_food', 'ミナ'))?.targetId, null, '会話以外では相手を持たない');
  assert.equal(read(goalAnswer('socialize', '知らない人'))?.targetId, null);
  for (const broken of ['', '{', '[]', 'null', '{"goal":"rob_bank","reason":"あ"}', goalAnswer('fly'), '{"goal":"rest","reason":"I want to rest"}']) {
    assert.equal(read(broken), null, broken);
  }
});

test('返事の検査：会話', () => {
  const [a, b] = [{ id: 'haru', name: 'ハル' }, { id: 'mina', name: 'ミナ' }];
  const trade = (t: object) => readTalk(talkAnswer('ハル', 'ミナ', { trade: { agreed: true, giveItem: 'food', giveAmount: 2, takeItem: 'wood', takeAmount: 1, ...t } }), a, b)?.trade;
  assert.deepEqual(trade({}), { give: 'food', giveAmount: 2, take: 'wood', takeAmount: 1 });
  assert.equal(trade({ agreed: false }), null);
  assert.equal(trade({ giveAmount: 0, takeAmount: 0 }), null);
  assert.equal(trade({ takeItem: 'food' }), null, '同じ物どうしは交換にしない');
  assert.equal(trade({ giveItem: 'gold' }), null);
  assert.equal(trade({ giveAmount: 9999 })?.giveAmount, 5);
  assert.equal(trade({ giveAmount: -3 })?.giveAmount, 0, '負の数で奪うことはできない');
  const wild = readTalk(talkAnswer('ハル', 'ミナ', { trustA: 9999, trustB: 'x', memoryA: 42 }), a, b)!;
  assert.deepEqual([wild.trustA, wild.trustB, wild.memoryA], [10, 0, 'ミナと話した']);
  assert.equal(readTalk(talkAnswer('ハル', 'ハル'), a, b), null, '片方だけが話す台本は使わない');
  assert.equal(readTalk(talkAnswer('ハル', '通行人'), a, b), null);
  assert.equal(readTalk(talkAnswer('ハル', 'ミナ', { lines: [{ speaker: 'ハル', text: '你好' }, { speaker: 'ミナ', text: 'hello' }] }), a, b), null);
});

test('文の長さをそろえる', () => {
  assert.equal(tidy('「やあ。\n元気？」', 20), 'やあ。 元気？');
  assert.equal(tidy('今日は晴れた。明日は雨だろうか', 10), '今日は晴れた。');
  assert.equal([...tidy('あ'.repeat(50), 10)].length, 10);
  assert.equal(tidy(null, 10), '');
  assert.equal(joinSentences(['一つ目', 'とても長い文'.repeat(5), '三つ目。'], 12), '一つ目。三つ目。');
});

test('LLM の目標は採用され、古くなった返事と壊れた返事は捨てる', () => {
  const { world, llm, run } = village();
  llm.auto = false;
  run(1);
  const morning = llm.tasks.splice(0);
  assert.equal(morning.length, 5);
  startCrisis(world, []);
  llm.answer = () => goalAnswer('trade');
  morning.forEach((t) => llm.reply(t));
  run(1);
  assert.ok(world.agents.every((a) => a.offered === null && a.goal.by === 'rule'), '危機の前に頼んだ返事は使わない');

  llm.auto = true;
  run(130);
  assert.ok(world.agents.some((a) => a.thoughts.some((t) => t.by === 'llm' && t.text === '今のうちに備えておきたい。')));
  llm.reports.length = 0;
  llm.answer = () => '壊れた返事';
  run(130);
  assert.ok(llm.reports.length > 0 && llm.reports.every((usable) => !usable));
});

test('歩いている間に届いた LLM の目標には、すぐ切り替わる。採取中なら、終わるまで待つ', () => {
  const { world, llm, run } = village();
  llm.auto = false;
  run(1);
  const [walker, worker] = [world.agents[0]!, world.agents[1]!];
  for (const a of world.agents) a.talkAfter = Infinity;
  for (const a of [walker, worker]) a.goal = { kind: 'gather_wood', targetId: null, reason: '代役の目標', by: 'rule' };
  walker.steps = [{ kind: 'walk', to: { x: 150, y: 150 }, seconds: 60 }];
  worker.steps = [{ kind: 'gather', resource: 'wood', left: 3, progress: 0 }];
  llm.answer = () => goalAnswer('gather_food');
  llm.tasks.forEach((t) => llm.reply(t));
  run(0.5);
  assert.deepEqual([walker.goal.kind, walker.goal.by], ['gather_food', 'llm']);
  assert.deepEqual([worker.goal.kind, worker.goal.by], ['gather_wood', 'rule']);
  assert.equal(worker.offered?.goal.kind, 'gather_food', '次の目標として取っておく');
});

test('1日の呼び出し回数は上限を超えず、LLM が使えない日も世界は進む', () => {
  for (const limit of [0, 6, 24]) {
    const { world, llm, logs, director, run } = village(limit);
    const names = Object.fromEntries(world.agents.map((a) => [a.id, a.name]));
    llm.answer = (t) => {
      if (t.key.startsWith('goal:')) return goalAnswer('gather_wood');
      if (t.key === 'diary') return diaryAnswer();
      if (t.key === 'council') return councilAnswer(world);
      const talk = world.talks.find((x) => `talk:${x.id}` === t.key)!;
      return talkAnswer(names[talk.a]!, names[talk.b]!);
    };
    // 回数は、みんなが眠った時に数え直す（翌朝の目標を、夜のうちに頼むため）
    let sent = 0;
    let awake = true;
    while (world.day < 4) {
      run(0.1);
      const up = world.phase === 'day' || world.asleepAt === null;
      if (awake && !up) {
        const beforeNight = llm.tasks.length - director.callsToday;
        assert.ok(beforeNight - sent <= limit, `${world.day}日目に ${beforeNight - sent} 回`);
        const talks = llm.tasks.slice(sent, beforeNight).filter((t) => t.key.startsWith('talk:'));
        assert.ok(talks.length <= 4, `${world.day}日目に会話を ${talks.length} 回`);
        if (limit === 24) assert.equal(llm.tasks.slice(sent, beforeNight).filter((t) => t.key === 'council').length, 1);
        if (limit === 24) assert.equal(llm.tasks.slice(beforeNight).filter((t) => t.key === 'diary').length, 1);
        sent = beforeNight;
      }
      awake = up;
      assert.ok(director.callsToday <= limit);
    }
    if (limit > 0) assert.ok(sent > 0, '1回も頼んでいない');
    if (limit === 24) assert.ok(logs.some((l) => l.kind === 'talk' && l.by === 'llm'));
    assert.ok(logs.some((l) => l.kind === 'talk' && l.by === 'rule'));
  }
});

/** 最初に選べる提案を出し、全員が賛成する返事 */
const councilAnswer = (world: ReturnType<typeof createWorld>, extra = {}) => {
  const [motion] = openMotions(world);
  const voters = world.agents.filter((a) => a.id !== world.council!.proposerId);
  const votes = Object.fromEntries(voters.map((v) => [v.id, { say: 'いいと思うよ', agree: true }]));
  return JSON.stringify({ motion: `${motion!.kind}${motion!.level}`, speech: '食べ物を蔵にためておくのは、どうかしら。', votes, ...extra });
};
const diaryAnswer = (text = '今日はよく働いた。明日も、みんなで助け合いたい。') =>
  JSON.stringify(Object.fromEntries(['haru', 'mina', 'sora', 'tsuki', 'riku'].map((id) => [id, text])));

test('返事の検査：村の集まりと日記', () => {
  const people = [{ id: 'haru', name: 'ハル' }, { id: 'mina', name: 'ミナ' }];
  const motions = [{ kind: 'ration', level: 1 }, { kind: 'rate', level: 0 }] as const;
  const read = (extra = {}) =>
    readCouncil(JSON.stringify({ motion: 'ration1', speech: '分け合いましょう。', votes: { haru: { say: '賛成です', agree: true }, mina: { say: 'いやだね', agree: false } }, ...extra }), [...motions], people);
  assert.deepEqual(read()?.votes.map((v) => [v.voter, v.agree]), [['haru', true], ['mina', false]]);
  assert.deepEqual(read({ motion: 'rate0' })?.motion, { kind: 'rate', level: 0 });
  for (const bad of [{ motion: 'ration9' }, { motion: 'kill1' }, { speech: 'hello' }, { votes: null }, { votes: { haru: { say: 'はい', agree: true } } }, { votes: { haru: { say: 'はい', agree: 'yes' }, mina: { say: 'はい', agree: true } } }]) {
    assert.equal(read(bad), null, JSON.stringify(bad));
  }
  assert.equal(readCouncil('壊れた返事', [...motions], people), null);
  assert.deepEqual([...readDiaries(JSON.stringify({ haru: 'あ'.repeat(500), mina: 'I was tired today, very tired.', other: '関係のない人の日記がまざっている。' }), people)!.keys()], ['haru']);
  assert.equal([...readDiaries(JSON.stringify({ haru: 'あ'.repeat(500) }), people)!.get('haru')!].length, 120);
  assert.equal(readDiaries('{}', people), null);
});

test('村の集まり：LLM の台本は夕方に頼んで夜に使い、使えなければ代役が書く', () => {
  const night = (answer: (world: ReturnType<typeof createWorld>) => string | null, auto = true) => {
    const { world, llm, logs, run } = village();
    llm.answer = (t) => (t.key === 'council' ? answer(world) : null);
    while (world.phase === 'day') {
      llm.auto = auto || llm.tasks.at(-1)?.key !== 'council';
      run(0.1);
    }
    const waited = llm.tasks.filter((t) => t.key === 'council');
    assert.equal(waited.length, 1);
    llm.auto = true;
    while (world.phase === 'night') run(0.1);
    return { world, law: logs.find((l) => l.kind === 'law') };
  };
  const good = night((world) => councilAnswer(world));
  assert.equal(good.law?.by, 'llm');
  assert.equal(good.world.laws[0]?.kind, 'reserve');
  for (const answer of [() => null, () => '壊れた返事', (w: ReturnType<typeof createWorld>) => councilAnswer(w, { motion: 'limit0' })]) {
    assert.equal(night(answer).law?.by, 'rule');
  }
});

test('村の集まり：返事が来なければ、待ち時間の後で代役に切り替わり、遅れた返事は使わない', () => {
  const { world, llm, logs, run } = village();
  llm.auto = false;
  while (world.asleepAt === null || world.phase === 'day') run(0.1);
  assert.ok(world.elapsed < 70, `${world.elapsed} 秒も起きている`);
  assert.equal(logs.find((l) => l.kind === 'law')?.by, 'rule');
  const laws = structuredClone(world.laws);
  const [task] = llm.tasks.filter((t) => t.key === 'council');
  task!.settle({ ok: true, reply: { text: JSON.stringify({ motion: 'reserve1' }), ms: 1, outputTokens: 1, reasoned: false } });
  run(1);
  assert.deepEqual(world.laws, laws);
});

test('日記：代役の要約を先に残し、LLM の日記が届いたら差し替える。集まりの結果も材料になる', () => {
  const { world, llm, book, run } = village();
  llm.auto = false;
  while (world.asleepAt === null || world.phase === 'day') run(0.1);
  const today = (id: string) => book.save.listMemories(id, 200).find((m) => m.level === 1)!;
  assert.equal(today('haru').source, 'digest');
  const task = llm.tasks.find((t) => t.key === 'diary')!;
  assert.equal(llm.tasks.at(-1), task, '翌朝の目標を先に頼む');
  assert.match(task.request.messages[1]!.content, /賛成\d・反対\d/);
  assert.equal(book.save.eventsOfDay('haru', 1).length, 0, 'まとめ残しがない');
  llm.answer = () => JSON.stringify({ haru: '畑でよく働いた。村の掟が決まって、少し安心しました。', mina: 'x' });
  llm.reply(task);
  run(0.2);
  assert.deepEqual([today('haru').source, today('haru').text], ['diary', '畑でよく働いた。村の掟が決まって、少し安心しました。']);
  assert.equal(today('mina').source, 'digest', '使えない人の分は、代役の要約のまま');
  assert.match(book.recall('haru', 2).days[0]!.text, /少し安心しました/);
});

test('LLM が黙り込んでも、会話は時間切れで定型に切り替わる', () => {
  const { world, llm, logs, run } = village();
  llm.auto = false;
  run(DAY_SECONDS - 5);
  assert.ok(llm.tasks.some((t) => t.key.startsWith('talk:')));
  assert.ok(logs.some((l) => l.kind === 'talk' && l.by === 'rule'), '1つも会話が終わっていない');
  assert.ok(world.talks.length <= 2);
});

test('LLM の準備が後からできた時は、頼めなかった目標を頼み直す', () => {
  const { llm, run } = village();
  llm.ready = false;
  run(20);
  assert.equal(llm.tasks.length, 0);
  llm.ready = true;
  run(1);
  assert.equal(llm.tasks.filter((t) => t.key.startsWith('goal:')).length, 5);
});

test('掲示板の噂は、読んだ人から会話で広まる', () => {
  const { world, book, run } = village(0);
  postNotice(world, '北の森に古い宝箱がある', []);
  const topic = `notice:${world.notices[0]!.id}`;
  run((DAY_SECONDS + NIGHT_MIN_SECONDS) * 2);
  const knowers = world.agents.map((a) => book.save.listMemories(a.id, 400).find((m) => m.topic === topic)).filter((m) => m !== undefined);
  assert.ok(knowers.length >= 3, `知っているのは ${knowers.length} 人`);
  assert.ok(knowers.some((m) => m.source === 'board'));
  for (const m of knowers) assert.ok((m.text.match(/から聞いた：/g) ?? []).length <= 1, m.text);
});
