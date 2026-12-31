import { LAW_NAME, motionText } from '../../shared/labels.ts';
import type { CouncilView, Frame } from '../../shared/protocol.ts';
import { lookOf } from '../theme.ts';
import { reserve, type Box } from './boxes.ts';
import { byId, el, mark, setHidden, setText } from './dom.ts';
import { lawInShort } from './words.ts';

/** 村の掟。左の一覧と、夜の集まりの間だけ島の下に出す、提案と票の数。 */

const laws = byId('laws');
const list = byId('law-list');
const motion = byId('motion');
const [yes, no] = [el('b'), el('b')];
let lawsKey: string | null = null;
let motionKey = '';

export function renderLaws(frame: Frame, nameOf: (id: string) => string): void {
  const key = JSON.stringify(frame.laws);
  if (key === lawsKey) return;
  const first = lawsKey === null;
  const before = new Set(first ? [] : (JSON.parse(lawsKey!) as Frame['laws']).map((l) => `${l.kind}${l.level}`));
  lawsKey = key;
  setHidden(laws, frame.laws.length === 0);
  list.replaceChildren(
    ...frame.laws.map((law) =>
      el(
        'li',
        { title: `${motionText(law)}（${law.day}日目・${nameOf(law.proposerId)}の提案）`, class: first || before.has(`${law.kind}${law.level}`) ? undefined : 'new' },
        el('b', {}, LAW_NAME[law.kind]), lawInShort(law),
      ),
    ),
  );
}

export function renderCouncil(council: CouncilView | null, nameOf: (id: string) => string): void {
  const key = council?.motion && council.by ? `${council.proposerId}${motionText(council.motion)}` : '';
  if (key !== motionKey) {
    motionKey = key;
    motion.classList.toggle('shown', key !== '');
    // 消える時は、文を残したまま薄くする
    if (!council?.motion || !council.by) return reserve('motion', null);
    motion.style.setProperty('--coat-light', lookOf(council.proposerId).coatLight);
    motion.replaceChildren(
      el('b', {}, `${nameOf(council.proposerId)}の提案`, mark(council.by)),
      el('span', {}, motionText(council.motion)),
      el('p', { class: 'tally' }, el('span', {}, '賛成', yes), el('span', {}, '反対', no)),
    );
    reserve('motion', measure);
  }
  if (!council) return;
  setText(yes, String(council.yes));
  setText(no, String(council.no));
}

/** 名前の行は幅いっぱいの箱なので、横幅は提案の文から測る */
function measure(): Box {
  const scene = motion.parentElement!.getBoundingClientRect();
  const [name, words, tally] = [...motion.children].map((c) => c.getBoundingClientRect());
  return { x: words!.x - scene.x, y: name!.y - scene.y, w: words!.width, h: tally!.bottom - name!.y };
}
