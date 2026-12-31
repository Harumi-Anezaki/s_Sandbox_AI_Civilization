import { TICK_MS } from '../shared/balance.ts';
import type { AgentView, Command, CouncilView, Frame, Hello, ServerEvents } from '../shared/protocol.ts';
import type { AgentId, Memory } from '../shared/types.ts';
import type { LlmService } from './llm/service.ts';
import { Director } from './mind/director.ts';
import { MemoryBook } from './mind/memory.ts';
import { dropStardust, postNotice, startCrisis } from './sim/god-events.ts';
import { GameLoop } from './sim/loop.ts';
import { minuteOfDay, type Agent, type Signal, type World } from './sim/state.ts';
import { dropWaitingTalks } from './sim/talks.ts';
import { createWorld, restoreWorld } from './sim/world.ts';
import { SaveFile } from './store/db.ts';

/** 1つのセーブデータを開いてから閉じるまで。世界・記憶・指揮・ループを組み立てる。 */

export interface SessionOptions {
  path: string;
  maxDays: number;
  dailyLimit: number;
  llm: LlmService;
  emit<K extends keyof ServerEvents>(event: K, data: ServerEvents[K]): void;
}

const AUTOSAVE_TICKS = 10_000 / TICK_MS;
const LOGS_SENT = 120;
const MEMORIES_SENT = 400;
/** 止まっている間は、画面への配信をこの回数に1回へ減らす */
const PAUSED_FRAME_EVERY = 5;

export class Session {
  readonly loop: GameLoop;
  #save: SaveFile;
  #director: Director;
  #llm: LlmService;
  #dailyLimit: number;
  #emit: SessionOptions['emit'];
  #ticks = 0;

  constructor(options: SessionOptions) {
    this.#save = new SaveFile(options.path);
    this.#llm = options.llm;
    this.#dailyLimit = options.dailyLimit;
    this.#emit = options.emit;
    const world = this.#openWorld();
    this.#director = new Director(world, new MemoryBook(this.#save), options.llm, options.dailyLimit, {
      log: (entry) => this.#emit('log', entry),
      thought: (agentId, thought) => this.#emit('thought', { agentId, thought }),
      memory: (agentId) => this.#emit('memory', { agentId }),
    });
    this.loop = new GameLoop(world, options.maxDays, {
      beforeStep: () => this.#director.applyReplies(),
      afterStep: (signals) => this.#afterStep(signals),
      onPauseChange: (reason) => {
        if (reason) {
          this.#llm.pause();
          this.save();
        } else {
          this.#llm.resume();
          void this.#llm.recheck();
        }
      },
      onFrame: () => {
        this.#ticks += 1;
        if (!this.loop.paused || this.#ticks % PAUSED_FRAME_EVERY === 0) this.#emit('frame', this.frame());
      },
    });
    // 始めてすぐに止められても、世界が残るようにする
    this.save();
  }

  #openWorld(): World {
    const state = this.#save.loadState();
    if (!state) return createWorld(Date.now());
    const world = restoreWorld(state);
    // 前回の終了時に返事を待っていた会話は、もう返事が来ない
    dropWaitingTalks(world, []);
    return world;
  }

  #afterStep(signals: Signal[]): void {
    this.#director.handle(signals);
    const milestone = signals.some((s) => s.type === 'night_started' || s.type === 'bedtime' || s.type === 'day_started');
    if (milestone || this.#ticks % AUTOSAVE_TICKS === 0) this.save();
  }

  save(): void {
    this.#save.save(JSON.stringify(this.loop.world), this.loop.world.day);
  }

  /** 保存して閉じる。この後、このセッションは使えない */
  close(): void {
    this.loop.stop();
    this.#llm.cancelAll();
    this.save();
    this.#save.close();
  }

  /** 操作を実行する。できなければ理由を返す（restart は main が扱う） */
  run(command: Exclude<Command, { type: 'restart' }>): string | null {
    const signals: Signal[] = [];
    switch (command.type) {
      case 'pause':
        this.loop.pause('user');
        return null;
      case 'resume':
        return this.loop.resume() ? null : '最大日数に達しています。日数を延ばしてから再開してください';
      case 'extend':
        this.loop.extendDays();
        return this.loop.resume() ? null : 'これ以上は延ばせません';
      case 'crisis':
        startCrisis(this.loop.world, signals);
        break;
      case 'stardust':
        dropStardust(this.loop.world, signals);
        break;
      case 'notice':
        if (!postNotice(this.loop.world, command.text, signals)) return '貼り紙の文を入れてください';
        break;
    }
    this.#director.handle(signals);
    this.#emit('frame', this.frame());
    return null;
  }

  memories(agentId: AgentId): Memory[] | null {
    if (!this.loop.world.agents.some((a) => a.id === agentId)) return null;
    return this.#save.listMemories(agentId, MEMORIES_SENT);
  }

  hello(): Hello {
    const { agents } = this.loop.world;
    return {
      people: agents.map(({ id, name, job, personality }) => ({ id, name, job, personality })),
      thoughts: Object.fromEntries(agents.map((a) => [a.id, a.thoughts])),
      logs: this.#save.recentLogs(LOGS_SENT),
      frame: this.frame(),
    };
  }

  frame(): Frame {
    const world = this.loop.world;
    return {
      day: world.day,
      minute: Math.floor(minuteOfDay(world)),
      phase: world.phase,
      paused: this.loop.paused,
      maxDays: this.loop.maxDays,
      stocks: { food: Math.floor(world.stocks.food), wood: Math.floor(world.stocks.wood) },
      market: {
        food: Math.floor(world.market.food),
        wood: Math.floor(world.market.wood),
        stardust: Math.floor(world.market.stardust),
      },
      crisis: world.crisisUntil >= world.day,
      piles: world.piles,
      notices: world.notices,
      laws: world.laws,
      granary: world.granary,
      council: viewCouncil(world.council),
      agents: world.agents.map(toView),
      llm: { ...this.#llm.view(), callsToday: this.#director.callsToday, dailyLimit: this.#dailyLimit },
    };
  }
}

function viewCouncil(council: World['council']): CouncilView | null {
  if (!council?.opened) return null;
  const { proposerId, script, line } = council;
  // 話し始めるまでは、中身を明かさない。票は、その人が話し始めた分だけ数える
  if (!script || line < 0) return { proposerId, motion: null, by: null, yes: 0, no: 0 };
  const cast = script.votes.slice(0, line);
  const yes = cast.filter((v) => v.agree).length;
  return { proposerId, motion: script.motion, by: script.by, yes: yes + 1, no: cast.length - yes };
}

function toView(agent: Agent): AgentView {
  const { id, facing, activity, inventory, trust, goal, bubble } = agent;
  return {
    id, facing, activity, inventory, trust, goal,
    x: Math.round(agent.position.x * 10) / 10,
    y: Math.round(agent.position.y * 10) / 10,
    hunger: Math.round(agent.hunger),
    bubble: bubble && { text: bubble.text, tone: bubble.tone },
  };
}
