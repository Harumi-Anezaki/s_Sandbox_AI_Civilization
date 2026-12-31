import { AREAS, BOARD, CAMPFIRE, MAP, POND } from '../../shared/map.ts';
import { FONT } from '../theme.ts';

/** 変わらない背景（草地・道・広場・池・市場の床）。大きさが変わった時だけ描き直す。 */

type Ctx = CanvasRenderingContext2D;

/** 毎回同じ並びになる乱数。描き直しても、草や石の位置が変わらない */
export function scatter(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function drawGround(ctx: Ctx): void {
  ctx.fillStyle = '#8fb873';
  ctx.fillRect(0, 0, MAP.width, MAP.height);
  drawMeadow(ctx);
  drawPaths(ctx);
  drawForestFloor(ctx);
  drawField(ctx);
  drawPlaza(ctx);
  drawMarketFloor(ctx);
  drawPond(ctx);
  for (const area of Object.values(AREAS)) drawSign(ctx, area.name, area.x + 10, area.y + (area.id === 'plaza' ? 26 : -4));
}

function drawMeadow(ctx: Ctx): void {
  const random = scatter(11);
  for (let i = 0; i < 46; i += 1) {
    ctx.fillStyle = i % 2 ? 'rgba(122, 166, 95, 0.35)' : 'rgba(166, 201, 134, 0.4)';
    ctx.beginPath();
    ctx.ellipse(random() * MAP.width, random() * MAP.height, 30 + random() * 80, 16 + random() * 36, random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 260; i += 1) {
    const x = random() * MAP.width;
    const y = random() * MAP.height;
    ctx.strokeStyle = random() > 0.5 ? '#719c57' : '#a9cc88';
    ctx.beginPath();
    ctx.moveTo(x - 2.5, y - 4);
    ctx.lineTo(x, y);
    ctx.lineTo(x + 2.5, y - 4.5);
    ctx.stroke();
  }
  for (let i = 0; i < 44; i += 1) {
    ctx.fillStyle = ['#fff6d8', '#f7d6e0', '#ffe48a'][i % 3]!;
    ctx.beginPath();
    ctx.arc(random() * MAP.width, random() * MAP.height, 1.9, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPaths(ctx: Ctx): void {
  const { x, y } = CAMPFIRE;
  const routes: [number, number, number, number, number, number][] = [
    [x - 60, y - 40, 460, 230, 330, 200],
    [x - 60, y + 40, 470, 450, 330, 480],
    [x + 50, y - 60, 700, 240, 790, 170],
    [x + 40, y + 80, 650, 520, 745, 545],
  ];
  for (const [width, color] of [[34, '#b99c6b'], [27, '#d2b886']] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const [x1, y1, cx, cy, x2, y2] of routes) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
    }
  }
}

function drawForestFloor(ctx: Ctx): void {
  const { x, y, w, h } = AREAS.forest;
  ctx.fillStyle = '#6d955a';
  blob(ctx, x - 8, y - 8, w + 16, h + 16, 60);
  ctx.fillStyle = '#628a50';
  blob(ctx, x + 14, y + 12, w - 28, h - 24, 50);
}

function drawField(ctx: Ctx): void {
  const { x, y, w, h } = AREAS.farm;
  ctx.fillStyle = '#8c6a45';
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.fillStyle = '#a27c52';
  for (let row = 0; row < 5; row += 1) {
    roundRect(ctx, x + 12, y + 14 + row * ((h - 20) / 5), w - 24, (h - 20) / 5 - 9, 8);
    ctx.fill();
  }
  ctx.strokeStyle = '#e8d6b2';
  ctx.lineWidth = 3;
  roundRect(ctx, x, y, w, h, 14);
  ctx.setLineDash([12, 9]);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawPlaza(ctx: Ctx): void {
  const { x, w } = AREAS.plaza;
  const cy = CAMPFIRE.y - 8;
  ctx.fillStyle = '#b5ab96';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, cy, w / 2 + 6, 118, 0, 0, Math.PI * 2);
  ctx.fill();
  const random = scatter(5);
  for (let ring = 0; ring < 6; ring += 1) {
    const count = 8 + ring * 7;
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + ring * 0.4;
      const r = 18 + ring * 18;
      ctx.fillStyle = ['#d5ccb8', '#cbc1ab', '#ddd5c3'][Math.floor(random() * 3)]!;
      ctx.beginPath();
      ctx.ellipse(x + w / 2 + Math.cos(angle) * r * 1.03, cy + Math.sin(angle) * r, 8.5, 6.6, angle, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // たき火の石
  ctx.fillStyle = '#6f675b';
  ctx.beginPath();
  ctx.ellipse(CAMPFIRE.x, CAMPFIRE.y, 25, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#3f3833';
  ctx.beginPath();
  ctx.ellipse(CAMPFIRE.x, CAMPFIRE.y, 18, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  // 掲示板の足元
  ctx.fillStyle = 'rgba(40, 45, 35, 0.22)';
  ctx.beginPath();
  ctx.ellipse(BOARD.x, BOARD.y + 5, 36, 7, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawMarketFloor(ctx: Ctx): void {
  const { x, y, w, h } = AREAS.market;
  ctx.fillStyle = '#c9b28a';
  roundRect(ctx, x, y, w, h, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 92, 54, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i < 8; i += 1) {
    ctx.beginPath();
    ctx.moveTo(x + 6, y + (h / 8) * i);
    ctx.lineTo(x + w - 6, y + (h / 8) * i);
    ctx.stroke();
  }
}

function drawPond(ctx: Ctx): void {
  const { x, y, rx, ry } = POND;
  for (const [grow, color] of [[9, '#d9caa0'], [0, '#5fa6bd'], [-14, '#74b8cb'], [-34, '#8ac8d6']] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx + grow, ry + grow, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#5d9150';
  for (const [dx, dy] of [[-48, 14], [40, -20], [52, 18]] as const) {
    ctx.beginPath();
    ctx.ellipse(x + dx, y + dy, 11, 7, 0.3, 0.4, Math.PI * 2);
    ctx.lineTo(x + dx, y + dy);
    ctx.fill();
  }
}

function drawSign(ctx: Ctx, text: string, x: number, y: number): void {
  ctx.font = `700 15px ${FONT}`;
  const width = ctx.measureText(text).width + 20;
  ctx.fillStyle = '#6d4c2c';
  ctx.fillRect(x + width / 2 - 2.5, y, 5, 18);
  ctx.fillStyle = '#8b6239';
  roundRect(ctx, x, y - 16, width, 24, 5);
  ctx.fill();
  ctx.fillStyle = '#fff4dc';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, x + width / 2, y - 3.5);
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function blob(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
}
