import type { AgentId, Motion } from '../../shared/types.ts';
import { FAINT_HUNGER } from '../../shared/balance.ts';
import { motionText } from '../../shared/labels.ts';
import { lawLevel, openMotions } from '../sim/laws.ts';
import { findAgent, rand, type Agent, type CouncilScript, type World } from '../sim/state.ts';

/** 村の集まりの代役。それぞれの性格と損得から、提案と票をルールで決める。 */

interface Voice {
  propose(text: string): string;
  yes: string[];
  no: string[];
}

const VOICES: Record<AgentId, Voice> = {
  haru: {
    propose: (t) => `みなさん、提案があります。${t}ことにしませんか？`,
    yes: ['それなら安心ですね。賛成です。', 'いいと思います。賛成しますよ。'],
    no: ['うまく回るか心配です。反対させてください。', '暮らしが苦しくなりそうで…私は反対です。'],
  },
  mina: {
    propose: (t) => `みんな、聞いてくれ。${t}ことにしようぜ！`,
    yes: ['いいじゃないか。乗ったぜ！', 'そうこなくっちゃな。賛成だ！'],
    no: ['うーん、そいつは窮屈だな。反対だ。', '悪いが、私は賛成できないな。'],
  },
  sora: {
    propose: (t) => `損得を考えてみたんだ。${t}ことにするのは、どうかな？`,
    yes: ['うん、悪くない取り決めだね。賛成。', '長い目で見れば得かな。賛成するよ。'],
    no: ['それだと割に合わないね。反対かな。', 'もう少し様子を見たいな。反対だよ。'],
  },
  tsuki: {
    propose: (t) => `ねえ、${t}ことにするのは、どうかしら？`,
    yes: ['みんなに公平だと思うわ。賛成よ。', '村のためになると思うわ。賛成よ。'],
    no: ['それは、公平とは言えないのよ。反対するわ。', '急がなくてもいいんじゃないかしら。反対よ。'],
  },
  riku: {
    propose: (t) => `はいっ、思いついたっす！${t}ことにしないっすか？`,
    yes: ['面白そうっす！賛成っす！', 'それ、助かるっす。賛成！'],
    no: ['えー、めんどくさそうっす。反対っす。', 'オレには、ちょっときついっす…反対！'],
  },
};

/** これより乗り気でなければ、提案しない */
const WORTH_PROPOSING = 0.35;

/** 提案したいことがなければ null */
export function smallCouncil(world: World, proposerId: AgentId): CouncilScript | null {
  const proposer = findAgent(world, proposerId);
  const wishes = openMotions(world)
    .map((motion) => ({ motion, wish: supportOf(world, proposer, motion) + rand(world) * 0.5 }))
    .sort((a, b) => b.wish - a.wish);
  const best = wishes[0];
  if (!best || best.wish < WORTH_PROPOSING) return null;
  const voiceOf = (id: AgentId) => VOICES[id] ?? VOICES.sora!;
  const votes = world.agents
    .filter((a) => a !== proposer)
    .map((voter) => {
      const liking = ((voter.trust[proposerId] ?? 50) - 50) / 60;
      const agree = supportOf(world, voter, best.motion) + liking + (rand(world) - 0.5) * 0.6 > 0;
      const lines = voiceOf(voter.id)[agree ? 'yes' : 'no'];
      return { voter: voter.id, agree, say: lines[Math.floor(rand(world) * lines.length)]! };
    });
  return { motion: best.motion, speech: voiceOf(proposerId).propose(motionText(best.motion)), votes, by: 'rule' };
}

/** その提案をどれだけ望むか。0 より大きければ賛成。今の掟と比べて、良くなる分で測る */
function supportOf(world: World, agent: Agent, { kind, level }: Motion): number {
  return meritOf(world, agent, { kind, level }) - meritOf(world, agent, { kind, level: lawLevel(world, kind) });
}

function meritOf(world: World, agent: Agent, { kind, level }: Motion): number {
  if (level === 0) return 0;
  const { generosity, diligence } = agent.traits;
  const { food, wood } = agent.inventory;
  const crisis = world.crisisUntil >= world.day ? 0.5 : 0;
  switch (kind) {
    case 'reserve':
      return diligence + generosity - 1.1 + crisis - (food > 5 ? 0.3 : 0) - (level - 1) * 0.15;
    case 'ration':
      return generosity * 1.6 - 0.8 + crisis + (food < 1 ? 0.6 : food > 4 ? -0.4 : 0) + (agent.hunger >= FAINT_HUNGER ? 0.4 : 0) - (level - 1) * 0.2;
    case 'limit': {
      const scarce = world.stocks.food < 12 || world.stocks.wood < 12 ? 0.6 : -0.1;
      const living = agent.job === 'farmer' || agent.job === 'woodcutter' ? -0.6 : 0.2;
      return scarce + living - (level < 5 ? 0.35 : 0);
    }
    case 'rate': {
      // 商人は、値動きで得をしている。食料1つに木材を多く付けるほど、食料を多く持つ人が得をする
      const trader = agent.job === 'merchant' ? -0.9 : 0.25;
      return trader + (level > 1 ? Math.max(-0.5, Math.min(0.5, (food - wood) * 0.15)) : 0);
    }
  }
}
