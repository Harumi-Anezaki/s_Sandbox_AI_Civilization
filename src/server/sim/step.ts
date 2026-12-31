import {
  COUNCIL_NOTICE_SECONDS, CRISIS_REGROW, DAY_SECONDS, FAINT_HUNGER, HUNGER_COLD_NIGHT, HUNGER_NIGHT, HUNGER_PER_DAY,
  NIGHT_MIN_SECONDS, REGROW_PER_DAY, STOCK_MAX, THOUGHTS_KEPT, VISION, WOOD_PER_NIGHT,
} from '../../shared/balance.ts';
import { BOARD, campfireSeat, describePlace } from '../../shared/map.ts';
import type { Goal } from '../../shared/types.ts';
import { eatIfHungry, hasUnreadNotice, remember, runStep } from './activities.ts';
import { callCouncil, updateCouncil } from './council.ts';
import { detectEncounters } from './encounters.ts';
import { handOut } from './laws.ts';
import { settleMarket } from './market.ts';
import { distance, keepApart, walkStep } from './movement.ts';
import { chooseGoal, isStarving, readSteps, stepsFor } from './planner.ts';
import { clamp, minuteOfDay, rand, speak, type Agent, type Signal, type World } from './state.ts';
import { dropWaitingTalks, gatherTalkers, updateTalks } from './talks.ts';

/** 世界を dt 秒ぶん進める。時計・通信・LLM には触れないので、テストでは好きな速さで回せる。 */

const BOARD_RANGE = 85;

export function stepWorld(world: World, dt: number): Signal[] {
  const out: Signal[] = [];
  if (world.clock === 0) askGoals(world, 'morning', out);
  // 夜明けは、刻みの最初に扱う。最後の夜が終わった所で、朝を迎える前にループを止められるように
  if (nightIsOver(world)) startDay(world, out);
  const wasMorning = world.elapsed < DAY_SECONDS / 2;
  const wasEarly = world.elapsed < DAY_SECONDS - COUNCIL_NOTICE_SECONDS;
  world.clock += dt;
  world.elapsed += dt;

  if (world.phase === 'day') {
    growResources(world, dt / DAY_SECONDS);
    if (wasMorning && world.elapsed >= DAY_SECONDS / 2) askGoals(world, 'midday', out);
    if (wasEarly && world.elapsed >= DAY_SECONDS - COUNCIL_NOTICE_SECONDS) callCouncil(world, out);
    if (world.elapsed >= DAY_SECONDS) startNight(world, out);
  }

  for (const agent of world.agents) updateAgent(world, agent, dt, out);
  gatherTalkers(world, dt);
  keepApart(world, dt);
  detectEncounters(world, out);
  updateTalks(world, out);
  if (world.phase === 'night') updateCouncil(world, out);
  return out;
}

export function nightIsOver(world: World): boolean {
  return world.phase === 'night' && world.asleepAt !== null && world.elapsed >= world.asleepAt + NIGHT_MIN_SECONDS;
}

function askGoals(world: World, why: 'morning' | 'midday', out: Signal[]): void {
  for (const agent of world.agents) out.push({ type: 'goal_wanted', agentId: agent.id, why });
}

function growResources(world: World, dayFraction: number): void {
  const foodRate = world.crisisUntil >= world.day ? CRISIS_REGROW : 1;
  world.stocks.food = Math.min(STOCK_MAX.food, world.stocks.food + REGROW_PER_DAY.food * foodRate * dayFraction);
  world.stocks.wood = Math.min(STOCK_MAX.wood, world.stocks.wood + REGROW_PER_DAY.wood * dayFraction);
  settleMarket(world, dayFraction);
}

function startNight(world: World, out: Signal[]): void {
  world.phase = 'night';
  world.elapsed = 0;
  world.asleepAt = null;
  dropWaitingTalks(world, out);
  out.push({ type: 'log', kind: 'day', text: `${world.day}日目の夜になった。みんなが、たき火に集まる` });
  world.agents.forEach((agent, i) => {
    // 昼のうちに頼んだ返事が夜に届いても、使わない
    agent.epoch += 1;
    agent.offered = null;
    agent.goal = { kind: 'rest', targetId: null, reason: '日が暮れた。たき火のそばに集まろう。', by: 'rule' };
    agent.steps = [walkStep(agent, campfireSeat(i, world.agents.length)), { kind: 'attend' }];
  });
  if (!world.council) callCouncil(world, out);
  out.push({ type: 'night_started', day: world.day });
}

