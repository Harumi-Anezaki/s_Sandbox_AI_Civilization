import type { Activity, GoalKind, Job, ResourceType } from './types.ts';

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

export const ACTIVITY_NAME: Record<Activity, string> = {
  idle: '考え中',
  walking: '移動中',
  gathering: '採取中',
  eating: '食事中',
  trading: '交換中',
  reading: '掲示板を読んでいる',
  waiting: '話し始めるところ',
  talking: '会話中',
  sleeping: '睡眠中',
};

export function formatClock(minute: number): string {
  const m = Math.floor(minute) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
