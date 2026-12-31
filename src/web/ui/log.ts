import { formatClock } from '../../shared/labels.ts';
import type { PersonInfo } from '../../shared/protocol.ts';
import type { LogEntry } from '../../shared/types.ts';
import { lookOf } from '../theme.ts';
import { byId, el, mark } from './dom.ts';

/** 村の記録。新しいものを上に出す。会話は、開くとせりふを読める。 */

const LOGS_SHOWN = 120;
const list = byId('log');
let colors = new Map<string, string>();

export function resetLog(entries: LogEntry[], people: PersonInfo[]): void {
  colors = new Map(people.map((p) => [p.name, lookOf(p.id).coatLight]));
  list.replaceChildren(...entries.toReversed().map(row));
}

export function addLog(entry: LogEntry): void {
  const node = row(entry);
  node.classList.add('fresh');
  list.prepend(node);
  while (list.children.length > LOGS_SHOWN) list.lastElementChild!.remove();
}

function row(entry: LogEntry): HTMLElement {
  const when = el('time', {}, `${entry.day}日目 ${formatClock(entry.minute)}`);
  const kind = `kind-${entry.kind}`;
  // 日の変わり目は、区切りの線に添える短い言葉だけにする
  if (entry.kind === 'day') return el('li', { class: kind }, when, el('span', {}, entry.text.split('。')[0]!));
  if (entry.lines.length === 0) return el('li', { class: kind }, when, el('span', {}, entry.text));
  return el(
    'li',
    { class: kind },
    when,
    el(
      'details',
      {},
      el('summary', {}, entry.text, entry.by ? mark(entry.by) : null),
      el('dl', {}, ...entry.lines.flatMap((l) => {
        const speaker = el('dt', {}, l.speaker);
        speaker.style.setProperty('--coat-light', colors.get(l.speaker) ?? 'inherit');
        return [speaker, el('dd', {}, l.text)];
      })),
    ),
  );
}
