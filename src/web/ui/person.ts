import type { AgentView, Frame, PersonInfo } from '../../shared/protocol.ts';
import { formatClock, GOAL_NAME, JOB_NAME, RESOURCE_NAME } from '../../shared/labels.ts';
import type { Memory, ResourceType, Thought } from '../../shared/types.ts';
import { css, drawGlow, ellipse, rgb, type Ctx } from '../render/space.ts';
import { lookOf } from '../theme.ts';
import { byId, el, icon, mark, setAttribute, setHidden, setText } from './dom.ts';
import { memoryList } from './memories.ts';
import { Portrait } from './portrait.ts';
import { doingOf } from './words.ts';

/** 右に開く、選んだキャラの心の中。目標・体と持ち物・信頼・思考ログ・記憶を出す。 */

const RESOURCES: ResourceType[] = ['food', 'wood', 'stardust'];
const THOUGHTS_SHOWN = 30;
const HERO = { width: 372, height: 178 } as const;
const root = byId('person');

interface Trust {
  bar: HTMLElement;
  value: HTMLElement;
}

interface Bond {
  id: string;
  portrait: Portrait;
  to: Trust;
  from: Trust;
}

interface Sheet {
  id: string;
  hero: Portrait;
  doing: HTMLElement;
  goal: HTMLElement;
  goalMark: HTMLElement;
  reason: HTMLElement;
  hunger: Trust;
  items: Record<ResourceType, HTMLElement>;
  bonds: Bond[];
  thoughts: HTMLElement;
  memories: HTMLElement;
}

let sheet: Sheet | null = null;
let names = new Map<string, string>();
/** 開いている一覧。ほかの人に切り替えても、同じ一覧を見せ続ける */
let tab: 'thoughts' | 'memories' = 'thoughts';

export function setNames(people: PersonInfo[]): void {
  names = new Map(people.map((p) => [p.id, p.name]));
}
const nameOf = (id: string): string => names.get(id) ?? id;

export function closePerson(): void {
  sheet = null;
  root.replaceChildren();
}

export function openPerson(info: PersonInfo, people: PersonInfo[], thoughts: Thought[]): void {
  const look = lookOf(info.id);
  const seed = people.indexOf(info);
  const bonds = people.filter((p) => p.id !== info.id).map((p): Bond => ({
    id: p.id,
    portrait: new Portrait(p, people.indexOf(p), { width: 46, height: 46, scale: 1.42, x: 22, y: 79 }),
    to: trustBar(),
    from: trustBar(),
  }));
  sheet = {
    id: info.id,
    hero: new Portrait(info, seed, { ...HERO, scale: 4.1, x: info.job === 'storyteller' ? 238 : 268, y: 262 }, (ctx, time) => drawBackdrop(ctx, info.id, time)),
    doing: el('small'),
    goal: el('strong'),
    goalMark: el('span'),
    reason: el('p', { class: 'reason' }),
    hunger: trustBar(),
    items: Object.fromEntries(RESOURCES.map((r) => [r, el('b')])) as Sheet['items'],
    bonds,
    thoughts: el('ol', { class: 'thoughts', id: 'thoughts', role: 'tabpanel', 'aria-label': '思考ログ' }, ...thoughts.toReversed().map(thoughtRow)),
    memories: el('div', { class: 'memories', id: 'memories', role: 'tabpanel', 'aria-label': '記憶' }, el('p', { class: 'empty' }, '読み込み中…')),
  };
  const s = sheet;
  root.style.setProperty('--coat', look.coat);
  root.style.setProperty('--coat-light', look.coatLight);
  root.scrollTop = 0;
  root.replaceChildren(
    el('header', { class: 'hero' }, s.hero.canvas, el('div', {}, el('h2', {}, info.name), el('p', {}, JOB_NAME[info.job]), s.doing)),
    el('p', { class: 'nature' }, info.personality),
    section('今の目標', el('p', { class: 'goal' }, s.goal, s.goalMark), s.reason),
    section(
      '体と持ち物',
      el('div', { class: 'body' }, el('span', {}, '空腹'), track(s.hunger), s.hunger.value),
      el('ul', { class: 'items' }, ...RESOURCES.map((r) => el('li', { class: `item-${r}` }, icon(r), s.items[r], el('small', {}, RESOURCE_NAME[r])))),
    ),
    section('つながり', ...people.filter((p) => p.id !== info.id).map((p, i) => bondRow(p, bonds[i]!))),
    tabs(s),
  );
}

function section(title: string, ...children: HTMLElement[]): HTMLElement {
  return el('section', {}, el('h3', {}, title), ...children);
}

function trustBar(): Trust {
  return { bar: el('i'), value: el('b') };
}
const track = (t: Trust): HTMLElement => el('span', { class: 'track' }, t.bar);

