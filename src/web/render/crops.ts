import { STOCK_MAX } from '../../shared/balance.ts';
import { AREAS } from '../../shared/map.ts';
import { makeCanvas, scatter, TILT, line, type Ctx } from './space.ts';

/** 畑の麦。食料の在庫の数だけ実り、採られた所は芽に戻る。 */

type State = 'ripe' | 'sprout' | 'withered';

const DENSITY = 3;
const SIZE = { w: 62, h: 46 } as const;
const KINDS = 3;

function bake(state: State, seed: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(SIZE.w * DENSITY, SIZE.h * DENSITY);
  ctx.scale(DENSITY, DENSITY);
  ctx.translate(SIZE.w / 2, SIZE.h - 6);
  ctx.lineCap = 'round';
  const random = scatter(seed);
  const stalks = Array.from({ length: state === 'ripe' ? 30 : 13 }, () => ({ x: (random() - 0.5) * 44, y: (random() - 0.5) * 9, r: random(), lean: random() - 0.5 })).sort((a, b) => a.y - b.y);
  for (const s of stalks) {
    if (state === 'sprout') {
      ctx.lineWidth = 1.7;
      for (const side of [-1, 1]) {
        ctx.strokeStyle = side < 0 ? '#7fae52' : '#a8cf68';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.quadraticCurveTo(s.x + side * 1, s.y - 4, s.x + side * 3.6, s.y - 5 - s.r * 3);
        ctx.stroke();
      }
      continue;
    }
    const withered = state === 'withered';
    const height = withered ? 7 + s.r * 7 : 21 + s.r * 9;
    const top = { x: s.x + s.lean * (withered ? 15 : 6), y: s.y - height };
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = withered ? '#8b7a5c' : ['#a9ad4b', '#c0b453', '#93a046'][Math.floor(s.r * 3)]!;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.quadraticCurveTo(s.x, s.y - height * 0.6, top.x, top.y);
    ctx.stroke();
    if (withered) continue;
    ctx.save();
    ctx.translate(top.x, top.y);
    ctx.rotate(s.lean * 0.7);
    ctx.fillStyle = ['#e9b23c', '#f6cd63', '#dc9c2e'][Math.floor(s.r * 2.99)]!;
    ctx.beginPath();
    ctx.ellipse(0, -3.6, 2.1, 5.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgb(255 240 178 / 0.85)';
    ctx.lineWidth = 0.8;
    line(ctx, 0.7, -7.4, 0.9, -1);
    line(ctx, 0, -8.4, s.lean * 2, -12.6);
    ctx.restore();
  }
  return canvas;
}

const SPOTS = (() => {
  const { x, y, w, h } = AREAS.farm;
  const random = scatter(31);
  const columns = STOCK_MAX.food / 5;
  return Array.from({ length: STOCK_MAX.food }, (_, i) => ({
    x: x + 32 + (i % columns) * ((w - 64) / (columns - 1)),
    y: y + 29 + Math.floor(i / columns) * ((h - 12) / 5),
    order: random(),
    kind: i % KINDS,
  })).sort((a, b) => a.order - b.order);
})();

export class Crops {
  #images = Object.fromEntries(
    (['ripe', 'sprout', 'withered'] as const).map((state) => [state, Array.from({ length: KINDS }, (_, i) => bake(state, i * 7 + 3))]),
  ) as Record<State, HTMLCanvasElement[]>;

  layers(stock: number, crisis: boolean, time: number, people: { x: number; y: number }[]): { y: number; draw: (ctx: Ctx) => void }[] {
    return SPOTS.map((spot, i) => {
      const state: State = i < stock ? 'ripe' : crisis ? 'withered' : 'sprout';
      // 風の波が、畑の上を左から右へ渡っていくように、場所ごとに時間をずらす
      const lean = state === 'ripe' ? Math.sin(time * 1.7 - spot.x * 0.024 + spot.y * 0.01) * 0.13 + 0.04 : 0;
      // 麦の後ろに立つキャラが、隠れてしまわないように透かす
      const hides = people.some((p) => p.y < spot.y && spot.y - p.y < 46 && Math.abs(p.x - spot.x) < 36);
      return {
        y: spot.y,
        draw: (ctx: Ctx): void => {
          ctx.save();
          if (hides) ctx.globalAlpha = 0.5;
          ctx.transform(1, 0, -lean, 1, spot.x, spot.y * TILT);
          ctx.drawImage(this.#images[state][spot.kind]!, -SIZE.w / 2, -SIZE.h + 6, SIZE.w, SIZE.h);
          ctx.restore();
        },
      };
    });
  }
}
