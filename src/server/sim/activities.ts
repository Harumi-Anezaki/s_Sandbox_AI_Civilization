import type { ResourceType } from '../../shared/types.ts';
import {
  CARRY_MAX, EAT_AT, EAT_UNTIL, FAINT_HUNGER, FOOD_VALUE, GATHER_BATCH, GATHER_SECONDS, TALK_DISTANCE,
} from '../../shared/balance.ts';
import { RESOURCE_NAME } from '../../shared/labels.ts';
import { CAMPFIRE } from '../../shared/map.ts';
import { gatherLeft } from './laws.ts';
import { applyExchange, bestExchange } from './market.ts';
import { distance, walkTowards } from './movement.ts';
import { clamp, findAgent, speak, type Agent, type Experience, type Signal, type Step, type World } from './state.ts';

/** 手順（歩く・採る・食べる・交換する…）を実行する。 */

type StepOf<K extends Step['kind']> = Extract<Step, { kind: K }>;

const PICK_SECONDS = 1.6;
const MARKET_COOLDOWN = 45;
const EMPTY_COOLDOWN = 50;

export function remember(out: Signal[], agent: Agent, memory: Partial<Experience> & Pick<Experience, 'text' | 'importance'>): void {
  out.push({
    type: 'experience',
    experience: { agentId: agent.id, kind: 'event', source: 'self', about: [], topic: null, ...memory },
  });
}

/** 今の手順を dt 秒ぶん進める。終わったら true */
export function runStep(world: World, agent: Agent, dt: number, out: Signal[]): boolean {
  const step = agent.steps[0];
  if (!step) return true;
  switch (step.kind) {
    case 'walk':
      agent.activity = 'walking';
      step.seconds -= dt;
      return walkTowards(agent, step.to, dt) || step.seconds <= 0;
    case 'gather':
      return gather(world, agent, step, dt, out);
    case 'eat':
      return eat(agent, step, dt);
    case 'market':
      return visitMarket(world, agent, step, dt, out);
    case 'linger':
      agent.activity = 'idle';
      step.seconds -= dt;
      return step.seconds <= 0;
    case 'read':
      return readBoard(world, agent, step, dt, out);
    case 'pick':
      return pick(world, agent, step, dt, out);
    case 'meet':
      return meet(world, agent, step, dt);
    case 'attend':
      agent.activity = 'meeting';
      agent.facing = CAMPFIRE.x >= agent.position.x ? 1 : -1;
      return false;
    case 'sleep':
      agent.activity = 'sleeping';
      return false;
  }
}

/** 空腹で、食料を持っていて、手が離せる時は、今の手順の前に食事を挟む */
export function eatIfHungry(agent: Agent): void {
  const now = agent.steps[0]?.kind;
  if (agent.hunger < EAT_AT || agent.inventory.food < 1 || now === 'eat' || now === 'sleep') return;
  agent.steps.unshift({ kind: 'eat', seconds: 2 });
}

function workSpeed(agent: Agent, resource: 'food' | 'wood'): number {
  const expert = resource === 'food' ? 'farmer' : 'woodcutter';
  const skill = agent.job === expert ? 2 : agent.job === 'helper' ? 1.3 : 1;
  const energy = agent.hunger >= FAINT_HUNGER ? 0.5 : 1;
  return skill * energy * (0.85 + agent.traits.diligence * 0.3);
}

function gather(world: World, agent: Agent, step: StepOf<'gather'>, dt: number, out: Signal[]): boolean {
  agent.activity = 'gathering';
  const place = step.resource === 'food' ? '畑' : '森';
  const name = RESOURCE_NAME[step.resource];
  const full = agent.inventory[step.resource] >= CARRY_MAX;
  const banned = gatherLeft(world, agent, step.resource) <= 0;

  if (step.left > 0 && !full && !banned && world.stocks[step.resource] >= 1) {
    step.progress += (dt / GATHER_SECONDS) * workSpeed(agent, step.resource);
    if (step.progress >= 1) {
      step.progress -= 1;
      step.left -= 1;
      world.stocks[step.resource] -= 1;
      agent.inventory[step.resource] += 1;
      agent.gathered[step.resource] += 1;
    }
    return false;
  }

  const got = GATHER_BATCH - step.left;
  if (got > 0) {
    remember(out, agent, { text: `${place}で${name}を${got}つ集めた`, importance: 2 });
  } else if (banned) {
    speak(world, agent, '今日の分は、もう採ったんだった', 3);
    remember(out, agent, { text: `掟があるので、今日はもう${name}を採れなかった`, importance: 4 });
  } else if (!full) {
    agent.emptyUntil[step.resource] = world.clock + EMPTY_COOLDOWN;
    speak(world, agent, `${name}が残っていない…`, 3);
    remember(out, agent, {
      text: `${place}へ行ったが、${name}が残っていなかった`,
      importance: 5,
      topic: `empty:${step.resource}:${world.day}`,
    });
  }
  return true;
}

