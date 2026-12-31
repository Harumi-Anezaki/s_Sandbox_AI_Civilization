import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CARRY_MAX, DAY_SECONDS, NIGHT_MIN_SECONDS } from '../src/shared/balance.ts';
import { areaAt, MAP } from '../src/shared/map.ts';
import { dropStardust, postNotice, startCrisis } from '../src/server/sim/god-events.ts';
import { GameLoop } from '../src/server/sim/loop.ts';
import { provideCouncil } from '../src/server/sim/council.ts';
import { openMotions } from '../src/server/sim/laws.ts';
import { bestExchange } from '../src/server/sim/market.ts';
import { minuteOfDay, type CouncilScript, type Signal, type World } from '../src/server/sim/state.ts';
import { stepWorld } from '../src/server/sim/step.ts';
import { provideScript, startTalk, updateTalks } from '../src/server/sim/talks.ts';
import { createWorld, restoreWorld } from '../src/server/sim/world.ts';

const DT = 0.1;
const DAY_STEPS = Math.ceil((DAY_SECONDS + NIGHT_MIN_SECONDS) / DT);

/** 台本を渡さずに進める。会話は最後の保険（短いあいさつ）で終わる */
function run(world: World, steps: number, each: (signals: Signal[]) => void = () => {}): void {
  for (let i = 0; i < steps; i += 1) each(stepWorld(world, DT));
}

for (const seed of [1, 7, 42]) {
  test(`LLM が一度も返事をしなくても、10日間、全員が動き続ける（seed ${seed}）`, () => {
    const world = createWorld(seed);
    let talks = 0;
    let trades = 0;
    let longestStill = 0;
    const still = new Map<string, number>();
    for (let day = 1; day <= 10; day += 1) {
      const walked = new Map<string, number>();
      run(world, DAY_STEPS, (signals) => {
        talks += signals.filter((s) => s.type === 'talk_started').length;
        trades += signals.filter((s) => s.type === 'log' && s.kind === 'trade').length;
        for (const a of world.agents) {
          const last = (a as { last?: { x: number; y: number } }).last ?? { ...a.position };
          const d = Math.hypot(a.position.x - last.x, a.position.y - last.y);
          (a as { last?: { x: number; y: number } }).last = { ...a.position };
          walked.set(a.id, (walked.get(a.id) ?? 0) + d);
          still.set(a.id, world.phase === 'day' && d < 0.01 ? (still.get(a.id) ?? 0) + DT : 0);
          longestStill = Math.max(longestStill, still.get(a.id)!);

          assert.ok(Number.isFinite(a.position.x) && a.position.x >= 0 && a.position.x <= MAP.width);
          assert.ok(Number.isFinite(a.position.y) && a.position.y >= 0 && a.position.y <= MAP.height);
          assert.ok(a.hunger >= 0 && a.hunger <= 100);
          for (const amount of Object.values(a.inventory)) assert.ok(Number.isInteger(amount) && amount >= 0);
        }
        assert.ok(world.stocks.food >= 0 && world.stocks.wood >= 0 && world.market.food >= 0 && world.market.wood >= 0);
      });
      for (const [id, distance] of walked) assert.ok(distance > 800, `${id} が${day}日目に ${Math.round(distance)}px しか動いていない`);
    }
    assert.ok(world.day >= 10);
    assert.ok(talks >= 20, `会話が ${talks} 回しかない`);
    assert.ok(trades >= 10, `交換が ${trades} 回しかない`);
    assert.ok(longestStill < 100, `${Math.round(longestStill)}秒も止まったキャラがいる`);
  });
}

test('同じ種から始めれば、同じ世界になる', () => {
  const [a, b] = [createWorld(5), createWorld(5)];
  run(a, 3000);
  run(b, 3000);
  assert.deepEqual(a, b);
});

test('途中で保存して読み直しても、続きは変わらない', () => {
  const world = createWorld(9);
  run(world, 1500);
  const loaded = JSON.parse(JSON.stringify(world)) as World;
  run(world, 1500);
  run(loaded, 1500);
  assert.deepEqual(loaded, world);
});

