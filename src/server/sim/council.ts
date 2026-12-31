import { COUNCIL_RESULT_SECONDS, COUNCIL_WAIT_SECONDS } from '../../shared/balance.ts';
import { motionText } from '../../shared/labels.ts';
import { campfireSeat } from '../../shared/map.ts';
import { remember } from './activities.ts';
import { openMotions, payTithe } from './laws.ts';
import { walkStep } from './movement.ts';
import { clamp, findAgent, speak, type Council, type CouncilScript, type Signal, type World } from './state.ts';

/** 夜の村の集まり。提案と票の中身（台本）は外から受け取り、ここでは作らない。 */

/** 提案する人は、日ごとの持ち回り。1日目は、公平さを重んじるツキから始まる */
const FIRST_PROPOSER = 3;
const GIVE_UP_SECONDS = 2;

/** 今夜の集まりを予告する。台本は、夜になる前に届いてもよい */
export function callCouncil(world: World, out: Signal[]): void {
  const proposer = world.agents[(world.day - 1 + FIRST_PROPOSER) % world.agents.length];
  if (!proposer) return;
  world.council = { proposerId: proposer.id, script: null, opened: false, deadline: 0, timeoutSent: false, line: -1, lineUntil: 0 };
  out.push({ type: 'council_wanted' });
}

/** 台本を渡す。もう始まっている時や、決められない提案・票の足りない台本なら false */
export function provideCouncil(world: World, script: CouncilScript): boolean {
  const council = world.council;
  if (!council || council.script) return false;
  const legal = openMotions(world).some((m) => m.kind === script.motion.kind && m.level === script.motion.level);
  const voters = world.agents.filter((a) => a.id !== council.proposerId);
  const complete = script.votes.length === voters.length && voters.every((a) => script.votes.some((v) => v.voter === a.id));
  if (!legal || !complete) return false;
  council.script = script;
  return true;
}

/** 今夜は提案がないまま、集まりを終える */
export function skipCouncil(world: World): void {
  if (!world.council?.script) world.council = null;
}

export function updateCouncil(world: World, out: Signal[]): void {
  if (world.asleepAt !== null) return;
  // 夕方からの会話が残っていたら、終わるまで待つ
  if (!world.agents.every((a) => a.steps[0]?.kind === 'attend' && a.talkId === null)) return;
  const council = world.council;
  if (!council) return goToSleep(world, out);
  if (!council.opened) {
    council.opened = true;
    council.deadline = world.clock + COUNCIL_WAIT_SECONDS;
    // 台本が届いていても、集まってすぐには話し始めない
    council.lineUntil = world.clock + 1;
    if (!council.script) speak(world, findAgent(world, council.proposerId), '…', COUNCIL_WAIT_SECONDS + GIVE_UP_SECONDS, 'wait');
  }
  if (!council.script) return waitForScript(world, council, out);
  if (world.clock >= council.lineUntil) nextLine(world, council, council.script, out);
}

function waitForScript(world: World, council: Council, out: Signal[]): void {
  if (world.clock >= council.deadline && !council.timeoutSent) {
    council.timeoutSent = true;
    out.push({ type: 'council_timeout' });
  }
  // 台本が最後まで届かなくても、みんなを座らせたままにしない
  if (world.clock >= council.deadline + GIVE_UP_SECONDS) skipCouncil(world);
}

function nextLine(world: World, council: Council, script: CouncilScript, out: Signal[]): void {
  council.line += 1;
  for (const agent of world.agents) agent.bubble = null;
  if (council.line > script.votes.length) return finishCouncil(world, council, script, out);
  const vote = script.votes[council.line - 1];
  const text = vote ? vote.say : script.speech;
  // 最初の提案は中身が大事なので、読む時間を長めに取る
  const seconds = clamp(1.6 + text.length * 0.08, 2.6, vote ? 4.8 : 7);
  const speaker = findAgent(world, vote ? vote.voter : council.proposerId);
  speak(world, speaker, text, seconds, vote ? (vote.agree ? 'yes' : 'no') : 'say');
  council.lineUntil = world.clock + seconds + (council.line === script.votes.length ? COUNCIL_RESULT_SECONDS : 0);
}

function finishCouncil(world: World, council: Council, script: CouncilScript, out: Signal[]): void {
  const { motion, votes, by } = script;
  const proposer = findAgent(world, council.proposerId);
  const yes = 1 + votes.filter((v) => v.agree).length;
  const no = votes.length + 1 - yes;
  const passed = yes > no;
  const text = motionText(motion);
  const score = `賛成${yes}・反対${no}`;

  world.votedOn[motion.kind] = world.day;
  if (passed) {
    world.laws = world.laws.filter((l) => l.kind !== motion.kind);
    if (motion.level > 0) world.laws.push({ ...motion, day: world.day, proposerId: proposer.id });
  }
  for (const agent of world.agents) {
    const mine = agent === proposer;
    const who = mine ? '自分' : proposer.name;
    remember(out, agent, {
      text: passed ? `${who}の提案で、${text}と決まった（${score}）` : `${who}の提案「${text}」は通らなかった（${score}）`,
      importance: mine ? 8 : 6,
      about: mine ? [] : [proposer.id],
    });
  }
  // 味方してくれた人を、提案した人は覚えている
  for (const v of votes) proposer.trust[v.voter] = clamp((proposer.trust[v.voter] ?? 50) + (v.agree ? 2 : -2), 0, 100);
  out.push({
    type: 'log',
    kind: 'law',
    text: `${passed ? '掟が決まった' : '提案は通らなかった'}：${text}（${score}）`,
    lines: [
      { speaker: proposer.name, text: script.speech },
      ...votes.map((v) => ({ speaker: findAgent(world, v.voter).name, text: `【${v.agree ? '賛成' : '反対'}】${v.say}` })),
    ],
    by,
  });
  world.council = null;
  goToSleep(world, out);
}

function goToSleep(world: World, out: Signal[]): void {
  world.asleepAt = world.elapsed;
  payTithe(world, out);
  world.agents.forEach((agent, i) => {
    agent.bubble = null;
    agent.steps = [walkStep(agent, campfireSeat(i, world.agents.length)), { kind: 'sleep' }];
  });
  // 翌朝の目標は、眠っている間に頼む
  out.push({ type: 'bedtime', day: world.day });
  for (const agent of world.agents) out.push({ type: 'goal_wanted', agentId: agent.id, why: 'morning' });
}
