import type { Exchange, ResourceType } from '../../shared/types.ts';
import { PAIR_COOLDOWN_SECONDS, TALK_COOLDOWN_SECONDS, TALK_WAIT_SECONDS } from '../../shared/balance.ts';
import { RESOURCE_NAME } from '../../shared/labels.ts';
import { describePlace, MAP } from '../../shared/map.ts';
import { canAfford, remember } from './activities.ts';
import { walkTowards } from './movement.ts';
import {
  clamp, findAgent, nextId, pairKey, speak, type Agent, type Signal, type Talk, type TalkScript, type World,
} from './state.ts';

/** 会話の進行。せりふの中身（台本）は外から受け取り、ここでは作らない。 */

/** 話す2人の間隔 */
const SIDE_BY_SIDE = 54;

export function startTalk(world: World, a: Agent, b: Agent, out: Signal[]): void {
  const talk: Talk = {
    id: nextId(world),
    a: a.id,
    b: b.id,
    place: describePlace(a.position),
    spots: sideBySide(a, b),
    script: null,
    deadline: world.clock + TALK_WAIT_SECONDS,
    timeoutSent: false,
    line: -1,
    lineUntil: 0,
  };
  world.talks.push(talk);
  for (const [me, other] of [[a, b], [b, a]] as const) {
    me.talkId = talk.id;
    me.activity = 'waiting';
    me.facing = other.position.x >= me.position.x ? 1 : -1;
    if (me.steps[0]?.kind === 'meet') me.steps.shift();
    speak(world, me, '…', TALK_WAIT_SECONDS + 5, 'wait');
  }
  out.push({ type: 'talk_started', talkId: talk.id });
}

/** 前後に並ぶと、吹き出しが相手を隠してしまうので、横に並ぶ位置を決める */
function sideBySide(a: Agent, b: Agent): Talk['spots'] {
  const half = SIDE_BY_SIDE / 2;
  const x = clamp((a.position.x + b.position.x) / 2, half + 20, MAP.width - half - 20);
  const y = (a.position.y + b.position.y) / 2;
  const left = { x: x - half, y };
  const right = { x: x + half, y };
  return a.position.x <= b.position.x ? { a: left, b: right } : { a: right, b: left };
}

/** 話している2人を、横に並ぶ位置まで歩かせて、向かい合わせる */
export function gatherTalkers(world: World, dt: number): void {
  for (const { a, b, spots } of world.talks) {
    for (const [id, spot, other] of [[a, spots.a, spots.b], [b, spots.b, spots.a]] as const) {
      const agent = findAgent(world, id);
      if (walkTowards(agent, spot, dt)) agent.facing = other.x > spot.x ? 1 : -1;
    }
  }
}

/** 台本を渡す。もう終わった会話や、台本がすでにある会話なら false */
export function provideScript(world: World, talkId: number, script: TalkScript): boolean {
  const talk = world.talks.find((t) => t.id === talkId);
  if (!talk || talk.script) return false;
  talk.script = script;
  talk.lineUntil = world.clock;
  return true;
}

export function updateTalks(world: World, out: Signal[]): void {
  for (const talk of [...world.talks]) {
    if (!talk.script) {
      if (world.clock >= talk.deadline && !talk.timeoutSent) {
        talk.timeoutSent = true;
        out.push({ type: 'talk_timeout', talkId: talk.id });
      }
      // 台本が最後まで届かなくても、2人を立たせたままにしない
      if (world.clock >= talk.deadline + 2) provideScript(world, talk.id, bareGreeting(talk));
      continue;
    }
    if (world.clock < talk.lineUntil) continue;
    talk.line += 1;
    const line = talk.script.lines[talk.line];
    if (!line) {
      finishTalk(world, talk, talk.script, out);
      continue;
    }
    const speaker = findAgent(world, line.speaker);
    const listener = findAgent(world, line.speaker === talk.a ? talk.b : talk.a);
    const seconds = clamp(1.4 + line.text.length * 0.07, 2.2, 4.6);
    speaker.activity = 'talking';
    listener.activity = 'talking';
    listener.bubble = null;
    speak(world, speaker, line.text, seconds);
    talk.lineUntil = world.clock + seconds;
  }
}

function bareGreeting(talk: Talk): TalkScript {
  return {
    lines: [{ speaker: talk.a, text: 'やあ。' }, { speaker: talk.b, text: 'またね。' }],
    trustA: 0, trustB: 0, trade: null, experiences: [], by: 'rule',
  };
}

