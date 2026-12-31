import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentView, Frame } from '../src/shared/protocol.ts';
import type { Activity, Goal } from '../src/shared/types.ts';
import { Camera } from '../src/web/render/camera.ts';
import { Cameraman } from '../src/web/render/cameraman.ts';
import { daylightAt } from '../src/web/render/daylight.ts';
import { apart, beside, remeasure, reserve, reservedBoxes } from '../src/web/ui/boxes.ts';
import { doingOf, happeningsBetween, isPondered, kanji, timeOfDay } from '../src/web/ui/words.ts';

/** 画面のうち、ブラウザがなくても確かめられる部分（言葉・カメラ・空の色）。 */

function agent(id: string, activity: Activity = 'idle', at: { x: number; y: number } = { x: 500, y: 300 }, goal: Partial<Goal> = {}): AgentView {
  return {
    id, ...at, facing: 1, activity, bubble: null, hunger: 30, inventory: { food: 1, wood: 1, stardust: 0 }, trust: {},
    goal: { kind: 'socialize', targetId: null, reason: '', by: 'rule', ...goal },
  };
}

function frame(extra: Partial<Frame> = {}): Frame {
  return {
    day: 3, minute: 700, phase: 'day', paused: null, maxDays: 10, stocks: { food: 30, wood: 30 }, market: { food: 1, wood: 1, stardust: 0 },
    crisis: false, piles: [], notices: [], laws: [], granary: 0, council: null, agents: [],
    llm: { state: 'off', provider: null, model: '', running: [], waiting: 0, callsToday: 0, dailyLimit: 24, averageSeconds: null, badReplies: 0, reasoned: false },
    ...extra,
  };
}

const names: Record<string, string> = { haru: 'ハル', mina: 'ミナ', sora: 'ソラ' };
const nameOf = (id: string): string => names[id] ?? id;

test('日付の漢数字と、時刻の呼び方', () => {
  assert.deepEqual([1, 10, 11, 20, 23, 99, 100, 101].map(kanji), ['一', '十', '十一', '二十', '二十三', '九十九', '百', '101']);
  assert.deepEqual([360, 700, 1100, 1200, 1439, 0, 300].map(timeOfDay), ['朝', '昼', '夕暮れ', '宵', '夜更け', '真夜中', '夜明け前']);
});

test('今していること：行き先・場所・話し相手がわかる言葉になる', () => {
  const crowd = [agent('haru', 'talking'), agent('mina', 'talking', { x: 554, y: 300 }), agent('sora', 'talking', { x: 100, y: 100 })];
  const now = frame({ agents: crowd });
  assert.equal(doingOf(crowd[0]!, now, nameOf), 'ミナと話している');
  assert.equal(doingOf(agent('haru', 'waiting'), frame(), nameOf), 'だれかと話し始める');
  assert.equal(doingOf(agent('haru', 'walking', undefined, { targetId: 'mina' }), now, nameOf), 'ミナに会いに行く');
  assert.equal(doingOf(agent('haru', 'walking', undefined, { kind: 'trade' }), now, nameOf), '市場へ向かっている');
  assert.equal(doingOf(agent('haru', 'walking'), frame({ phase: 'night' }), nameOf), 'たき火へ向かっている');
  assert.equal(doingOf(agent('haru', 'gathering', { x: 200, y: 150 }, { kind: 'gather_wood' }), now, nameOf), '森で木を切っている');
  assert.equal(doingOf(agent('haru', 'gathering', { x: 200, y: 500 }, { kind: 'gather_food' }), now, nameOf), '畑で収穫している');
  assert.equal(doingOf(agent('haru', 'gathering', { x: 200, y: 500 }, { kind: 'pick_stardust' }), now, nameOf), '星のかけらを拾っている');
});

test('LLM が考えている相手だけを、考え中にする', () => {
  const now = frame({ llm: { ...frame().llm, running: [{ label: 'ミナの目標', seconds: 2 }] } });
  const person = (id: string) => ({ id, name: nameOf(id), job: 'farmer' as const, personality: '' });
  assert.deepEqual([isPondered(person('mina'), now), isPondered(person('haru'), now)], [true, false]);
});

test('見出し：新しく起きたことだけを知らせる', () => {
  const before = frame({ piles: [{ id: 1, x: 10, y: 20, amount: 6 }], notices: [{ id: 2, day: 1, text: '古い噂' }] });
  assert.deepEqual(happeningsBetween(before, before), []);
  const after = frame({
    crisis: true, piles: [...before.piles, { id: 5, x: 300, y: 400, amount: 6 }], notices: [...before.notices, { id: 6, day: 3, text: '新しい噂' }],
  });
  assert.deepEqual(happeningsBetween(before, after), [{ kind: 'crisis' }, { kind: 'stardust', x: 300, y: 400 }, { kind: 'notice', text: '新しい噂' }]);
  // 拾い終わった・危機が明けた・夜になった、は見出しにしない
  assert.deepEqual(happeningsBetween(after, frame({ phase: 'night' })), []);
  assert.deepEqual(happeningsBetween(frame({ phase: 'night' }), frame({ day: 4 })), [{ kind: 'morning', day: 4 }]);
});

