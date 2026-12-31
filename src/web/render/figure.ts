import type { Activity, Job } from '../../shared/types.ts';
import { lookOf, type Look } from '../theme.ts';
import { drawAxe, drawGear, drawSickle, drawStaff } from './gear.ts';
import { drawBehindHead, drawHead, drawStar, shape, type Face } from './heads.ts';
import { clamp, ellipse, line, type Ctx } from './space.ts';

/** キャラの全身。木の人形のような、頭の大きい体つき。足元を (0, 0)、右向きで描く。 */

export type Tool = 'axe' | 'sickle' | 'hand';

export interface Pose {
  id: string;
  job: Job;
  facing: 1 | -1;
  back: boolean;
  activity: Activity;
  hunger: number;
  /** 歩いた距離に合わせて進む、足の動きの位相 */
  stride: number;
  moving: boolean;
  tool: Tool;
  seed: number;
  /** 立ったまま目を閉じている。夜の顔の絵に使う */
  dozing?: boolean;
}

const HEAD_Y = -38;
export const FIGURE_HEIGHT = 56;
const SKIN = '#f8d3b2';

/** 道具を振る動き。0:振り上げた 〜 1:振り下ろした。ゆっくり上げて、速く下ろす */
export function swing(time: number, seed: number): number {
  const t = (time * 1.05 + seed * 0.13) % 1;
  if (t < 0.55) return 1 - Math.sin((t / 0.55) * Math.PI * 0.5);
  if (t < 0.68) return ((t - 0.55) / 0.13) ** 2;
  return 1;
}

/** sunX は、光が来る向き（1:右 -1:左） */
export function drawFigure(ctx: Ctx, pose: Pose, time: number, sunX: number): void {
  const look = lookOf(pose.id);
  const step = pose.moving ? Math.sin(pose.stride) : 0;
  const hop = pose.moving ? Math.abs(Math.cos(pose.stride)) * 2.6 : 0;
  const breath = Math.sin(time * 2.1 + pose.seed) * 0.35;
  const bend = pose.activity === 'gathering' ? (pose.tool === 'axe' ? swing(time, pose.seed) * 0.12 : 0.1 + swing(time, pose.seed) * 0.1) : 0;
  const face: Face = {
    back: pose.back, asleep: pose.dozing ?? false, talking: pose.activity === 'talking' || pose.activity === 'eating',
    weary: pose.hunger >= 80, time, seed: pose.seed,
  };
  ctx.save();
  ctx.scale(pose.facing, 1);
  const lx = sunX * pose.facing;
  drawFeet(ctx, pose, step);
  ctx.translate(0, -hop - breath * 0.4);
  ctx.rotate(step * 0.035 + bend);
  if (!pose.back) drawGear(ctx, pose, look, time);
  drawArm(ctx, look, -8.6, -21, -12.6 - step * 3, -11.5 + Math.abs(step), lx < 0);

  ctx.save();
  ctx.translate(0, HEAD_Y + breath);
  drawBehindHead(ctx, pose.job, look, face);
  ctx.restore();
  drawBody(ctx, pose, look, lx);
  if (pose.back) drawGear(ctx, pose, look, time);
  ctx.save();
  ctx.translate(0, HEAD_Y + breath);
  ctx.rotate(pose.activity === 'talking' ? Math.sin(time * 5 + pose.seed) * 0.05 : pose.activity === 'reading' ? -0.06 : step * -0.02);
  drawHead(ctx, pose.job, look, face);
  ctx.restore();
  drawFrontArm(ctx, pose, look, time, step, lx > 0);
  ctx.restore();
}

function drawFeet(ctx: Ctx, pose: Pose, step: number): void {
  if (pose.job === 'storyteller') return;
  ctx.fillStyle = '#5a3d32';
  ellipse(ctx, -5 + step * 4.2, -1.8 - Math.max(0, -step) * 2.4, 4.7, 3.1);
  ellipse(ctx, 5 - step * 4.2, -1.8 - Math.max(0, step) * 2.4, 4.7, 3.1);
}

