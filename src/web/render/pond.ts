import { POND } from '../../shared/map.ts';
import { ellipse, noise, scatter, type Ctx } from './space.ts';

/** 池・小川・滝の形と、岸辺の絵。座標は、マップと同じ。 */

/** 池の岸辺と、水の底。水面の光は、毎回 water.ts が重ねる */
export function drawShore(ctx: Ctx): void {
  const random = scatter(33);
  const { x, y, rx, ry } = POND;
  for (const [grow, color] of [[17, '#a8b06a'], [10, '#d8c894'], [3, '#a99b78']] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    tracePond(ctx, grow);
    ctx.fill();
  }
  // 南東の岸から、島のふちへ流れ出る小川
  ctx.strokeStyle = '#c9b987';
  ctx.lineWidth = 36;
  ctx.lineCap = 'butt';
  traceStream(ctx);
  ctx.stroke();
  for (let i = 0; i < 46; i += 1) {
    const angle = random() * Math.PI * 2;
    if (angle > 0.7 && angle < 1.45) continue;
    const r = 1 + (6 + random() * 8) / rx;
    ctx.fillStyle = ['#b9b3ab', '#9d97a0', '#cfc8ba'][i % 3]!;
    ellipse(ctx, x + Math.cos(angle) * rx * r, y + Math.sin(angle) * ry * r * 1.03, 3 + random() * 4.5, 2.6 + random() * 3);
  }
}

/** 池の輪郭。きれいな楕円だと作り物に見えるので、少しゆがめる */
export function tracePond(ctx: Ctx, grow: number): void {
  for (let i = 0; i < 48; i += 1) {
    const angle = (i / 48) * Math.PI * 2;
    const wobble = 0.94 + noise(Math.cos(angle) * 1.6 + 5, Math.sin(angle) * 1.6 + 5) * 0.16;
    ctx.lineTo(POND.x + Math.cos(angle) * (POND.rx * wobble + grow), POND.y + Math.sin(angle) * (POND.ry * wobble + grow));
  }
  ctx.closePath();
}

export const FALL = { x: 893, y: 662, width: 25 } as const;

export function traceStream(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(872, 580);
  ctx.quadraticCurveTo(890, 616, FALL.x, FALL.y + 12);
}
