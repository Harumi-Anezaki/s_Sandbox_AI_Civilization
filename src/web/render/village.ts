import { STOCK_MAX } from '../../shared/balance.ts';
import { AREAS, BOARD } from '../../shared/map.ts';
import type { Frame } from '../../shared/protocol.ts';
import { cliffFaces } from './island.ts';
import { CHERRY } from './land.ts';
import { paintFaces, visible, type Light, type Model } from './mesh.ts';
import { makeBarrel, makeBoard, makeCrates, makeFence, makeGranary, makeHay, makeLantern, makePole, makeScarecrow, makeStall } from './models/props.ts';
import { makeBush, makeCherry, makeRock, makeStump, makeTrees } from './models/trees.ts';
import { makeCanvas, scatter, type Ctx } from './space.ts';

/** 島の上に立っている物。置き場所と、資源の量に合わせた増減、日の向きに合わせた塗り直しを受け持つ。 */

export interface Item {
  model: Model;
  x: number;
  y: number;
  scale: number;
  /** 風でゆれる大きさ */
  sway: number;
  /** キャラが後ろに隠れた時に、透けて見せる */
  sheer: boolean;
}

interface Tree extends Item {
  /** 0:切り株 〜 1:育ちきった木。変わる時は、少しずつ動かす */
  grown: number;
  order: number;
}

export const LANTERNS = [
  { x: 474, y: 268 }, { x: 668, y: 288 }, { x: 456, y: 420 }, { x: 676, y: 420 }, { x: 352, y: 296 }, { x: 726, y: 478 }, { x: 716, y: 236 }, { x: 560, y: 486 },
] as const;
export const POLES = [{ x: 688, y: 56 }, { x: 930, y: 56 }, { x: 934, y: 214 }, { x: 684, y: 214 }] as const;

function forestSpots(): { x: number; y: number; size: number }[] {
  const { x, y, w, h } = AREAS.forest;
  const random = scatter(23);
  const spots: { x: number; y: number; size: number }[] = [];
  for (let tries = 0; spots.length < STOCK_MAX.wood && tries < 6000; tries += 1) {
    const spot = { x: x + 14 + random() * (w - 28), y: y + 18 + random() * (h - 26), size: 0.74 + random() * 0.26 };
    if (spots.every((s) => Math.hypot(s.x - spot.x, (s.y - spot.y) * 1.2) > 36)) spots.push(spot);
  }
  return spots;
}

export class Village {
  /** 日の向きが変わったら塗り直す模型 */
  #models: Model[] = [];
  #trees: Tree[] = [];
  #stump: Model;
  #fixed: Item[] = [];
  #lanterns: { dark: Model; lit: Model };
  #stalls: { key: string; items: Item[] } = { key: '', items: [] };
  #board: { key: number; item: Item | null } = { key: -1, item: null };
  /** 備蓄の掟ができると現れる蔵 */
  #granary: Item;
  #hasGranary = false;
  #cliff = visible(cliffFaces());
  #cliffImage = makeCanvas(1, 1);
  #light: Light;
  #lit = 0;
  /** 木が切られた・育った時に知らせる */
  onTree: (tree: { x: number; y: number }, grew: boolean) => void = () => {};

