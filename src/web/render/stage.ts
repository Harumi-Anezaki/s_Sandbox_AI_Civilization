import { CAMPFIRE } from '../../shared/map.ts';
import type { Frame, PersonInfo } from '../../shared/protocol.ts';
import { Camera, type Point, type Safe } from './camera.ts';
import { Crops } from './crops.ts';
import { Crowd } from './crowd.ts';
import { daylightAt, parched, type Daylight } from './daylight.ts';
import { drawLand } from './land.ts';
import { drawCampfire, drawCrystals, drawStrings, LightMap, lampsOf } from './lights.ts';
import { Particles } from './particles.ts';
import { Sky } from './sky.ts';
import { clamp, makeCanvas, TILT, type Ctx } from './space.ts';
import { Stardust } from './stardust.ts';
import { Village, type Item } from './village.ts';
import { drawFall, drawWater } from './water.ts';

/** 眺める画面の全体。空 → 島 → 光 → 灯り → 手前の雲、の順に重ねる。 */

/** 高精細の画面でも、これより細かくは描かない（PC の負担を抑える） */
const MOST_PIXELS = 2_600_000;
const LAND = { x: -60, y: -40, w: 1100, h: 560 } as const;

export class Stage {
  readonly camera = new Camera();
  readonly crowd = new Crowd();
  readonly stardust = new Stardust();
  #canvas: HTMLCanvasElement;
  #ctx: Ctx;
  #world = makeCanvas(1, 1);
  #shadows = makeCanvas(1, 1);
  #land = makeCanvas(1, 1);
  #sky = new Sky();
  #lights = new LightMap();
  #crops = new Crops();
  #particles = new Particles();
  #village: Village;
  #frame: Frame | null = null;
  #ratio = 1;
  #density = 0;
  #size = { width: 1, height: 1 };
  #minute = 0;
  #drought = 0;
  #last = 0;
  #time = 0;
  #stale = true;
  /** 1枚描くたびに呼ぶ。名前や吹き出しの位置合わせに使う */
  onDraw: (day: Daylight, time: number, dt: number) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d', { alpha: false })!;
    this.#village = new Village(daylightAt(720).light);
    this.#village.onTree = (tree, grew) => this.#particles.burst('leaf', tree.x, tree.y * TILT - 34, grew ? 4 : 12, 60);
    this.crowd.onStrike = (p) => this.#particles.burst('chip', p.x + 24 * p.facing, p.y * TILT - 12, p.tool === 'axe' ? 5 : 3, 90);
    this.stardust.onLand = (pile) => this.#particles.burst('glint', pile.x, pile.y * TILT - 6, 34, 190);
    requestAnimationFrame((t) => this.#draw(t));
  }

  reset(people: PersonInfo[], frame: Frame): void {
    this.crowd.reset(people);
    this.stardust.reset();
    this.#minute = frame.minute;
    this.#drought = frame.crisis ? 1 : 0;
    this.#stale = true;
    this.update(frame);
  }

