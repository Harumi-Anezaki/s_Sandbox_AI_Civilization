import { DAY_SECONDS } from '../../shared/balance.ts';
import type { AgentId, LogEntry, Memory, Thought } from '../../shared/types.ts';
import type { LlmTask } from '../llm/queue.ts';
import { isStarving } from '../sim/planner.ts';
import { findAgent, minuteOfDay, type Agent, type Experience, type Signal, type Talk, type TalkScript, type World } from '../sim/state.ts';
import { provideScript } from '../sim/talks.ts';
import { Evening } from './evening.ts';
import type { MemoryBook } from './memory.ts';
import { goalPrompt, talkPrompt } from './prompts.ts';
import { readGoal, readTalk, type TalkReply } from './replies.ts';
import { smallTalk } from './small-talk.ts';

/**
 * ゲームループと LLM をつなぐ唯一の場所。
 * いつ LLM に頼むかを決め、返事を確かめてから世界に反映する。間に合わなければ代役に任せる。
 */

export interface LlmPort {
  readonly ready: boolean;
  readonly waiting: number;
  submit(task: LlmTask): boolean;
  cancel(key: string): void;
  report(usable: boolean): void;
}

export interface DirectorHooks {
  log(entry: LogEntry): void;
  thought(agentId: AgentId, thought: Thought): void;
  memory(agentId: AgentId): void;
}

const GOALS_PER_DAY = 2;
const TALKS_PER_DAY = 4;
const TALK_TIMEOUTS_ALLOWED = 2;
const BUSY_QUEUE = 3;

interface Usage {
  calls: number;
  goals: Record<AgentId, number>;
  talks: number;
  talkTimeouts: number;
}

export class Director {
  #world: World;
  #book: MemoryBook;
  #llm: LlmPort;
  #dailyLimit: number;
  #hooks: DirectorHooks;
  /** 届いた返事。次の刻みの最初に、まとめて反映する */
  #inbox: (() => void)[] = [];
  #usage: Usage = { calls: 0, goals: {}, talks: 0, talkTimeouts: 0 };
  /** LLM が使えなくて、まだ目標を頼めていないキャラ。使えるようになったら頼む */
  #owed = new Map<AgentId, boolean>();
  #evening: Evening;

