import { formatClock } from '../../shared/labels.ts';
import type { Memory } from '../../shared/types.ts';
import { el, mark } from './dom.ts';

/** 記憶の一覧。要約を開くと、もとになった記憶をたどれる。 */

const SOURCE_NAME: Record<Memory['source'], string> = {
  self: '体験',
  told: '聞いた話',
  board: '掲示板',
  digest: '要約',
  diary: '日記',
};

/** memories は新しい順 */
export function memoryList(memories: Memory[], day: number): HTMLElement[] {
  if (memories.length === 0) return [el('p', { class: 'empty' }, 'まだ記憶はありません')];
  const active = memories.filter((m) => m.digestedBy === null);
  const longTerm = active.filter((m) => m.level === 2);
  const days = active.filter((m) => m.level === 1);
  const events = active.filter((m) => m.level === 0);
  return [
    ...group(`${day}日目の出来事`, events.map(eventRow), 'ul'),
    ...group('1日ごとの要約', days.map((m) => digestRow(m, memories)), 'div'),
    ...group('これまでの要約', longTerm.map((m) => digestRow(m, memories)), 'div'),
  ];
}

function group(title: string, rows: HTMLElement[], tag: 'ul' | 'div'): HTMLElement[] {
  return rows.length ? [el('h4', {}, title), el(tag, { class: 'group' }, ...rows)] : [];
}

function eventRow(m: Memory): HTMLElement {
  return el(
    'li',
    { class: m.importance >= 7 ? 'strong' : undefined },
    el('span', {}, m.text),
    el('small', {}, `${formatClock(m.minute)}・${SOURCE_NAME[m.source]}・重要度${m.importance}`),
  );
}

function digestRow(m: Memory, all: Memory[]): HTMLElement {
  const period = m.dayFrom === m.dayTo ? `${m.dayTo}日目` : `${m.dayFrom}〜${m.dayTo}日目`;
  const originals = all.filter((o) => o.digestedBy === m.id);
  return el(
    'details',
    { 'data-id': String(m.id) },
    el('summary', {}, el('b', {}, period), el('span', {}, m.text, mark(m.source === 'diary' ? 'llm' : 'rule'))),
    el('ul', { class: 'group' }, ...originals.map((o) => (o.level === 0 ? eventRow(o) : el('li', {}, digestRow(o, all))))),
  );
}
