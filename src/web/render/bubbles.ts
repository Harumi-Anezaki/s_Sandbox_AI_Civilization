import { MAP } from '../../shared/map.ts';
import type { Bubble } from '../../shared/types.ts';
import { FONT, lookOf } from '../theme.ts';
import { roundRect } from './ground.ts';
import { ellipse } from './scenery.ts';

/** 吹き出し。端からはみ出さず、ほかの吹き出しにも重ならない位置に置く。 */

type Ctx = CanvasRenderingContext2D;

export interface Speech {
  id: string;
  x: number;
  y: number;
  bubble: Bubble;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_WIDTH = 176;
const LINE_HEIGHT = 17;
const PAD_X = 10;
const PAD_Y = 7;
/** 足元から吹き出しの下端までの高さ */
const LIFT = 50;

/** zoom は文字の拡大率。マップが小さく表示されている時も、読める大きさにする */
export function drawBubbles(ctx: Ctx, speeches: Speech[], time: number, zoom: number): void {
  const placed: Box[] = [];
  // 拡大した座標で配置と描画をするので、位置とマップの大きさは逆に縮めて渡す
  ctx.save();
  ctx.scale(zoom, zoom);
  const right = MAP.width / zoom;
  // 下にいるキャラから置くと、上のキャラの吹き出しだけを持ち上げればすむ
  for (const speech of [...speeches].sort((a, b) => b.y - a.y)) {
    const s = { ...speech, x: speech.x / zoom, y: speech.y / zoom };
    ctx.font = `13px ${FONT}`;
    const lines = s.bubble.tone === 'wait' ? [] : wrap(ctx, s.bubble.text, MAX_WIDTH);
    const width = s.bubble.tone === 'wait' ? 40 : Math.max(...lines.map((l) => ctx.measureText(l).width)) + PAD_X * 2;
    const height = s.bubble.tone === 'wait' ? 24 : lines.length * LINE_HEIGHT + PAD_Y * 2 - 2;
    const box: Box = {
      x: Math.min(right - width - 6, Math.max(6, s.x - width / 2)),
      y: Math.max(6, s.y - LIFT / zoom - height),
      w: width,
      h: height,
    };
    for (const other of placed) if (overlaps(box, other)) box.y = Math.max(6, other.y - box.h - 5);
    placed.push(box);
    drawBubble(ctx, s, box, lines, time);
  }
  ctx.restore();
}

function drawBubble(ctx: Ctx, s: Speech, box: Box, lines: string[], time: number): void {
  const tailX = Math.min(box.x + box.w - 12, Math.max(box.x + 12, s.x));
  const bottom = box.y + box.h;
  ctx.fillStyle = 'rgba(25, 38, 32, 0.22)';
  roundRect(ctx, box.x + 1.5, box.y + 2.5, box.w, box.h, 10);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = lookOf(s.id).coatDark;
  ctx.lineWidth = 1.8;
  roundRect(ctx, box.x, box.y, box.w, box.h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(tailX - 5, bottom - 1);
  ctx.lineTo(tailX, bottom + 7);
  ctx.lineTo(tailX + 5, bottom - 1);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(tailX - 5, bottom + 0.2);
  ctx.lineTo(tailX, bottom + 7);
  ctx.lineTo(tailX + 5, bottom + 0.2);
  ctx.stroke();

  if (s.bubble.tone === 'wait') {
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = lookOf(s.id).coatDark;
      ctx.globalAlpha = 0.35 + 0.65 * Math.max(0, Math.sin(time * 5 - i * 0.9));
      ellipse(ctx, box.x + 11 + i * 9, box.y + box.h / 2, 2.6, 2.6);
    }
    ctx.globalAlpha = 1;
    return;
  }
  ctx.fillStyle = '#1f2d29';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, box.x + PAD_X, box.y + PAD_Y + LINE_HEIGHT * (i + 0.5)));
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w + 4 && b.x < a.x + a.w + 4 && a.y < b.y + b.h + 4 && b.y < a.y + a.h + 4;
}

/** 行の先頭に句読点や小さい文字が来ないように折り返す */
function wrap(ctx: Ctx, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const char of text) {
    const fits = ctx.measureText(current + char).width <= maxWidth;
    if (fits || current === '' || /[、。！？…」』）ーぁぃぅぇぉっゃゅょァィゥェォッャュョ]/.test(char)) {
      current += char;
    } else {
      lines.push(current);
      current = char;
    }
  }
  return current ? [...lines, current] : lines;
}