  update(frame: Frame): void {
    this.#frame = frame;
    this.crowd.update(frame, this.#time);
    this.stardust.update(frame, this.#time);
  }

  resize(width: number, height: number, safe: Safe): void {
    this.#size = { width, height };
    this.#ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / Math.max(1, width * height)));
    const [w, h] = [Math.round(width * this.#ratio), Math.round(height * this.#ratio)];
    // 大きさを入れ直すと絵が消えるので、文字の部品が開閉しただけの時は触らない
    if (this.#canvas.width !== w || this.#canvas.height !== h) {
      this.#canvas.width = w;
      this.#canvas.height = h;
      this.#canvas.style.width = `${width}px`;
      this.#canvas.style.height = `${height}px`;
    }
    this.camera.layout(safe);
    this.#paintLand();
  }

  pick(point: Point): string | null {
    return this.crowd.at(this.camera.toPlane(point));
  }

  /** 地面は、寄った時にもぼやけない細かさで1回だけ描いて、使い回す */
  #paintLand(): void {
    const density = clamp(this.camera.fit * this.#ratio * 1.5, 1.4, 2.8);
    // 描き直しには 0.1 秒ほどかかるので、今の絵で足りる間は使い続ける
    if (density < this.#density * 1.15 && density > this.#density * 0.5) return;
    this.#density = density;
    const [canvas, ctx] = this.#land;
    canvas.width = Math.ceil(LAND.w * density);
    canvas.height = Math.ceil(LAND.h * density);
    ctx.setTransform(density, 0, 0, density, -LAND.x * density, -LAND.y * density);
    drawLand(ctx);
    this.#stale = true;
  }

  /** 平面の座標で描けるように、カメラを合わせる */
  #place(ctx: Ctx, scale = 1): void {
    const k = this.camera.scale * this.#ratio * scale;
    const origin = this.camera.toScreen({ x: 0, y: 0 });
    ctx.setTransform(k, 0, 0, k, origin.x * this.#ratio * scale, origin.y * this.#ratio * scale);
  }

  #draw(now: number): void {
    requestAnimationFrame((t) => this.#draw(t));
    const dt = Math.min(0.05, (now - this.#last) / 1000);
    this.#last = now;
    const frame = this.#frame;
    if (!frame || this.#size.width < 2) return;
    this.#time += dt;
    const time = this.#time;
    this.#minute = follow(this.#minute, frame.minute, dt);
    this.#drought += ((frame.crisis ? 1 : 0) - this.#drought) * Math.min(1, dt * 1.4);
    const day = parched(daylightAt(this.#minute), this.#drought);
    // 止まっている間は、花びらや火の粉も止める
    const flow = frame.paused ? 0 : dt;
    this.camera.step(dt);
    this.crowd.step(time);
    this.#village.update(frame, dt);
    this.#village.relight(day.light, this.#density, this.#stale);
    this.#stale = false;
    this.#particles.step(flow, day.night, this.#drought);

    const ctx = this.#ctx;
    const { width, height } = this.#size;
    const drift = this.camera.drift;
    ctx.setTransform(this.#ratio, 0, 0, this.#ratio, 0, 0);
    this.#sky.drawBehind(ctx, width, height, day, this.#minute, time, drift);

    this.#drawWorld(frame, day, time);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const staff = this.crowd.staffLamp;
    this.#lights.compose(ctx, this.#world[0], day.ambient, lampsOf(frame, day, time, staff, this.stardust.falling), (c) => this.#place(c));

    this.#place(ctx);
    drawCrystals(ctx, day.night, time);
    drawStrings(ctx, day.night, time);
    this.stardust.drawPiles(ctx, frame.piles, day.night, time);
    this.#lights.drawHalos(ctx, day.night, staff, time);
    this.#particles.drawGlowing(ctx, day.night, time);
    ctx.setTransform(this.#ratio, 0, 0, this.#ratio, 0, 0);
    this.#sky.drawFront(ctx, width, height, day, time, drift, clamp(1.6 - this.camera.zoom * 0.7));
    this.#place(ctx);
    this.stardust.drawMeteors(ctx, time);
    this.onDraw(day, time, dt);
  }

  /** 光を掛ける前の、島の上のものすべて */
  #drawWorld(frame: Frame, day: Daylight, time: number): void {
    const [canvas, ctx] = this.#world;
    if (canvas.width !== this.#canvas.width || canvas.height !== this.#canvas.height) {
      canvas.width = this.#canvas.width;
      canvas.height = this.#canvas.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.#place(ctx);
    this.#village.drawCliff(ctx);
    drawFall(ctx, day, time);
    ctx.drawImage(this.#land[0], LAND.x, LAND.y, LAND.w, LAND.h);
    drawWater(ctx, day, time);
    this.#drawShadows(ctx, day);
    this.crowd.drawRing(ctx, time);

    const people = this.crowd.people;
    const hides = (item: Item): boolean =>
      people.some((p) => p.y < item.y && Math.abs(p.x - item.x) < item.model.halfWidth * item.scale * 0.8 && item.y * TILT - item.model.height * item.scale < p.y * TILT - 8);
    const layers = [
      ...this.#village.layers(time, day.night, hides),
      ...this.#crops.layers(frame.stocks.food, frame.crisis, time, people),
      ...this.crowd.layers(time, day.light),
      { y: CAMPFIRE.y, draw: (c: Ctx): void => drawCampfire(c, day.night, time) },
    ].sort((a, b) => a.y - b.y);
    for (const layer of layers) layer.draw(ctx);
    this.#particles.drawLit(ctx);
  }

  /** 影は別の絵にまとめてから重ねる。1つずつ重ねると、重なった所だけ濃くなってしまう */
  #drawShadows(world: Ctx, day: Daylight): void {
    const [canvas, ctx] = this.#shadows;
    const [w, h] = [Math.ceil(this.#canvas.width / 2), Math.ceil(this.#canvas.height / 2)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.#place(ctx, 0.5);
    this.#village.drawShadows(ctx);
    this.crowd.drawShadows(ctx, day.light);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#17204d';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    world.save();
    world.setTransform(1, 0, 0, 1, 0, 0);
    // 島の外（空）には影を落とさない
    world.globalCompositeOperation = 'source-atop';
    world.globalAlpha = day.shadow;
    world.drawImage(canvas, 0, 0, this.#canvas.width, this.#canvas.height);
    world.restore();
  }
}

/** 時計を、届いた時刻へなめらかに近づける。真夜中をまたぐ時は、近い方へ回る */
function follow(now: number, target: number, dt: number): number {
  const gap = ((target - now + 2160) % 1440) - 720;
  if (Math.abs(gap) > 240) return target;
  return (now + gap * Math.min(1, dt * 7) + 1440) % 1440;
}
