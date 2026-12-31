import { RESERVE_KEEP } from './balance.ts';
import type { GoalKind, Job, LawKind, Motion, ResourceType } from './types.ts';

/** 画面とプロンプトの両方で使う日本語の呼び名。 */

export const RESOURCE_NAME: Record<ResourceType, string> = {
  food: '食料',
  wood: '木材',
  stardust: '星のかけら',
};

export const JOB_NAME: Record<Job, string> = {
  farmer: '農夫',
  woodcutter: '木こり',
  merchant: '商人',
  storyteller: '語り部',
  helper: '見習い',
};

export const GOAL_NAME: Record<GoalKind, string> = {
  gather_food: '畑で食料を集める',
  gather_wood: '森で木材を集める',
  pick_stardust: '星のかけらを拾う',
  trade: '市場で交換する',
  socialize: '人と話す',
  rest: '休む',
};

export const LAW_NAME: Record<LawKind, string> = {
  reserve: '備蓄',
  limit: '採取の上限',
  rate: '交換レート',
  ration: '配給',
};

/** 掟の中身。「〜ことにする」と続けられる形にそろえる（提案のせりふにも使うため） */
export function motionText({ kind, level }: Motion): string {
  if (level === 0) return `「${LAW_NAME[kind]}」の掟をやめる`;
  switch (kind) {
    case 'reserve': return `夜に、食料を${RESERVE_KEEP + 1}つ以上持つ人は、${level}つを蔵に納める`;
    case 'limit': return `畑と森では、それぞれ1人1日${level}つまでしか採らない`;
    case 'rate': return `市場では、食料1つを木材${level}つと換える`;
    case 'ration': return `毎朝、食料のない人に${level}つずつ配る`;
  }
}

export function formatClock(minute: number): string {
  const m = Math.floor(minute) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
