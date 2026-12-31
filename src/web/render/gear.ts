import type { Look } from '../theme.ts';
import type { Pose } from './figure.ts';
import { shape } from './heads.ts';
import { ellipse, line, type Ctx } from './space.ts';

/** キャラの持ち物。背負い袋・おの・かま・つえ・首巻き。足元を (0, 0)、右向きで描く。 */

/** 背負っている物と、首まわり */
export function drawGear(ctx: Ctx, pose: Pose, look: Look, time: number): void {
  const x = pose.back ? 0 : -11;
  if (pose.job === 'merchant') {
    ctx.fillStyle = '#7d5638';
    ctx.beginPath();
    ctx.roundRect(x - 8, -27, 16, 19, 5);
    ctx.fill();
    ctx.fillStyle = '#a87a4e';
    ctx.beginPath();
    ctx.roundRect(x - 8, -27, 16, 9, 5);
    ctx.fill();
    ctx.fillStyle = look.accent;
    ctx.fillRect(x - 1.6, -20.6, 3.2, 3.6);
    ctx.fillStyle = '#cf6a55';
    ctx.beginPath();
    ctx.roundRect(x - 10, -32.4, 20, 6, 3);
    ctx.fill();
  }
  if (pose.job === 'woodcutter' && !(pose.activity === 'gathering' && pose.tool === 'axe')) {
    ctx.save();
    ctx.translate(x + 1, -20);
    ctx.rotate(-0.62);
    drawAxe(ctx, 15);
    ctx.restore();
  }
  if (pose.job === 'helper') {
    const flutter = (n: number): number => Math.sin(time * (pose.moving ? 9 : 3) + n) * (pose.moving ? 2.6 : 1.2);
    const reach = pose.moving ? 21 : 13;
    shape(ctx, -3, -29, [[-reach * 0.6, -31 + flutter(0), -reach, -25 + flutter(1)], [-reach * 0.9, -22 + flutter(1), -reach + 3, -19 + flutter(1.4)], [-reach * 0.5, -24 + flutter(0.4), -3, -24]], look.accent);
  }
}

export function drawAxe(ctx: Ctx, length: number): void {
  ctx.strokeStyle = '#8a5f3c';
  ctx.lineWidth = 2.6;
  line(ctx, 0, 5, 0, -length);
  shape(ctx, -1, -length - 1.6, [[6, -length - 6.4, 9.4, -length - 3], [7.4, -length + 2, 9, -length + 6], [4, -length + 4.4, -1, -length + 4]], '#cfd8df');
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 0.9;
  line(ctx, 9.2, -length - 2.6, 8.8, -length + 5.4);
}

export function drawSickle(ctx: Ctx): void {
  ctx.strokeStyle = '#8a5f3c';
  ctx.lineWidth = 2.6;
  line(ctx, 0, 3, 0, -6);
  ctx.strokeStyle = '#d7dfe5';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(5, -7, 6, Math.PI, Math.PI * 1.95);
  ctx.stroke();
}

/** 語り部のつえ。先に小さな灯りを下げている */
export function drawStaff(ctx: Ctx, arm: () => void, step: number, time: number): void {
  const x = 14 + step;
  ctx.strokeStyle = '#80583c';
  ctx.lineWidth = 2.4;
  line(ctx, x, -1, x, -44);
  ctx.beginPath();
  ctx.arc(x + 3.6, -44, 3.6, Math.PI, Math.PI * 2.1);
  ctx.stroke();
  const sway = Math.sin(time * 2.2) * 0.9 + step * 1.4;
  ctx.fillStyle = '#ffdf93';
  ellipse(ctx, x + 7 + sway, -37.6, 3.1, 3.8);
  ctx.strokeStyle = '#6b4a35';
  ctx.lineWidth = 1.1;
  line(ctx, x + 4.6 + sway, -41.6, x + 9.4 + sway, -41.6);
  line(ctx, x + 5 + sway, -33.8, x + 9 + sway, -33.8);
  arm();
}
/** つえの灯りの位置（右向きの時） */
export const STAFF_LAMP = { x: 21, y: -38 } as const;
