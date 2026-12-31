import { MEMORY_PER_DAY, VIVID_DAYS, VIVID_IMPORTANCE } from '../../shared/balance.ts';
import type { AgentId, Memory } from '../../shared/types.ts';
import type { Experience } from '../sim/state.ts';
import type { SaveFile } from '../store/db.ts';
import { tidy } from './text.ts';

/** 記憶を残す・選び出す。プロンプトに入る量が、日数とともに増えないようにする。 */

const EVENT_CHARS = 80;
const RECALL_LIMIT = 8;

export interface Recall {
  /** これまでの要約。まだなければ null */
  longTerm: string | null;
  /** 直近の1日ごとの要約。古い順 */
  days: Memory[];
  /** 今の場面に関係の深い出来事。大事な順 */
  events: Memory[];
}

export class MemoryBook {
  readonly save: SaveFile;

  constructor(save: SaveFile) {
    this.save = save;
  }

  /** 体験を記憶する。もう知っている話題なら false */
  record(experience: Experience, day: number, minute: number): boolean {
    const { agentId, topic } = experience;
    if (topic && this.save.hasTopic(agentId, topic)) return false;
    this.save.addMemory({
      agentId,
      level: 0,
      kind: experience.kind,
      source: experience.source,
      dayFrom: day,
      dayTo: day,
      minute,
      text: tidy(experience.text, EVENT_CHARS),
      importance: Math.min(10, Math.max(1, Math.round(experience.importance))),
      about: experience.about,
      topic,
      digestedBy: null,
    });
    this.#forgetTrifles(agentId, day);
    return true;
  }

  recall(agentId: AgentId, day: number, about: AgentId | null = null): Recall {
    const active = this.save.activeMemories(agentId, VIVID_IMPORTANCE, day - VIVID_DAYS);
    const score = (m: Memory) =>
      m.importance / 10 + 0.5 ** ((day - m.dayTo) / 2) + (about && m.about.includes(about) ? 1 : 0);
    return {
      longTerm: active.findLast((m) => m.level === 2)?.text ?? null,
      days: active.filter((m) => m.level === 1),
      events: active
        .filter((m) => m.level === 0)
        .sort((a, b) => score(b) - score(a) || b.id - a.id)
        .slice(0, RECALL_LIMIT),
    };
  }

  /** 相手がまだ知らない、いちばん大事な話題。なければ null */
  newsFor(teller: AgentId, listener: AgentId, day: number): Memory | null {
    return (
      this.save.recentTopics(teller, day - VIVID_DAYS, 5).find((m) => m.topic && !this.save.hasTopic(listener, m.topic)) ?? null
    );
  }

  /** 1日の上限を超えたら、重要度の低い、古い出来事から捨てる */
  #forgetTrifles(agentId: AgentId, day: number): void {
    const events = this.save.eventsOfDay(agentId, day);
    const extra = events.length - MEMORY_PER_DAY;
    if (extra <= 0) return;
    const weakest = events.sort((a, b) => a.importance - b.importance || a.id - b.id).slice(0, extra);
    for (const m of weakest) this.save.deleteMemory(m.id);
  }
}
