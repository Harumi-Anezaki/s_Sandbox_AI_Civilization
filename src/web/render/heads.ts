import type { Job } from '../../shared/types.ts';
import type { Look } from '../theme.ts';
import { ellipse, line, type Ctx } from './space.ts';

/** キャラの頭。中心を (0, 0)、右向きで描く。職業ごとの髪型と帽子は、色が見分けにくい時の手がかりにもなる。 */

export interface Face {
  /** 後ろ姿。奥へ歩いている時 */
  back: boolean;
  asleep: boolean;
  talking: boolean;
  /** 空腹で弱っている */
  weary: boolean;
  time: number;
  /** まばたきの間合いをキャラごとにずらす */
  seed: number;
}

const INK = '#33221f';

type Curve = [cx: number, cy: number, x: number, y: number];

/** 始点から曲線をつないで、塗りつぶす */
export function shape(ctx: Ctx, x: number, y: number, curves: Curve[], fill: string | CanvasGradient): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (const [cx, cy, tx, ty] of curves) ctx.quadraticCurveTo(cx, cy, tx, ty);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function sheen(ctx: Ctx, light: string, dark: string, r: number): CanvasGradient {
  const g = ctx.createRadialGradient(-r * 0.25, -r * 0.55, r * 0.1, 0, 0, r * 1.25);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  return g;
}

/** 頭より奥に描くもの（長い髪・フード・しっぽ髪） */
export function drawBehindHead(ctx: Ctx, job: Job, look: Look, f: Face): void {
  const sway = Math.sin(f.time * 1.9 + f.seed) * 1.2;
  if (job === 'storyteller') {
    shape(ctx, -12, -6, [[-19, 10, -14 + sway * 0.4, 25], [-6, 31, 2, 26], [8, 14, 11, -4]], look.hairDark);
    ctx.fillStyle = sheen(ctx, look.coat, look.coatDark, 14);
    ellipse(ctx, -1.6, -1.6, 14.4, 14);
  }
  if (job === 'woodcutter') {
    shape(ctx, -7, -8, [[-20, -9, -20 + sway, 4], [-19 + sway, 11, -15 + sway, 13], [-13, 4, -8, 0]], look.hairDark);
    shape(ctx, -7, -8, [[-17, -8, -17 + sway, 3], [-16, 6, -14 + sway, 8], [-12, 1, -8, -2]], look.hair);
  }
}

export function drawHead(ctx: Ctx, job: Job, look: Look, f: Face): void {
  ctx.fillStyle = sheen(ctx, look.hair, look.hairDark, 12.6);
  ellipse(ctx, -0.6, -0.2, 12.2, 12);
  if (!f.back) {
    const skin = ctx.createRadialGradient(-1, -3, 2, 2, 2, 13);
    skin.addColorStop(0, '#ffecd8');
    skin.addColorStop(1, '#f0bf98');
    ctx.fillStyle = skin;
    ellipse(ctx, 1.7, 1.7, 10.3, 9.9);
    drawFeatures(ctx, job, f);
  }
  drawHair(ctx, job, look, f);
}