function traceBody(ctx: Ctx, long: boolean): void {
  const hem = long ? -0.5 : -4;
  const wide = long ? 15.4 : 13.8;
  ctx.beginPath();
  ctx.moveTo(-6, -28);
  ctx.bezierCurveTo(-11, -25, -wide, -13, -wide - 0.4, hem);
  ctx.quadraticCurveTo(0, hem + 5.6, wide + 0.4, hem);
  ctx.bezierCurveTo(wide, -13, 11, -25, 6, -28);
  ctx.closePath();
}

function drawBody(ctx: Ctx, pose: Pose, look: Look, lx: number): void {
  const long = pose.job === 'storyteller';
  const cloth = ctx.createLinearGradient(-14 * Math.sign(lx || 1), 0, 14 * Math.sign(lx || 1), 0);
  cloth.addColorStop(0, look.coatDark);
  cloth.addColorStop(0.45, look.coat);
  cloth.addColorStop(1, look.coatLight);
  traceBody(ctx, long);
  ctx.fillStyle = cloth;
  ctx.fill();
  ctx.save();
  ctx.clip();
  drawPattern(ctx, pose, look);
  ctx.restore();
  traceBody(ctx, long);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = look.coatDark;
  ctx.stroke();
}

/** 服の柄。職業ごとに変える */
function drawPattern(ctx: Ctx, pose: Pose, look: Look): void {
  const hem = (y: number, width: number, color: string): void => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(-17, y);
    ctx.quadraticCurveTo(0, y + 5.6, 17, y);
    ctx.stroke();
  };
  switch (pose.job) {
    case 'farmer':
      hem(-6.6, 3.4, look.accent);
      hem(-10.4, 1, look.coatDark);
      ctx.strokeStyle = look.coatDark;
      ctx.lineWidth = 2;
      line(ctx, -6, -28, -4.4, -14);
      line(ctx, 6, -28, 6.6, -14);
      break;
    case 'woodcutter':
      ctx.strokeStyle = 'rgb(70 10 24 / 0.32)';
      ctx.lineWidth = 2.4;
      for (const x of [-9, -1.4, 6.4]) line(ctx, x * 0.6, -28, x * 1.25, 0);
      for (const y of [-21, -13.4, -6]) hem(y, 2.4, 'rgb(70 10 24 / 0.32)');
      hem(-14.6, 2.6, '#6b4632');
      ctx.fillStyle = look.accent;
      ctx.fillRect(1, -13.6, 4, 3.6);
      break;
    case 'merchant':
      ctx.strokeStyle = look.coatDark;
      ctx.lineWidth = 1.2;
      line(ctx, 2.4, -28, 3.4, 2);
      ctx.fillStyle = look.accent;
      for (const y of [-21.4, -15.6, -9.8]) ellipse(ctx, 6, y, 1.35, 1.35);
      hem(-5.4, 2, look.accent);
      break;
    case 'storyteller':
      hem(-2.8, 2.6, look.accent);
      for (const [x, y, r] of [[-8, -9, 1.6], [-2, -15, 1.3], [5, -8.4, 1.9], [9.4, -14, 1.2], [1.4, -21, 1.1]] as const) drawStar(ctx, x, y, r, '#ffe9a8');
      break;
    case 'helper':
      hem(-6, 2.8, look.coatDark);
      ctx.fillStyle = look.accent;
      ctx.fillRect(3.4, -15.4, 6.4, 5.8);
      ctx.strokeStyle = 'rgb(130 84 10 / 0.6)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(4.2, -14.6, 4.8, 4.2);
      break;
  }
}

function drawArm(ctx: Ctx, look: Look, x: number, y: number, hx: number, hy: number, lit: boolean): void {
  ctx.lineCap = 'round';
  ctx.strokeStyle = lit ? look.coat : look.coatDark;
  ctx.lineWidth = 6;
  line(ctx, x, y, x + (hx - x) * 0.72, y + (hy - y) * 0.72);
  ctx.fillStyle = SKIN;
  ellipse(ctx, hx, hy, 2.9, 2.9);
}

