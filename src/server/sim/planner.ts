import type { AgentId, Goal, GoalKind } from '../../shared/types.ts';
import { CARRY_MAX, GATHER_BATCH } from '../../shared/balance.ts';
import { RESOURCE_NAME } from '../../shared/labels.ts';
import { AREAS, BOARD } from '../../shared/map.ts';
import { hasUnreadNotice, pickStep } from './activities.ts';
import { gatherLeft } from './laws.ts';
import { bestExchange, keepAmount } from './market.ts';
import { distance, randomSpot, walkStep } from './movement.ts';
import { clamp, rand, type Agent, type Step, type World } from './state.ts';

/**
 * 代役（ルールベースの目標決定）。
 * LLM の返事が間に合わない時や、つながらない時も、キャラはこれだけで動き続ける。
 */

interface Option {
  kind: GoalKind;
  targetId: AgentId | null;
  score: number;
  reason: string;
}

const INTENT_BONUS = 4;
const NOISE = 2;

export function isStarving(agent: Agent): boolean {
  return agent.hunger >= 70 && agent.inventory.food < 1;
}

export function chooseGoal(world: World, agent: Agent): Goal {
  const options = [
    foodOption(world, agent),
    woodOption(world, agent),
    tradeOption(world, agent),
    talkOption(world, agent),
    pileOption(world, agent),
    { kind: 'rest', targetId: null, score: 2 - agent.traits.diligence, reason: 'ひと息つこう。' } satisfies Option,
  ].filter((o): o is Option => o !== null);

  let best = options[0]!;
  let bestScore = -Infinity;
  for (const option of options) {
    const bonus = agent.intent?.kind === option.kind ? INTENT_BONUS : 0;
    const score = option.score + bonus + rand(world) * NOISE;
    if (score > bestScore) {
      best = option;
      bestScore = score;
    }
  }
  return { kind: best.kind, targetId: best.targetId, reason: best.reason, by: 'rule' };
}

/** 働き者は、足りていても蓄えを作ろうとする */
function diligentBonus(agent: Agent, have: number): number {
  return have < CARRY_MAX - 2 ? agent.traits.diligence * 3 : 0;
}

function foodOption(world: World, agent: Agent): Option | null {
  const have = agent.inventory.food;
  if (have >= CARRY_MAX - 1 || world.clock < agent.emptyUntil.food || gatherLeft(world, agent, 'food') <= 0) return null;
  const want = keepAmount(agent, 'food') + 1;
  const need = clamp((want - have) / want, 0, 1);
  const score = need * 6 + diligentBonus(agent, have) + (agent.job === 'farmer' ? 2 : 0) + (isStarving(agent) ? 6 : 0);
  const reason =
    have === 0 ? '食料がもうない。畑へ急ごう。' : need > 0 ? `食料が残り${have}つ。今のうちに集めておこう。` : '余分に育てておけば、あとで交換に使える。';
  return { kind: 'gather_food', targetId: null, score, reason };
}

function woodOption(world: World, agent: Agent): Option | null {
  const have = agent.inventory.wood;
  if (have >= CARRY_MAX - 1 || isStarving(agent) || world.clock < agent.emptyUntil.wood || gatherLeft(world, agent, 'wood') <= 0) return null;
  const want = keepAmount(agent, 'wood') + 1;
  const need = clamp((want - have) / want, 0, 1);
  const score = need * 5 + diligentBonus(agent, have) + (agent.job === 'woodcutter' ? 2 : 0);
  const reason =
    have === 0 ? '今夜のたき火に使う木材がない。森へ行こう。' : need > 0 ? `木材が残り${have}つ。もう少しほしい。` : '木材を多めに持っておけば、交換に使える。';
  return { kind: 'gather_wood', targetId: null, score, reason };
}

function tradeOption(world: World, agent: Agent): Option | null {
  if (world.clock < agent.marketAfter) return null;
  const deal = bestExchange(world, agent);
  if (!deal) return null;
  const urgent = deal.take === 'food' && agent.inventory.food < 1 ? 3 : 0;
  const lacking = agent.inventory[deal.take] < keepAmount(agent, deal.take);
  const reason = lacking
    ? `${RESOURCE_NAME[deal.take]}が足りない。市場で交換してもらおう。`
    : `${RESOURCE_NAME[deal.give]}が余っている。市場で${RESOURCE_NAME[deal.take]}に換えておこう。`;
  return { kind: 'trade', targetId: null, score: 5.5 + urgent + (agent.job === 'merchant' ? 2 : 0), reason };
}

function talkOption(world: World, agent: Agent): Option {
  const waited = clamp((world.clock - agent.lastTalkAt) / 50, 0, 2.5);
  const score = agent.traits.social * 2.6 + waited;
  const others = world.agents.filter((a) => a.id !== agent.id && a.talkId === null);
  const target = others[Math.floor(rand(world) * others.length)];
  if (!target || rand(world) < 0.4) {
    return { kind: 'socialize', targetId: null, score, reason: '広場へ行けば、誰かに会えるかもしれない。' };
  }
  const trust = agent.trust[target.id] ?? 50;
  const reason = trust >= 55 ? `${target.name}の顔が見たいな。` : `${target.name}は最近どうしているだろう。話してみよう。`;
  return { kind: 'socialize', targetId: target.id, score, reason };
}

function pileOption(world: World, agent: Agent): Option | null {
  if (!nearestKnownPile(world, agent) || isStarving(agent)) return null;
  return { kind: 'pick_stardust', targetId: null, score: 8, reason: '星のかけらが落ちているらしい。なくなる前に拾いに行こう。' };
}

export function nearestKnownPile(world: World, agent: Agent) {
  return world.piles
    .filter((p) => agent.knownPiles.includes(p.id))
    .sort((p, q) => distance(p, agent.position) - distance(q, agent.position))[0];
}

/** 目標を、実行できる手順に分ける */
export function stepsFor(world: World, agent: Agent, goal: Goal): Step[] {
  const plaza = () => walkStep(agent, randomSpot(world, AREAS.plaza));
  switch (goal.kind) {
    case 'gather_food':
      return [walkStep(agent, randomSpot(world, AREAS.farm)), { kind: 'gather', resource: 'food', left: GATHER_BATCH, progress: 0 }];
    case 'gather_wood':
      return [walkStep(agent, randomSpot(world, AREAS.forest)), { kind: 'gather', resource: 'wood', left: GATHER_BATCH, progress: 0 }];
    case 'trade':
      return [walkStep(agent, randomSpot(world, AREAS.market, 48)), { kind: 'market', seconds: 3 }];
    case 'pick_stardust': {
      const pile = nearestKnownPile(world, agent);
      if (!pile) return [plaza(), { kind: 'linger', seconds: 5 }];
      return [walkStep(agent, { x: pile.x + (rand(world) - 0.5) * 24, y: pile.y + 12 }), pickStep(pile.id)];
    }
    case 'socialize':
      if (goal.targetId) return [{ kind: 'meet', targetId: goal.targetId, seconds: 25 }];
      return [...(hasUnreadNotice(world, agent) ? readSteps(world, agent) : []), plaza(), { kind: 'linger', seconds: 4 }, plaza(), { kind: 'linger', seconds: 4 }];
    case 'rest':
      return [plaza(), { kind: 'linger', seconds: 6 }];
  }
}

export function readSteps(world: World, agent: Agent): Step[] {
  const front = { x: BOARD.x + (rand(world) - 0.5) * 70, y: BOARD.y + 34 + rand(world) * 10 };
  return [walkStep(agent, front), { kind: 'read', seconds: 2.4 }];
}