function drawFeatures(ctx: Ctx, job: Job, f: Face): void {
  ctx.fillStyle = 'rgb(240 120 104 / 0.42)';
  ellipse(ctx, -1.9, 5.6, 2.2, 1.3);
  ellipse(ctx, 9, 5.6, 1.8, 1.3);
  const blink = f.asleep || (f.time * 0.27 + f.seed * 0.37) % 1 < 0.035;
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  for (const x of [1.4, 7.8]) {
    if (blink) {
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(x, 1.2, 1.9, 0.25, Math.PI - 0.25);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = INK;
    ellipse(ctx, x, 1.6, 1.65, job === 'storyteller' ? 1.9 : 2.45);
    ctx.fillStyle = '#ffffff';
    ellipse(ctx, x - 0.5, 0.7, 0.68, 0.8);
    if (job === 'storyteller') {
      ctx.lineWidth = 1.1;
      line(ctx, x - 2.5, 0.2, x + 2.1, -0.4);
    }
  }
  // 眉。弱っている時は、下がり眉にする
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgb(70 44 36 / 0.75)';
  const [inner, outer] = f.weary ? [-3.6, -1.8] : job === 'woodcutter' ? [-2, -3.4] : [-2.8, -2.8];
  line(ctx, -0.8, outer, 2.6, inner);
  line(ctx, 6.6, inner, 9.6, outer);

  ctx.strokeStyle = '#8c4a3e';
  ctx.lineWidth = 1.1;
  if (f.talking && Math.sin(f.time * 15 + f.seed) > -0.35) {
    ctx.fillStyle = '#93423d';
    ellipse(ctx, 4.7, 6.6, 1.7, 1.2 + Math.abs(Math.sin(f.time * 11)) * 1.2);
  } else {
    ctx.beginPath();
    if (f.weary) ctx.arc(4.7, 8, 1.7, Math.PI + 0.4, -0.4);
    else ctx.arc(4.7, 5.4, job === 'helper' || job === 'woodcutter' ? 2.4 : 1.7, 0.35, Math.PI - 0.35);
    ctx.stroke();
  }
}

function drawHair(ctx: Ctx, job: Job, look: Look, f: Face): void {
  const hair = sheen(ctx, look.hair, look.hairDark, 13);
  switch (job) {
    case 'farmer':
      if (!f.back) shape(ctx, -11.6, 3.6, [[-12.6, -7, -2, -9.5], [9, -10.5, 12, -1.4], [9.4, -4.6, 7.6, -1.4], [5, -5.4, 2.4, -1.6], [-1.6, -5.4, -4.4, -0.6], [-7, -2.4, -8, 4.6]], hair);
      if (!f.asleep) drawStrawHat(ctx, look);
      break;
    case 'woodcutter':
      if (!f.back) shape(ctx, -11.8, 2.6, [[-13, -10, -1, -12], [10, -12, 12, -2], [10, -5, 8, -2.4], [3, -7.4, -2, -4.4], [-6.4, -3, -8.4, 4]], hair);
      ctx.strokeStyle = look.coat;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-11.4, -3.4);
      ctx.quadraticCurveTo(0, -10.6, 11.2, -4.6);
      ctx.stroke();
      ctx.fillStyle = look.accent;
      for (const [x, y] of [[-7, -5.6], [-1.6, -7], [4, -7], [9, -5.6]] as const) ellipse(ctx, x, y, 0.95, 0.95);
      shape(ctx, -11, -4, [[-17, -7, -19, -3], [-15, -2.6, -11, -3]], look.coat);
      shape(ctx, -11, -3, [[-15, -1, -17, 3], [-12.6, 1.4, -10.4, -2]], look.coatDark);
      break;
    case 'merchant':
      if (!f.back) {
        shape(ctx, -11.8, 4.4, [[-13, -9, 0, -11.4], [11, -11, 12, 0], [10.6, -4, 8, -4.6], [0, -7, -5, -3.4], [-8, -1.6, -8.6, 5]], hair);
        ctx.strokeStyle = '#d9a93f';
        ctx.lineWidth = 0.9;
        for (const x of [1.4, 7.8]) {
          ctx.beginPath();
          ctx.arc(x, 1.6, 3.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      if (!f.asleep) drawBeret(ctx, look);
      break;
    case 'storyteller':
      if (!f.back) {
        shape(ctx, -11, 13, [[-14.4, -6, -3, -11], [1.4, -11.6, 3.4, -9.6], [-2, -4.4, -6.6, -1], [-8.4, 5, -7.4, 13]], hair);
        shape(ctx, 3, -9.8, [[12.4, -10, 12.6, 1], [13.4, 8, 11, 13], [9.4, 7, 10.4, 0], [9, -4.6, 3, -9.8]], hair);
      } else {
        ctx.fillStyle = sheen(ctx, look.coat, look.coatDark, 14);
        ellipse(ctx, -0.6, -1, 13.4, 13.2);
      }
      drawStar(ctx, f.back ? 0 : 9.4, -8.4, 3.5, '#ffe08a');
      break;
    case 'helper': {
      const spikes: [number, number, number, number][] = [[-12, 2, -18, -3], [-11, -4, -16, -11], [-7, -8, -9, -18], [-1, -10, 1, -20], [5, -9, 10, -16.6], [9, -6, 15.4, -9]];
      for (const [x, y, tx, ty] of spikes) shape(ctx, x - 3, y + 2, [[x - 2.4, y - 3, tx, ty], [x + 3.4, y - 3, x + 4, y + 2]], hair);
      if (!f.back) shape(ctx, -11.6, 3, [[-13, -9, 0, -11], [11, -11, 12, -1.4], [9.6, -5.4, 7.4, -3.4], [5.6, -6.6, 2.8, -4], [-0.6, -7, -3.8, -3.4], [-7, -4, -8.4, 4]], hair);
      if (f.asleep) break;
      ctx.strokeStyle = '#5a4a44';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-11.8, -3);
      ctx.quadraticCurveTo(0, -10, 11.4, -4.6);
      ctx.stroke();
      if (f.back) break;
      for (const x of [0.4, 7.2]) {
        ctx.fillStyle = '#c9a24a';
        ellipse(ctx, x, -7, 3.9, 3.5);
        ctx.fillStyle = '#7fe0ee';
        ellipse(ctx, x, -7, 2.7, 2.3);
        ctx.fillStyle = 'rgb(255 255 255 / 0.8)';
        ellipse(ctx, x - 0.8, -7.8, 0.9, 0.7);
      }
      break;
    }
  }
}

function drawStrawHat(ctx: Ctx, look: Look): void {
  ctx.fillStyle = 'rgb(110 66 30 / 0.35)';
  ellipse(ctx, 0.6, -4.2, 15.6, 4.2);
  const straw = ctx.createLinearGradient(0, -18, 0, -2);
  straw.addColorStop(0, '#ffe39a');
  straw.addColorStop(1, '#d6a144');
  ctx.fillStyle = straw;
  ellipse(ctx, 0, -6.6, 18.6, 5.4);
  shape(ctx, -9.8, -7.4, [[-10.4, -18.4, 0, -18.6], [10.4, -18.4, 9.8, -7.4], [0, -4.4, -9.8, -7.4]], straw);
  shape(ctx, -9.9, -9.6, [[0, -6.4, 9.9, -9.6], [10.2, -8.6, 9.8, -7.2], [0, -4, -9.8, -7.2]], look.coatDark);
  ctx.strokeStyle = 'rgb(160 110 40 / 0.4)';
  ctx.lineWidth = 0.7;
  for (const [rx, ry] of [[15.6, 4.2], [12.6, 3]] as const) {
    ctx.beginPath();
    ctx.ellipse(0, -6.4, rx, ry, 0, 0.15, Math.PI - 0.15);
    ctx.stroke();
  }
}

function drawBeret(ctx: Ctx, look: Look): void {
  ctx.fillStyle = sheen(ctx, look.coat, look.coatDark, 14);
  ctx.beginPath();
  ctx.moveTo(-11.6, -4.6);
  ctx.bezierCurveTo(-19, -10, -12, -18, 0, -17.4);
  ctx.bezierCurveTo(12, -17, 16, -10, 11.4, -5.4);
  ctx.quadraticCurveTo(0, -9.4, -11.6, -4.6);
  ctx.fill();
  ctx.strokeStyle = look.coatDark;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-11.2, -4.6);
  ctx.quadraticCurveTo(0, -9.8, 11.2, -5.4);
  ctx.stroke();
  drawStar(ctx, 6.6, -9.4, 2.6, look.accent);
  ctx.lineWidth = 1.6;
  line(ctx, -1, -17, -0.4, -19.4);
}

export function drawStar(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const length = i % 2 ? r * 0.46 : r;
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
  }
  ctx.closePath();
  ctx.fill();
}
