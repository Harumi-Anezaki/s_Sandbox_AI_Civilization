import type { Activity, Job } from '../../shared/types.ts';
import { FONT, lookOf, type Look } from '../theme.ts';
import { roundRect } from './ground.ts';
import { drawStar, ellipse, line } from './scenery.ts';

/** キャラの描画。足元の位置を (x, y) とする。 */

type Ctx = CanvasRenderingContext2D;

export interface Figure {
  id: string;
  name: string;
  job: Job;
  x: number;
  y: number;
  facing: 1 | -1;
  activity: Activity;
  hunger: number;
  /** 歩いた距離に合わせて進む、足の動きの位相 */
  stride: number;
  moving: boolean;
  selected: boolean;
}

const SKIN = '#f6d7b8';

export function drawPerson(ctx: Ctx, f: Figure, time: number): void {
  const look = lookOf(f.id);
  ctx.save();
  ctx.translate(f.x, f.y);
  if (f.selected) {
    ctx.strokeStyle = '#fffbe6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 1, 19 + Math.sin(time * 4) * 1.2, 9, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(30, 40, 28, 0.3)';
  ellipse(ctx, 0, 1, 12, 5);
  ctx.scale(f.facing, 1);
  if (f.activity === 'sleeping') drawAsleep(ctx, look, time);
  else drawAwake(ctx, f, look, time);
  ctx.restore();
}

export function drawName(ctx: Ctx, f: Figure, zoom: number): void {
  ctx.save();
  ctx.translate(f.x, f.y + 7);
  ctx.scale(zoom, zoom);
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tired = f.hunger >= 80;
  const text = tired ? `${f.name}（空腹）` : f.name;
  const width = ctx.measureText(text).width + 12;
  ctx.fillStyle = tired ? '#a8392c' : 'rgba(28, 42, 36, 0.78)';
  roundRect(ctx, -width / 2, 0, width, 17, 8.5);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 0, 9);
  ctx.restore();
}

