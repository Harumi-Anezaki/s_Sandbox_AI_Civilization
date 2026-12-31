import '@fontsource/zen-antique/japanese-400.css';
import '@fontsource/zen-kaku-gothic-new/japanese-500.css';
import '@fontsource/zen-kaku-gothic-new/japanese-700.css';
import './style/base.css';
import './style/scene.css';
import './style/hud.css';
import './style/sheet.css';
import type { Command, Frame, PersonInfo } from '../shared/protocol.ts';
import { motionText } from '../shared/labels.ts';
import { describePlace } from '../shared/map.ts';
import type { Thought } from '../shared/types.ts';
import { connect, fetchMemories, send } from './connection.ts';
import { Cameraman } from './render/cameraman.ts';
import type { Daylight } from './render/daylight.ts';
import { clamp, mixRgb, rgb, TILT } from './render/space.ts';
import { Stage } from './render/stage.ts';
import { announce } from './ui/banner.ts';
import { remeasure } from './ui/boxes.ts';
import { buildCast, drawCast, renderCast } from './ui/cast.ts';
import { bindControls, renderControls } from './ui/controls.ts';
import { renderCouncil, renderLaws } from './ui/council.ts';
import { byId, setHidden, setText } from './ui/dom.ts';
import { addLog, resetLog } from './ui/log.ts';
import { addThought, closePerson, drawPerson, openPerson, renderPerson, setNames, showMemories } from './ui/person.ts';
import { renderStatus } from './ui/status.ts';
import { clearSubtitles, sayInMind, stepSubtitle } from './ui/subtitle.ts';
import { Tags } from './ui/tags.ts';
import { happeningsBetween, kanji, type Happening } from './ui/words.ts';

/** 画面の起動。届いたデータを各部品に渡し、操作をサーバーへ送る。 */

const MEMORY_REFRESH_MS = 400;
/** 顔の絵は小さいので、島より粗い間隔で描き直す */
const PORTRAIT_SECONDS = 1 / 14;
const NARROW = 820;
/** 始まりに、この枚数だけ続けてなめらかに描けたら、絵を焼き終えたとみなす */
const CALM_FRAMES = 6;
/** 遅い PC でも、これ以上は待たずに始める */
const LONGEST_WAIT_MS = 4000;
/** 始まりの題名が出ている間は、字幕を待たせる */
const TITLE_SECONDS = 4.6;

let people: PersonInfo[] = [];
let thoughts: Record<string, Thought[]> = {};
let frame: Frame | null = null;
let selected: string | null = null;
let connected = false;
let memoryTimer: ReturnType<typeof setTimeout> | null = null;
let safe = { left: 0, top: 0, right: 0, bottom: 0 };
let portraitsAt = 0;
let sky = '';
let near = '';

const box = byId('map-box');
const stage = new Stage(byId<HTMLCanvasElement>('map'));
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const cameraman = new Cameraman(stage.camera, stage.crowd, () => reducedMotion.matches);
const tags = new Tags(stage);

/** 島を、文字の部品に隠れない場所へ収める */
function layout(): void {
  const { clientWidth: w, clientHeight: h } = box;
  const veiled = document.body.classList.contains('veiled');
  const narrow = window.innerWidth <= NARROW;
  if (veiled || narrow) safe = { left: 16, top: narrow ? 70 : 30, right: w - 16, bottom: h - 24 };
  else safe = { left: w <= 1100 ? 244 : 316, top: 52, right: selected ? w - 408 : w - 24, bottom: h - 128 };
  stage.resize(w, h, safe);
  document.documentElement.style.setProperty('--free-left', `${safe.left}px`);
  document.documentElement.style.setProperty('--free-right', `${w - safe.right}px`);
  remeasure();
}

function select(id: string | null): void {
  const info = people.find((p) => p.id === id) ?? null;
  // もう一度押したら閉じる
  const next = info && info.id !== selected ? info : null;
  if (next === null && selected === null) return;
  selected = next?.id ?? null;
  stage.crowd.select(selected);
  cameraman.selected = selected;
  if (next && cameraman.mode === 'free') cameraman.mode = 'auto';
  setHidden(byId('sheet'), !next);
  if (next) openPerson(next, people, thoughts[next.id] ?? []);
  else closePerson();
  portraitsAt = 0;
  layout();
  if (!frame) return;
  renderPerson(frame);
  renderCast(frame, selected);
  if (next) void loadMemories();
}

async function loadMemories(): Promise<void> {
  const id = selected;
  if (id) showMemories(id, await fetchMemories(id), frame?.day ?? 1);
}

function show(next: Frame): void {
  const news = frame ? happeningsBetween(frame, next) : [];
  frame = next;
  stage.update(next);
  tags.update(next);
  renderStatus(next, connected);
  renderControls(next);
  renderLaws(next, nameOf);
  renderCouncil(next.council, nameOf);
  renderCast(next, selected);
  renderPerson(next);
  box.classList.toggle('resting', next.paused !== null);
  // 眠っている人の、昼間の考えは出さない
  if (next.phase === 'night') clearSubtitles();
  for (const happening of news) react(happening, next);
}

