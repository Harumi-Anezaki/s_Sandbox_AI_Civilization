import type { Exchange, ResourceType } from '../../shared/types.ts';
import { CARRY_MAX, MARKET_BASE } from '../../shared/balance.ts';
import { lawLevel } from './laws.ts';
import { clamp, type Agent, type World } from './state.ts';

/** 市場。在庫が少ない物ほど高くなる。 */

const STARDUST_VALUE = 3;
const RETURN_PER_DAY = 10;

function valueOf(world: World, resource: ResourceType): number {
  if (resource === 'stardust') return STARDUST_VALUE;
  return clamp(MARKET_BASE / Math.max(world.market[resource], 1), 0.5, 2.5);
}

/** 手元に置いておきたい量。これを超えた分だけを交換に出す */
export function keepAmount(agent: Agent, resource: ResourceType): number {
  if (resource === 'food') return agent.job === 'farmer' ? 5 : 4;
  if (resource === 'wood') return 4;
  return 0;
}

/** 足りない物と余っている物から、一番よい交換を1つ選ぶ。なければ null */
export function bestExchange(world: World, agent: Agent): Exchange | null {
  const have = agent.inventory;
  const lack = (r: ResourceType) => keepAmount(agent, r) - have[r];
  const take: ResourceType = lack('food') >= lack('wood') ? 'food' : 'wood';
  const other: ResourceType = take === 'food' ? 'wood' : 'food';
  const spare = have[other] - keepAmount(agent, other);
  // 足りている時は、片方だけが大きく余っている時に限る（同じ物を何度も往復させないため）
  if (lack(take) <= 0 && (lack(take) < -1 || spare < 3)) return null;
  const give: ResourceType | null = spare > 0 ? other : have.stardust > 0 ? 'stardust' : null;
  if (!give) return null;
  const rate = lawLevel(world, 'rate');
  if (rate > 0 && give !== 'stardust') return fixedExchange(world, agent, give, take, spare, rate);

  const giveAmount = give === 'stardust' ? 1 : Math.min(spare, 3);
  const skill = agent.job === 'merchant' ? 1.3 : 1;
  const fair = giveAmount * (valueOf(world, give) / valueOf(world, take)) * skill;
  const takeAmount = Math.min(Math.max(1, Math.round(fair)), Math.floor(world.market[take]), CARRY_MAX - have[take]);
  return takeAmount >= 1 ? { give, giveAmount, take, takeAmount } : null;
}

/** 掟で決まった割合（食料1つ＝木材 rate つ）での交換。商人の腕も、品薄も関係しない */
function fixedExchange(world: World, agent: Agent, give: 'food' | 'wood', take: 'food' | 'wood', spare: number, rate: number): Exchange | null {
  const [giveEach, takeEach] = give === 'food' ? [1, rate] : [rate, 1];
  const room = CARRY_MAX - agent.inventory[take];
  // 掟で値段が決まっていても、手元に残したい量までは手放さない
  const sets = Math.min(Math.floor(Math.min(spare, 4) / giveEach), Math.floor(world.market[take] / takeEach), Math.floor(room / takeEach));
  return sets >= 1 ? { give, giveAmount: sets * giveEach, take, takeAmount: sets * takeEach } : null;
}

export function applyExchange(world: World, agent: Agent, deal: Exchange): void {
  agent.inventory[deal.give] -= deal.giveAmount;
  agent.inventory[deal.take] += deal.takeAmount;
  world.market[deal.give] += deal.giveAmount;
  world.market[deal.take] -= deal.takeAmount;
}

/** 村の外との取引で、在庫は少しずつ基準の量へ戻る。食料危機の間、食料は入ってこない */
export function settleMarket(world: World, dayFraction: number): void {
  for (const r of ['food', 'wood'] as const) {
    const gap = MARKET_BASE - world.market[r];
    if (r === 'food' && gap > 0 && world.crisisUntil >= world.day) continue;
    world.market[r] += Math.sign(gap) * Math.min(Math.abs(gap), RETURN_PER_DAY * dayFraction);
  }
}
