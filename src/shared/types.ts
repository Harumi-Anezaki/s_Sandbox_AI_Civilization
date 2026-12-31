/** 画面とサーバーの両方が使う型。 */

export type AgentId = string;
export type ResourceType = 'food' | 'wood' | 'stardust';
export type AreaId = 'forest' | 'farm' | 'plaza' | 'market';
export type Job = 'farmer' | 'woodcutter' | 'merchant' | 'storyteller' | 'helper';

/** その判断や文章を作ったのが LLM か、ルールベースの代役か */
export type Decider = 'llm' | 'rule';

export interface Vec {
  x: number;
  y: number;
}

export interface Area {
  id: AreaId;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type GoalKind = 'gather_food' | 'gather_wood' | 'pick_stardust' | 'trade' | 'socialize' | 'rest';

export interface Goal {
  kind: GoalKind;
  /** socialize の時に会いに行く相手。広場で過ごすだけなら null */
  targetId: AgentId | null;
  reason: string;
  by: Decider;
}

export type Activity =
  | 'idle'
  | 'walking'
  | 'gathering'
  | 'eating'
  | 'trading'
  | 'reading'
  | 'waiting'
  | 'talking'
  | 'meeting'
  | 'sleeping';

export interface Thought {
  day: number;
  minute: number;
  text: string;
  by: Decider;
}

export interface Bubble {
  text: string;
  /** say:せりふ wait:会話の生成待ち yes・no:村の集まりでの賛成・反対 */
  tone: 'say' | 'wait' | 'yes' | 'no';
}

/** 地面に落ちている星のかけらの山 */
export interface Pile {
  id: number;
  x: number;
  y: number;
  amount: number;
}

/** 広場の掲示板の貼り紙 */
export interface Notice {
  id: number;
  day: number;
  text: string;
}

/** 物の交換。give を渡して take を受け取る */
export interface Exchange {
  give: ResourceType;
  giveAmount: number;
  take: ResourceType;
  takeAmount: number;
}

/** 村の掟の種類。画面の「ルール」の印（代役）と紛れないように、村の決まりは「掟」と呼ぶ */
export type LawKind = 'reserve' | 'limit' | 'rate' | 'ration';

/** 掟の提案。level が 0 なら、今の掟をやめる提案 */
export interface Motion {
  kind: LawKind;
  level: number;
}

/** 決まった掟。種類ごとに1つだけ */
export interface Law extends Motion {
  day: number;
  proposerId: AgentId;
}

export type MemoryKind = 'event' | 'talk' | 'trade' | 'rumor' | 'summary';
/** digest:ルールベースの要約 diary:LLM が書いた要約 */
export type MemorySource = 'self' | 'told' | 'board' | 'digest' | 'diary';

export interface Memory {
  id: number;
  agentId: AgentId;
  /** 0:出来事 1:1日の要約 2:これまでの要約 */
  level: 0 | 1 | 2;
  kind: MemoryKind;
  source: MemorySource;
  dayFrom: number;
  dayTo: number;
  minute: number;
  text: string;
  /** 1〜10 */
  importance: number;
  about: AgentId[];
  /** 同じ話題を二度覚えないための印。人に伝えられる話題だけに付く */
  topic: string | null;
  /** まとめ先の要約の id。null なら現役 */
  digestedBy: number | null;
}

export type LogKind = 'talk' | 'trade' | 'god' | 'life' | 'day' | 'law';

export interface LogEntry {
  id: number;
  day: number;
  minute: number;
  kind: LogKind;
  text: string;
  /** 会話と村の集まりの時だけ、せりふの一覧 */
  lines: { speaker: string; text: string }[];
  by: Decider | null;
}