const SAFE = { left: 300, top: 40, right: 1500, bottom: 700 };

function settledCamera(): Camera {
  const camera = new Camera();
  camera.layout(SAFE);
  camera.jump();
  return camera;
}
function run(camera: Camera, seconds: number, each: () => void = () => {}): void {
  for (let t = 0; t < seconds; t += 1 / 60) {
    each();
    camera.step(1 / 60);
  }
}

test('カメラ：全体を映す時は、島の端まで文字の部品に隠れない', () => {
  const camera = settledCamera();
  for (const corner of [{ x: -30, y: -30 }, { x: 1000, y: 500 }]) {
    const at = camera.toScreen(corner);
    assert.ok(at.x >= SAFE.left && at.x <= SAFE.right && at.y >= SAFE.top && at.y <= SAFE.bottom, JSON.stringify(at));
  }
});

test('カメラ：ホイールは指した場所へ寄り、つかんでも島を見失わない', () => {
  const camera = settledCamera();
  const point = { x: 520, y: 300 };
  const under = camera.toPlane(point);
  camera.zoomAt(point, 1.8);
  run(camera, 2);
  const after = camera.toScreen(under);
  assert.ok(Math.hypot(after.x - point.x, after.y - point.y) < 1.5, JSON.stringify(after));
  camera.drag(99_999, -99_999);
  run(camera, 2);
  const middle = camera.toPlane({ x: 900, y: 370 });
  assert.ok(middle.x > -60 && middle.x < 1040 && middle.y > -90 && middle.y < 560, JSON.stringify(middle));
});

test('カメラ：始まりは遠くから近づき、行きすぎずに全体へ収まる', () => {
  const camera = settledCamera();
  camera.withdraw();
  let most = 0;
  assert.ok(camera.zoom < 0.6);
  run(camera, 8, () => {
    camera.look(null, 1, 1.05);
    most = Math.max(most, camera.zoom);
  });
  assert.ok(Math.abs(camera.zoom - 1) < 0.01 && most < 1.005, String(camera.zoom));
});

test('おまかせのカメラ：会話へ寄り、次に寄るまでに必ず全体を見せる', () => {
  const camera = settledCamera();
  const people: Record<string, { x: number; y: number }> = { sora: { x: 800, y: 120 } };
  const cameraman = new Cameraman(camera, { find: (id: string) => (people[id] ?? null) as never }, () => false);
  const talk = frame({ agents: [agent('haru', 'talking'), agent('mina', 'talking', { x: 554, y: 300 })] });
  // 絵がそろうのを待つ暗い間に、もう会話が始まっていることがある
  cameraman.step(talk, 0);
  cameraman.open(0);
  cameraman.step(talk, 1);
  assert.equal(camera.goal.zoom, 1, '始まりは、会話があっても全体を見せる');
  cameraman.step(talk, 10);
  assert.ok(camera.goal.zoom > 1.5 && camera.goal.x === 527, '2人の真ん中へ寄る');
  cameraman.step(frame(), 20);
  cameraman.step(talk, 22);
  assert.equal(camera.goal.zoom, 1, '終わった直後の会話には寄らない');
  cameraman.step(talk, 27);
  assert.ok(camera.goal.zoom > 1.5);
  cameraman.selected = 'sora';
  cameraman.step(talk, 28);
  assert.equal(camera.goal.x, 800, '選んだ人を優先する');
});

test('おまかせのカメラ：手で動かした後は勝手に動かさず、動きを減らす設定では寄らない', () => {
  const camera = settledCamera();
  let still = false;
  const cameraman = new Cameraman(camera, { find: () => null }, () => still);
  const talk = frame({ agents: [agent('haru', 'talking'), agent('mina', 'talking', { x: 554, y: 300 })] });
  cameraman.drag(-50, 0);
  const held = { ...camera.goal };
  cameraman.step(talk, 30);
  assert.deepEqual([cameraman.mode, camera.goal], ['free', held]);
  cameraman.mode = 'whole';
  cameraman.step(talk, 31);
  assert.equal(camera.goal.zoom, 1);
  cameraman.mode = 'auto';
  still = true;
  cameraman.step(talk, 32);
  assert.deepEqual([camera.goal.zoom, camera.zoom], [1, 1]);
});

