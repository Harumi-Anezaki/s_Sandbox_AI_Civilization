import { CAMPFIRE } from '../../shared/map.ts';
import type { Frame } from '../../shared/protocol.ts';
import type { Daylight } from './daylight.ts';
import { CRYSTALS } from './island.ts';
import { LANTERN_FLAME, POLE_TOP } from './models/props.ts';
import { css, drawGlow, ellipse, makeCanvas, RISE, rgb, TILT, type Ctx, type Rgb } from './space.ts';
import { isLit, LANTERNS, POLES } from './village.ts';

/**
 * 灯り。島の絵に「光の色の絵」を掛け合わせて、夜の暗さと、灯りのまわりの明るさを一度に作る。
 * 上から明るい色を重ねるだけだと、もやがかかったように見えてしまう。
 */

interface Lamp {
  /** 斜めから見た平面の座標 */
  x: number;
  y: number;
  reach: number;
  color: Rgb;
  power: number;
}

const FIRE = rgb('#ffa04a');
const WARM = rgb('#ffb768');
const STAR = rgb('#9fc4ff');

export function lampsOf(frame: Frame, day: Daylight, time: number, staff: { x: number; y: number } | null, hidden: Set<number>): Lamp[] {
  const { night } = day;
  const lamps: Lamp[] = [];
  if (night > 0.02) {
    const flicker = 1 + Math.sin(time * 9) * 0.035 + Math.sin(time * 14.3 + 1) * 0.03;
    lamps.push({ x: CAMPFIRE.x, y: CAMPFIRE.y * TILT - 14, reach: 285 * flicker, color: FIRE, power: night });
    LANTERNS.forEach((l, i) => {
      if (isLit(i, night)) lamps.push({ x: l.x, y: l.y * TILT - LANTERN_FLAME * RISE, reach: 104, color: WARM, power: 0.85 });
    });
    for (const x of [735, 812, 889]) lamps.push({ x, y: 118 * TILT - 30, reach: 128, color: WARM, power: night * 0.7 });
    if (staff) lamps.push({ ...staff, reach: 74, color: WARM, power: night * 0.8 });
    for (const c of CRYSTALS) lamps.push({ x: c.x, y: c.y, reach: 58, color: STAR, power: night * 0.75 });
  }
  for (const pile of frame.piles) {
    if (!hidden.has(pile.id)) lamps.push({ x: pile.x, y: pile.y * TILT - 6, reach: 92, color: STAR, power: 0.25 + night * 0.4 });
  }
  return lamps;
}

/** 地面に落ちる光は、斜めから見る分だけ平たい */
const ROUND = 0.82;

export class LightMap {
  #canvas: HTMLCanvasElement;
  #ctx: Ctx;

