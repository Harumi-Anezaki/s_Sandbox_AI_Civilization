import { STOCK_MAX } from '../../shared/balance.ts';
import { AREAS, BOARD, CAMPFIRE } from '../../shared/map.ts';
import type { Pile } from '../../shared/types.ts';
import { roundRect, scatter } from './ground.ts';

/** 資源の量に合わせて変わる物（木・作物・市場・掲示板）と、動く物（たき火・星のかけら）。 */

type Ctx = CanvasRenderingContext2D;

const TREES = plantTrees();
const CROPS = plantCrops();

/** 木は残っている木材の数だけ立ち、切られた分は切り株になる */
function plantTrees(): { x: number; y: number; size: number }[] {
  const { x, y, w, h } = AREAS.forest;
  const random = scatter(23);
  const trees: { x: number; y: number; size: number }[] = [];
  for (let tries = 0; trees.length < STOCK_MAX.wood && tries < 4000; tries += 1) {
    const spot = { x: x + 24 + random() * (w - 48), y: y + 34 + random() * (h - 50), size: 0.85 + random() * 0.35 };
    if (trees.every((t) => Math.hypot(t.x - spot.x, (t.y - spot.y) * 1.3) > 34)) trees.push(spot);
  }
  return trees;
}

function plantCrops(): { x: number; y: number }[] {
  const { x, y, w, h } = AREAS.farm;
  const random = scatter(31);
  const columns = STOCK_MAX.food / 5;
  return Array.from({ length: STOCK_MAX.food }, (_, i) => ({
    x: x + 34 + (i % columns) * ((w - 68) / (columns - 1)),
    y: y + 38 + Math.floor(i / columns) * ((h - 20) / 5),
    order: random(),
  })).sort((a, b) => a.order - b.order);
}

export function drawScenery(ctx: Ctx, stocks: { food: number; wood: number }, crisis: boolean, notices: number): void {
  const plants = CROPS.map((c, i) => ({ ...c, grown: i < stocks.food })).sort((a, b) => a.y - b.y);
  for (const p of plants) drawCrop(ctx, p.x, p.y, p.grown, crisis);
  const trees = TREES.map((t, i) => ({ ...t, standing: i < Math.round((stocks.wood / STOCK_MAX.wood) * TREES.length) }));
  for (const t of trees.sort((a, b) => a.y - b.y)) {
    if (t.standing) drawTree(ctx, t.x, t.y, t.size);
    else drawStump(ctx, t.x, t.y);
  }
  const { x, y, w } = AREAS.market;
  drawStall(ctx, x + 26, y + 18, '#d65b4a');
  drawStall(ctx, x + w - 104, y + 18, '#3f86a8');
  drawBoard(ctx, notices);
}

function drawTree(ctx: Ctx, x: number, y: number, size: number): void {
  ctx.fillStyle = 'rgba(35, 55, 30, 0.28)';
  ellipse(ctx, x + 3, y + 1, 15 * size, 5.5 * size);
  ctx.fillStyle = '#7a5232';
  ctx.fillRect(x - 2.5, y - 12 * size, 5, 13 * size);
  for (const [dx, dy, r, color] of [[0, -19, 14, '#2f6b45'], [-7, -15, 9, '#357650'], [6, -23, 9.5, '#3f8559'], [-2, -28, 7.5, '#55996a']] as const) {
    ctx.fillStyle = color;
    ellipse(ctx, x + dx * size, y + dy * size, r * size, r * size * 0.92);
  }
}

function drawStump(ctx: Ctx, x: number, y: number): void {
  ctx.fillStyle = '#7a5232';
  ctx.fillRect(x - 5, y - 5, 10, 6);
  ctx.fillStyle = '#d3a873';
  ellipse(ctx, x, y - 5, 5, 2.8);
}

function drawCrop(ctx: Ctx, x: number, y: number, grown: boolean, crisis: boolean): void {
  ctx.lineCap = 'round';
  ctx.lineWidth = 2;
  if (!grown) {
    ctx.strokeStyle = crisis ? '#6b5337' : '#86a85a';
    for (const dx of crisis ? [-3, 3] : [-2.5, 0, 2.5]) line(ctx, x, y, x + dx, y - (crisis ? 3 : 6));
    return;
  }
  for (const [dx, height] of [[-6, 15], [-2, 19], [2, 18], [6, 14]] as const) {
    ctx.strokeStyle = '#7f9a3c';
    line(ctx, x + dx * 0.4, y, x + dx, y - height);
    ctx.fillStyle = '#efc24a';
    ellipse(ctx, x + dx, y - height - 3, 2.3, 4.6);
  }
}

