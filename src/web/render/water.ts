import { POND } from '../../shared/map.ts';
import type { Daylight } from './daylight.ts';
import { FALL, tracePond, traceStream } from './pond.ts';
import { css, drawGlow, ellipse, mixRgb, rgb, scatter, TILT, type Ctx, type Rgb } from './space.ts';

/** 池・小川・島のふちから雲海へ落ちる滝。水だけは毎回描いて、流れているように見せる。 */

const WHITE = rgb('#ffffff');
const DEEP = rgb('#1f7f9d');
const SHALLOW = rgb('#7fd3cb');
const FALL_LENGTH = 215;

const GLINTS = (() => {
  const random = scatter(71);
  return Array.from({ length: 26 }, () => ({ x: (random() - 0.5) * 1.7, y: (random() - 0.5) * 1.6, w: 6 + random() * 13, at: random() * 6, speed: 0.6 + random() * 0.8 }));
})();
const STREAKS = (() => {
  const random = scatter(72);
  return Array.from({ length: 26 }, () => ({ x: random() - 0.5, at: random(), length: 24 + random() * 44, speed: 0.42 + random() * 0.24, w: 1 + random() * 1.8 }));
})();
const PADS = [[-50, 18, 11, 0.4], [-34, 30, 8, 2.2], [34, -26, 10, 1.1], [52, -12, 7.5, 3.4]] as const;

export function drawWater(ctx: Ctx, day: Daylight, time: number): void {
  // この後で島全体に光の色が掛かるので、映り込む空の色は、先にその分を割り戻しておく
  const mirror = (c: Rgb): Rgb => c.map((v, i) => Math.min(255, (v / day.ambient[i]!) * 255)) as unknown as Rgb;
  const deep = mixRgb(DEEP, mirror(day.middle), 0.34);
  const shallow = mixRgb(SHALLOW, mirror(day.low), 0.42);
  ctx.save();
  ctx.scale(1, TILT);

  ctx.strokeStyle = css(mixRgb(deep, shallow, 0.6));
  ctx.lineWidth = 23;
  ctx.lineCap = 'butt';
  traceStream(ctx);
  ctx.stroke();
  ctx.strokeStyle = 'rgb(255 255 255 / 0.5)';
  ctx.lineWidth = 2;
  ctx.setLineDash([9, 17]);
  for (const [shift, speed] of [[-6, 46], [1, 58], [7, 51]] as const) {
    ctx.save();
    ctx.translate(shift, 0);
    ctx.lineDashOffset = -time * speed;
    traceStream(ctx);
    ctx.stroke();
    ctx.restore();
  }
  ctx.setLineDash([]);

  const water = ctx.createRadialGradient(POND.x - 6, POND.y - 4, 8, POND.x, POND.y, POND.rx);
  water.addColorStop(0, css(deep));
  water.addColorStop(0.55, css(mixRgb(deep, shallow, 0.42)));
  water.addColorStop(1, css(shallow));
  ctx.fillStyle = water;
  ctx.beginPath();
  tracePond(ctx, -2);
  ctx.fill();
  ctx.save();
  ctx.clip();
  // 波の輪。3つの水紋が、順に広がって消える
  ctx.strokeStyle = '#ffffff';
  for (let i = 0; i < 3; i += 1) {
    const life = (time * 0.16 + i / 3) % 1;
    const at = Math.floor(time * 0.16 + i / 3) * 7 + i * 3;
    ctx.globalAlpha = (1 - life) * 0.4;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(POND.x + Math.sin(at * 2.1) * 48, POND.y + Math.cos(at * 1.3) * 26, 4 + life * 30, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.lineCap = 'round';
  for (const g of GLINTS) {
    ctx.globalAlpha = Math.max(0, Math.sin(time * g.speed + g.at)) * 0.75;
    ctx.lineWidth = 1.7;
    const x = POND.x + g.x * POND.rx * 0.6 + Math.sin(time * 0.3 + g.at) * 5;
    const y = POND.y + g.y * POND.ry * 0.6;
    ctx.beginPath();
    ctx.moveTo(x - g.w / 2, y);
    ctx.lineTo(x + g.w / 2, y);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  for (const [dx, dy, r, turn] of PADS) drawPad(ctx, POND.x + dx, POND.y + dy + Math.sin(time * 1.1 + turn) * 0.8, r, turn);
  ctx.restore();
}

function drawPad(ctx: Ctx, x: number, y: number, r: number, turn: number): void {
  ctx.fillStyle = 'rgb(16 62 76 / 0.35)';
  ellipse(ctx, x + 1.5, y + 3, r, r);
  ctx.fillStyle = '#5da565';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, r, turn, turn + Math.PI * 1.82);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgb(200 232 150 / 0.6)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (r < 9) return;
  for (let i = 0; i < 5; i += 1) {
    const angle = turn + (i / 5) * Math.PI * 2;
    ctx.fillStyle = i % 2 ? '#ffd9e4' : '#ffc0d2';
    ellipse(ctx, x + Math.cos(angle) * 2.8, y - 3 + Math.sin(angle) * 2.6, 2.8, 2);
  }
  ctx.fillStyle = '#ffe08a';
  ellipse(ctx, x, y - 3, 1.5, 1.4);
}

/** 滝。下へ行くほど細かい霧になって、雲海に溶ける */
export function drawFall(ctx: Ctx, day: Daylight, time: number): void {
  const top = FALL.y * TILT + 3;
  const half = FALL.width / 2;
  const color = mixRgb(SHALLOW, day.low, 0.4);
  const sheet = ctx.createLinearGradient(0, top, 0, top + FALL_LENGTH);
  sheet.addColorStop(0, css(color, 0.95));
  sheet.addColorStop(0.35, css(mixRgb(color, WHITE, 0.45), 0.8));
  sheet.addColorStop(1, css(WHITE, 0));
  ctx.fillStyle = sheet;
  ctx.beginPath();
  ctx.moveTo(FALL.x - half, top - 6);
  ctx.quadraticCurveTo(FALL.x, top - 1, FALL.x + half, top - 6);
  ctx.bezierCurveTo(FALL.x + half + 1, top + 50, FALL.x + half + 5, top + 130, FALL.x + half + 12, top + FALL_LENGTH);
  ctx.lineTo(FALL.x - half - 12, top + FALL_LENGTH);
  ctx.bezierCurveTo(FALL.x - half - 5, top + 130, FALL.x - half - 1, top + 50, FALL.x - half, top - 6);
  ctx.fill();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffff';
  for (const s of STREAKS) {
    const t = (time * s.speed + s.at) % 1;
    const y = top + t * t * FALL_LENGTH;
    const spread = 1 + t * 0.75;
    ctx.globalAlpha = (1 - t) * 0.72;
    ctx.lineWidth = s.w;
    ctx.beginPath();
    ctx.moveTo(FALL.x + s.x * FALL.width * spread, y);
    ctx.lineTo(FALL.x + s.x * FALL.width * (spread + 0.05), y + s.length * (0.3 + t));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 7; i += 1) {
    const life = (time * 0.22 + i / 7) % 1;
    drawGlow(ctx, WHITE, FALL.x + Math.sin(i * 2.4) * 14, top + 90 + life * 110, 24 + life * 40, Math.sin(life * Math.PI) * 0.3, 0.8);
  }
}
