import { FAINT_HUNGER, PROMPT_MAX_CHARS, WOOD_PER_NIGHT } from '../../shared/balance.ts';
import { formatClock, GOAL_NAME, JOB_NAME, motionText, RESOURCE_NAME } from '../../shared/labels.ts';
import type { GoalKind, Memory } from '../../shared/types.ts';
import type { ChatRequest } from '../llm/client.ts';
import { nearestKnownPile } from '../sim/planner.ts';
import { minuteOfDay, type Agent, type Talk, type World } from '../sim/state.ts';
import type { Recall } from './memory.ts';
import { GOAL_KINDS, goalSchema, talkSchema, type Person } from './replies.ts';

/**
 * プロンプトの組み立て。
 * 全員に共通の説明を先頭に固定して、サーバー側で計算を使い回せるようにする。
 * 記憶は最後に、残りの文字数に入る分だけ足す。
 */

const SYSTEM = `あなたは、小さな村で暮らす人々の心の声とせりふを書く脚本家です。

# 村のしくみ
- 場所は4つ。畑では食料、森では木材がとれる。市場では物を交換できる。広場には掲示板とたき火がある。
- 食料を食べると空腹がおさまる。空腹が${FAINT_HUNGER}をこえると、ふらふらになって動きが鈍る。
- 木材は、夜のたき火に1人${WOOD_PER_NIGHT}つ使う。足りないと寒くてよく眠れない。
- 星のかけらは珍しく、市場で高く交換できる。
- 1日は朝6時から夜8時まで。夜は全員が広場のたき火を囲み、村の掟を1つ話し合ってから眠る。

# 書き方の決まり
- 日本語で書き、指定された形の JSON だけを返す。
- せりふは短い話し言葉にする。それぞれの性格と口調を守る。
- 書いてある事実だけを使う。書いていない出来事や人物を作らない。`;

const GOAL_TOKENS = 200;
const TALK_TOKENS = 600;

export interface GoalPrompt {
  request: ChatRequest;
  kinds: GoalKind[];
  others: Person[];
}

export function goalPrompt(world: World, agent: Agent, recall: Recall): GoalPrompt {
  const others = world.agents.filter((a) => a.id !== agent.id).map(({ id, name }) => ({ id, name }));
  const kinds = GOAL_KINDS.filter((k) => k !== 'pick_stardust' || nearestKnownPile(world, agent));
  const when = world.phase === 'night' ? `もうすぐ${world.day + 1}日目の朝` : `${world.day}日目 ${formatClock(minuteOfDay(world))}`;

  const head = `# あなたが演じる人
${profile(agent)}

# 今（${when}）
${condition(agent)}
${surroundings(world)}

# 仲間への信頼（0〜100）
${world.agents.filter((a) => a.id !== agent.id).map((a) => `${a.name}（${JOB_NAME[a.job]}）${Math.round(agent.trust[a.id] ?? 50)}`).join('、')}
`;
  const ask = `
# 書いてほしいこと
${agent.name}が、これから半日で力を入れることを1つ選ぶ。
- reason：${agent.name}の心の声。なぜそうするのか、今の状態や記憶にふれて50字以内。
- goal：次から1つ。${kinds.map((k) => `${k}（${GOAL_NAME[k]}）`).join('、')}
- target：goal が socialize で、会いたい人がいる時だけ、その人の名前。ほかは空文字。
- say：${agent.name}が思わず口にするひとこと。25字以内。`;

  return {
    request: build(`${head}`, ask, memoryLines(recall), 'goal', goalSchema(kinds, others), GOAL_TOKENS),
    kinds,
    others,
  };
}

export interface TalkSide {
  agent: Agent;
  recall: Recall;
  /** 相手がまだ知らない話題 */
  news: Memory | null;
}

