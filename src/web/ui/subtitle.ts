import type { PersonInfo } from '../../shared/protocol.ts';
import type { Thought } from '../../shared/types.ts';
import { lookOf } from '../theme.ts';
import { reserve, type Box } from './boxes.ts';
import { byId, el, mark } from './dom.ts';
import { readingSeconds } from './words.ts';

/** 心の声の字幕。声に出したせりふは吹き出しに出るので、こちらは考えたことだけを出す。 */

/** 次の字幕までの間 */
const GAP_SECONDS = 0.7;
/** 代役の文は決まった言い回しが多いので、続けて出さない */
const GAP_AFTER_RULE = 7;
const WAITING_MAX = 3;
/** これより前に考えたことは、もう今の行動と合わない */
const STALE_MS = 20_000;

interface Line {
  person: PersonInfo;
  thought: Thought;
  arrived: number;
}

const root = byId('thought');
let waiting: Line[] = [];
let shownUntil = 0;
let nextFrom = 0;

export function clearSubtitles(): void {
  waiting = [];
  hide();
  nextFrom = 0;
}

function hide(): void {
  root.classList.remove('shown');
  shownUntil = 0;
  reserve('subtitle', null);
}

/** 名前と文の範囲。名前の行は幅いっぱいの箱なので、横幅は文の行から測る */
function measure(): Box {
  const scene = root.parentElement!.getBoundingClientRect();
  const top = root.firstElementChild!.getBoundingClientRect().y;
  const words = document.createRange();
  words.selectNode(root.lastChild!);
  const { x, width, bottom } = words.getBoundingClientRect();
  return { x: x - scene.x, y: top - scene.y, w: width, h: bottom - top };
}

export function sayInMind(person: PersonInfo, thought: Thought): void {
  // 同じ人の古い考えより、新しい考えを出す。LLM の文は、代役の文より先に出す
  waiting = [...waiting.filter((l) => l.person.id !== person.id), { person, thought, arrived: Date.now() }]
    .sort((a, b) => Number(b.thought.by === 'llm') - Number(a.thought.by === 'llm'))
    .slice(0, WAITING_MAX);
}

export function stepSubtitle(time: number): void {
  if (shownUntil && time >= shownUntil) hide();
  waiting = waiting.filter((l) => Date.now() - l.arrived < STALE_MS);
  const next = waiting[0];
  if (shownUntil || !next || (time < nextFrom && !(next.thought.by === 'llm' && time >= nextFrom - GAP_AFTER_RULE + GAP_SECONDS))) return;
  waiting.shift();
  const { person, thought } = next;
  root.style.setProperty('--coat-light', lookOf(person.id).coatLight);
  root.replaceChildren(el('b', {}, person.name, mark(thought.by)), thought.text);
  root.classList.add('shown');
  reserve('subtitle', measure);
  shownUntil = time + readingSeconds(thought);
  nextFrom = shownUntil + (thought.by === 'llm' ? GAP_SECONDS : GAP_AFTER_RULE);
}