test('夜は全員がたき火に集まって眠り、朝になると起きる', () => {
  const world = createWorld(3);
  run(world, DAY_SECONDS / DT + 1);
  assert.equal(world.phase, 'night');
  while (world.asleepAt === null) run(world, 1);
  assert.ok(world.elapsed < 45, `眠るまでに ${world.elapsed} 秒かかった`);
  run(world, (NIGHT_MIN_SECONDS - 1) / DT);
  assert.equal(world.phase, 'night');
  for (const a of world.agents) {
    assert.equal(a.activity, 'sleeping', `${a.name} が眠っていない`);
    assert.equal(areaAt(a.position)?.id, 'plaza');
  }
  run(world, 30);
  assert.deepEqual([world.day, world.phase], [2, 'day']);
  assert.ok(world.agents.every((a) => a.activity !== 'sleeping'));
});

test('食料危機：畑が空になり、全員に考え直しを求め、数日後に終わる', () => {
  const world = createWorld(11);
  run(world, 300);
  const epochs = world.agents.map((a) => a.epoch);
  const out: Signal[] = [];
  startCrisis(world, out);
  assert.equal(world.stocks.food, 0);
  assert.equal(out.filter((s) => s.type === 'goal_wanted').length, 5);
  assert.deepEqual(world.agents.map((a) => a.epoch), epochs.map((e) => e + 1), '前に頼んだ返事を捨てる印が進む');
  // 誰も採らない時に、半日で畑がどれだけ育つか
  const growth = () => {
    const field: World = { ...structuredClone(world), agents: [], talks: [], phase: 'day', elapsed: 0 };
    field.stocks.food = 0;
    run(field, DAY_SECONDS / 2 / DT);
    return field.stocks.food;
  };
  assert.ok(growth() < 3, '危機の間は、ほとんど育たない');
  run(world, DAY_STEPS * 4);
  assert.equal(world.crisisUntil, 0);
  assert.ok(growth() > 10, '危機の後は、また育つ');
});

test('星のかけら：近くを通ったキャラだけが気づき、拾われるとなくなる', () => {
  const world = createWorld(2);
  dropStardust(world, []);
  const [pile] = world.piles;
  assert.ok(pile && areaAt(pile)?.id !== 'plaza');
  assert.ok(world.agents.every((a) => a.knownPiles.length === 0));
  run(world, DAY_STEPS * 3);
  const picked = world.agents.reduce((sum, a) => sum + a.inventory.stardust, 0) + world.market.stardust;
  assert.ok(picked > 0, '3日たっても誰も拾っていない');
});

test('掲示板：広場に来たキャラだけが読む。長すぎる文は切り、空の文は貼らない', () => {
  const world = createWorld(4);
  assert.equal(postNotice(world, '  \n ', []), false);
  assert.equal(postNotice(world, `あ\n${'い'.repeat(200)}`, []), true);
  assert.equal([...world.notices[0]!.text].length, 80);
  assert.ok(!world.notices[0]!.text.includes('\n'));
  const readers = new Set<string>();
  run(world, 1200, (signals) => {
    for (const s of signals) if (s.type === 'experience' && s.experience.source === 'board') readers.add(s.experience.agentId);
  });
  assert.ok(readers.size >= 1, '誰も読んでいない');
});

