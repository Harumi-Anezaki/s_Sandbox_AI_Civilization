import { DAY_DIGEST_CHARS, DAYS_PER_LONG_DIGEST, LONG_DIGEST_CHARS, SLEEP_MINUTE } from '../../shared/balance.ts';
import type { AgentId, Memory } from '../../shared/types.ts';
import type { MemoryBook } from './memory.ts';
import { joinSentences } from './text.ts';

/**
 * 記憶の圧縮（代役版）。重要な出来事を選んでつなげるだけで、LLM は使わない。
 * 1日の要約は、まずこれを残しておき、LLM の日記が届いたら文だけを差し替える（evening.ts）。
 */

const EVENTS_PER_DAY = 4;

/** その日の出来事を要約して、要約の id を返す */
export function digestDay(book: MemoryBook, agentId: AgentId, day: number): number {
  const events = book.save.eventsOfDay(agentId, day);
  const chosen = pickDistinct(events, EVENTS_PER_DAY).sort((a, b) => a.id - b.id);
  const text = joinSentences(chosen.map((m) => m.text), DAY_DIGEST_CHARS) || '特に変わったことのない、静かな一日だった。';
  const id = book.save.addMemory({
    agentId,
    level: 1,
    kind: 'summary',
    source: 'digest',
    dayFrom: day,
    dayTo: day,
    minute: SLEEP_MINUTE,
    text,
    importance: Math.max(1, ...chosen.map((m) => m.importance)),
    about: [...new Set(chosen.flatMap((m) => m.about))],
    topic: null,
    digestedBy: null,
  });
  book.save.markDigested(events.map((m) => m.id), id);
  digestDays(book, agentId, day);
  return id;
}

/** 1日の要約がたまったら、「これまでの要約」1件に書き直す */
function digestDays(book: MemoryBook, agentId: AgentId, day: number): void {
  const active = book.save.activeMemories(agentId, 11, day);
  const days = active.filter((m) => m.level === 1);
  if (days.length < DAYS_PER_LONG_DIGEST) return;
  const previous = active.filter((m) => m.level === 2);
  const strongest = pickDistinct(book.save.strongestEvents(agentId, 24), 6).sort((a, b) => a.id - b.id);
  const id = book.save.addMemory({
    agentId,
    level: 2,
    kind: 'summary',
    source: 'digest',
    dayFrom: Math.min(...[...previous, ...days].map((m) => m.dayFrom)),
    dayTo: day,
    minute: SLEEP_MINUTE,
    text: joinSentences(strongest.map((m) => `${m.dayTo}日目：${m.text}`), LONG_DIGEST_CHARS),
    importance: Math.max(1, ...strongest.map((m) => m.importance)),
    about: [...new Set(strongest.flatMap((m) => m.about))],
    topic: null,
    digestedBy: null,
  });
  book.save.markDigested([...previous, ...days].map((m) => m.id), id);
}

/** 重要な順に選ぶ。同じ文は1回だけ */
function pickDistinct(events: Memory[], count: number): Memory[] {
  const seen = new Set<string>();
  return [...events]
    .sort((a, b) => b.importance - a.importance || b.id - a.id)
    .filter((m) => !seen.has(m.text) && seen.add(m.text))
    .slice(0, count);
}
