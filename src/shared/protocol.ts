import type {
  Activity, AgentId, Bubble, Decider, Goal, Job, Law, LogEntry, Motion, Notice, Pile, ResourceType, Thought,
} from './types.ts';

/** サーバーと画面がやり取りするデータの型。 */

export type LlmState = 'off' | 'checking' | 'ready' | 'not_loaded' | 'no_model' | 'offline' | 'tripped';

export interface LlmView {
  state: LlmState;
  provider: 'lmstudio' | 'ollama' | 'claude' | null;
  model: string;
  running: { label: string; seconds: number }[];
  waiting: number;
  callsToday: number;
  dailyLimit: number;
  averageSeconds: number | null;
  /** 形式が壊れていて使えなかった返事の数 */
  badReplies: number;
  /** 直前の返事に、思考モードの出力が混ざっていたか */
  reasoned: boolean;
}

export interface PersonInfo {
  id: AgentId;
  name: string;
  job: Job;
  personality: string;
}

export interface AgentView {
  id: AgentId;
  x: number;
  y: number;
  facing: 1 | -1;
  activity: Activity;
  bubble: Bubble | null;
  hunger: number;
  inventory: Record<ResourceType, number>;
  trust: Record<AgentId, number>;
  goal: Goal;
}

/** 夜の、たき火を囲んだ村の集まり */
export interface CouncilView {
  proposerId: AgentId;
  /** 提案の中身。まだ考えている間は null */
  motion: Motion | null;
  by: Decider | null;
  yes: number;
  no: number;
}

export type PauseReason = 'user' | 'max_days' | 'no_viewer';

/** 毎秒10回届く、世界の今の様子 */
export interface Frame {
  day: number;
  minute: number;
  phase: 'day' | 'night';
  paused: PauseReason | null;
  maxDays: number;
  stocks: { food: number; wood: number };
  market: Record<ResourceType, number>;
  crisis: boolean;
  piles: Pile[];
  notices: Notice[];
  laws: Law[];
  /** 掟で納めた、蔵の食料 */
  granary: number;
  /** 全員が集まってから、結果が決まるまでの間だけ入る */
  council: CouncilView | null;
  agents: AgentView[];
  llm: LlmView;
}

/** 画面を開いた時と、世界を作り直した時に1回届く */
export interface Hello {
  people: PersonInfo[];
  thoughts: Record<AgentId, Thought[]>;
  logs: LogEntry[];
  frame: Frame;
}

export interface ServerEvents {
  hello: Hello;
  frame: Frame;
  thought: { agentId: AgentId; thought: Thought };
  log: LogEntry;
  /** そのキャラの記憶が変わった。中身は /api/memories で取りに行く */
  memory: { agentId: AgentId };
}

export type Command =
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'extend' }
  | { type: 'crisis' }
  | { type: 'stardust' }
  | { type: 'notice'; text: string }
  | { type: 'restart' };