function eat(agent: Agent, step: StepOf<'eat'>, dt: number): boolean {
  agent.activity = 'eating';
  step.seconds -= dt;
  if (step.seconds > 0) return false;
  if (agent.inventory.food < 1) return true;
  agent.inventory.food -= 1;
  agent.hunger = clamp(agent.hunger - FOOD_VALUE, 0, 100);
  if (agent.hunger <= EAT_UNTIL || agent.inventory.food < 1) return true;
  step.seconds = 2;
  return false;
}

function visitMarket(world: World, agent: Agent, step: StepOf<'market'>, dt: number, out: Signal[]): boolean {
  agent.activity = 'trading';
  step.seconds -= dt;
  if (step.seconds > 0) return false;
  agent.marketAfter = world.clock + MARKET_COOLDOWN;
  const deal = bestExchange(world, agent);
  if (!deal) {
    remember(out, agent, { text: '市場へ行ったが、交換できる物がなかった', importance: 2 });
    return true;
  }
  applyExchange(world, agent, deal);
  const text = `市場で${RESOURCE_NAME[deal.give]}${deal.giveAmount}つを${RESOURCE_NAME[deal.take]}${deal.takeAmount}つと交換した`;
  remember(out, agent, { kind: 'trade', text, importance: deal.give === 'stardust' ? 5 : 3 });
  out.push({ type: 'log', kind: 'trade', text: `${agent.name}が${text}` });
  return true;
}

export function hasUnreadNotice(world: World, agent: Agent): boolean {
  return world.notices.some((n) => !agent.readNotices.includes(n.id));
}

function readBoard(world: World, agent: Agent, step: StepOf<'read'>, dt: number, out: Signal[]): boolean {
  agent.activity = 'reading';
  step.seconds -= dt;
  if (step.seconds > 0) return false;
  for (const notice of world.notices) {
    if (agent.readNotices.includes(notice.id)) continue;
    agent.readNotices.push(notice.id);
    remember(out, agent, {
      kind: 'rumor',
      source: 'board',
      text: `掲示板に「${notice.text}」と書いてあった`,
      importance: 7,
      topic: `notice:${notice.id}`,
    });
  }
  // 貼り紙が消えた後の id は、覚えておく必要がない
  agent.readNotices = agent.readNotices.filter((id) => world.notices.some((n) => n.id === id));
  return true;
}

function pick(world: World, agent: Agent, step: StepOf<'pick'>, dt: number, out: Signal[]): boolean {
  agent.activity = 'gathering';
  const pile = world.piles.find((p) => p.id === step.pileId);
  if (!pile) {
    if (!agent.knownPiles.includes(step.pileId)) return true;
    agent.knownPiles = agent.knownPiles.filter((id) => id !== step.pileId);
    remember(out, agent, { text: '着いた時には、星のかけらはもうなくなっていた', importance: 4 });
    return true;
  }
  step.seconds -= dt;
  if (step.seconds > 0) return false;
  pile.amount -= 1;
  agent.inventory.stardust += 1;
  step.left -= 1;
  step.seconds = PICK_SECONDS;
  if (pile.amount > 0 && step.left > 0) return false;

  if (pile.amount <= 0) world.piles = world.piles.filter((p) => p !== pile);
  agent.knownPiles = agent.knownPiles.filter((id) => id !== step.pileId);
  remember(out, agent, { text: '星のかけらを拾った。きらきら光っている', importance: 6 });
  return true;
}

export function pickStep(pileId: number): Step {
  return { kind: 'pick', pileId, left: 3, seconds: PICK_SECONDS };
}

/** 相手の所まで行く。着いたら、会話が始まるまでその場で待つ（始めるのは encounters） */
function meet(world: World, agent: Agent, step: StepOf<'meet'>, dt: number): boolean {
  const target = findAgent(world, step.targetId);
  step.seconds -= dt;
  if (step.seconds <= 0 || target.activity === 'sleeping') return true;
  if (distance(agent.position, target.position) < TALK_DISTANCE * 0.8) {
    agent.activity = 'idle';
    return false;
  }
  agent.activity = 'walking';
  walkTowards(agent, target.position, dt);
  return false;
}

/** 交換できる物を、実際に持っているか */
export function canAfford(agent: Agent, resource: ResourceType, amount: number): boolean {
  return Number.isInteger(amount) && amount >= 1 && agent.inventory[resource] >= amount;
}
