import './style.css';
import type { Command, Frame, PersonInfo } from '../shared/protocol.ts';
import type { Thought } from '../shared/types.ts';
import { connect, fetchMemories, send } from './connection.ts';
import { Scene } from './render/scene.ts';
import { byId, setText } from './ui/dom.ts';
import { addLog, resetLog } from './ui/log.ts';
import { addThought, openPerson, renderPerson, renderTabs, setNames, showMemories } from './ui/person.ts';
import { renderStatus } from './ui/status.ts';

/** 画面の起動。届いたデータを各部品に渡し、操作をサーバーへ送る。 */

const MEMORY_REFRESH_MS = 400;

let people: PersonInfo[] = [];
let thoughts: Record<string, Thought[]> = {};
let frame: Frame | null = null;
let selected = '';
let connected = false;
let memoryTimer: ReturnType<typeof setTimeout> | null = null;

const scene = new Scene(byId<HTMLCanvasElement>('map'), byId('map-box'), select);
const problem = byId('problem');
const crisis = byId<HTMLButtonElement>('crisis');

function select(id: string): void {
  const info = people.find((p) => p.id === id);
  if (!info) return;
  selected = id;
  scene.select(id);
  renderTabs(people, id, select);
  openPerson(info, people, thoughts[id] ?? []);
  if (frame) renderPerson(frame);
  void loadMemories();
}

async function loadMemories(): Promise<void> {
  const id = selected;
  const memories = await fetchMemories(id);
  showMemories(id, memories, frame?.day ?? 1);
}

function show(next: Frame): void {
  frame = next;
  scene.update(next);
  renderStatus(next, connected);
  renderPerson(next);
  crisis.disabled = next.crisis;
  setText(crisis, next.crisis ? '食料危機の最中' : '食料危機');
}

connect(
  {
    hello: (hello) => {
      people = hello.people;
      thoughts = hello.thoughts;
      setNames(people);
      scene.reset(people);
      resetLog(hello.logs);
      show(hello.frame);
      select(people.some((p) => p.id === selected) ? selected : (people[0]?.id ?? ''));
    },
    frame: show,
    thought: ({ agentId, thought }) => {
      thoughts[agentId] = [...(thoughts[agentId] ?? []), thought].slice(-30);
      addThought(agentId, thought);
    },
    log: addLog,
    memory: ({ agentId }) => {
      if (agentId !== selected || memoryTimer) return;
      memoryTimer = setTimeout(() => {
        memoryTimer = null;
        void loadMemories();
      }, MEMORY_REFRESH_MS);
    },
  },
  (link) => {
    connected = link;
    if (frame) renderStatus(frame, connected);
  },
);

async function act(command: Command): Promise<boolean> {
  const reason = await send(command);
  setText(problem, reason ?? '');
  return reason === null;
}

byId('pause').addEventListener('click', () => void act({ type: frame?.paused ? 'resume' : 'pause' }));
byId('continue').addEventListener('click', () => void act({ type: 'resume' }));
byId('extend').addEventListener('click', () => void act({ type: 'extend' }));
crisis.addEventListener('click', () => void act({ type: 'crisis' }));
byId('stardust').addEventListener('click', () => void act({ type: 'stardust' }));
byId('restart').addEventListener('click', () => {
  if (confirm('新しい世界を始めますか？\n今の世界は、日時の付いたファイルとして data フォルダに残ります。')) void act({ type: 'restart' });
});
byId<HTMLFormElement>('rumor').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = byId<HTMLInputElement>('rumor-text');
  if (await act({ type: 'notice', text: input.value })) input.value = '';
});