export function talkPrompt(world: World, talk: Talk, a: TalkSide, b: TalkSide): ChatRequest {
  const person = (me: TalkSide, other: TalkSide) => `# ${me.agent.name}
${profile(me.agent)}
${condition(me.agent)}
${other.agent.name}への信頼：${Math.round(me.agent.trust[other.agent.id] ?? 50)}/100
${me.news ? `${other.agent.name}に伝えたいこと：${me.news.text}` : '特に伝えたいことはない。'}
`;
  const head = `# 場面
${world.day}日目 ${formatClock(minuteOfDay(world))}。${talk.place}で、${a.agent.name}と${b.agent.name}が出会った。
${surroundings(world)}

${person(a, b)}
${person(b, a)}`;
  const [nameA, nameB] = [a.agent.name, b.agent.name];
  const ask = `
# 書いてほしいこと
2人の会話を4〜6行で書く。${nameA}から話し始め、交互に話す。1行は40字以内。
- 伝えたいことがある人は、それを話題に出す。
- trustA は${nameA}から${nameB}への、trustB は${nameB}から${nameA}への信頼の変化。-10〜10。ふつうの会話なら1〜3。
- trade は、2人が物の交換に合意した時だけ agreed を true にする。giveItem と giveAmount は${nameA}が渡す物、takeItem と takeAmount は${nameB}が渡す物。持っている数より多くは渡せない。ただで分ける時は、もらわない側の数を0にする。
- memoryA と memoryB は、それぞれがこの会話について覚えておくこと。40字以内。`;

  const lines = interleave(personalMemories(a), personalMemories(b));
  const people: [Person, Person] = [a.agent, b.agent];
  return build(head, ask, lines, 'talk', talkSchema(...people), TALK_TOKENS);
}

/** 決まった部分を除いて、記憶などに使える文字数 */
export function roomFor(...fixed: string[]): number {
  return PROMPT_MAX_CHARS - SYSTEM.length - fixed.reduce((sum, part) => sum + part.length, 0) - 12;
}

export function build(
  head: string, ask: string, memories: string[], schemaName: string, schema: Record<string, unknown>, maxTokens: number,
): ChatRequest {
  let room = roomFor(head, ask);
  const kept: string[] = [];
  for (const line of memories) {
    if (line.length + 1 > room) continue;
    room -= line.length + 1;
    kept.push(line);
  }
  const memory = kept.length ? `\n# 記憶\n${kept.join('\n')}\n` : '';
  return {
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: head + memory + ask }],
    schemaName,
    schema,
    maxTokens,
    temperature: 0.8,
  };
}

export function profile(agent: Agent): string {
  return `${agent.name}（${JOB_NAME[agent.job]}）。${agent.personality}`;
}

export function condition(agent: Agent): string {
  const h = Math.round(agent.hunger);
  const feeling = h >= FAINT_HUNGER ? 'ふらふら' : h >= 55 ? '空いている' : h >= 30 ? '少し空いている' : '満ちている';
  const { food, wood, stardust } = agent.inventory;
  return `空腹${h}/100（${feeling}）。持ち物は${RESOURCE_NAME.food}${food}、${RESOURCE_NAME.wood}${wood}、${RESOURCE_NAME.stardust}${stardust}。`;
}

export function surroundings(world: World): string {
  const amount = (n: number) => (n < 3 ? 'ほとんどない' : n < 14 ? '少ない' : 'たくさんある');
  const crisis = world.crisisUntil >= world.day ? `食料危機の最中で、${world.crisisUntil}日目の夜まで畑はほとんど育たない。` : '';
  const laws = world.laws.length ? `村の掟：${world.laws.map((l) => `${motionText(l)}。`).join('')}` : '';
  return `畑の作物は${amount(world.stocks.food)}。森の木は${amount(world.stocks.wood)}。市場の在庫は食料${Math.floor(world.market.food)}、木材${Math.floor(world.market.wood)}。${crisis}${laws}`;
}

/** 大事な順に並べる。入りきらない時は、後ろから落ちる */
function memoryLines(recall: Recall): string[] {
  return [
    ...(recall.longTerm ? [`- これまで：${recall.longTerm}`] : []),
    ...recall.events.slice(0, 3).map(eventLine),
    ...recall.days.toReversed().map((m) => `- ${m.dayTo}日目のまとめ：${m.text}`),
    ...recall.events.slice(3).map(eventLine),
  ];
}

function personalMemories(side: TalkSide): string[] {
  const lines = [...side.recall.events.slice(0, 5).map(eventLine), ...side.recall.days.slice(-2).map((m) => `- ${m.dayTo}日目のまとめ：${m.text}`)];
  return lines.map((line) => line.replace('- ', `- ${side.agent.name}の記憶、`));
}

export function eventLine(m: Memory): string {
  return `- ${m.dayTo}日目${m.source === 'told' ? '（聞いた話）' : ''}：${m.text}`;
}

/** 1つずつ交互に取り出して並べる */
export function interleave<T>(...lists: T[][]): T[] {
  const mixed: T[] = [];
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i += 1) mixed.push(...lists.flatMap((l) => l.slice(i, i + 1)));
  return mixed;
}