  constructor() {
    [this.#canvas, this.#ctx] = makeCanvas(1, 1);
  }

  /** world（透明な所のある島の絵）に光を掛けて、target に重ねる */
  compose(target: Ctx, world: HTMLCanvasElement, ambient: Rgb, lamps: Lamp[], place: (ctx: Ctx) => void): void {
    target.drawImage(world, 0, 0);
    if (ambient.every((v) => v > 251)) return;
    const ctx = this.#ctx;
    if (this.#canvas.width !== world.width || this.#canvas.height !== world.height) {
      this.#canvas.width = world.width;
      this.#canvas.height = world.height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'copy';
    ctx.fillStyle = css(ambient);
    ctx.fillRect(0, 0, world.width, world.height);
    ctx.globalCompositeOperation = 'lighter';
    place(ctx);
    for (const l of lamps) drawGlow(ctx, l.color, l.x, l.y, l.reach, l.power, ROUND);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    // 島のない所（空）まで暗くしないように、島の形に切り抜く
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(world, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    target.globalCompositeOperation = 'multiply';
    target.drawImage(this.#canvas, 0, 0);
    target.globalCompositeOperation = 'source-over';
  }

  /** 灯りそのものの、にじんだ光。暗くした後に重ねる */
  drawHalos(ctx: Ctx, night: number, staff: { x: number; y: number } | null, time: number): void {
    ctx.globalCompositeOperation = 'lighter';
    if (night > 0.02) {
      LANTERNS.forEach((l, i) => {
        if (isLit(i, night)) drawGlow(ctx, WARM, l.x, l.y * TILT - LANTERN_FLAME * RISE, 27, 0.6);
      });
      if (staff) drawGlow(ctx, WARM, staff.x, staff.y, 22, night * 0.8);
      drawGlow(ctx, FIRE, CAMPFIRE.x, CAMPFIRE.y * TILT - 14, 96, night * (0.5 + Math.sin(time * 9) * 0.04), ROUND);
      for (const c of CRYSTALS) drawGlow(ctx, STAR, c.x, c.y, 26, night * 0.75);
      for (const bulb of bulbs(time)) drawGlow(ctx, WARM, bulb.x, bulb.y, 13, night * 0.85);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

/** 市場の柱の間に張った線と、そこに下がる電球の位置 */
function bulbs(time: number): { x: number; y: number }[] {
  return strings(time).flatMap(({ points }) => points.slice(1, -1));
}

function strings(time: number): { points: { x: number; y: number }[] }[] {
  const top = (p: { x: number; y: number }) => ({ x: p.x, y: p.y * TILT - POLE_TOP * RISE });
  return ([[0, 1], [3, 2], [0, 3], [1, 2]] as const).map(([a, b], n) => {
    const [from, to] = [top(POLES[a]), top(POLES[b])];
    const count = n < 2 ? 9 : 5;
    const sag = n < 2 ? 20 : 11;
    return {
      points: Array.from({ length: count + 1 }, (_, i) => {
        const t = i / count;
        return { x: from.x + (to.x - from.x) * t + Math.sin(time * 1.1 + i) * 0.7, y: from.y + (to.y - from.y) * t + Math.sin(t * Math.PI) * sag };
      }),
    };
  });
}

export function drawStrings(ctx: Ctx, night: number, time: number): void {
  for (const { points } of strings(time)) {
    ctx.strokeStyle = 'rgb(66 48 40 / 0.8)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = night > 0.1 ? '#ffe9b0' : '#f3e2bd';
    for (const p of points.slice(1, -1)) ellipse(ctx, p.x, p.y + 1.8, 1.9, 2.3);
  }
}

export function drawCampfire(ctx: Ctx, night: number, time: number): void {
  const x = CAMPFIRE.x;
  const y = CAMPFIRE.y * TILT;
  // 昼は小さな残り火、夜は大きな炎になる
  const size = 0.42 + night * 0.78;
  ctx.globalCompositeOperation = 'lighter';
  for (const [scale, color, speed] of [[1, 'rgb(232 84 28 / 0.75)', 6.1], [0.74, 'rgb(255 140 44 / 0.8)', 8.3], [0.48, 'rgb(255 214 120 / 0.9)', 11], [0.24, 'rgb(255 250 226 / 0.9)', 13]] as const) {
    for (const [dx, tall, n] of [[0, 1, 0], [-7, 0.66, 2.1], [7.4, 0.72, 4.4]] as const) {
      const lick = Math.sin(time * speed + n) * 0.13 + Math.sin(time * speed * 1.63 + n * 2) * 0.08;
      const h = 46 * size * scale * tall * (1 + lick);
      const w = 9.4 * size * (scale * 0.7 + 0.3);
      const at = x + dx * size;
      const tip = at + Math.sin(time * speed * 0.7 + n) * 4.4 * size * scale;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(at, y + 2);
      ctx.bezierCurveTo(at - w * 1.5, y - h * 0.18, at - w * 0.5, y - h * 0.6, tip, y - h);
      ctx.bezierCurveTo(at + w * 0.6, y - h * 0.58, at + w * 1.5, y - h * 0.16, at, y + 2);
      ctx.fill();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function drawCrystals(ctx: Ctx, night: number, time: number): void {
  CRYSTALS.forEach((c, n) => {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(c.lean);
    const shine = 0.55 + Math.sin(time * 1.3 + n * 1.7) * 0.2;
    for (const [dx, h, light] of [[-c.size * 0.55, c.size * 1.5, '#7fc4ee'], [c.size * 0.5, c.size * 1.8, '#a8e0ff'], [0, c.size * 2.6, '#d9f5ff']] as const) {
      ctx.globalAlpha = 0.55 + night * 0.4 * shine;
      ctx.fillStyle = light;
      ctx.beginPath();
      ctx.moveTo(dx - c.size * 0.34, 0);
      ctx.lineTo(dx - c.size * 0.3, -h * 0.7);
      ctx.lineTo(dx, -h);
      ctx.lineTo(dx + c.size * 0.34, -h * 0.66);
      ctx.lineTo(dx + c.size * 0.34, 0);
      ctx.fill();
    }
    ctx.restore();
  });
  ctx.globalAlpha = 1;
}