function finishTalk(world: World, talk: Talk, script: TalkScript, out: Signal[]): void {
  const a = findAgent(world, talk.a);
  const b = findAgent(world, talk.b);
  a.trust[b.id] = clamp((a.trust[b.id] ?? 50) + script.trustA, 0, 100);
  b.trust[a.id] = clamp((b.trust[a.id] ?? 50) + script.trustB, 0, 100);

  out.push({
    type: 'log',
    kind: 'talk',
    text: `${a.name}と${b.name}が${talk.place}で話した`,
    lines: script.lines.map((l) => ({ speaker: findAgent(world, l.speaker).name, text: l.text })),
    by: script.by,
  });
  if (script.trade) exchange(a, b, script.trade, out);
  for (const experience of script.experiences) {
    out.push({ type: 'experience', experience });
    // 星のかけらの場所を聞いたら、自分でも拾いに行けるようになる
    const pileId = Number(experience.topic?.match(/^pile:(\d+)$/)?.[1]);
    const hearer = findAgent(world, experience.agentId);
    if (world.piles.some((p) => p.id === pileId) && !hearer.knownPiles.includes(pileId)) hearer.knownPiles.push(pileId);
  }

  world.pairTalkAfter[pairKey(a.id, b.id)] = world.clock + PAIR_COOLDOWN_SECONDS;
  release(world, talk);
  for (const me of [a, b]) me.lastTalkAt = world.clock;
}

/** 2人とも本当に持っている時だけ交換する。LLM が無理な約束をしても、物は増えない */
function exchange(a: Agent, b: Agent, deal: Exchange, out: Signal[]): void {
  const give = `${RESOURCE_NAME[deal.give]}${deal.giveAmount}つ`;
  const take = `${RESOURCE_NAME[deal.take]}${deal.takeAmount}つ`;
  if (deal.takeAmount === 0) return share(a, b, deal.give, deal.giveAmount, out);
  if (deal.giveAmount === 0) return share(b, a, deal.take, deal.takeAmount, out);
  if (!canAfford(a, deal.give, deal.giveAmount) || !canAfford(b, deal.take, deal.takeAmount)) {
    out.push({ type: 'log', kind: 'trade', text: `${a.name}と${b.name}の交換は、物が足りず流れた` });
    return;
  }
  a.inventory[deal.give] -= deal.giveAmount;
  b.inventory[deal.give] += deal.giveAmount;
  b.inventory[deal.take] -= deal.takeAmount;
  a.inventory[deal.take] += deal.takeAmount;
  remember(out, a, { kind: 'trade', about: [b.id], importance: 5, text: `${b.name}に${give}を渡し、${take}をもらった` });
  remember(out, b, { kind: 'trade', about: [a.id], importance: 5, text: `${a.name}に${take}を渡し、${give}をもらった` });
  out.push({ type: 'log', kind: 'trade', text: `${a.name}の${give}と、${b.name}の${take}を交換した` });
}

/** 見返りなしで分ける。もらった側の信頼が大きく上がる */
function share(giver: Agent, receiver: Agent, resource: ResourceType, amount: number, out: Signal[]): void {
  if (!canAfford(giver, resource, amount)) return;
  const item = `${RESOURCE_NAME[resource]}${amount}つ`;
  giver.inventory[resource] -= amount;
  receiver.inventory[resource] += amount;
  receiver.trust[giver.id] = clamp((receiver.trust[giver.id] ?? 50) + 6, 0, 100);
  remember(out, giver, { kind: 'trade', about: [receiver.id], importance: 5, text: `${receiver.name}に${item}を分けてあげた` });
  remember(out, receiver, { kind: 'trade', about: [giver.id], importance: 7, text: `${giver.name}が${item}を分けてくれた` });
  out.push({ type: 'log', kind: 'trade', text: `${giver.name}が${receiver.name}に${item}を分けた` });
}

/** 台本を待っている会話を取りやめる（夜になった時） */
export function dropWaitingTalks(world: World, out: Signal[]): void {
  for (const talk of world.talks.filter((t) => !t.script)) {
    release(world, talk);
    out.push({ type: 'talk_dropped', talkId: talk.id });
  }
}

function release(world: World, talk: Talk): void {
  world.talks = world.talks.filter((t) => t !== talk);
  for (const id of [talk.a, talk.b]) {
    const agent = findAgent(world, id);
    agent.talkId = null;
    agent.activity = 'idle';
    agent.talkAfter = world.clock + TALK_COOLDOWN_SECONDS;
    if (agent.bubble?.tone === 'wait') agent.bubble = null;
  }
}