/** 手前の腕と、していることがわかる小物 */
function drawFrontArm(ctx: Ctx, pose: Pose, look: Look, time: number, step: number, lit: boolean): void {
  // 首に巻いた布は、頭と体のつなぎ目を隠す
  ctx.strokeStyle = pose.job === 'helper' ? look.accent : look.coatDark;
  ctx.lineWidth = pose.job === 'helper' ? 4.6 : 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-6, -27.4);
  ctx.quadraticCurveTo(0.6, -23.6, 7, -27.4);
  ctx.stroke();

  const arm = (hx: number, hy: number): void => drawArm(ctx, look, 8.4, -21, hx, hy, lit);
  switch (pose.activity) {
    case 'gathering': {
      const down = swing(time, pose.seed);
      if (pose.tool === 'hand') return arm(14, -9 + Math.sin(time * 6) * 2.4);
      ctx.save();
      ctx.translate(9, -20);
      ctx.rotate(pose.tool === 'axe' ? -1.75 + down * 2.05 : -0.2 + down * 0.9);
      ctx.translate(9.4, 0);
      ctx.rotate(pose.tool === 'axe' ? 0.35 : 0.8);
      if (pose.tool === 'axe') drawAxe(ctx, 17);
      else drawSickle(ctx);
      ctx.restore();
      const angle = pose.tool === 'axe' ? -1.75 + down * 2.05 : -0.2 + down * 0.9;
      return arm(9 + Math.cos(angle) * 9.4, -20 + Math.sin(angle) * 9.4);
    }
    case 'eating': {
      const lift = Math.max(0, Math.sin(time * 4.4 + pose.seed)) * 4;
      arm(11.4, -25 - lift);
      shape(ctx, 7.4, -26 - lift, [[10, -36 - lift, 12.6, -36 - lift], [16, -34 - lift, 18, -26 - lift], [12.6, -23.6 - lift, 7.4, -26 - lift]], '#fffdf5');
      ctx.fillStyle = '#2f4038';
      ctx.fillRect(10.4, -28.4 - lift, 4.8, 3.6);
      return;
    }
    case 'trading': {
      arm(15, -18);
      const toss = Math.abs(Math.sin(time * 4)) * 12;
      ctx.fillStyle = '#c98f1c';
      ellipse(ctx, 16, -23 - toss, 3.8, 3.8 * clamp(Math.abs(Math.cos(time * 9)), 0.3));
      ctx.fillStyle = '#ffd766';
      ellipse(ctx, 16, -23.6 - toss, 3.4, 3.4 * clamp(Math.abs(Math.cos(time * 9)), 0.3));
      return;
    }
    case 'talking':
      return arm(14.4 + Math.sin(time * 6 + pose.seed) * 1.6, -19 - Math.abs(Math.sin(time * 4.2 + pose.seed)) * 6);
    default:
      if (pose.job === 'storyteller') return drawStaff(ctx, () => arm(13.4 + step, -14), step, time);
      arm(12.8 + step * 3.4, -11.5 + Math.abs(step));
  }
}

/** たき火のそばで、毛布にくるまって眠る姿 */
export function drawSleeper(ctx: Ctx, pose: Pose, time: number, sunX: number): void {
  const look = lookOf(pose.id);
  const breath = Math.sin(time * 1.5 + pose.seed) * 0.8;
  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.fillStyle = '#f4ead6';
  ctx.beginPath();
  ctx.roundRect(6, -13, 21, 13, 5.5);
  ctx.fill();
  ctx.save();
  ctx.translate(15, -12);
  ctx.rotate(0.22);
  ctx.scale(0.94, 0.94);
  drawHead(ctx, pose.job, look, { back: false, asleep: true, talking: false, weary: false, time, seed: pose.seed });
  ctx.restore();
  const cloth = ctx.createLinearGradient(0, -19, 0, 3);
  cloth.addColorStop(0, sunX === 0 ? look.coat : look.coatLight);
  cloth.addColorStop(0.5, look.coat);
  cloth.addColorStop(1, look.coatDark);
  shape(ctx, -29, 1, [[-30, -14 - breath, -14, -17 - breath], [0, -19 - breath, 9, -13], [12, -5, 9, 2], [-10, 5, -29, 1]], cloth);
  ctx.strokeStyle = look.accent;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(6.4, -14.4 - breath * 0.3);
  ctx.quadraticCurveTo(9.4, -6, 6.6, 1.6);
  ctx.stroke();
  ctx.strokeStyle = look.coatDark;
  ctx.lineWidth = 1;
  for (const x of [-20, -11, -2]) line(ctx, x, -14 - breath, x - 1.6, 1);
  ctx.restore();
}
