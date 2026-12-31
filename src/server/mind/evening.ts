import type { AgentId } from '../../shared/types.ts';
import type { ChatRequest } from '../llm/client.ts';
import type { LlmTask } from '../llm/queue.ts';
import { provideCouncil, skipCouncil } from '../sim/council.ts';
import { openMotions } from '../sim/laws.ts';
import type { World } from '../sim/state.ts';
import { digestDay } from './digest.ts';
import type { MemoryBook } from './memory.ts';
import { councilPrompt, diaryPrompt } from './night-prompts.ts';
import { readCouncil, readDiaries } from './replies.ts';
import { smallCouncil } from './small-council.ts';

/** 1日の終わりに LLM へ頼むこと。村の集まりの台本と、5人分の日記。どちらも1日1回。 */

export interface EveningPorts {
  /** 依頼を出す。受け付けなければ false。返事が使えない時は null が渡る */
  call(task: Omit<LlmTask, 'settle'>, onText: (text: string | null) => void): boolean;
  cancel(key: string): void;
  report(usable: boolean): void;
  memory(agentId: AgentId): void;
}

const COUNCIL = 'council';

export class Evening {
  #world: World;
  #book: MemoryBook;
  #ports: EveningPorts;
  /** 返事を待っている依頼の番号。待っていなければ 0 */
  #pending = 0;
  #asked = 0;
  #later: (() => void) | null = null;

  constructor(world: World, book: MemoryBook, ports: EveningPorts) {
    this.#world = world;
    this.#book = book;
    this.#ports = ports;
  }

  /** 日が暮れる前に、集まりの台本を頼んでおく。1件に10秒ほどかかっても、夜に待たせないため */
  askCouncil(): void {
    const world = this.#world;
    const council = world.council;
    if (!council) return;
    const motions = openMotions(world);
    const voters = world.agents.filter((a) => a.id !== council.proposerId);
    const ticket = (this.#asked += 1);
    const request = councilPrompt(world, council.proposerId, motions, (id) => this.#book.recall(id, world.day));
    const sent = this.#ports.call({ key: COUNCIL, priority: 1, label: '村の集まり', request, maxWaitMs: 60_000 }, (text) => {
      // 頼み直した後で届いた、古い依頼の返事
      if (ticket !== this.#asked) return;
      this.#pending = 0;
      const reply = text === null ? null : readCouncil(text, motions, voters);
      if (text !== null) this.#ports.report(reply !== null);
      if (reply) provideCouncil(world, { ...reply, by: 'llm' });
      // 使えない返事が昼のうちに来た時は、夜を待つ。代役は、その時の村の様子で考える
      if (world.phase === 'night') this.standIn();
    });
    this.#pending = sent ? ticket : 0;
  }

  nightfall(): void {
    if (this.#pending === 0) this.standIn();
  }

  /** 台本がまだなければ、代役が書く */
  standIn(): void {
    const world = this.#world;
    if (!world.council || world.council.script) return;
    const script = smallCouncil(world, world.council.proposerId);
    if (!script || !provideCouncil(world, script)) skipCouncil(world);
    if (this.#pending === 0) return;
    this.#pending = 0;
    this.#asked += 1;
    this.#ports.cancel(COUNCIL);
  }

  /** 1日の要約を残す。まず代役の要約を書き、LLM の日記が届いたら差し替える */
  writeDiaries(day: number): void {
    const { agents } = this.#world;
    // 要約すると、その日の出来事は「まとめ済み」になるので、先に読んでおく
    const people = agents.map((agent) => ({ agent, events: this.#book.save.eventsOfDay(agent.id, day) }));
    const digests = new Map<AgentId, number>();
    for (const { id } of agents) {
      digests.set(id, digestDay(this.#book, id, day));
      this.#ports.memory(id);
    }
    this.#later = () => this.#askDiaries(diaryPrompt(day, people), digests);
  }

  /** 後回しにした依頼を出す。同じ刻みで頼む翌朝の目標の方が急ぐので、その後に呼ぶ */
  flush(): void {
    const ask = this.#later;
    this.#later = null;
    ask?.();
  }

  #askDiaries(request: ChatRequest, digests: Map<AgentId, number>): void {
    this.#ports.call({ key: 'diary', priority: 2, label: '今日の日記', request, maxWaitMs: 150_000 }, (text) => {
      if (text === null) return;
      const diaries = readDiaries(text, this.#world.agents);
      this.#ports.report(diaries !== null);
      for (const [id, diary] of diaries ?? []) {
        this.#book.save.rewriteMemory(digests.get(id)!, diary, 'diary');
        this.#ports.memory(id);
      }
    });
  }
}
