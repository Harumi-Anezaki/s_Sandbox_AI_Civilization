import { reserve, type Box } from './boxes.ts';
import { byId, el } from './dom.ts';

/** 出来事の見出し。1文字ずつ現れて、しばらくすると消える。 */

const root = byId('banner');

export function announce(title: string, detail: string, tone = 'transparent'): void {
  const letters = [...title].map((letter, n) => {
    const span = el('span', { 'aria-hidden': 'true' }, letter);
    span.style.setProperty('--n', String(n));
    return span;
  });
  const card = el('div', {}, el('strong', { 'aria-label': title }, ...letters), el('p', {}, detail));
  card.style.setProperty('--tone', tone);
  card.addEventListener('animationend', (event) => {
    if (event.animationName !== 'leave') return;
    card.remove();
    reserve('banner', null);
  });
  root.replaceChildren(card);
  reserve('banner', () => measure(card));
}

/** まわりのぼかし（余白）を除いた、文字だけの範囲 */
function measure(card: HTMLElement): Box {
  const scene = root.parentElement!.getBoundingClientRect();
  const all = card.getBoundingClientRect();
  const { paddingLeft, paddingTop } = getComputedStyle(card);
  const [x, y] = [parseFloat(paddingLeft), parseFloat(paddingTop)];
  return { x: all.x - scene.x + x, y: all.y - scene.y + y, w: all.width - x * 2, h: all.height - y * 2 };
}
