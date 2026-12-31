import type { Command, Frame } from '../../shared/protocol.ts';
import type { Cameraman, CameraMode } from '../render/cameraman.ts';
import type { Stage } from '../render/stage.ts';
import { byId, setAttribute, setHidden, setIcon, setText } from './dom.ts';

/** ボタン・キー・マウスの操作。世界を変える操作は、すべて act を通してサーバーへ送る。 */

interface Hooks {
  act: (command: Command) => Promise<boolean>;
  frame: () => Frame | null;
  select: (id: string | null) => void;
  /** 文字を隠した・戻した */
  layout: () => void;
}

/** マウスがこの時間止まったら、眺めているとみなして操作の部品を隠す */
const IDLE_MS = 5000;
/** これより小さい動きは、つかんだのではなく、押したとみなす */
const DRAG_FROM = 5;
const MODE_NAME: Record<CameraMode, string> = { auto: 'おまかせ', whole: '島全体', free: '手動' };

const map = byId<HTMLCanvasElement>('map');
const crisis = byId<HTMLButtonElement>('crisis');
const rumor = byId<HTMLFormElement>('rumor');
const rumorText = byId<HTMLInputElement>('rumor-text');
const rumorOpen = byId<HTMLButtonElement>('rumor-open');
const menu = byId<HTMLDetailsElement>('menu');

export function renderControls(frame: Frame): void {
  crisis.disabled = frame.crisis;
  setText(byId('crisis-label'), frame.crisis ? '危機の最中' : '食料危機');
}

export function bindControls(stage: Stage, cameraman: Cameraman, hooks: Hooks): void {
  bindWorld(hooks);
  bindRumor(hooks);
  bindView(cameraman, hooks);
  bindMap(stage, cameraman, hooks);
  bindIdle();
}

function bindWorld({ act, frame }: Hooks): void {
  byId('pause').addEventListener('click', () => void act({ type: frame()?.paused ? 'resume' : 'pause' }));
  byId('continue').addEventListener('click', () => void act({ type: 'resume' }));
  byId('extend').addEventListener('click', () => void act({ type: 'extend' }));
  crisis.addEventListener('click', () => void act({ type: 'crisis' }));
  byId('stardust').addEventListener('click', () => void act({ type: 'stardust' }));
  byId('restart').addEventListener('click', () => {
    menu.open = false;
    if (confirm('新しい世界を始めますか？\n今の世界は、日時の付いたファイルとして data フォルダに残ります。')) void act({ type: 'restart' });
  });
}

function openRumor(open: boolean): void {
  setHidden(rumor, !open);
  setAttribute(rumorOpen, 'aria-expanded', String(open));
  if (open) rumorText.focus();
}

function bindRumor({ act }: Hooks): void {
  rumorOpen.addEventListener('click', () => openRumor(rumor.hidden !== false));
  rumor.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!(await act({ type: 'notice', text: rumorText.value }))) return;
    rumorText.value = '';
    openRumor(false);
  });
}

function bindView(cameraman: Cameraman, hooks: Hooks): void {
  const camera = byId('camera');
  const showMode = (mode: CameraMode): void => {
    setIcon(camera.querySelector('svg')!, mode === 'whole' ? 'island' : 'camera');
    setText(byId('camera-mode'), MODE_NAME[mode]);
    setAttribute(camera, 'title', mode === 'auto' ? 'カメラ：会話や出来事に寄る。押すと、島全体を映し続ける' : 'カメラ：押すと、おまかせに戻る');
    setAttribute(camera, 'aria-label', `カメラ：${MODE_NAME[mode]}`);
  };
  cameraman.onMode = showMode;
  showMode(cameraman.mode);
  camera.addEventListener('click', () => (cameraman.mode = cameraman.mode === 'auto' ? 'whole' : 'auto'));

  const veil = (): void => {
    document.body.classList.toggle('veiled');
    hooks.layout();
  };
  const widen = (): void => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  byId('veil').addEventListener('click', veil);
  byId('wide').addEventListener('click', widen);
  byId('sheet-close').addEventListener('click', () => hooks.select(null));

  document.addEventListener('keydown', (event) => {
    // 押しっぱなしで、隠す・戻すを繰り返さない
    if (event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      if (document.body.classList.contains('veiled')) veil();
      else if (menu.open) menu.open = false;
      else if (!rumor.hidden) {
        openRumor(false);
        rumorOpen.focus();
      } else hooks.select(null);
    }
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === 'h' || event.key === 'H') veil();
    if (event.key === 'f' || event.key === 'F') widen();
  });
  document.addEventListener('pointerdown', (event) => {
    if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
  });
}

/** 島の絵の上：押すとキャラを選び、つかむと動かし、ホイールで寄る */
function bindMap(stage: Stage, cameraman: Cameraman, hooks: Hooks): void {
  let from: { x: number; y: number } | null = null;
  let dragging = false;
  const at = (event: MouseEvent): { x: number; y: number } => {
    const box = map.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  map.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    from = at(event);
    dragging = false;
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', (event) => {
    const now = at(event);
    if (!from) {
      map.style.cursor = stage.pick(now) ? 'pointer' : 'grab';
      return;
    }
    const [dx, dy] = [now.x - from.x, now.y - from.y];
    if (!dragging && Math.hypot(dx, dy) < DRAG_FROM) return;
    dragging = true;
    map.style.cursor = 'grabbing';
    cameraman.drag(dx, dy);
    from = now;
  });
  map.addEventListener('pointerup', (event) => {
    if (from && !dragging) hooks.select(stage.pick(at(event)));
    from = null;
  });
  map.addEventListener('pointercancel', () => (from = null));
  map.addEventListener('wheel', (event) => {
    event.preventDefault();
    cameraman.zoomAt(at(event), Math.exp(-clampWheel(event) * 0.0016));
  }, { passive: false });
}

/** マウスによって1目盛りの大きさがまちまちなので、そろえる */
function clampWheel(event: WheelEvent): number {
  const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
  return Math.max(-180, Math.min(180, pixels));
}

function bindIdle(): void {
  let timer = 0;
  const rest = (): void => {
    // ボタンが消えた分だけ、LLM の表示を右へ寄せる
    document.documentElement.style.setProperty('--tools', `${byId('tools').offsetWidth + 14}px`);
    document.body.classList.add('idle');
  };
  const wake = (): void => {
    document.body.classList.remove('idle');
    window.clearTimeout(timer);
    timer = window.setTimeout(rest, IDLE_MS);
  };
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']) document.addEventListener(type, wake, { passive: true });
  wake();
}
