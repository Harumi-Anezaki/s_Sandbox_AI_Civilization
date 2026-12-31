import type { AgentView, Frame, PersonInfo } from '../../shared/protocol.ts';
import { ACTIVITY_NAME, formatClock, GOAL_NAME, JOB_NAME, RESOURCE_NAME } from '../../shared/labels.ts';
import type { Memory, ResourceType, Thought } from '../../shared/types.ts';
import { lookOf } from '../theme.ts';
import { byId, el, mark, setText } from './dom.ts';
import { memoryList } from './memories.ts';

/** 右側のパネル。選んだキャラの状態・目標・思考ログ・信頼度・記憶を出す。 */

const RESOURCES: ResourceType[] = ['food', 'wood', 'stardust'];
const tabs = byId('people');
const root = byId('person');

interface Parts {
  activity: HTMLElement;
  goal: HTMLElement;
  goalMark: HTMLElement;
  reason: HTMLElement;
  hunger: HTMLElement;
  hungerBar: HTMLElement;
  items: Record<ResourceType, HTMLElement>;
  trust: Record<string, { bar: HTMLElement; value: HTMLElement }>;
  thoughts: HTMLElement;
  memories: HTMLElement;
}

let parts: Parts | null = null;
let selected = '';

export function renderTabs(people: PersonInfo[], current: string, onSelect: (id: string) => void): void {
  tabs.replaceChildren(
    ...people.map((p) => {
      const button = el('button', { type: 'button', 'aria-pressed': String(p.id === current) }, el('i', { class: 'dot' }), p.name);
      button.style.setProperty('--coat', lookOf(p.id).coat);
      button.addEventListener('click', () => onSelect(p.id));
      return button;
    }),
  );
}

export function openPerson(info: PersonInfo, people: PersonInfo[], thoughts: Thought[]): void {
  selected = info.id;
  const others = people.filter((p) => p.id !== info.id);
  parts = {
    activity: el('span', { class: 'activity' }),
    goal: el('strong'),
    goalMark: el('span'),
    reason: el('p', { class: 'reason' }),
    hunger: el('span'),
    hungerBar: el('i'),
    items: Object.fromEntries(RESOURCES.map((r) => [r, el('b')])) as Parts['items'],
    trust: Object.fromEntries(others.map((p) => [p.id, { bar: el('i'), value: el('b') }])),
    thoughts: el('ol', { class: 'thoughts' }),
    memories: el('div', { class: 'memories' }, el('p', { class: 'empty' }, '読み込み中…')),
  };
  parts.thoughts.append(...thoughts.toReversed().map(thoughtRow));

  root.style.setProperty('--coat', lookOf(info.id).coat);
  root.replaceChildren(
    el(
      'header', { class: 'who' },
      el('div', {}, el('h1', {}, info.name), el('span', { class: 'job' }, JOB_NAME[info.job]), parts.activity),
      el('p', {}, info.personality),
    ),
    section('今の目標', el('div', { class: 'goal' }, parts.goal, parts.goalMark), parts.reason),
    section(
      '体と持ち物',
      el('div', { class: 'meter' }, el('span', {}, '空腹'), el('span', { class: 'track hunger' }, parts.hungerBar), parts.hunger),
      el('ul', { class: 'items' }, ...RESOURCES.map((r) => el('li', { class: `item-${r}` }, RESOURCE_NAME[r], parts!.items[r]))),
    ),
    section(
      'ほかの人への信頼',
      ...others.map((p) => {
        const row = el('div', { class: 'meter' }, el('span', {}, p.name), el('span', { class: 'track' }, parts!.trust[p.id]!.bar), parts!.trust[p.id]!.value);
        row.style.setProperty('--coat', lookOf(p.id).coat);
        return row;
      }),
    ),
    section('思考ログ', parts.thoughts),
    section('記憶', parts.memories),
  );
}

function section(title: string, ...children: HTMLElement[]): HTMLElement {
  return el('section', {}, el('h2', {}, title), ...children);
}

export function renderPerson(frame: Frame): void {
  const agent = frame.agents.find((a) => a.id === selected);
  if (!agent || !parts) return;
  setText(parts.activity, ACTIVITY_NAME[agent.activity]);
  renderGoal(parts, agent, frame);
  setText(parts.hunger, `${agent.hunger}`);
  parts.hungerBar.style.width = `${agent.hunger}%`;
  parts.hungerBar.classList.toggle('high', agent.hunger >= 80);
  for (const r of RESOURCES) setText(parts.items[r], String(agent.inventory[r]));
  for (const [id, { bar, value }] of Object.entries(parts.trust)) {
    const trust = Math.round(agent.trust[id] ?? 50);
    bar.style.width = `${trust}%`;
    setText(value, String(trust));
  }
}

function renderGoal(p: Parts, agent: AgentView, frame: Frame): void {
  const target = agent.goal.targetId;
  const trust = parts?.trust[target ?? ''];
  const name = target && trust ? nameOf(target) : null;
  setText(p.goal, frame.phase === 'night' ? '朝まで眠る' : name ? `${name}と話す` : GOAL_NAME[agent.goal.kind]);
  setText(p.reason, agent.goal.reason);
  if (p.goalMark.dataset.by !== agent.goal.by) {
    p.goalMark.dataset.by = agent.goal.by;
    p.goalMark.replaceChildren(mark(agent.goal.by));
  }
}

let names = new Map<string, string>();
export function setNames(people: PersonInfo[]): void {
  names = new Map(people.map((p) => [p.id, p.name]));
}
function nameOf(id: string): string {
  return names.get(id) ?? id;
}

export function addThought(agentId: string, thought: Thought): void {
  if (agentId !== selected || !parts) return;
  parts.thoughts.prepend(thoughtRow(thought));
  while (parts.thoughts.children.length > 30) parts.thoughts.lastElementChild!.remove();
}

function thoughtRow(t: Thought): HTMLElement {
  return el('li', {}, el('time', {}, `${t.day}日目 ${formatClock(t.minute)}`), el('span', {}, t.text, mark(t.by)));
}

export function showMemories(agentId: string, memories: Memory[] | null, day: number): void {
  if (agentId !== selected || !parts) return;
  // 開いている要約は、描き直しても開いたままにする
  const open = new Set([...parts.memories.querySelectorAll<HTMLElement>('details[open]')].map((d) => d.dataset.id));
  parts.memories.replaceChildren(
    ...(memories ? memoryList(memories, day) : [el('p', { class: 'empty' }, '記憶を読み込めませんでした')]),
  );
  for (const d of parts.memories.querySelectorAll('details')) d.open = open.has(d.dataset.id);
}
