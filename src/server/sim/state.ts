import type {
  Activity, AgentId, Bubble, Decider, Exchange, Goal, Job, Law, LogKind, MemoryKind, MemorySource,
  Motion, Notice, Pile, ResourceType, Thought, Vec,
} from '../../shared/types.ts';
import { DAY_SECONDS, NIGHT_MIN_SECONDS, SLEEP_MINUTE, WAKE_MINUTE } from '../../shared/balance.ts';

/** 世界の状態。すべて JSON にできる値だけで作り、そのままセーブデータになる。 */

export interface Traits {
  /** 0〜1。代役（ルールベースの判断）が使う、性格の数値版 */
  social: number;
  diligence: number;
  generosity: number;
  /** 空腹の進みやすさ。1 が標準 */
  appetite: number;
}

export type Step =
  | { kind: 'walk'; to: Vec; seconds: number }
  | { kind: 'gather'; resource: 'food' | 'wood'; left: number; progress: number }
  | { kind: 'eat'; seconds: number }
  | { kind: 'market'; seconds: number }
  | { kind: 'linger'; seconds: number }
  | { kind: 'read'; seconds: number }
  | { kind: 'pick'; pileId: number; left: number; seconds: number }
  | { kind: 'meet'; targetId: AgentId; seconds: number }
  /** たき火を囲んで、村の集まりに出る */
  | { kind: 'attend' }
  | { kind: 'sleep' };

export interface TimedBubble extends Bubble {
  /** world.clock がこの値になったら消える */
  until: number;
}

export interface Agent {
  id: AgentId;
  name: string;
  job: Job;
  personality: string;
  traits: Traits;
  position: Vec;
  facing: 1 | -1;
  activity: Activity;
  inventory: Record<ResourceType, number>;
  /** 0:満腹 〜 100:空腹 */
  hunger: number;
  /** 相手の id ごとに 0〜100 */
  trust: Record<AgentId, number>;
  goal: Goal;
  steps: Step[];
  /** LLM が選んだ方針。代役は、次の目標を決める時にこれを優先する */
  intent: Goal | null;
  /** LLM から届き、今の作業が終わるのを待っている目標 */
  offered: { goal: Goal; say: string } | null;
  /** 状況が大きく変わるたびに増える。古くなった返事を捨てるために使う */
  epoch: number;
  thoughts: Thought[];
  bubble: TimedBubble | null;
  talkId: number | null;
  /** world.clock がこの値になるまで、新しい会話をしない */
  talkAfter: number;
  lastTalkAt: number;
  /** world.clock がこの値になるまで、代役は市場を選ばない */
  marketAfter: number;
  /** 採りに行って空だった場所。world.clock がこの値になるまで、代役は選ばない */
  emptyUntil: { food: number; wood: number };
  /** 今日、畑と森で採った数。採取の上限の掟で使う */
  gathered: { food: number; wood: number };
  knownPiles: number[];
  readNotices: number[];
}

/** キャラが体験したこと。mind 側が受け取って記憶にする */
export interface Experience {
  agentId: AgentId;
  kind: MemoryKind;
  source: MemorySource;
  text: string;
  importance: number;
  about: AgentId[];
  topic: string | null;
}

export interface TalkScript {
  lines: { speaker: AgentId; text: string }[];
  /** 会話の後で、a から b への信頼がどう変わるか */
  trustA: number;
  trustB: number;
  /** a から見た交換。a が give を渡し、b が take を渡す */
  trade: Exchange | null;
  experiences: Experience[];
  by: Decider;
}

export interface Talk {
  id: number;
  a: AgentId;
  b: AgentId;
  place: string;
  /** 話す間に立つ位置。2人が横に並ぶ */
  spots: { a: Vec; b: Vec };
  /** 台本がまだなければ null（2人は「…」を出して待つ） */
  script: TalkScript | null;
  /** 待ち時間の限界。world.clock の値 */
  deadline: number;
  timeoutSent: boolean;
  line: number;
  lineUntil: number;
}

/** 村の集まりの台本。提案する人の話、ほかの全員の票とひとこと */
export interface CouncilScript {
  motion: Motion;
  speech: string;
  votes: { voter: AgentId; agree: boolean; say: string }[];
  by: Decider;
}