test('空の色：どの時刻も範囲内で、1分の間に急に変わらない（真夜中をまたぐ時も）', () => {
  let before = daylightAt(1439);
  for (let minute = 0; minute < 1440; minute += 1) {
    const now = daylightAt(minute);
    for (const key of ['top', 'middle', 'low', 'ambient'] as const) {
      now[key].forEach((value, i) => {
        assert.ok(value >= 0 && value <= 255);
        assert.ok(Math.abs(value - before[key][i]!) < 6, `${minute}分 ${key}`);
      });
    }
    assert.ok(now.night >= 0 && now.night <= 1 && Math.abs(now.night - before.night) < 0.05);
    before = now;
  }
});

test('吹き出し：少しの重なりは、しっぽが頭を指したまま横へよける。よけきれなければ上へ逃がす', () => {
  const front = { x: 100, y: 200, w: 180, h: 40 };
  // 右に少しだけ重なる人。高さは変わらず、相手の右隣に付く
  const near = beside({ x: 250, y: 190, w: 200, h: 40 }, [front], 350, 0, 1000);
  assert.equal(near.y, 190);
  assert.ok(near.x >= front.x + front.w && near.x < 300);
  assert.deepEqual(apart(near, [front], -1, 9), near);
  // 真後ろの人は、横へよけるとしっぽが頭から外れるので、上へ逃げる
  const behind = { x: 110, y: 190, w: 180, h: 40 };
  assert.deepEqual(beside(behind, [front], 200, 0, 1000), behind);
  assert.equal(apart(behind, [front], -1, 9).y, 200 - 40 - 9);
  // 画面の端では、端の外へよけない
  const edge = { x: 250, y: 190, w: 200, h: 40 };
  assert.deepEqual(beside(edge, [front], 350, 0, 260), edge);
  // よけた先に別の人がいれば、そこへは行かない
  const third = { x: 380, y: 195, w: 150, h: 40 };
  assert.deepEqual(beside(edge, [front, third], 350, 0, 1000), edge);
});

test('吹き出し：見出しと字幕の範囲は、窓が変われば測り直し、消えたら空く', () => {
  let x = 10;
  reserve('banner', () => ({ x, y: 0, w: 100, h: 30 }));
  reserve('subtitle', () => ({ x, y: 500, w: 100, h: 30 }));
  x = 60;
  assert.deepEqual(reservedBoxes().map((b) => b.x), [10, 10]);
  remeasure();
  assert.deepEqual(reservedBoxes().map((b) => b.x), [60, 60]);
  reserve('banner', null);
  assert.deepEqual(reservedBoxes(), [{ x: 60, y: 500, w: 100, h: 30 }]);
  reserve('subtitle', null);
  assert.deepEqual(reservedBoxes(), []);
});

test('村の集まり：始まりと結果だけを見出しにし、今していることにも出す', () => {
  const motion = { kind: 'ration', level: 1 } as const;
  const council = (yes: number, no: number, known = true) =>
    frame({ phase: 'night', council: { proposerId: 'sora', motion: known ? motion : null, by: known ? 'llm' : null, yes, no } });
  const night = frame({ phase: 'night' });
  assert.deepEqual(happeningsBetween(night, council(0, 0, false)), [{ kind: 'council', proposerId: 'sora' }]);
  assert.deepEqual(happeningsBetween(council(0, 0, false), council(1, 0)), []);
  assert.deepEqual(happeningsBetween(council(3, 2), night), [{ kind: 'verdict', motion, passed: true, yes: 3, no: 2 }]);
  assert.deepEqual(happeningsBetween(council(2, 3), night), [{ kind: 'verdict', motion, passed: false, yes: 2, no: 3 }]);
  assert.deepEqual(happeningsBetween(council(0, 0, false), night), [], '提案がないまま終わった夜は、何も知らせない');
  assert.equal(doingOf(agent('sora', 'meeting'), council(1, 0), nameOf), '村の掟を提案している');
  assert.equal(doingOf(agent('haru', 'meeting'), council(1, 0), nameOf), '村の集まりに出ている');
});

test('おまかせのカメラ：村の集まりの間は、たき火に寄り続ける', () => {
  const camera = settledCamera();
  const cameraman = new Cameraman(camera, { find: () => null }, () => false);
  const council = { proposerId: 'sora', motion: null, by: null, yes: 0, no: 0 };
  let time = 100;
  const film = (extra: Partial<Frame>) => run(camera, 4, () => cameraman.step(frame({ phase: 'night', ...extra }), (time += 1 / 60)));
  film({ council });
  assert.ok(camera.zoom > 1.4, `寄っていない（${camera.zoom}）`);
  film({});
  assert.ok(camera.zoom < 1.1, `全体に戻らない（${camera.zoom}）`);
});