function drawStall(ctx: Ctx, x: number, y: number, color: string): void {
  ctx.fillStyle = 'rgba(60, 45, 25, 0.25)';
  ellipse(ctx, x + 40, y + 56, 46, 9);
  ctx.fillStyle = '#80592f';
  ctx.fillRect(x + 3, y + 12, 4, 44);
  ctx.fillRect(x + 73, y + 12, 4, 44);
  ctx.fillStyle = '#a87842';
  ctx.fillRect(x, y + 34, 80, 20);
  ctx.fillStyle = '#c4935a';
  ctx.fillRect(x, y + 31, 80, 6);
  for (const [dx, fill] of [[12, '#e9b949'], [26, '#c65a3c'], [42, '#8a5f34'], [58, '#7aa04a']] as const) {
    ctx.fillStyle = fill;
    ellipse(ctx, x + dx + 4, y + 29, 6, 4.4);
  }
  for (let i = 0; i < 8; i += 1) {
    ctx.fillStyle = i % 2 ? '#fdf6e6' : color;
    ctx.beginPath();
    ctx.moveTo(x - 4 + i * 11, y - 2);
    ctx.lineTo(x + 7 + i * 11, y - 2);
    ctx.lineTo(x + 7 + i * 11, y + 14);
    ctx.arc(x + 1.5 + i * 11, y + 14, 5.5, 0, Math.PI);
    ctx.fill();
  }
}

function drawBoard(ctx: Ctx, notices: number): void {
  const { x, y } = BOARD;
  ctx.fillStyle = '#6d4c2c';
  ctx.fillRect(x - 28, y - 32, 5, 38);
  ctx.fillRect(x + 23, y - 32, 5, 38);
  ctx.fillStyle = '#95693d';
  roundRect(ctx, x - 34, y - 42, 68, 32, 4);
  ctx.fill();
  ctx.fillStyle = '#b98a57';
  roundRect(ctx, x - 30, y - 38, 60, 24, 2);
  ctx.fill();
  for (let i = 0; i < notices; i += 1) {
    ctx.save();
    ctx.translate(x - 23 + i * 11.5, y - 27 + (i % 2) * 3);
    ctx.rotate((i % 2 ? 1 : -1) * 0.09);
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(-4.5, -6, 9, 12);
    ctx.fillStyle = '#c8473b';
    ellipse(ctx, 0, -5, 1.3, 1.3);
    ctx.restore();
  }
}

export function drawCampfire(ctx: Ctx, time: number, night: number): void {
  const { x, y } = CAMPFIRE;
  ctx.strokeStyle = '#5a3a20';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  line(ctx, x - 12, y + 3, x + 12, y - 4);
  line(ctx, x + 12, y + 3, x - 12, y - 4);
  // 昼は小さな残り火、夜は大きな炎になる
  const size = 0.35 + night * 0.65;
  for (const [scale, color, speed] of [[1, '#f0762b', 7], [0.68, '#f9ad3a', 9], [0.38, '#ffe58a', 12]] as const) {
    const flicker = 1 + Math.sin(time * speed) * 0.09 + Math.sin(time * speed * 1.7 + 2) * 0.06;
    const h = 34 * size * scale * flicker;
    const w = 13 * size * scale;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - w, y - 1);
    ctx.quadraticCurveTo(x - w * 1.1, y - h * 0.55, x + Math.sin(time * speed) * 2, y - h);
    ctx.quadraticCurveTo(x + w * 1.1, y - h * 0.55, x + w, y - 1);
    ctx.quadraticCurveTo(x, y + 5, x - w, y - 1);
    ctx.fill();
  }
}

export function drawPile(ctx: Ctx, pile: Pile, time: number): void {
  const glow = 0.55 + Math.sin(time * 2.6 + pile.id) * 0.2;
  const halo = ctx.createRadialGradient(pile.x, pile.y - 4, 2, pile.x, pile.y - 4, 42);
  halo.addColorStop(0, `rgba(255, 236, 150, ${glow})`);
  halo.addColorStop(1, 'rgba(255, 236, 150, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(pile.x - 42, pile.y - 46, 84, 84);
  for (let i = 0; i < pile.amount; i += 1) {
    const angle = i * 2.4 + pile.id;
    const r = i === 0 ? 0 : 10 + (i % 3) * 4;
    drawStar(ctx, pile.x + Math.cos(angle) * r, pile.y + Math.sin(angle) * r * 0.6, 5.2 + Math.sin(time * 4 + i * 1.9) * 0.9);
  }
}

export function drawStar(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.fillStyle = '#ffd84f';
  ctx.strokeStyle = '#b57d05';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const length = i % 2 ? r * 0.45 : r;
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, 0), Math.max(ry, 0), 0, 0, Math.PI * 2);
  ctx.fill();
}

export function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
