import { DAY_DIGEST_CHARS } from '../../shared/balance.ts';
import { JOB_NAME, motionText } from '../../shared/labels.ts';
import type { AgentId, Memory, Motion } from '../../shared/types.ts';
import type { ChatRequest } from '../llm/client.ts';
import { findAgent, type Agent, type World } from '../sim/state.ts';
import type { Recall } from './memory.ts';
import { build, condition, eventLine, interleave, profile, roomFor, surroundings } from './prompts.ts';
import { councilSchema, diarySchema, motionKey } from './replies.ts';

/** 1日の終わりのプロンプト。5人分をまとめて1回で書かせ、呼び出しの回数と、Claude の利用枠を抑える。 */

const COUNCIL_TOKENS = 600;
const DIARY_TOKENS = 900;

export function councilPrompt(world: World, proposerId: AgentId, motions: Motion[], recallOf: (id: AgentId) => Recall): ChatRequest {
  const proposer = findAgent(world, proposerId);
  const voters = world.agents.filter((a) => a !== proposer);
  const trust = (a: Agent) => (a === proposer ? '' : `${proposer.name}への信頼${Math.round(a.trust[proposerId] ?? 50)}/100。`);
  const head = `# 場面
${world.day}日目の夜。5人がたき火を囲み、${proposer.name}が村の掟を1つ提案する。ほかの4人が、順に賛成か反対かを言う。
${surroundings(world)}

# 集まった人
${world.agents.map((a) => `- ${profile(a)}${condition(a)}${trust(a)}`).join('\n')}
`;
  // 先に書いてあるものほど選ばれやすいので、並べる順を日ごとにずらす
  const start = (world.day * 3) % Math.max(1, motions.length);
  const listed = [...motions.slice(start), ...motions.slice(0, start)];
  const ask = `
# 提案できること
${listed.map((m) => `- ${motionKey(m)}：${motionText(m)}`).join('\n')}

# 書いてほしいこと
- motion：${proposer.name}が、自分の暮らしや今日の出来事から、いちばん必要だと思う提案を1つ選ぶ。順番に意味はない。
- speech：${proposer.name}のせりふ。何をなぜ提案するのかが、聞いただけで伝わるように。60字以内。
- votes：${voters.map((v) => `${v.id} は${v.name}`).join('、')}。say は、その人のせりふで40字以内。agree は、賛成なら true、反対なら false。
- 票は、それぞれの性格・仕事・持ち物から見た損得で決める。損をする人や、必要を感じない人は、遠慮なく反対する。`;

  const memories = [proposer, ...voters].map((a) => recallOf(a.id).events.slice(0, a === proposer ? 5 : 2).map((m) => eventLine(m).replace('- ', `- ${a.name}の記憶、`)));
  return build(head, ask, interleave(...memories), 'council', councilSchema(motions, voters), COUNCIL_TOKENS);
}

export interface DiaryWriter {
  agent: Agent;
  /** その日の出来事。古い順 */
  events: Memory[];
}

export function diaryPrompt(day: number, people: DiaryWriter[]): ChatRequest {
  const title = (a: Agent) => `# ${a.name}（${a.id}）\n${JOB_NAME[a.job]}。${a.personality}\n${day}日目の出来事：\n`;
  const ask = `
# 書いてほしいこと
${people.length}人が眠る前に${day}日目をふり返って書く、短い日記。上の印（${people.map((p) => p.agent.id).join('・')}）ごとに1つずつ書く。
- 1人60〜${DAY_DIGEST_CHARS - 20}字。それぞれの口調で書く。
- 後で読み返して役に立つように、大事な出来事と、関わった人の名前を残す。どう感じたかも、ひとこと添える。
- その人の出来事にないことは書かない。`;

  // 大事な出来事から、5人に1つずつ順に割り当てる。出来事の多い人だけが場所を取らないようにするため
  let room = roomFor(ask, ...people.map((p) => title(p.agent)));
  const chosen = new Set<Memory>();
  for (const m of interleave(...people.map((p) => [...p.events].sort((a, b) => b.importance - a.importance || b.id - a.id)))) {
    const cost = eventText(m).length + 1;
    if (cost > room) continue;
    room -= cost;
    chosen.add(m);
  }
  const head = people
    .map(({ agent, events }) => `${title(agent)}${events.filter((m) => chosen.has(m)).map(eventText).join('\n') || '- 特に変わったことはなかった'}\n`)
    .join('');
  return build(head, ask, [], 'diary', diarySchema(people.map((p) => p.agent)), DIARY_TOKENS);
}

const eventText = (m: Memory): string => `- ${m.text}`;