test('会話の交換：持っていない物は渡せない。ただで分けることはできる', () => {
  const deal = (trade: { giveAmount: number; takeAmount: number }) => {
    const world = createWorld(1);
    const [a, b] = [world.agents[0]!, world.agents[1]!];
    a.inventory = { food: 3, wood: 0, stardust: 0 };
    b.inventory = { food: 0, wood: 1, stardust: 0 };
    startTalk(world, a, b, []);
    const lines = [{ speaker: a.id, text: 'はい' }, { speaker: b.id, text: 'どうも' }];
    const talkId = world.talks[0]!.id;
    const script = { lines, trustA: 99, trustB: -99, trade: { give: 'food', take: 'wood', ...trade } as const, experiences: [], by: 'llm' as const };
    assert.equal(provideScript(world, talkId, script), true);
    assert.equal(provideScript(world, talkId, script), false, '台本は1回しか渡せない');
    for (let i = 0; i < 200; i += 1) {
      world.clock += DT;
      updateTalks(world, []);
    }
    assert.equal(a.talkId, null);
    return { a: a.inventory, b: b.inventory, trust: [a.trust[b.id], b.trust[a.id]] };
  };
  assert.deepEqual(deal({ giveAmount: 2, takeAmount: 1 }), {
    a: { food: 1, wood: 1, stardust: 0 }, b: { food: 2, wood: 0, stardust: 0 }, trust: [100, 0],
  });
  assert.deepEqual(deal({ giveAmount: 2, takeAmount: 5 }).a, { food: 3, wood: 0, stardust: 0 }, '相手が持っていなければ成立しない');
  assert.deepEqual(deal({ giveAmount: 1, takeAmount: 0 }).b, { food: 1, wood: 1, stardust: 0 });
});

test('会話が始まると、2人は横に並んで向かい合う（前後に重なると、吹き出しが相手を隠すため）', () => {
  const world = createWorld(9);
  const [a, b] = [world.agents[0]!, world.agents[1]!];
  a.position = { x: 10, y: 300 };
  b.position = { x: 12, y: 340 };
  startTalk(world, a, b, []);
  for (let i = 0; i < 30; i += 1) stepWorld(world, 0.1);
  assert.ok(Math.abs(a.position.y - b.position.y) < 8, `縦のずれ ${Math.abs(a.position.y - b.position.y)}`);
  assert.ok(b.position.x - a.position.x > 40, `横の間隔 ${b.position.x - a.position.x}`);
  assert.deepEqual([a.facing, b.facing], [1, -1]);
  assert.ok(a.position.x > 15, '画面の外へ出ない');
});

test('持てる量の上限を守る', () => {
  const world = createWorld(8);
  run(world, DAY_STEPS * 5, () => {
    for (const a of world.agents) assert.ok(a.inventory.food <= CARRY_MAX + 5, `${a.name} が食料を ${a.inventory.food} も持っている`);
  });
});

test('ループ：最大日数で止まり、延ばすまで再開しない。止めている間は時計が進まない', () => {
  const world = createWorld(6);
  const changes: (string | null)[] = [];
  let steps = 0;
  const loop = new GameLoop(world, 1, {
    beforeStep: () => {}, onFrame: () => {}, onPauseChange: (r) => void changes.push(r), afterStep: () => void (steps += 1),
  });
  assert.equal(loop.paused, 'no_viewer', '画面が開かれるまでは動かない');
  assert.equal(loop.resume(), true);
  loop.pause('user');
  assert.equal(loop.paused, 'user');
  loop.pause('no_viewer');
  assert.equal(loop.paused, 'user', '自分で止めた印は、上書きされない');
  Object.assign(world, { phase: 'night', elapsed: NIGHT_MIN_SECONDS });
  assert.equal(loop.resume(), false);
  assert.equal(loop.paused, 'max_days');
  assert.equal(loop.extendDays(), 6);
  assert.equal(loop.resume(), true);
  assert.deepEqual(changes, [null, 'user', null]);
  assert.equal(steps, 0);
  for (let i = 0; i < 40; i += 1) loop.extendDays();
  assert.equal(loop.maxDays, 100, '何度延ばしても100日まで');
});

test('ループ：最終日の夜が終わった所で止まり、翌日を始めない', async () => {
  const world = createWorld(6);
  Object.assign(world, { clock: 1, day: 2, phase: 'night', elapsed: NIGHT_MIN_SECONDS - 0.25 });
  const loop = new GameLoop(world, 2, { beforeStep: () => {}, onFrame: () => {}, onPauseChange: () => {}, afterStep: () => {} });
  loop.resume();
  loop.start();
  while (loop.paused === null) await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual([loop.paused, world.day, world.phase], ['max_days', 2, 'night']);
  loop.extendDays();
  loop.resume();
  while (world.phase === 'night') await new Promise((done) => setTimeout(done, 20));
  loop.stop();
  assert.equal(world.day, 3, '延ばすと、翌日の朝から続く');
});

