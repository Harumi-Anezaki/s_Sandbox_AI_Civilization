import type { AgentId, Job, Vec } from '../../shared/types.ts';
import { MARKET_START, STOCK_START } from '../../shared/balance.ts';
import { campfireSeat } from '../../shared/map.ts';
import type { Agent, Traits, World } from './state.ts';

/** 新しい世界と、初期キャラ5人。 */

interface Profile {
  id: AgentId;
  name: string;
  job: Job;
  personality: string;
  traits: Traits;
  food: number;
  wood: number;
  hunger: number;
}

const PROFILES: Profile[] = [
  {
    id: 'haru', name: 'ハル', job: 'farmer', food: 4, wood: 2,
    personality: '几帳面で心配性。備えがないと落ち着かない。「〜ですね」「〜ましょう」と、ていねいに話す。',
    traits: { social: 0.4, diligence: 0.9, generosity: 0.5, appetite: 0.95 }, hunger: 18,
  },
  {
    id: 'mina', name: 'ミナ', job: 'woodcutter', food: 1, wood: 4,
    personality: '豪快で正直。困っている人を放っておけない。「〜だな」「〜しようぜ」と、ざっくばらんに話す。',
    traits: { social: 0.6, diligence: 0.7, generosity: 0.9, appetite: 1.2 }, hunger: 32,
  },
  {
    id: 'sora', name: 'ソラ', job: 'merchant', food: 2, wood: 2,
    personality: '計算高いが、約束は必ず守る。損得をよく考える。「〜だね」「〜かな」と、落ち着いて話す。',
    traits: { social: 0.6, diligence: 0.6, generosity: 0.2, appetite: 0.9 }, hunger: 12,
  },
  {
    id: 'tsuki', name: 'ツキ', job: 'storyteller', food: 2, wood: 2,
    personality: '物静かで、公平さを重んじる。うわさ話や昔話をよく覚えている。「〜かしら」「〜のよ」と、ゆっくり話す。',
    traits: { social: 0.8, diligence: 0.4, generosity: 0.6, appetite: 0.8 }, hunger: 24,
  },
  {
    id: 'riku', name: 'リク', job: 'helper', food: 1, wood: 1,
    personality: '好奇心が強く、思いついたらすぐ動く。飽きっぽい。「〜っす」「〜じゃないっすか」と、元気に話す。',
    traits: { social: 0.9, diligence: 0.5, generosity: 0.6, appetite: 1.1 }, hunger: 40,
  },
];

function createAgent(profile: Profile, position: Vec): Agent {
  const { food, wood, ...rest } = profile;
  return {
    ...rest,
    position,
    facing: 1,
    activity: 'idle',
    inventory: { food, wood, stardust: 0 },
    trust: Object.fromEntries(PROFILES.filter((p) => p.id !== profile.id).map((p) => [p.id, 50])),
    goal: { kind: 'rest', targetId: null, reason: '目が覚めたところ。', by: 'rule' },
    steps: [],
    intent: null,
    offered: null,
    epoch: 0,
    thoughts: [],
    bubble: null,
    talkId: null,
    talkAfter: 0,
    lastTalkAt: 0,
    marketAfter: 0,
    emptyUntil: { food: 0, wood: 0 },
    gathered: { food: 0, wood: 0 },
    knownPiles: [],
    readNotices: [],
  };
}

export function createWorld(seed: number): World {
  return {
    version: 2,
    rng: seed | 0,
    clock: 0,
    day: 1,
    phase: 'day',
    elapsed: 0,
    stocks: { ...STOCK_START },
    market: { ...MARKET_START },
    crisisUntil: 0,
    piles: [],
    notices: [],
    laws: [],
    votedOn: {},
    granary: 0,
    council: null,
    asleepAt: 0,
    agents: PROFILES.map((p, i) => createAgent(p, campfireSeat(i, PROFILES.length))),
    talks: [],
    nearPairs: [],
    pairTalkAfter: {},
    nextId: 0,
  };
}

/** 保存した世界を開く。掟のなかった頃（version 1）のデータには、足りない分を補う */
export function restoreWorld(state: string): World {
  const saved = JSON.parse(state) as Omit<World, 'version'> & { version: number };
  if (saved.version !== 1 && saved.version !== 2) throw new Error('セーブデータの形式が違うため読めません');
  const agents = saved.agents.map((a) => ({ ...a, gathered: a.gathered ?? { food: 0, wood: 0 } }));
  return { ...createWorld(0), ...saved, version: 2, agents };
}
