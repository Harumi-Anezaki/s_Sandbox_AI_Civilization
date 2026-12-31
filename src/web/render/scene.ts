import type { Frame, PersonInfo } from '../../shared/protocol.ts';
import { CAMPFIRE, MAP } from '../../shared/map.ts';
import { drawBubbles } from './bubbles.ts';
import { drawGround } from './ground.ts';
import { drawName, drawPerson, drawSnore, type Figure } from './people.ts';
import { drawCampfire, drawPile, drawScenery } from './scenery.ts';

/** マップ全体の描画。毎秒10回届く位置の間を補って、なめらかに動かす。 */

const BLEND_MS = 130;
const PICK_RADIUS = 30;

interface Mover {
  figure: Figure;
  from: { x: number; y: number };
  to: { x: number; y: number };
  since: number;
}

export class Scene {
  #canvas: HTMLCanvasElement;
  #ctx: CanvasRenderingContext2D;
  #backdrop = document.createElement('canvas');
  #backdropKey = '';
  #movers = new Map<string, Mover>();
  #people = new Map<string, PersonInfo>();
  #frame: Frame | null = null;
  #selected = '';

  constructor(canvas: HTMLCanvasElement, box: HTMLElement, onPick: (id: string) => void) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.#fit(box)).observe(box);
    canvas.addEventListener('click', (event) => {
      const id = this.#at(event);
      if (id) onPick(id);
    });
    canvas.addEventListener('mousemove', (event) => {
      canvas.style.cursor = this.#at(event) ? 'pointer' : 'default';
    });
    requestAnimationFrame((t) => this.#draw(t));
  }

  reset(people: PersonInfo[]): void {
    this.#people = new Map(people.map((p) => [p.id, p]));
    this.#movers.clear();
  }

  select(id: string): void {
    this.#selected = id;
  }

  update(frame: Frame): void {
    this.#frame = frame;
    const now = performance.now();
    for (const a of frame.agents) {
      const info = this.#people.get(a.id);
      if (!info) continue;
      const mover = this.#movers.get(a.id);
      const here = mover ? { x: mover.figure.x, y: mover.figure.y } : { x: a.x, y: a.y };
      this.#movers.set(a.id, {
        figure: {
          id: a.id, name: info.name, job: info.job, facing: a.facing, activity: a.activity, hunger: a.hunger,
          x: here.x, y: here.y, stride: mover?.figure.stride ?? 0, moving: false, selected: a.id === this.#selected,
        },
        from: here,
        to: { x: a.x, y: a.y },
        since: now,
      });
    }
  }

  /** 縦横の比を保ったまま、枠いっぱいに広げる */
  #fit(box: HTMLElement): void {
    const scale = Math.min(box.clientWidth / MAP.width, box.clientHeight / MAP.height);
    if (scale <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    this.#canvas.style.width = `${MAP.width * scale}px`;
    this.#canvas.style.height = `${MAP.height * scale}px`;
    this.#canvas.width = Math.round(MAP.width * scale * ratio);
    this.#canvas.height = Math.round(MAP.height * scale * ratio);
  }

  #at(event: MouseEvent): string | null {
    const rect = this.#canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * MAP.width;
    const y = ((event.clientY - rect.top) / rect.height) * MAP.height;
    let best: string | null = null;
    let nearest = PICK_RADIUS;
    for (const { figure } of this.#movers.values()) {
      const d = Math.hypot(figure.x - x, figure.y - 18 - y);
      if (d < nearest) {
        nearest = d;
        best = figure.id;
      }
    }
    return best;
  }

  #draw(now: number): void {
    requestAnimationFrame((t) => this.#draw(t));
    const frame = this.#frame;
    if (!frame || this.#canvas.width === 0) return;
    const ctx = this.#ctx;
    const time = now / 1000;
    const night = darkness(frame.minute);
    const figures = this.#advance();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.#backdropFor(frame), 0, 0);
    const scale = this.#canvas.width / MAP.width;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    for (const pile of frame.piles) drawPile(ctx, pile, time);
    drawCampfire(ctx, time, night);
    for (const f of figures) drawPerson(ctx, f, time);
    drawNight(ctx, night, time);
    // 名前と吹き出しは、夜でも読めるように、暗くした後で描く
    const zoom = Math.min(1.6, Math.max(1, 0.95 / (this.#canvas.clientWidth / MAP.width)));
    for (const f of figures) drawName(ctx, f, zoom);
    for (const f of figures) if (f.activity === 'sleeping') drawSnore(ctx, f, time);
    const speeches = frame.agents.flatMap((a) => {
      const f = this.#movers.get(a.id)?.figure;
      return a.bubble && f ? [{ id: a.id, x: f.x, y: f.y, bubble: a.bubble }] : [];
    });
    drawBubbles(ctx, speeches, time, zoom);
  }

  #advance(): Figure[] {
    const now = performance.now();
    for (const { figure, from, to, since } of this.#movers.values()) {
      const t = Math.min(1, (now - since) / BLEND_MS);
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const step = Math.hypot(x - figure.x, y - figure.y);
      figure.moving = Math.hypot(to.x - from.x, to.y - from.y) > 0.8;
      figure.stride += step * 0.24;
      figure.selected = figure.id === this.#selected;
      figure.x = x;
      figure.y = y;
    }
    return [...this.#movers.values()].map((m) => m.figure).sort((a, b) => a.y - b.y);
  }

  /** 背景は、大きさか資源の量が変わった時だけ描き直す */
  #backdropFor(frame: Frame): HTMLCanvasElement {
    const { width, height } = this.#canvas;
    const key = [width, height, frame.stocks.food, frame.stocks.wood, frame.crisis, frame.notices.length].join();
    if (key !== this.#backdropKey) {
      this.#backdropKey = key;
      this.#backdrop.width = width;
      this.#backdrop.height = height;
      const ctx = this.#backdrop.getContext('2d')!;
      ctx.setTransform(width / MAP.width, 0, 0, width / MAP.width, 0, 0);
      drawGround(ctx);
      drawScenery(ctx, frame.stocks, frame.crisis, frame.notices.length);
    }
    return this.#backdrop;
  }
}

/** 0:昼 〜 1:真夜中。18時半から暗くなり、朝6時半に明るくなる */
function darkness(minute: number): number {
  if (minute >= 1110) return Math.min(1, (minute - 1110) / 110);
  if (minute < 390) return Math.min(1, (390 - minute) / 90);
  return 0;
}

function drawNight(ctx: CanvasRenderingContext2D, night: number, time: number): void {
  if (night <= 0) return;
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(52, 66, 128, ${0.78 * night})`;
  ctx.fillRect(0, 0, MAP.width, MAP.height);
  ctx.globalCompositeOperation = 'lighter';
  const reach = 190 + Math.sin(time * 5) * 6;
  const glow = ctx.createRadialGradient(CAMPFIRE.x, CAMPFIRE.y - 8, 8, CAMPFIRE.x, CAMPFIRE.y - 8, reach);
  glow.addColorStop(0, `rgba(255, 170, 80, ${0.55 * night})`);
  glow.addColorStop(0.4, `rgba(220, 110, 45, ${0.22 * night})`);
  glow.addColorStop(1, 'rgba(200, 90, 30, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(CAMPFIRE.x - reach, CAMPFIRE.y - reach, reach * 2, reach * 2);
  ctx.globalCompositeOperation = 'source-over';
}
