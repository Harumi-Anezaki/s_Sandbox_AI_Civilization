import { DAY_SECONDS, TALK_DISTANCE } from '../../shared/balance.ts';
import { distance } from './movement.ts';
import { pairKey, rand, type Agent, type Signal, type World } from './state.ts';
import { startTalk } from './talks.ts';

/** キャラどうしの出会いを見つけて、会話を始める。 */

const NO_TALK_BEFORE_NIGHT = 12;

function canTalk(world: World, agent: Agent): boolean {
  return (
    agent.talkId === null &&
    agent.activity !== 'sleeping' &&
    agent.activity !== 'eating' &&
    agent.hunger < 90 &&
    world.clock >= agent.talkAfter
  );
}

function isLookingFor(agent: Agent, target: Agent): boolean {
  const step = agent.steps[0];
  return step?.kind === 'meet' && step.targetId === target.id;
}

export function detectEncounters(world: World, out: Signal[]): void {
  if (world.phase !== 'day' || DAY_SECONDS - world.elapsed < NO_TALK_BEFORE_NIGHT) {
    world.nearPairs = [];
    return;
  }
  const near: string[] = [];
  for (let i = 0; i < world.agents.length; i += 1) {
    for (let j = i + 1; j < world.agents.length; j += 1) {
      const a = world.agents[i]!;
      const b = world.agents[j]!;
      if (distance(a.position, b.position) > TALK_DISTANCE) continue;
      if (!canTalk(world, a) || !canTalk(world, b)) continue;
      const key = pairKey(a.id, b.id);
      near.push(key);

      const aLooks = isLookingFor(a, b);
      const bLooks = isLookingFor(b, a);
      if (!aLooks && !bLooks) {
        // 偶然の出会いは、近づいた瞬間に1回だけ判定する
        if (world.nearPairs.includes(key)) continue;
        if ((world.pairTalkAfter[key] ?? 0) > world.clock) continue;
        if (rand(world) > 0.3 + (a.traits.social + b.traits.social) * 0.3) continue;
      }
      // 会いに来た方が先に話しかける
      if (bLooks && !aLooks) startTalk(world, b, a, out);
      else startTalk(world, a, b, out);
    }
  }
  world.nearPairs = near;
}
