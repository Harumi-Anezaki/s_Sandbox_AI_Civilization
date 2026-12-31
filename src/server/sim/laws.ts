import type { LawKind, Motion } from '../../shared/types.ts';
import { FAINT_HUNGER, GRANARY_MAX, LAW_LEVELS, RESERVE_KEEP } from '../../shared/balance.ts';
import { remember } from './activities.ts';
import { clamp, type Agent, type Signal, type World } from './state.ts';

/** 村の掟の効き目。決め方は council、値段の決まりは market が受け持つ。 */

/** 今の掟の数。その種類の掟がなければ 0 */
export function lawLevel(world: World, kind: LawKind): number {
  return world.laws.find((l) => l.kind === kind)?.level ?? 0;
}

/** 今夜、提案できるもの。前の夜に票を取った種類は、続けて蒸し返さない */
export function openMotions(world: World): Motion[] {
  const kinds = Object.keys(LAW_LEVELS) as LawKind[];
  return kinds
    .filter((kind) => (world.votedOn[kind] ?? -1) < world.day - 1)
    .flatMap((kind) => {
      const now = lawLevel(world, kind);
      const levels = LAW_LEVELS[kind].filter((level) => level !== now).map((level) => ({ kind, level }));
      return now > 0 ? [...levels, { kind, level: 0 }] : levels;
    });
}

/** 今日、あといくつ採れるか */
export function gatherLeft(world: World, agent: Agent, resource: 'food' | 'wood'): number {
  const limit = lawLevel(world, 'limit');
  return limit > 0 ? limit - agent.gathered[resource] : Infinity;
}

/** 備蓄の掟：眠る前に、余裕のある人が蔵へ納める */
export function payTithe(world: World, out: Signal[]): void {
  const level = lawLevel(world, 'reserve');
  let total = 0;
  for (const agent of world.agents) {
    const amount = Math.min(level, agent.inventory.food - RESERVE_KEEP, GRANARY_MAX - world.granary);
    if (amount < 1) continue;
    agent.inventory.food -= amount;
    world.granary += amount;
    total += amount;
    remember(out, agent, { text: `掟に従って、蔵に食料を${amount}つ納めた`, importance: 3 });
  }
  if (total > 0) out.push({ type: 'log', kind: 'law', text: `掟により、蔵に食料が${total}つ納められた` });
}

/**
 * 朝に、食料を持たない人へ配る。
 * 蔵の食料は、掟がなくても、ふらふらの人には出す。配給の掟があれば全員が対象になり、蔵が空の時は多く持つ人が出す。
 */
export function handOut(world: World, out: Signal[]): void {
  const portion = lawLevel(world, 'ration');
  const needy = world.agents
    .filter((a) => a.inventory.food < 1 && (portion > 0 || a.hunger >= FAINT_HUNGER))
    .sort((a, b) => b.hunger - a.hunger);
  const got = new Map<Agent, number>();
  for (let round = 0; round < Math.max(1, portion); round += 1) {
    for (const agent of needy) {
      if (world.granary >= 1) world.granary -= 1;
      else if (portion === 0 || !takeFromRich(world, agent, needy, out)) continue;
      agent.inventory.food += 1;
      got.set(agent, (got.get(agent) ?? 0) + 1);
    }
  }
  if (got.size === 0) return;
  for (const [agent, amount] of got) remember(out, agent, { text: `食べ物がない朝に、村から食料を${amount}つもらった`, importance: 6 });
  const list = [...got].map(([agent, amount]) => `${agent.name}に${amount}つ`).join('、');
  out.push({ type: 'log', kind: 'law', text: `${portion > 0 ? '掟により、' : '蔵から、'}食料が配られた（${list}）` });
}

function takeFromRich(world: World, receiver: Agent, needy: Agent[], out: Signal[]): boolean {
  const giver = world.agents
    .filter((a) => !needy.includes(a) && a.inventory.food > RESERVE_KEEP)
    .sort((a, b) => b.inventory.food - a.inventory.food)[0];
  if (!giver) return false;
  giver.inventory.food -= 1;
  receiver.trust[giver.id] = clamp((receiver.trust[giver.id] ?? 50) + 2, 0, 100);
  remember(out, giver, { kind: 'trade', about: [receiver.id], text: `掟に従って、${receiver.name}に食料を1つ渡した`, importance: 4 });
  return true;
}
