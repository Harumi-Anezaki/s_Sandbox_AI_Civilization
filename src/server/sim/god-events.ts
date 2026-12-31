import { CRISIS_DAYS, NOTICES_KEPT, NOTICE_MAX_CHARS, PILE_AMOUNT } from '../../shared/balance.ts';
import { areaAt, describePlace, MAP, POND } from '../../shared/map.ts';
import type { Vec } from '../../shared/types.ts';
import { remember } from './activities.ts';
import { nextId, rand, speak, type Signal, type World } from './state.ts';

/** 観察者（神視点）が起こす出来事。 */

/** 畑の作物を枯らす。その日を含めて CRISIS_DAYS + 1 日目の夜まで、ほとんど育たない */
export function startCrisis(world: World, out: Signal[]): void {
  world.stocks.food = 0;
  world.market.food = Math.floor(world.market.food / 2);
  world.crisisUntil = world.day + CRISIS_DAYS;
  out.push({ type: 'log', kind: 'god', text: `食料危機：畑の作物が枯れた。${world.crisisUntil}日目の夜まで、ほとんど育たない` });
  for (const agent of world.agents) {
    // 平常時に立てた目標と、届く途中の返事は、もう当てにならない
    agent.epoch += 1;
    agent.offered = null;
    agent.intent = null;
    if (agent.activity !== 'sleeping' && agent.talkId === null) speak(world, agent, '畑が…枯れてる！', 4);
    remember(out, agent, {
      text: '畑の作物が急に枯れて、食料がほとんどとれなくなった',
      importance: 9,
      topic: `crisis:${world.day}`,
    });
    out.push({ type: 'goal_wanted', agentId: agent.id, why: 'event' });
  }
  // 夕方に頼んだ集まりの台本は、危機を知らずに書かれている
  if (world.council && world.phase === 'day') {
    world.council.script = null;
    out.push({ type: 'council_wanted' });
  }
}

/** 星のかけらを、場所を選ばずに落とす。近くで見たキャラだけが気づく */
export function dropStardust(world: World, out: Signal[]): void {
  const spot = findDropSpot(world);
  world.piles.push({ id: nextId(world), x: spot.x, y: spot.y, amount: PILE_AMOUNT });
  out.push({ type: 'log', kind: 'god', text: `新しい資源：${describePlace(spot)}に、星のかけらが落ちた` });
}

function findDropSpot(world: World): Vec {
  for (let tries = 0; tries < 60; tries += 1) {
    const p = { x: 60 + rand(world) * (MAP.width - 120), y: 70 + rand(world) * (MAP.height - 130) };
    const inPond = ((p.x - POND.x) / (POND.rx + 40)) ** 2 + ((p.y - POND.y) / (POND.ry + 40)) ** 2 < 1;
    // 広場に落とすと全員がすぐ気づいてしまい、話が広まる様子を見られない
    if (!inPond && areaAt(p)?.id !== 'plaza') return p;
  }
  return { x: 420, y: 320 };
}

/** 掲示板に貼り紙をする。空の文なら何もしない */
export function postNotice(world: World, rawText: string, out: Signal[]): boolean {
  const text = [...rawText.replace(/\s+/g, ' ').trim()].slice(0, NOTICE_MAX_CHARS).join('');
  if (!text) return false;
  world.notices.push({ id: nextId(world), day: world.day, text });
  world.notices = world.notices.slice(-NOTICES_KEPT);
  out.push({ type: 'log', kind: 'god', text: `掲示板：「${text}」` });
  return true;
}