function startDay(world: World, out: Signal[]): void {
  for (const agent of world.agents) {
    agent.hunger = clamp(agent.hunger + HUNGER_NIGHT * agent.traits.appetite, 0, 100);
    const burned = Math.min(agent.inventory.wood, WOOD_PER_NIGHT);
    agent.inventory.wood -= burned;
    if (burned < WOOD_PER_NIGHT) {
      agent.hunger = clamp(agent.hunger + HUNGER_COLD_NIGHT, 0, 100);
      remember(out, agent, { text: 'たき火にくべる木材が足りず、寒くてよく眠れなかった', importance: 5 });
      out.push({ type: 'log', kind: 'life', text: `${agent.name}は木材が足りず、寒い夜を過ごした` });
    }
    agent.steps = [];
    agent.activity = 'idle';
    agent.bubble = null;
    agent.gathered = { food: 0, wood: 0 };
  }
  world.day += 1;
  world.phase = 'day';
  world.elapsed = 0;
  if (world.crisisUntil === world.day - 1 && world.crisisUntil > 0) {
    world.crisisUntil = 0;
    out.push({ type: 'log', kind: 'life', text: '畑に芽が出て、食料危機が終わった' });
  }
  out.push({ type: 'log', kind: 'day', text: `${world.day}日目の朝が来た` }, { type: 'day_started', day: world.day });
  handOut(world, out);
}

function updateAgent(world: World, agent: Agent, dt: number, out: Signal[]): void {
  if (world.phase === 'day') growHungry(world, agent, dt, out);
  if (agent.bubble && world.clock >= agent.bubble.until) agent.bubble = null;
  if (agent.talkId !== null) return;

  if (world.phase === 'day') {
    noticeSurroundings(world, agent, out);
    eatIfHungry(agent);
  }
  if (agent.steps.length === 0) startGoal(world, agent, nextGoal(world, agent), out);
  if (runStep(world, agent, dt, out)) agent.steps.shift();
}

function growHungry(world: World, agent: Agent, dt: number, out: Signal[]): void {
  const before = agent.hunger;
  agent.hunger = clamp(before + (HUNGER_PER_DAY / DAY_SECONDS) * agent.traits.appetite * dt, 0, 100);
  if (before < FAINT_HUNGER && agent.hunger >= FAINT_HUNGER) {
    if (agent.talkId === null) speak(world, agent, 'おなかがすいて、力が出ない…', 4);
    remember(out, agent, { text: '空腹で、ふらふらになった', importance: 6 });
    out.push({ type: 'log', kind: 'life', text: `${agent.name}は空腹で、動きが鈍くなった` });
  }
}

/** 届いた LLM の目標があれば使い、なければ代役が決める。飢えている時だけは、食べ物を先にする */
function nextGoal(world: World, agent: Agent): Goal {
  const offered = agent.offered;
  const helps = offered && (offered.goal.kind === 'gather_food' || offered.goal.kind === 'trade');
  if (!offered || (isStarving(agent) && !helps)) return chooseGoal(world, agent);
  agent.offered = null;
  agent.intent = offered.goal;
  if (offered.say) speak(world, agent, offered.say, 4.5);
  return offered.goal;
}

function startGoal(world: World, agent: Agent, goal: Goal, out: Signal[]): void {
  agent.goal = goal;
  agent.steps = stepsFor(world, agent, goal);
  const thought = { day: world.day, minute: Math.floor(minuteOfDay(world)), text: goal.reason, by: goal.by };
  agent.thoughts = [...agent.thoughts, thought].slice(-THOUGHTS_KEPT);
  out.push({ type: 'thought', agentId: agent.id, thought });
}

/** 星のかけらと掲示板に気づく。遠くの出来事には、誰かに聞くまで気づかない */
function noticeSurroundings(world: World, agent: Agent, out: Signal[]): void {
  for (const pile of world.piles) {
    if (agent.knownPiles.includes(pile.id) || distance(agent.position, pile) > VISION) continue;
    agent.knownPiles.push(pile.id);
    remember(out, agent, {
      text: `${describePlace(pile)}に、星のかけらが落ちていた`,
      importance: 7,
      topic: `pile:${pile.id}`,
    });
    speak(world, agent, 'あれは…星のかけら？', 3.5);
    if (!isStarving(agent) && rand(world) < 0.7) {
      startGoal(world, agent, { kind: 'pick_stardust', targetId: null, reason: '見たことのない光だ。近くで確かめたい。', by: 'rule' }, out);
    }
  }

  const reading = agent.steps.some((s) => s.kind === 'read');
  if (!reading && hasUnreadNotice(world, agent) && distance(agent.position, BOARD) < BOARD_RANGE) {
    agent.steps.unshift(...readSteps(world, agent));
  }
}