const nameOf = (id: string): string => people.find((p) => p.id === id)?.name ?? id;

function react(happening: Happening, now: Frame): void {
  switch (happening.kind) {
    case 'morning':
      return announce(`${kanji(happening.day)}日目`, happening.day === now.maxDays ? '最後の一日が始まる' : `森の木材 ${now.stocks.wood}　畑の食料 ${now.stocks.food}`, '#ffd9a0');
    case 'crisis':
      cameraman.cue({ x: 205, y: 306, zoom: 1.45, seconds: 4.6 }, time);
      return announce('食料危機', '畑の作物が枯れた。しばらく、ほとんど育たない', '#ff8a5c');
    case 'stardust':
      cameraman.cue({ x: happening.x, y: happening.y * TILT - 20, zoom: 1.5, seconds: 4.4 }, time);
      return announce('星が降る', `${describePlace(happening)}に、星のかけらが落ちた`, '#8fd0ff');
    case 'notice':
      cameraman.cue({ x: 570, y: 262 * TILT - 20, zoom: 1.9, seconds: 4.2 }, time);
      return announce('噂が貼られた', `「${happening.text}」`, '#ffe3a3');
    case 'council':
      return announce('村の集まり', `${nameOf(happening.proposerId)}が、村の掟を提案する`, '#ffc27a');
    case 'verdict': {
      const text = `${motionText(happening.motion)}（賛成${happening.yes}・反対${happening.no}）`;
      return announce(happening.passed ? '掟が決まった' : '通らなかった', text, happening.passed ? '#ffd27a' : '#9db4e8');
    }
  }
}

/** 始まりの演出を待っている間だけ、値が入る。最初の1枚は、木や地面を焼くので1秒ほど止まる */
let opening: { since: number; calm: number; lettered: boolean } | null = { since: 0, calm: 0, lettered: false };
let titleUntil = Infinity;
void document.fonts.ready.then(() => opening && (opening.lettered = true));

function open(now: number, dt: number): void {
  if (!opening) return;
  opening.since ||= performance.now();
  opening.calm = dt < 1 / 29 ? opening.calm + 1 : 0;
  const ready = opening.calm >= CALM_FRAMES && opening.lettered;
  if (!ready && performance.now() - opening.since < LONGEST_WAIT_MS) return;
  opening = null;
  titleUntil = now + TITLE_SECONDS;
  document.body.classList.remove('opening');
  cameraman.open(now);
  announce('箱庭文明', '空に浮かぶ島で、5人が暮らしている', '#ffd9a0');
}

let time = 0;
stage.onDraw = (day, now, dt) => {
  time = now;
  if (!frame) return;
  open(now, dt);
  cameraman.step(frame, now);
  tags.place(safe);
  if (!frame.paused && now > titleUntil) stepSubtitle(now);
  if (now - portraitsAt < PORTRAIT_SECONDS) return;
  portraitsAt = now;
  drawCast(frame, now);
  drawPerson(frame, now);
  tint(day);
  blend(stage.camera.zoom);
};

/** 文字の下地を、今の空に合わせた暗い色にする */
function tint(day: Daylight): void {
  const dark = mixRgb(day.top, rgb('#0a1030'), 0.58).map((c) => Math.round(c / 2) * 2).join(' ');
  if (dark === sky) return;
  sky = dark;
  document.documentElement.style.setProperty('--sky', dark);
}

/** 島に寄ると、文字の後ろが細かい絵になって読みにくいので、下地を濃くする */
function blend(zoom: number): void {
  const strength = clamp((zoom - 1) / 0.5).toFixed(2);
  if (strength === near) return;
  near = strength;
  document.documentElement.style.setProperty('--near', strength);
}

connect(
  {
    hello: (hello) => {
      people = hello.people;
      thoughts = hello.thoughts;
      const reopened = people.some((p) => p.id === selected) ? selected : null;
      frame = null;
      setNames(people);
      buildCast(people, select);
      tags.reset(people);
      clearSubtitles();
      resetLog(hello.logs, people);
      stage.reset(people, hello.frame);
      select(null);
      show(hello.frame);
      select(reopened);
    },
    frame: show,
    thought: ({ agentId, thought }) => {
      thoughts[agentId] = [...(thoughts[agentId] ?? []), thought].slice(-30);
      addThought(agentId, thought);
      const person = people.find((p) => p.id === agentId);
      if (person) sayInMind(person, thought);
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
    else if (!link) setText(byId('waiting'), 'サーバーにつながりません。起動しているか確かめてください。自動でつなぎ直します');
  },
);

async function act(command: Command): Promise<boolean> {
  const reason = await send(command);
  setText(byId('problem'), reason ?? '');
  return reason === null;
}

bindControls(stage, cameraman, { act, frame: () => frame, select, layout });
new ResizeObserver(layout).observe(box);
layout();
