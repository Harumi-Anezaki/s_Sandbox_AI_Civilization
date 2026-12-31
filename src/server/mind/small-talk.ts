import type { AgentId, Exchange, Memory, ResourceType } from '../../shared/types.ts';
import { RESOURCE_NAME } from '../../shared/labels.ts';
import { keepAmount } from '../sim/market.ts';
import { findAgent, rand, type Agent, type Talk, type TalkScript, type World } from '../sim/state.ts';

/** 定型の会話。LLM を使わない時や、返事が間に合わない時に使う。 */

interface Voice {
  hello(name: string): string;
  ask: string[];
  hungry: string;
  fine: string[];
  /** 「〜た」で終わる話題の文に続ける語尾 */
  tell: string;
  hear: string;
  offer(give: string, take: string): string;
  share(item: string): string;
  thanks: string;
  bye: string;
}

const VOICES: Record<AgentId, Voice> = {
  haru: {
    hello: (n) => `こんにちは、${n}さん。`,
    ask: ['食べる物は足りていますか？', '夜の備えは大丈夫ですか？'],
    hungry: 'おなかが空いて、少しつらいです。',
    fine: ['おかげさまで、なんとかやれています。', '備えは、もう少しほしいですね。'],
    tell: 'んです。', hear: 'それは知りませんでした。覚えておきます。',
    offer: (g, t) => `${g}と、そちらの${t}を交換しませんか？`,
    share: (i) => `よければ、${i}を持っていってください。`,
    thanks: 'ありがとうございます。助かります。', bye: 'では、また。',
  },
  mina: {
    hello: (n) => `よう、${n}！`,
    ask: ['ちゃんと食べてるか？', '何か困ってることはないか？'],
    hungry: '腹が減って、力が出ないんだ。',
    fine: ['ああ、元気だぜ。', 'まあ、ぼちぼちだな。'],
    tell: 'んだ。', hear: 'へえ、そいつは知らなかったな。',
    offer: (g, t) => `${g}をやるから、${t}と換えてくれないか？`,
    share: (i) => `ほら、${i}やるよ。遠慮すんな。`,
    thanks: '助かるぜ！', bye: 'じゃあな！',
  },
  sora: {
    hello: (n) => `やあ、${n}。`,
    ask: ['調子はどうだい？', '何か余っている物はないかな？'],
    hungry: '正直、食べ物が足りなくてね。',
    fine: ['まあまあ、というところかな。', '悪くはないよ。'],
    tell: 'んだよ。', hear: 'それはいい情報だね。',
    offer: (g, t) => `${g}と${t}なら、お互い損はないと思うけど、どうかな？`,
    share: (i) => `${i}、貸しにしておくよ。`,
    thanks: 'ありがとう。覚えておくよ。', bye: 'じゃあ、またね。',
  },
  tsuki: {
    hello: (n) => `あら、${n}。`,
    ask: ['変わりはないかしら？', '今日はどこへ行くのかしら？'],
    hungry: '少し、おなかが空いているの。',
    fine: ['ええ、静かに過ごしているわ。', '風の音を聞いていたの。'],
    tell: 'のよ。', hear: 'まあ…覚えておくわね。',
    offer: (g, t) => `${g}と${t}を取りかえるのは、どうかしら？`,
    share: (i) => `${i}、よかったら使ってちょうだい。`,
    thanks: '優しいのね。ありがとう。', bye: 'また話しましょう。',
  },
  riku: {
    hello: (n) => `${n}さん、ちわっす！`,
    ask: ['何か面白いこと、ないっすか？', '一緒にどっか行きません？'],
    hungry: '腹ぺこで、もう限界っす…。',
    fine: ['ばっちり元気っす！', 'ちょっとヒマしてたとこっす。'],
    tell: 'んすよ！', hear: 'マジっすか！知らなかったっす！',
    offer: (g, t) => `${g}と${t}、交換しないっすか？`,
    share: (i) => `${i}、どうぞっす！`,
    thanks: 'うわ、助かるっす！', bye: 'じゃ、また！',
  },
};

export function smallTalk(world: World, talk: Talk, newsA: Memory | null, newsB: Memory | null): TalkScript {
  const a = findAgent(world, talk.a);
  const b = findAgent(world, talk.b);
  const va = VOICES[a.id] ?? VOICES.sora!;
  const vb = VOICES[b.id] ?? VOICES.sora!;
  const choose = (options: string[]) => options[Math.floor(rand(world) * options.length)]!;
  const mood = (agent: Agent, voice: Voice) => (agent.hunger >= 65 && agent.inventory.food < 1 ? voice.hungry : choose(voice.fine));

  const lines: TalkScript['lines'] = [
    { speaker: a.id, text: `${va.hello(b.name)}${choose(va.ask)}` },
    { speaker: b.id, text: mood(b, vb) },
  ];
  const tell = (teller: Agent, listener: Agent, news: Memory) => {
    const [from, to] = teller === a ? [va, vb] : [vb, va];
    // 人から聞いた話は「○○の話だと、」と前置きして伝える
    const body = news.text.replace(/^(.+?)から聞いた：/, '$1の話だと、').replace(/。$/, '');
    lines.push({ speaker: teller.id, text: `${body}${from.tell}` }, { speaker: listener.id, text: to.hear });
  };
  if (newsA) tell(a, b, newsA);
  else if (newsB) tell(b, a, newsB);

  const trade = findDeal(a, b);
  if (trade) {
    const item = (r: ResourceType, n: number) => `${RESOURCE_NAME[r]}${n}つ`;
    if (trade.takeAmount === 0) {
      lines.push({ speaker: a.id, text: va.share(item(trade.give, trade.giveAmount)) }, { speaker: b.id, text: vb.thanks });
    } else if (trade.giveAmount === 0) {
      lines.push({ speaker: b.id, text: vb.share(item(trade.take, trade.takeAmount)) }, { speaker: a.id, text: va.thanks });
    } else {
      const text = va.offer(item(trade.give, trade.giveAmount), item(trade.take, trade.takeAmount));
      lines.push({ speaker: a.id, text }, { speaker: b.id, text: vb.thanks });
    }
  }
  lines.push({ speaker: a.id, text: va.bye });

  return { lines, trustA: trade ? 3 : 1, trustB: trade ? 3 : 1, trade, experiences: [], by: 'rule' };
}

/** 飢えている相手には分ける。そうでなければ、2人とも得をする交換だけを持ちかける */
function findDeal(a: Agent, b: Agent): Exchange | null {
  if (wouldShare(a, b)) return { give: 'food', giveAmount: 1, take: 'food', takeAmount: 0 };
  if (wouldShare(b, a)) return { give: 'food', giveAmount: 0, take: 'food', takeAmount: 1 };
  const spare = (agent: Agent, r: ResourceType) => agent.inventory[r] - keepAmount(agent, r);
  for (const [give, take] of [['food', 'wood'], ['wood', 'food']] as const) {
    const amount = Math.min(2, spare(a, give), spare(b, take));
    if (amount >= 1 && spare(a, take) < 0 && spare(b, give) < 0) return { give, giveAmount: amount, take, takeAmount: amount };
  }
  return null;
}

function wouldShare(giver: Agent, receiver: Agent): boolean {
  const starving = receiver.hunger >= 70 && receiver.inventory.food < 1;
  return starving && giver.inventory.food >= 2 && giver.traits.generosity * 100 + (giver.trust[receiver.id] ?? 50) >= 100;
}