function drawAwake(ctx: Ctx, f: Figure, look: Look, time: number): void {
  const swing = f.moving ? Math.sin(f.stride) * 5 : 0;
  const bob = f.moving ? Math.abs(Math.cos(f.stride)) * 1.8 : Math.sin(time * 2.2 + f.name.charCodeAt(0)) * 0.5;

  ctx.strokeStyle = '#4b3a2e';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  line(ctx, -3, -8, -3 + swing, -1);
  line(ctx, 3, -8, 3 - swing, -1);

  ctx.translate(0, -bob);
  drawArmBehind(ctx, f, look, time);
  ctx.fillStyle = look.coat;
  ctx.beginPath();
  ctx.moveTo(-6, -23);
  ctx.quadraticCurveTo(0, -26, 6, -23);
  ctx.lineTo(9, -6);
  ctx.quadraticCurveTo(0, -3, -9, -6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = look.coatDark;
  ctx.fillRect(-8, -12.5, 16, 2.6);

  drawHead(ctx, f.job, look, 0, -31);
  drawActivity(ctx, f, look, time);
}

function drawHead(ctx: Ctx, job: Job, look: Look, x: number, y: number, asleep = false): void {
  ctx.fillStyle = look.hair;
  ellipse(ctx, x - 1, y - 1, 10, 10);
  if (job === 'storyteller') ellipse(ctx, x - 5, y + 6, 6, 9);
  ctx.fillStyle = SKIN;
  ellipse(ctx, x + 1.5, y + 1.5, 8, 7.8);
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  ctx.arc(x, y - 1, 9.4, Math.PI * 1.02, Math.PI * 1.86);
  ctx.quadraticCurveTo(x + 2, y - 3, x - 9, y + 1);
  ctx.fill();

  ctx.fillStyle = '#2b2320';
  if (asleep) {
    ctx.strokeStyle = '#2b2320';
    ctx.lineWidth = 1.2;
    line(ctx, x + 1, y + 2, x + 3.6, y + 2);
    line(ctx, x + 6, y + 2, x + 8, y + 2);
  } else {
    ellipse(ctx, x + 2, y + 1.6, 1.2, 1.7);
    ellipse(ctx, x + 6.6, y + 1.6, 1.2, 1.7);
  }
  ctx.fillStyle = 'rgba(232, 120, 100, 0.45)';
  ellipse(ctx, x + 0.6, y + 5, 1.8, 1.1);
  drawHat(ctx, job, look, x, y);
}

/** 職業ごとの帽子や髪型。色が見分けにくい時の手がかりにもなる */
function drawHat(ctx: Ctx, job: Job, look: Look, x: number, y: number): void {
  switch (job) {
    case 'farmer':
      ctx.fillStyle = '#e8c66e';
      ellipse(ctx, x, y - 5, 14, 4);
      ctx.fillStyle = '#d9b254';
      ctx.beginPath();
      ctx.arc(x, y - 5.5, 7.5, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = look.coatDark;
      ctx.fillRect(x - 7.5, y - 7.5, 15, 2);
      break;
    case 'woodcutter':
      ctx.fillStyle = '#f7ead2';
      ctx.fillRect(x - 9.5, y - 5.5, 18.5, 3);
      ctx.beginPath();
      ctx.moveTo(x - 9, y - 5);
      ctx.lineTo(x - 15, y - 2);
      ctx.lineTo(x - 9, y - 2);
      ctx.fill();
      break;
    case 'merchant':
      ctx.fillStyle = look.coatDark;
      ctx.beginPath();
      ctx.arc(x, y - 5, 8.6, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#f0c14b';
      ctx.fillRect(x - 8.6, y - 6, 17.2, 2.2);
      break;
    case 'storyteller':
      drawStar(ctx, x - 6, y - 7, 3.6);
      break;
    case 'helper':
      ctx.fillStyle = look.hair;
      for (const [dx, dy] of [[-6, -9], [-1, -12], [4, -10]] as const) {
        ctx.beginPath();
        ctx.moveTo(x + dx - 3.5, y - 6);
        ctx.lineTo(x + dx, y + dy);
        ctx.lineTo(x + dx + 3.5, y - 6);
        ctx.fill();
      }
      break;
  }
}

function drawArmBehind(ctx: Ctx, f: Figure, look: Look, time: number): void {
  ctx.strokeStyle = look.coatDark;
  ctx.lineWidth = 4;
  const angle = f.moving ? Math.sin(f.stride + Math.PI) * 0.6 : Math.sin(time * 2) * 0.05;
  line(ctx, -5, -20, -7 + Math.sin(angle) * 8, -11);
}

/** 手前の腕と、していることがわかる小物 */
function drawActivity(ctx: Ctx, f: Figure, look: Look, time: number): void {
  ctx.strokeStyle = look.coatDark;
  ctx.lineWidth = 4;
  if (f.activity === 'gathering') {
    const chop = Math.sin(time * 7);
    ctx.save();
    ctx.translate(5, -19);
    ctx.rotate(-0.5 + chop * 0.7);
    line(ctx, 0, 0, 8, 2);
    ctx.strokeStyle = '#7a5532';
    ctx.lineWidth = 2.4;
    line(ctx, 7, 5, 11, -13);
    ctx.fillStyle = '#c9d2d6';
    roundRect(ctx, 8, -17, 9, 6, 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  if (f.activity === 'eating') {
    line(ctx, 5, -19, 9, -25 + Math.sin(time * 9) * 1.4);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(10, -33 + Math.sin(time * 9) * 1.4);
    ctx.lineTo(15.5, -24 + Math.sin(time * 9) * 1.4);
    ctx.lineTo(4.5, -24 + Math.sin(time * 9) * 1.4);
    ctx.fill();
    ctx.fillStyle = '#2f3d35';
    ctx.fillRect(7.5, -27 + Math.sin(time * 9) * 1.4, 5, 3.4);
    return;
  }
  if (f.activity === 'trading') {
    line(ctx, 5, -19, 12, -17);
    ctx.fillStyle = '#f4c542';
    ellipse(ctx, 14, -20 - Math.abs(Math.sin(time * 5)) * 7, 3.6, 3.6);
    return;
  }
  const wave = f.activity === 'talking' ? Math.sin(time * 6) * 2.5 : 0;
  line(ctx, 5, -20, 8 + (f.moving ? Math.sin(f.stride) * 4 : 0), -11 - Math.max(0, wave));
}

function drawAsleep(ctx: Ctx, look: Look, time: number): void {
  const breath = Math.sin(time * 1.6) * 0.6;
  ctx.fillStyle = '#efe7d6';
  roundRect(ctx, 5, -11, 15, 10, 4);
  ctx.fill();
  drawHead(ctx, 'helper', look, 10, -9, true);
  ctx.fillStyle = look.coat;
  roundRect(ctx, -19, -13 - breath, 25, 14 + breath, 6);
  ctx.fill();
  ctx.fillStyle = look.coatDark;
  roundRect(ctx, 1, -13 - breath, 5, 14 + breath, 2);
  ctx.fill();
}

export function drawSnore(ctx: Ctx, f: Figure, time: number): void {
  ctx.textAlign = 'left';
  ctx.fillStyle = '#eef2ff';
  for (let i = 0; i < 3; i += 1) {
    const life = (time * 0.4 + i / 3 + f.x * 0.01) % 1;
    ctx.globalAlpha = Math.sin(life * Math.PI);
    ctx.font = `700 ${8 + life * 6}px ${FONT}`;
    ctx.fillText('Z', f.x + 12 * f.facing + life * 9, f.y - 20 - life * 22);
  }
  ctx.globalAlpha = 1;
}
