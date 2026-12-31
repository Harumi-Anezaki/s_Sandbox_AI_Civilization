import { JOB_NAME } from '../../shared/labels.ts';
import type { Frame, PersonInfo } from '../../shared/protocol.ts';
import { lookOf } from '../theme.ts';
import { byId, el, setAttribute, setText } from './dom.ts';
import { Portrait } from './portrait.ts';
import { doingOf, isPondered } from './words.ts';

/** 下に並ぶ5人。顔・今していること・満腹度を出し、押すとその人の心の中を開く。 */

const PIPS = 5;

interface Cell {
  info: PersonInfo;
  button: HTMLButtonElement;
  portrait: Portrait;
  doing: HTMLElement;
  meal: HTMLElement;
  pips: HTMLElement[];
}

const root = byId('people');
let cells: Cell[] = [];

export function buildCast(people: PersonInfo[], onSelect: (id: string) => void): void {
  cells = people.map((info, seed) => {
    // 語り部は、つえの灯りが名前に重ならないように、少し左へ寄せる
    const portrait = new Portrait(info, seed, { width: 104, height: 118, scale: 2.35, x: info.job === 'storyteller' ? 37 : 47, y: 139 });
    const doing = el('span', { class: 'doing' });
    const pips = Array.from({ length: PIPS }, () => el('i'));
    const meal = el('span', { class: 'pips', role: 'img' }, ...pips);
    const words = el('span', { class: 'words' }, el('span', { class: 'who' }, el('b', {}, info.name), el('small', {}, JOB_NAME[info.job])), meal, doing);
    const button = el('button', { type: 'button', 'data-id': info.id, 'aria-pressed': 'false' }, portrait.canvas, words);
    const look = lookOf(info.id);
    button.style.setProperty('--coat', look.coat);
    button.style.setProperty('--coat-light', look.coatLight);
    button.addEventListener('click', () => onSelect(info.id));
    return { info, button, portrait, doing, meal, pips };
  });
  root.replaceChildren(...cells.map((c) => c.button));
}

export function renderCast(frame: Frame, selected: string | null): void {
  const nameOf = (id: string): string => cells.find((c) => c.info.id === id)?.info.name ?? id;
  for (const { info, button, doing, meal, pips } of cells) {
    const agent = frame.agents.find((a) => a.id === info.id);
    if (!agent) continue;
    const pondered = isPondered(info, frame) && agent.activity !== 'talking' && agent.activity !== 'waiting';
    setText(doing, pondered ? '次の行動を考え中…' : doingOf(agent, frame, nameOf));
    setAttribute(button, 'aria-pressed', String(info.id === selected));
    button.classList.toggle('hungry', agent.hunger >= 80);
    button.classList.toggle('thinking', pondered);
    const full = Math.ceil(((100 - agent.hunger) / 100) * PIPS);
    setAttribute(meal, 'aria-label', `満腹度 ${PIPS}段階の${full}`);
    pips.forEach((pip, i) => pip.classList.toggle('full', i < full));
  }
}

export function drawCast(frame: Frame, time: number): void {
  for (const { info, portrait } of cells) {
    const agent = frame.agents.find((a) => a.id === info.id);
    if (agent) portrait.draw(agent, time);
  }
}