  constructor(light: Light) {
    this.#light = light;
    const keep = (model: Model): Model => {
      this.#models.push(model);
      return model;
    };
    const trees = makeTrees(light).map(keep);
    this.#stump = keep(makeStump(light));
    const random = scatter(29);
    this.#trees = forestSpots().map((s, i) => ({
      model: trees[Math.floor(random() * trees.length)]!, x: s.x, y: s.y, scale: s.size, sway: 0.012 + random() * 0.01, sheer: true, grown: 1, order: i,
    }));

    const add = (model: Model, x: number, y: number, scale = 1, sway = 0, sheer = false): void => void this.#fixed.push({ model, x, y, scale, sway, sheer });
    add(keep(makeCherry(light)), CHERRY.x, CHERRY.y, 1, 0.008, true);
    // 島のふちにも木を立てて、林が続いているように見せる
    for (const [n, x, y, size] of [[0, 4, 78, 0.8], [4, 28, 34, 0.86], [2, -8, 188, 0.8], [1, 128, 6, 0.8], [0, 232, 4, 0.74], [5, 398, 30, 0.72], [2, 612, 14, 0.62], [3, 566, 22, 0.66], [4, 972, 116, 0.72], [1, 976, 232, 0.7], [5, -14, 300, 0.7], [3, 706, 634, 0.56]] as const) {
      add(trees[n]!, x, y, size, 0.012, true);
    }
    const bushes = [makeBush(light, 4, '#3b7d57', '#9bc76a'), makeBush(light, 6, '#4b8a58', '#c6d873')].map(keep);
    for (const [n, x, y, size] of [[0, 404, 292, 1], [1, 60, 322, 1], [0, 88, 334, 0.7], [1, 424, 566, 1.1], [0, 446, 578, 0.8], [1, 664, 600, 1], [0, 968, 330, 1], [1, 508, 40, 1], [0, 604, 164, 0.8], [1, 432, 196, 0.9], [0, 520, 560, 0.7], [1, 958, 492, 0.8]] as const) {
      add(bushes[n]!, x, y, size);
    }
    const rocks = [makeRock(light, 3, 13), makeRock(light, 8, 8.5), makeRock(light, 14, 6)].map(keep);
    for (const [n, x, y, size] of [[0, 440, 90, 1], [1, 466, 100, 1], [0, 500, 612, 1.1], [2, 528, 616, 1], [1, 742, 566, 1], [2, 730, 552, 1], [0, 936, 590, 0.9], [1, 14, 356, 1], [2, 640, 210, 1], [1, 962, 292, 1], [2, 410, 470, 1], [1, 936, 622, 0.9]] as const) {
      add(rocks[n]!, x, y, size);
    }
    add(keep(makeScarecrow(light)), 398, 492, 1);
    const hay = keep(makeHay(light));
    add(hay, 58, 356, 1);
    add(hay, 92, 350, 0.86);
    add(hay, 414, 612, 0.9);
    const { x, y, h } = AREAS.farm;
    const [across, down] = [keep(makeFence(light, 35, 0)), keep(makeFence(light, 0, 32))];
    for (let i = 0; i < 10; i += 1) add(across, x - 4 + i * 36, y + h + 12);
    for (let i = 0; i < 7; i += 1) add(down, x - 10, y + 6 + i * 32);
    const pole = keep(makePole(light));
    for (const p of POLES) add(pole, p.x, p.y);
    add(keep(makeCrates(light)), 700, 116);
    const barrel = keep(makeBarrel(light));
    add(barrel, 914, 120);
    add(barrel, 906, 134, 0.92);
    this.#granary = { model: keep(makeGranary(light)), ...GRANARY, scale: 1, sway: 0, sheer: false };
    this.#lanterns = { dark: keep(makeLantern(light, false)), lit: keep(makeLantern(light, true)) };
  }

  /** 在庫・貼り紙・木の数を、今の世界に合わせる */
  update(frame: Frame, dt: number): void {
    const { food, wood, stardust } = frame.market;
    const key = [Math.ceil(food * 0.7), Math.ceil(wood * 0.45), Math.min(3, stardust)].join();
    if (key !== this.#stalls.key) {
      const [left, right] = [makeStall(this.#light, '#d9584a', { food, wood: 0, stardust: 0 }), makeStall(this.#light, '#2f8f9e', { food: 0, wood, stardust })];
      const item = (model: Model, x: number): Item => ({ model, x, y: 58, scale: 1, sway: 0, sheer: false });
      this.#stalls = { key, items: [item(left, 712), item(right, 818)] };
    }
    if (frame.notices.length !== this.#board.key) {
      this.#board = { key: frame.notices.length, item: { model: makeBoard(this.#light, frame.notices.length), x: BOARD.x, y: BOARD.y, scale: 1, sway: 0, sheer: false } };
    }
    this.#hasGranary = hasGranary(frame);
    const standing = (frame.stocks.wood / STOCK_MAX.wood) * this.#trees.length;
    for (const tree of this.#trees) {
      const goal = tree.order < standing ? 1 : 0;
      if (tree.grown === 1 && goal === 0) this.onTree(tree, false);
      if (tree.grown === 0 && goal === 1) this.onTree(tree, true);
      tree.grown = goal > tree.grown ? Math.min(goal, tree.grown + dt * 0.9) : Math.max(goal, tree.grown - dt * 2.4);
    }
  }

  /** 日の向きに合わせて塗り直す。1回に数個ずつなので、動きは止まらない */
  relight(light: Light, density: number, all = false): void {
    this.#light = light;
    const extra = [...this.#stalls.items.map((i) => i.model), ...(this.#board.item ? [this.#board.item.model] : [])];
    const list = [...this.#models, ...extra];
    const count = all ? list.length : 2;
    for (let i = 0; i < count; i += 1) list[(this.#lit + i) % list.length]!.relight(light);
    this.#lit += count;
    if (all || this.#lit % 80 < 2) this.#bakeCliff(light, density);
  }

  #bakeCliff(light: Light, density: number): void {
    const [canvas, ctx] = this.#cliffImage;
    const [width, height] = [Math.ceil(CLIFF.w * density), Math.ceil(CLIFF.h * density)];
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(density, 0, 0, density, -CLIFF.x * density, -CLIFF.y * density);
    paintFaces(ctx, this.#cliff, light);
  }

  drawCliff(ctx: Ctx): void {
    ctx.drawImage(this.#cliffImage[0], CLIFF.x, CLIFF.y, CLIFF.w, CLIFF.h);
  }

  drawShadows(ctx: Ctx): void {
    for (const i of this.#fixed) i.model.drawShadow(ctx, i.x, i.y, i.scale);
    for (const i of [...this.#stalls.items, this.#board.item]) i?.model.drawShadow(ctx, i.x, i.y);
    if (this.#hasGranary) this.#granary.model.drawShadow(ctx, GRANARY.x, GRANARY.y);
    for (const l of LANTERNS) this.#lanterns.dark.drawShadow(ctx, l.x, l.y);
    for (const t of this.#trees) {
      if (t.grown > 0.02) t.model.drawShadow(ctx, t.x, t.y, t.scale * t.grown);
      else this.#stump.drawShadow(ctx, t.x, t.y);
    }
  }

  /** 奥から順に並べて描けるように、足元の y と描き方の組で返す */
  layers(time: number, night: number, hides: (item: Item) => boolean): { y: number; draw: (ctx: Ctx) => void }[] {
    const put = (i: Item, scale = i.scale) => ({
      y: i.y,
      draw: (ctx: Ctx): void => {
        const veiled = i.sheer && hides(i);
        if (veiled) ctx.globalAlpha = 0.42;
        i.model.draw(ctx, i.x, i.y, scale, i.sway && Math.sin(time * 1.2 + i.x * 0.02) * i.sway);
        ctx.globalAlpha = 1;
      },
    });
    return [
      ...this.#fixed.map((i) => put(i)),
      ...this.#stalls.items.map((i) => put(i)),
      ...(this.#board.item ? [put(this.#board.item)] : []),
      ...(this.#hasGranary ? [put(this.#granary)] : []),
      ...LANTERNS.map((l, i) => put({ model: isLit(i, night) ? this.#lanterns.lit : this.#lanterns.dark, ...l, scale: 1, sway: 0, sheer: false })),
      ...this.#trees.map((t) =>
        t.grown > 0.02 ? put(t, t.scale * overshoot(t.grown)) : put({ ...t, model: this.#stump, scale: 1, sway: 0, sheer: false }),
      ),
    ];
  }
}

const GRANARY = { x: 494, y: 216 } as const;

/** 備蓄の掟があるか、掟をやめた後も食料が残っている間は、蔵を出しておく */
export function hasGranary(frame: Frame): boolean {
  return frame.granary > 0 || frame.laws.some((l) => l.kind === 'reserve');
}

const CLIFF = { x: -60, y: 60, w: 1090, h: 660 } as const;

/** 日が暮れると、灯籠が1つずつ順に灯る */
export function isLit(index: number, night: number): boolean {
  return night > 0.12 + index * 0.07;
}

/** 育つ時に、少し行きすぎてから落ち着く */
function overshoot(t: number): number {
  return t >= 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
}