/** 信頼は、こちらからと向こうからの両方を並べる。食い違いが、物語の見どころになるため */
function bondRow(other: PersonInfo, bond: Bond): HTMLElement {
  const row = el(
    'div', { class: 'bond' }, bond.portrait.canvas,
    el('div', {},
      el('p', {}, el('span', {}, `${other.name}への信頼`), track(bond.to), bond.to.value),
      el('p', {}, el('span', {}, `${other.name}からの信頼`), track(bond.from), bond.from.value)),
  );
  const look = lookOf(other.id);
  row.style.setProperty('--coat', look.coat);
  row.style.setProperty('--coat-light', look.coatLight);
  return row;
}

function tabs(s: Sheet): HTMLElement {
  const buttons = ([['thoughts', '思考ログ'], ['memories', '記憶']] as const).map(([id, label]) => {
    const button = el('button', { type: 'button', role: 'tab', 'aria-controls': id }, label);
    button.addEventListener('click', () => {
      tab = id;
      show();
    });
    return { id, button };
  });
  const show = (): void => {
    for (const { id, button } of buttons) setAttribute(button, 'aria-selected', String(id === tab));
    setHidden(s.thoughts, tab !== 'thoughts');
    setHidden(s.memories, tab !== 'memories');
  };
  show();
  return el('section', {}, el('div', { class: 'tabs', role: 'tablist' }, ...buttons.map((b) => b.button)), s.thoughts, s.memories);
}

/** 顔の後ろ。その人の色の空に、光の輪と丘を置く */
function drawBackdrop(ctx: Ctx, id: string, time: number): void {
  const look = lookOf(id);
  const sky = ctx.createLinearGradient(0, 0, HERO.width, 60);
  sky.addColorStop(0, css(rgb(look.coatDark), 0.75));
  sky.addColorStop(1, look.coat);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, HERO.width, HERO.height);
  drawGlow(ctx, rgb('#fff3d6'), 266, 84, 150 + Math.sin(time * 0.8) * 5, 0.5);
  ctx.fillStyle = css(rgb(look.coatDark), 0.55);
  ellipse(ctx, 96, 238, 250, 92);
  ctx.fillStyle = css(rgb(look.coatDark), 0.5);
  ellipse(ctx, 330, 226, 190, 70);
}

/** 毎秒10回届く様子を写す */
export function renderPerson(frame: Frame): void {
  const agent = frame.agents.find((a) => a.id === sheet?.id);
  if (!agent || !sheet) return;
  const s = sheet;
  setText(s.doing, doingOf(agent, frame, nameOf));
  renderGoal(s, agent, frame);
  setText(s.hunger.value, `${agent.hunger}`);
  s.hunger.bar.style.width = `${agent.hunger}%`;
  s.hunger.bar.classList.toggle('high', agent.hunger >= 80);
  for (const r of RESOURCES) setText(s.items[r], String(agent.inventory[r]));
  for (const bond of s.bonds) {
    fill(bond.to, agent.trust[bond.id]);
    fill(bond.from, frame.agents.find((a) => a.id === bond.id)?.trust[agent.id]);
  }
}

function fill(t: Trust, trust = 50): void {
  const value = Math.round(trust);
  t.bar.style.width = `${value}%`;
  setText(t.value, String(value));
}

function renderGoal(s: Sheet, agent: AgentView, frame: Frame): void {
  const { kind, targetId, reason, by } = agent.goal;
  setText(s.goal, agent.activity === 'meeting' ? '村の集まりに出る' : frame.phase === 'night' ? '朝まで眠る' : kind === 'socialize' && targetId ? `${nameOf(targetId)}と話す` : GOAL_NAME[kind]);
  setText(s.reason, frame.phase === 'night' ? '' : reason);
  if (s.goalMark.dataset.by !== by) {
    s.goalMark.dataset.by = by;
    s.goalMark.replaceChildren(mark(by));
  }
}

export function drawPerson(frame: Frame, time: number): void {
  if (!sheet) return;
  for (const { id, portrait } of [{ id: sheet.id, portrait: sheet.hero }, ...sheet.bonds]) {
    const agent = frame.agents.find((a) => a.id === id);
    if (agent) portrait.draw(agent, time);
  }
}

export function addThought(agentId: string, thought: Thought): void {
  if (agentId !== sheet?.id) return;
  sheet.thoughts.prepend(thoughtRow(thought));
  while (sheet.thoughts.children.length > THOUGHTS_SHOWN) sheet.thoughts.lastElementChild!.remove();
}

function thoughtRow(t: Thought): HTMLElement {
  return el('li', {}, el('time', {}, `${t.day}日目 ${formatClock(t.minute)}`), el('span', {}, t.text, mark(t.by)));
}

export function showMemories(agentId: string, memories: Memory[] | null, day: number): void {
  if (agentId !== sheet?.id) return;
  const list = sheet.memories;
  // 開いている要約は、描き直しても開いたままにする
  const open = new Set([...list.querySelectorAll<HTMLElement>('details[open]')].map((d) => d.dataset.id));
  list.replaceChildren(...(memories ? memoryList(memories, day) : [el('p', { class: 'empty' }, '記憶を読み込めませんでした')]));
  for (const d of list.querySelectorAll('details')) d.open = open.has(d.dataset.id);
}