  constructor(world: World, book: MemoryBook, llm: LlmPort, dailyLimit: number, hooks: DirectorHooks) {
    this.#world = world;
    this.#book = book;
    this.#llm = llm;
    this.#dailyLimit = dailyLimit;
    this.#hooks = hooks;
    this.#evening = new Evening(world, book, {
      call: (task, onText) => this.#call(task, onText),
      cancel: (key) => this.#llm.cancel(key),
      report: (usable) => this.#llm.report(usable),
      memory: (agentId) => this.#hooks.memory(agentId),
    });
  }

  get callsToday(): number {
    return this.#usage.calls;
  }

  applyReplies(): void {
    const inbox = this.#inbox;
    this.#inbox = [];
    for (const apply of inbox) apply();
    if (this.#owed.size === 0 || !this.#llm.ready) return;
    const owed = [...this.#owed];
    this.#owed.clear();
    for (const [agentId, urgent] of owed) this.#askGoal(findAgent(this.#world, agentId), urgent);
  }

  handle(signals: Signal[]): void {
    for (const signal of signals) this.#handleOne(signal);
    this.#evening.flush();
  }

  #handleOne(signal: Signal): void {
    switch (signal.type) {
      case 'experience':
        this.#remember(signal.experience);
        break;
      case 'thought':
        this.#hooks.thought(signal.agentId, signal.thought);
        break;
      case 'log':
        this.#hooks.log(
          this.#book.save.addLog({
            day: this.#world.day,
            minute: Math.floor(minuteOfDay(this.#world)),
            kind: signal.kind,
            text: signal.text,
            lines: signal.lines ?? [],
            by: signal.by ?? null,
          }),
        );
        break;
      case 'goal_wanted':
        this.#askGoal(findAgent(this.#world, signal.agentId), signal.why === 'event');
        break;
      case 'talk_started':
        this.#askTalk(signal.talkId);
        break;
      case 'talk_timeout':
        this.#usage.talkTimeouts += 1;
        this.#llm.cancel(`talk:${signal.talkId}`);
        break;
      case 'talk_dropped':
        this.#llm.cancel(`talk:${signal.talkId}`);
        break;
      case 'council_wanted':
        this.#evening.askCouncil();
        break;
      case 'council_timeout':
        this.#evening.standIn();
        break;
      case 'night_started':
        this.#owed.clear();
        this.#evening.nightfall();
        break;
      case 'bedtime':
        // 翌朝の目標は眠っている間に頼むので、1日の回数はここで数え直す
        this.#usage = { calls: 0, goals: {}, talks: 0, talkTimeouts: 0 };
        this.#evening.writeDiaries(signal.day);
        break;
      case 'day_started':
        break;
    }
  }

  #remember(experience: Experience): void {
    if (this.#book.record(experience, this.#world.day, minuteOfDay(this.#world))) this.#hooks.memory(experience.agentId);
  }

  // ---- 次の行動目標 ----

  #askGoal(agent: Agent, urgent: boolean): void {
    if (!this.#llm.ready) {
      this.#owed.set(agent.id, urgent);
      return;
    }
    const used = this.#usage.goals[agent.id] ?? 0;
    if (used >= GOALS_PER_DAY + (urgent ? 1 : 0)) return;
    const prompt = goalPrompt(this.#world, agent, this.#book.recall(agent.id, this.#world.day));
    const epoch = agent.epoch;
    const sent = this.#call(
      { key: `goal:${agent.id}`, priority: 1, label: `${agent.name}の目標`, request: prompt.request, maxWaitMs: 100_000 },
      (text) => {
        if (text === null) return;
        const reply = readGoal(text, prompt.kinds, prompt.others);
        this.#llm.report(reply !== null);
        // 頼んだ後で状況が変わっていたら、もう合わない目標なので使わない
        if (!reply || agent.epoch !== epoch) return;
        agent.offered = { goal: { kind: reply.kind, targetId: reply.targetId, reason: reply.reason, by: 'llm' }, say: reply.say };
        if (this.#canSwitch(agent)) agent.steps = [];
      },
    );
    if (sent) this.#usage.goals[agent.id] = used + 1;
  }

  /** 代役の目標で、まだ歩いているか休んでいるだけなら、すぐに LLM の目標へ切り替える */
  #canSwitch(agent: Agent): boolean {
    const step = agent.steps[0]?.kind;
    const idle = step === 'walk' || step === 'linger' || step === 'meet';
    // 星のかけらを見つけて向かっている時と、飢えている時は、そのまま続けさせる
    const free = agent.goal.by === 'rule' && agent.goal.kind !== 'pick_stardust' && !isStarving(agent);
    return this.#world.phase === 'day' && agent.talkId === null && idle && free;
  }

  // ---- 出会いの会話 ----

  #askTalk(talkId: number): void {
    const world = this.#world;
    const talk = world.talks.find((t) => t.id === talkId);
    if (!talk) return;
    const a = findAgent(world, talk.a);
    const b = findAgent(world, talk.b);
    const newsA = this.#book.newsFor(a.id, b.id, world.day);
    const newsB = this.#book.newsFor(b.id, a.id, world.day);
    const useTemplate = () => {
      const script = smallTalk(world, talk, newsA, newsB);
      // 定型の会話では、話題は片方しか話さない
      this.#provide(talk, script, `${b.name}と話した`, `${a.name}と話した`, newsA, newsA ? null : newsB);
    };
    if (!this.#deservesLlm(newsA !== null || newsB !== null)) return useTemplate();

    const side = (me: Agent, other: Agent, news: Memory | null) => ({
      agent: me, news, recall: this.#book.recall(me.id, world.day, other.id),
    });
    const sent = this.#call(
      {
        key: `talk:${talkId}`,
        priority: 0,
        label: `${a.name}と${b.name}の会話`,
        request: talkPrompt(world, talk, side(a, b, newsA), side(b, a, newsB)),
        maxWaitMs: 40_000,
      },
      (text) => {
        const reply = text === null ? null : readTalk(text, a, b);
        if (text !== null) this.#llm.report(reply !== null);
        if (!reply) return useTemplate();
        const { lines, trustA, trustB, trade } = reply;
        const told = (me: Agent, news: Memory | null) => (news && mentions(reply, me.id, news) ? news : null);
        this.#provide(
          talk, { lines, trustA, trustB, trade, experiences: [], by: 'llm' },
          reply.memoryA, reply.memoryB, told(a, newsA), told(b, newsB),
        );
      },
    );
    if (sent) this.#usage.talks += 1;
    else useTemplate();
  }

  /** LLM に書かせる会話は1日4回まで。朝に使い切らないよう、時間とともに枠を増やす */
  #deservesLlm(hasNews: boolean): boolean {
    const { elapsed } = this.#world;
    const opened = hasNews ? TALKS_PER_DAY : 1 + Math.floor((elapsed / DAY_SECONDS) * TALKS_PER_DAY);
    return (
      this.#usage.talks < Math.min(TALKS_PER_DAY, opened) &&
      this.#usage.talkTimeouts < TALK_TIMEOUTS_ALLOWED &&
      this.#llm.waiting <= BUSY_QUEUE &&
      DAY_SECONDS - elapsed > 40
    );
  }

  #provide(talk: Talk, script: TalkScript, memoryA: string, memoryB: string, newsA: Memory | null, newsB: Memory | null): void {
    const { a, b } = talk;
    const spoke = (agentId: AgentId, other: AgentId, text: string): Experience => ({
      agentId, kind: 'talk', source: 'self', text, importance: script.by === 'llm' ? 4 : 2, about: [other], topic: null,
    });
    const heard = (agentId: AgentId, from: AgentId, news: Memory): Experience => ({
      agentId,
      kind: news.kind === 'rumor' ? 'rumor' : 'talk',
      source: 'told',
      text: `${findAgent(this.#world, from).name}から聞いた：${news.text}`.replace(/^(.+?から聞いた：)(?:.+?から聞いた：)+/, '$1'),
      importance: Math.max(3, news.importance - 1),
      about: [from],
      topic: news.topic,
    });
    provideScript(this.#world, talk.id, {
      ...script,
      experiences: [
        spoke(a, b, memoryA),
        spoke(b, a, memoryB),
        ...(newsA ? [heard(b, a, newsA)] : []),
        ...(newsB ? [heard(a, b, newsB)] : []),
      ],
    });
  }

  // ---- 共通 ----

  /** 依頼を出す。返事（使えない時は null）は、次の刻みの最初に onText へ渡る */
  #call(task: Omit<LlmTask, 'settle'>, onText: (text: string | null) => void): boolean {
    if (!this.#llm.ready || this.#usage.calls >= this.#dailyLimit) return false;
    const usage = this.#usage;
    usage.calls += 1;
    const accepted = this.#llm.submit({
      ...task,
      settle: (result) => {
        // 送られずに終わった依頼は、回数に数えない
        if (!result.ok && ['expired', 'dropped', 'unavailable'].includes(result.reason)) usage.calls -= 1;
        this.#inbox.push(() => onText(result.ok ? result.reply.text : null));
      },
    });
    if (!accepted) usage.calls -= 1;
    return accepted;
  }
}

/** 話題が本当にせりふに出てきたか。出ていなければ、相手は知ったことにならない */
function mentions(reply: TalkReply, speaker: AgentId, news: Memory): boolean {
  const spoken = reply.lines.filter((l) => l.speaker === speaker).map((l) => l.text).join('');
  const body = news.text.replace(/^.+?から聞いた：/, '').replace(/^掲示板に/, '');
  // 言い回しは変わるので、話題の中の漢字・カタカナの語が1つでも出ていれば、話したとみなす
  const words = body.match(/[一-龠々]{2,}|[ァ-ヶー]{2,}/g) ?? [];
  return words.length === 0 || words.some((word) => spoken.includes(word));
}