export interface Council {
  proposerId: AgentId;
  /** 台本がまだなければ null */
  script: CouncilScript | null;
  /** 全員がたき火に集まったか */
  opened: boolean;
  /** 台本を待つ限界。world.clock の値 */
  deadline: number;
  timeoutSent: boolean;
  /** 話し終えた、または話している所。0 が提案、1 からが票。始まる前は -1 */
  line: number;
  lineUntil: number;
}

export interface World {
  /** 2 で、掟と村の集まりが加わった */
  version: 2;
  rng: number;
  /** 始まってからの秒。一時停止中は進まない */
  clock: number;
  day: number;
  phase: 'day' | 'night';
  /** 今の昼・夜に入ってからの秒 */
  elapsed: number;
  stocks: { food: number; wood: number };
  market: Record<ResourceType, number>;
  /** この日の夜まで不作が続く。0 なら平常 */
  crisisUntil: number;
  piles: Pile[];
  notices: Notice[];
  laws: Law[];
  /** 掟の種類ごとに、最後に票を取った日 */
  votedOn: Partial<Record<Motion['kind'], number>>;
  granary: number;
  council: Council | null;
  /** 今の夜に、みんなが眠った時の elapsed。まだ起きていれば null */
  asleepAt: number | null;
  agents: Agent[];
  talks: Talk[];
  /** 今近くにいる組。近づいた瞬間に1回だけ会話の判定をするために使う */
  nearPairs: string[];
  pairTalkAfter: Record<string, number>;
  nextId: number;
}

/** sim から外へ知らせる出来事。sim は、誰がどう使うかを知らない */
export type Signal =
  | { type: 'experience'; experience: Experience }
  | { type: 'thought'; agentId: AgentId; thought: Thought }
  | { type: 'log'; kind: LogKind; text: string; lines?: { speaker: string; text: string }[]; by?: Decider }
  | { type: 'goal_wanted'; agentId: AgentId; why: 'morning' | 'midday' | 'event' }
  | { type: 'talk_started'; talkId: number }
  | { type: 'talk_timeout'; talkId: number }
  | { type: 'talk_dropped'; talkId: number }
  | { type: 'council_wanted' }
  | { type: 'council_timeout' }
  | { type: 'night_started'; day: number }
  /** 集まりが終わり、みんなが眠った。1日の出来事は、ここで出そろう */
  | { type: 'bedtime'; day: number }
  | { type: 'day_started'; day: number };

export function rand(world: World): number {
  world.rng = (world.rng + 0x6d2b79f5) | 0;
  let t = world.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 0〜1439。夜は日付が変わっても、朝までは同じ「○日目」のまま */
export function minuteOfDay(world: World): number {
  if (world.phase === 'day') {
    return WAKE_MINUTE + Math.min(world.elapsed / DAY_SECONDS, 1) * (SLEEP_MINUTE - WAKE_MINUTE);
  }
  // 集まりの間はゆっくり進め、眠ったら朝まで早回しにする
  const talked = Math.min((world.asleepAt ?? world.elapsed) * 2, 120);
  if (world.asleepAt === null) return SLEEP_MINUTE + talked;
  const rest = 1440 - SLEEP_MINUTE + WAKE_MINUTE - 1 - talked;
  return (SLEEP_MINUTE + talked + Math.min((world.elapsed - world.asleepAt) / NIGHT_MIN_SECONDS, 1) * rest) % 1440;
}

export function findAgent(world: World, id: AgentId): Agent {
  const agent = world.agents.find((a) => a.id === id);
  if (!agent) throw new Error(`キャラが見つかりません: ${id}`);
  return agent;
}

/** 2人組の印。順番によらず同じになる */
export function pairKey(a: AgentId, b: AgentId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function nextId(world: World): number {
  world.nextId += 1;
  return world.nextId;
}

export function speak(world: World, agent: Agent, text: string, seconds: number, tone: Bubble['tone'] = 'say'): void {
  agent.bubble = { text, tone, until: world.clock + seconds };
}