/** 今夜の集まりの台本。agree は、提案する人を除いた4人の票 */
function council(world: World, motion: CouncilScript['motion'], agree: boolean[]): CouncilScript {
  const voters = world.agents.filter((a) => a.id !== world.council!.proposerId);
  return { motion, speech: '提案があるよ', votes: voters.map((v, i) => ({ voter: v.id, agree: agree[i]!, say: 'わかったよ' })), by: 'llm' };
}

test('村の集まり：全員が集まってから順に話し、過半数で掟になる。提案する人は毎晩変わる', () => {
  for (const [votes, passed] of [[[true, true, false, false], true], [[true, false, false, false], false]] as const) {
    const world = createWorld(4);
    const signals: Signal[] = [];
    while (!world.council) run(world, 1, (s) => signals.push(...s));
    assert.equal(world.phase, 'day', '台本は、夜になる前に頼む');
    const first = world.council.proposerId;
    assert.equal(provideCouncil(world, council(world, { kind: 'reserve', level: 0 }, [...votes])), false, 'ない掟をやめる提案はできない');
    assert.equal(provideCouncil(world, { ...council(world, { kind: 'reserve', level: 1 }, [...votes]), votes: [] }), false, '票の足りない台本は使わない');
    assert.equal(provideCouncil(world, council(world, { kind: 'reserve', level: 1 }, [...votes])), true);
    const speakers: string[] = [];
    let minute = 0;
    while (world.asleepAt === null || world.phase === 'day') {
      run(world, 1, (s) => signals.push(...s));
      if (world.phase === 'day') continue;
      assert.ok(minuteOfDay(world) >= minute, '時計が戻った');
      minute = minuteOfDay(world);
      const now = world.agents.filter((a) => a.bubble && ['say', 'yes', 'no'].includes(a.bubble.tone) && a.activity === 'meeting');
      assert.ok(now.length <= 1, '一度に話すのは1人だけ');
      if (now[0] && speakers.at(-1) !== now[0].id) {
        assert.ok(world.agents.every((a) => a.activity === 'meeting'), '集まる前に話し始めた');
        speakers.push(now[0].id);
      }
    }
    assert.equal(speakers.length, 5);
    assert.equal(speakers[0], first);
    assert.equal(world.laws.length, passed ? 1 : 0);
    const log = signals.find((s) => s.type === 'log' && s.kind === 'law' && s.lines);
    assert.ok(log?.type === 'log' && log.lines?.length === 5 && log.by === 'llm');
    assert.equal(signals.filter((s) => s.type === 'experience' && s.experience.text.includes('賛成')).length, 5, '全員が結果を覚える');
    // 眠る時に、その日の出来事が出そろったことを知らせ、翌朝の目標を頼む
    const bed = signals.findIndex((s) => s.type === 'bedtime');
    assert.ok(signals.slice(bed).filter((s) => s.type === 'goal_wanted').length === 5);
    while (world.day === 1) run(world, 1);
    assert.ok(!openMotions(world).some((m) => m.kind === 'reserve'), '前の夜に票を取った種類は、続けて出せない');
    while (!world.council) run(world, 1);
    assert.notEqual(world.council.proposerId, first);
  }
});

test('食料危機：夕方に頼んだ集まりの台本は、頼み直す', () => {
  const world = createWorld(4);
  while (!world.council) run(world, 1);
  provideCouncil(world, council(world, { kind: 'rate', level: 1 }, [true, true, true, true]));
  const out: Signal[] = [];
  startCrisis(world, out);
  assert.equal(world.council.script, null);
  assert.ok(out.some((s) => s.type === 'council_wanted'));
});

const law = (kind: World['laws'][number]['kind'], level: number) => ({ kind, level, day: 1, proposerId: 'tsuki' });

