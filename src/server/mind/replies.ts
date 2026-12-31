import type { AgentId, Exchange, GoalKind, Motion, ResourceType } from '../../shared/types.ts';
import { DAY_DIGEST_CHARS } from '../../shared/balance.ts';
import { hasKana, tidy } from './text.ts';

/**
 * LLM の返事の形（JSON スキーマ）と、その検査。
 * 形が合わない返事や、ゲームのルールに合わない値は、ここで捨てるか、範囲内に直す。
 */

export const GOAL_KINDS: GoalKind[] = ['gather_food', 'gather_wood', 'pick_stardust', 'trade', 'socialize', 'rest'];
const ITEMS: ResourceType[] = ['food', 'wood', 'stardust'];
const MAX_LINES = 6;
/** これより短い日記は、1日の要約の代わりにならない */
const MIN_DIARY = 15;
const MIN_LINES = 2;
const MAX_TRADE = 5;
const MAX_TRUST_CHANGE = 10;

export interface Person {
  id: AgentId;
  name: string;
}

export interface GoalReply {
  kind: GoalKind;
  targetId: AgentId | null;
  reason: string;
  say: string;
}

export interface TalkReply {
  lines: { speaker: AgentId; text: string }[];
  trustA: number;
  trustB: number;
  trade: Exchange | null;
  memoryA: string;
  memoryB: string;
}

const text = { type: 'string' };
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

/** reason を先に書かせる。小さなモデルは、理由を書いてから選ぶ方が筋の通った答えになりやすい */
export function goalSchema(kinds: GoalKind[], others: Person[]): Record<string, unknown> {
  return object({
    reason: text,
    goal: { type: 'string', enum: kinds },
    target: { type: 'string', enum: ['', ...others.map((p) => p.name)] },
    say: text,
  });
}

export function talkSchema(a: Person, b: Person): Record<string, unknown> {
  const item = { type: 'string', enum: ITEMS };
  const integer = { type: 'integer' };
  return object({
    lines: {
      type: 'array',
      minItems: 4,
      maxItems: MAX_LINES,
      items: object({ speaker: { type: 'string', enum: [a.name, b.name] }, text }),
    },
    trustA: integer,
    trustB: integer,
    trade: object({ agreed: { type: 'boolean' }, giveItem: item, giveAmount: integer, takeItem: item, takeAmount: integer }),
    memoryA: text,
    memoryB: text,
  });
}

export function readGoal(raw: string, kinds: GoalKind[], others: Person[]): GoalReply | null {
  const data = parseObject(raw);
  if (!data) return null;
  const kind = kinds.find((k) => k === data.goal);
  const reason = tidy(data.reason, 70);
  if (!kind || !hasKana(reason)) return null;
  const say = tidy(data.say, 30);
  return {
    kind,
    targetId: kind === 'socialize' ? (others.find((p) => p.name === data.target)?.id ?? null) : null,
    reason,
    say: hasKana(say) ? say : '',
  };
}

export function readTalk(raw: string, a: Person, b: Person): TalkReply | null {
  const data = parseObject(raw);
  if (!data || !Array.isArray(data.lines)) return null;
  const lines: TalkReply['lines'] = [];
  for (const item of data.lines.slice(0, MAX_LINES)) {
    if (typeof item !== 'object' || item === null) continue;
    const { speaker, text: raw } = item as Record<string, unknown>;
    const person = [a, b].find((p) => p.name === speaker);
    const line = tidy(raw, 48);
    if (person && hasKana(line)) lines.push({ speaker: person.id, text: line });
  }
  // 片方だけが話し続ける台本は、会話として使わない
  if (lines.length < MIN_LINES || new Set(lines.map((l) => l.speaker)).size < 2) return null;
  const memory = (value: unknown, other: Person) => {
    const m = tidy(value, 60);
    return hasKana(m) ? m : `${other.name}と話した`;
  };
  return {
    lines,
    trustA: toInt(data.trustA, -MAX_TRUST_CHANGE, MAX_TRUST_CHANGE),
    trustB: toInt(data.trustB, -MAX_TRUST_CHANGE, MAX_TRUST_CHANGE),
    trade: readTrade(data.trade),
    memoryA: memory(data.memoryA, b),
    memoryB: memory(data.memoryB, a),
  };
}

/** 選べる提案の印。reserve2 は「備蓄を2つ」、reserve0 は「備蓄の掟をやめる」 */
export const motionKey = (m: Motion): string => `${m.kind}${m.level}`;

export interface CouncilReply {
  motion: Motion;
  speech: string;
  votes: { voter: AgentId; agree: boolean; say: string }[];
}

/** 項目の名前に使えるのは英数字だけの接続先があるので、キャラは名前ではなく id で分ける */
export function councilSchema(motions: Motion[], voters: Person[]): Record<string, unknown> {
  const vote = object({ say: text, agree: { type: 'boolean' } });
  return object({
    motion: { type: 'string', enum: motions.map(motionKey) },
    speech: text,
    votes: object(Object.fromEntries(voters.map((v) => [v.id, vote]))),
  });
}

/** 1人でも票が欠けていたら、多数決にならないので使わない */
export function readCouncil(raw: string, motions: Motion[], voters: Person[]): CouncilReply | null {
  const data = parseObject(raw);
  const motion = motions.find((m) => motionKey(m) === data?.motion);
  const speech = tidy(data?.speech, 64);
  if (!data || !motion || !hasKana(speech) || typeof data.votes !== 'object' || data.votes === null) return null;
  const votes: CouncilReply['votes'] = [];
  for (const { id } of voters) {
    const vote = (data.votes as Record<string, { say?: unknown; agree?: unknown } | undefined>)[id];
    const say = tidy(vote?.say, 44);
    if (typeof vote?.agree !== 'boolean' || !hasKana(say)) return null;
    votes.push({ voter: id, agree: vote.agree, say });
  }
  return { motion, speech, votes };
}

export function diarySchema(people: Person[]): Record<string, unknown> {
  return object(Object.fromEntries(people.map((p) => [p.id, text])));
}

/** 使える日記だけを返す。1人分も使えなければ null */
export function readDiaries(raw: string, people: Person[]): Map<AgentId, string> | null {
  const data = parseObject(raw);
  if (!data) return null;
  const diaries = new Map<AgentId, string>();
  for (const { id } of people) {
    const diary = tidy(data[id], DAY_DIGEST_CHARS);
    if ([...diary].length >= MIN_DIARY && hasKana(diary)) diaries.set(id, diary);
  }
  return diaries.size > 0 ? diaries : null;
}

function readTrade(value: unknown): Exchange | null {
  if (typeof value !== 'object' || value === null) return null;
  const t = value as Record<string, unknown>;
  const give = ITEMS.find((r) => r === t.giveItem);
  const take = ITEMS.find((r) => r === t.takeItem);
  if (t.agreed !== true || !give || !take) return null;
  const giveAmount = toInt(t.giveAmount, 0, MAX_TRADE);
  const takeAmount = toInt(t.takeAmount, 0, MAX_TRADE);
  // 同じ物どうしの交換は、差し引きした「おすそ分け」とみなすより、なかったことにする方が安全
  if ((giveAmount === 0 && takeAmount === 0) || (give === take && giveAmount > 0 && takeAmount > 0)) return null;
  return { give, giveAmount, take, takeAmount };
}

function toInt(value: unknown, min: number, max: number): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
}

function parseObject(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const data: unknown = JSON.parse(raw.slice(start, end + 1));
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
