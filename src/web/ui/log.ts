import { formatClock } from '../../shared/labels.ts';
import type { LogEntry } from '../../shared/types.ts';
import { byId, el, mark } from './dom.ts';

/** 村の出来事。新しいものを上に出す。会話は、開くとせりふを読める。 */

const LOGS_SHOWN = 120;
const list = byId('log');

export function resetLog(entries: LogEntry[]): void {
  list.replaceChildren(...entries.toReversed().map(row));
}

export function addLog(entry: LogEntry): void {
  list.prepend(row(entry));
  while (list.children.length > LOGS_SHOWN) list.lastElementChild!.remove();
}

function row(entry: LogEntry): HTMLElement {
  const when = el('time', {}, `${entry.day}日目 ${formatClock(entry.minute)}`);
  if (entry.lines.length === 0) return el('li', { class: `kind-${entry.kind}` }, when, el('span', {}, entry.text));
  return el(
    'li',
    { class: `kind-${entry.kind}` },
    when,
    el(
      'details',
      {},
      el('summary', {}, entry.text, entry.by ? mark(entry.by) : null),
      el('dl', {}, ...entry.lines.flatMap((l) => [el('dt', {}, l.speaker), el('dd', {}, l.text)])),
    ),
  );
}