test('掟：採取の上限を超えて採らない。翌日には数え直す', () => {
  const world = createWorld(8);
  world.laws = [law('limit', 4)];
  let most = 0;
  run(world, DAY_STEPS * 3, () => {
    for (const a of world.agents) most = Math.max(most, a.gathered.food, a.gathered.wood);
  });
  assert.equal(most, 4, '上限まで採った人がいて、超えた人はいない');
  assert.ok(world.day >= 3);
});

test('掟：交換レートを決めると、品薄でも商人でも、同じ割合になる', () => {
  const world = createWorld(8);
  const [haru, , sora] = world.agents;
  world.market = { food: 2, wood: 20, stardust: 0 };
  for (const [level, wood, expected] of [[1, 6, 2], [2, 8, 2], [2, 5, null]] as const) {
    world.laws = [law('rate', level)];
    for (const agent of [haru!, sora!]) {
      agent.inventory = { food: 0, wood, stardust: 0 };
      const deal = bestExchange(world, agent);
      assert.equal(deal?.takeAmount ?? null, expected, `${agent.name} 食料1＝木材${level}`);
      if (deal) assert.equal(deal.giveAmount, deal.takeAmount * level);
    }
  }
  haru!.inventory = { food: 8, wood: 0, stardust: 0 };
  assert.deepEqual(bestExchange(world, haru!), { give: 'food', giveAmount: 3, take: 'wood', takeAmount: 6 });
});

test('掟：余る食料を蔵へ納め、食べ物のない人に朝配る。食料の合計は変わらない', () => {
  const world = createWorld(8);
  run(world, DAY_SECONDS / DT + 1);
  world.laws = [law('reserve', 2), law('ration', 1)];
  [6, 4, 3, 0, 0].forEach((food, i) => (world.agents[i]!.inventory.food = food));
  while (world.asleepAt === null) run(world, 1);
  assert.deepEqual(world.agents.map((a) => a.inventory.food), [4, 3, 3, 0, 0]);
  assert.equal(world.granary, 3);
  world.granary = 1;
  while (world.phase === 'night') run(world, 1);
  assert.equal(world.granary, 0);
  assert.deepEqual(world.agents.map((a) => a.inventory.food), [3, 3, 3, 1, 1], '蔵が空なら、多く持つ人が出す');
});

test('掟のなかった頃のセーブデータも、続きから動く', () => {
  const world = createWorld(5);
  run(world, 3000);
  const { laws, votedOn, granary, council: meeting, asleepAt, ...old } = JSON.parse(JSON.stringify(world));
  assert.deepEqual([laws, votedOn, granary, meeting, asleepAt === undefined], [[], world.votedOn, 0, world.council, false]);
  for (const a of old.agents) delete a.gathered;
  for (const elapsed of [100, DAY_SECONDS - 10]) {
    const loaded = restoreWorld(JSON.stringify({ ...old, version: 1, phase: 'day', elapsed }));
    assert.equal(loaded.version, 2);
    const day = loaded.day;
    run(loaded, DAY_STEPS + 400);
    assert.ok(loaded.day > day);
  }
  assert.throws(() => restoreWorld('{"version":3,"agents":[]}'), /形式/);
});

test('sim は LLM を知らず、llm はゲームを知らない（読み込みの向き）', () => {
  const importsOf = (dir: string) =>
    readdirSync(dir).flatMap((file) =>
      [...readFileSync(join(dir, file), 'utf8').matchAll(/from '(\.[^']+)'/g)].map((m) => ({ file, path: m[1]! })),
    );
  for (const { file, path } of importsOf('src/server/sim')) assert.match(path, /^(\.\/|\.\.\/\.\.\/shared\/)/, `sim/${file} が ${path} を読み込んでいる`);
  for (const { file, path } of importsOf('src/server/llm')) assert.match(path, /^(\.\/|\.\.\/\.\.\/shared\/protocol)/, `llm/${file} が ${path} を読み込んでいる`);
  const loop = readFileSync('src/server/sim/loop.ts', 'utf8') + readFileSync('src/server/sim/step.ts', 'utf8');
  assert.doesNotMatch(loop.replace(/\/\*[\s\S]*?\*\//g, ''), /\bawait\b|\basync\b/, 'ループの中で待ってはいけない');
});
