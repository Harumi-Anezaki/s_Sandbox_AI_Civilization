import { AREAS, CAMPFIRE } from '../../shared/map.ts';
import { css, ellipse, mixRgb, rgb, scatter, type Ctx, type Rgb } from './space.ts';

/** 人の手が入った場所の地面。畑の土・広場の石畳・市場の床板。座標は、マップと同じ。 */

export const PLAZA = { x: 570, y: 348, r: 120 } as const;
const SOIL = { dark: rgb('#6f4c38'), mid: rgb('#8d6446'), light: rgb('#a87a55') };

export function drawFieldBed(ctx: Ctx): void {
  const { x, y, w, h } = AREAS.farm;
  const random = scatter(44);
  ctx.fillStyle = 'rgb(66 62 38 / 0.35)';
  ctx.beginPath();
  ctx.roundRect(x - 7, y - 4, w + 14, h + 14, 24);
  ctx.fill();
  ctx.fillStyle = css(SOIL.dark);
  ctx.beginPath();
  ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 20);
  ctx.fill();
  const row = (h - 12) / 5;
  for (let i = 0; i < 5; i += 1) {
    const top = y + 7 + i * row;
    const ridge = ctx.createLinearGradient(0, top, 0, top + row - 7);
    ridge.addColorStop(0, css(SOIL.light));
    ridge.addColorStop(0.55, css(SOIL.mid));
    ridge.addColorStop(1, css(SOIL.dark));
    ctx.fillStyle = ridge;
    ctx.beginPath();
    ctx.roundRect(x + 8, top, w - 16, row - 7, 12);
    ctx.fill();
    for (let k = 0; k < 42; k += 1) {
      ctx.fillStyle = random() > 0.5 ? 'rgb(190 144 104 / 0.6)' : 'rgb(82 54 40 / 0.55)';
      ellipse(ctx, x + 16 + random() * (w - 32), top + 4 + random() * (row - 16), 1.2 + random() * 2.6, 1 + random() * 1.8);
    }
  }
}

/** 広場の石畳。中央から8方向へ、色の違う石で星の模様を入れる */
export function drawPaving(ctx: Ctx): void {
  const random = scatter(5);
  const { x, y, r } = PLAZA;
  ctx.fillStyle = '#7f8a55';
  ellipse(ctx, x, y + 3, r + 9, r + 8);
  ctx.fillStyle = '#a3977f';
  ellipse(ctx, x, y, r + 4, r + 4);
  const stones = [rgb('#ddd2bb'), rgb('#cfc3ab'), rgb('#e6dcc6'), rgb('#c6bba6')];
  const [clay, slate] = [rgb('#cf9a78'), rgb('#9fb3b8')];
  for (let ring = 0; ring < 6; ring += 1) {
    const inner = 28 + ring * 15.4;
    const count = Math.round((Math.PI * 2 * inner) / 16.5 / 8) * 8;
    for (let i = 0; i < count; i += 1) {
      const from = ((i - 0.5) / count) * Math.PI * 2;
      const to = ((i + 0.5) / count) * Math.PI * 2;
      const angle = (from + to) / 2;
      const star = 36 + 46 * Math.abs(Math.cos(angle * 4)) ** 3;
      const inStar = inner < star;
      const base = ring === 5 ? slate : inStar ? clay : stones[Math.floor(random() * 4)]!;
      const color = base.map((v) => v * (0.94 + random() * 0.1)) as unknown as Rgb;
      const gap = 1.1 / inner;
      ctx.beginPath();
      ctx.arc(x, y, inner + 14, from + gap, to - gap);
      ctx.arc(x, y, inner + 0.8, to - gap, from + gap, true);
      ctx.closePath();
      ctx.fillStyle = css(color);
      ctx.fill();
      // 上のふちだけを明るくすると、石が少し盛り上がって見える
      ctx.strokeStyle = Math.sin(angle) < 0 ? 'rgb(255 252 236 / 0.55)' : 'rgb(96 82 66 / 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, Math.sin(angle) < 0 ? inner + 13.4 : inner + 14, from + gap, to - gap);
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#7d7268';
  ellipse(ctx, CAMPFIRE.x, CAMPFIRE.y - 4, 29, 28);
  ctx.fillStyle = '#4a403c';
  ellipse(ctx, CAMPFIRE.x, CAMPFIRE.y - 3, 22, 21);
}

export function drawDeck(ctx: Ctx): void {
  const { x, y, w, h } = AREAS.market;
  const random = scatter(13);
  ctx.fillStyle = 'rgb(54 62 36 / 0.4)';
  ctx.beginPath();
  ctx.roundRect(x - 8, y - 2, w + 18, h + 20, 14);
  ctx.fill();
  ctx.fillStyle = '#6f4c33';
  ctx.beginPath();
  ctx.roundRect(x - 4, y, w + 8, h + 9, 8);
  ctx.fill();
  const planks = 9;
  for (let i = 0; i < planks; i += 1) {
    const height = (h - 2) / planks;
    const joint = x + w * (0.25 + random() * 0.5);
    for (const [from, to] of [[x - 2, joint], [joint + 1.6, x + w + 2]] as const) {
      ctx.fillStyle = css(mixRgb(rgb('#b98a5c'), rgb('#d9b07d'), random()));
      ctx.fillRect(from, y + 1 + i * height, to - from, height - 1.8);
    }
    ctx.fillStyle = 'rgb(255 238 200 / 0.25)';
    ctx.fillRect(x - 2, y + 1 + i * height, w + 4, 1.6);
  }
}
