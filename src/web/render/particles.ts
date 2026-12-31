import { CAMPFIRE, POND } from '../../shared/map.ts';
import { CHERRY } from './land.ts';
import { drawGlow, ellipse, rgb, scatter, TILT, type Ctx } from './space.ts';

/** 花びら・火の粉・木くずなどの、小さく動くもの。座標は、斜めから見た平面。 */

type Kind = 'petal' | 'spark' | 'smoke' | 'chip' | 'leaf' | 'dust' | 'glint';

interface Bit {
  kind: Kind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  turn: number;
  color: string;
}

const MOST = 420;
const [SMOKE, EMBER, ICE, FIREFLY] = [rgb('#e6e0dc'), rgb('#ff9440'), rgb('#a9dcff'), rgb('#d6ff80')];
const COLORS: Record<Kind, string[]> = {
  petal: ['#ffc4d4', '#ffdbe5', '#f7a3ba'],
  spark: ['#ffb14a', '#ffd98a', '#ff7a2e'],
  smoke: ['#d9d4d0'],
  chip: ['#e2b981', '#c48f58', '#f4d9a6'],
  leaf: ['#8cc069', '#5fa878', '#c6d873'],
  dust: ['#e0b878', '#c99a5a'],
  glint: ['#dff4ff', '#fff3c4', '#a9dcff'],
};
/** 落ちる速さ（マイナスなら昇る） */
const FALLING: Record<Kind, number> = { petal: 0, spark: -26, smoke: -5, chip: 190, leaf: 34, dust: 0, glint: 60 };

const FIREFLIES = (() => {
  const random = scatter(51);
  return Array.from({ length: 34 }, (_, i) => {
    const home = i < 16 ? { x: POND.x - 10, y: POND.y - 10, w: 230, h: 150 } : i < 27 ? { x: 205, y: 160, w: 360, h: 220 } : { x: 205, y: 440, w: 340, h: 160 };
    return { x: home.x + (random() - 0.5) * home.w, y: (home.y + (random() - 0.5) * home.h) * TILT, a: random() * 6, b: random() * 6, speed: 0.4 + random() * 0.5 };
  });
})();

export class Particles {
  #bits: Bit[] = [];
  #due: Record<string, number> = {};
  #random = Math.random;

  /** 1秒に rate 個の割合で make を呼ぶ */
  #every(name: string, rate: number, dt: number, make: () => void): void {
    this.#due[name] = (this.#due[name] ?? 0) + rate * dt;
    while (this.#due[name]! >= 1) {
      this.#due[name]! -= 1;
      make();
    }
  }

  #add(kind: Kind, x: number, y: number, vx: number, vy: number, life: number, size: number): void {
    if (this.#bits.length >= MOST) return;
    const colors = COLORS[kind];
    this.#bits.push({ kind, x, y, vx, vy, age: 0, life, size, turn: this.#random() * 6, color: colors[Math.floor(this.#random() * colors.length)]! });
  }

  #spread(range: number): number {
    return (this.#random() - 0.5) * range;
  }

  /** 四方へ飛び散らせる。木を切った時や、星のかけらが落ちた時 */
  burst(kind: Kind, x: number, y: number, count: number, force: number): void {
    for (let i = 0; i < count; i += 1) {
      this.#add(kind, x + this.#spread(8), y + this.#spread(6), this.#spread(force), -this.#random() * force * 0.8, 0.5 + this.#random() * (kind === 'glint' ? 1.6 : 0.8), 1.4 + this.#random() * 1.8);
    }
  }

  step(dt: number, night: number, crisis: number): void {
    this.#every('petal', 3.2 - crisis * 2, dt, () =>
      this.#add('petal', CHERRY.x + this.#spread(90), CHERRY.y * TILT - 74 + this.#spread(44), -14 - this.#random() * 24, 7 + this.#random() * 10, 9 + this.#random() * 9, 2 + this.#random() * 1.2),
    );
    this.#every('spark', 1.5 + night * 13, dt, () =>
      this.#add('spark', CAMPFIRE.x + this.#spread(16), CAMPFIRE.y * TILT - 14, this.#spread(16), -22 - this.#random() * 26, 1.2 + this.#random() * 1.8, 0.8 + this.#random() * 1.2),
    );
    this.#every('smoke', 2.2 - night * 1.4, dt, () => this.#add('smoke', CAMPFIRE.x + this.#spread(6), CAMPFIRE.y * TILT - 20, -5 + this.#spread(5), -13, 4.4, 5));
    this.#every('dust', crisis * 15, dt, () => this.#add('dust', 1020, 20 + this.#random() * 480, -70 - this.#random() * 80, this.#spread(14), 9, 1 + this.#random() * 1.6));
    for (const b of this.#bits) {
      b.age += dt;
      b.vy += FALLING[b.kind] * dt;
      const flutter = b.kind === 'petal' || b.kind === 'leaf' ? Math.sin(b.age * 2.6 + b.turn) * 16 : b.kind === 'spark' ? Math.sin(b.age * 5 + b.turn) * 14 : 0;
      b.x += (b.vx + flutter) * dt;
      b.y += b.vy * dt;
    }
    this.#bits = this.#bits.filter((b) => b.age < b.life);
  }

  /** 光を受けるもの。島と一緒に暗くなる */
  drawLit(ctx: Ctx): void {
    for (const b of this.#bits) {
      if (b.kind === 'spark' || b.kind === 'glint') continue;
      const t = b.age / b.life;
      ctx.fillStyle = b.color;
      if (b.kind === 'smoke') {
        drawGlow(ctx, SMOKE, b.x, b.y, b.size * 2 + t * 22, Math.sin(t * Math.PI) * 0.34);
        continue;
      }
      ctx.globalAlpha = Math.min(1, (1 - t) * 4) * (b.kind === 'dust' ? 0.55 : 0.95);
      if (b.kind === 'dust') ellipse(ctx, b.x, b.y, b.size * 3.4, b.size * 0.6);
      else ellipse(ctx, b.x, b.y, b.size, b.size * (0.35 + Math.abs(Math.sin(b.age * 3 + b.turn)) * 0.6), b.turn + b.age * 1.4);
    }
    ctx.globalAlpha = 1;
  }

  /** 自分で光るもの。暗くした後に描く */
  drawGlowing(ctx: Ctx, night: number, time: number): void {
    ctx.globalCompositeOperation = 'lighter';
    for (const b of this.#bits) {
      if (b.kind !== 'spark' && b.kind !== 'glint') continue;
      const t = b.age / b.life;
      ctx.fillStyle = b.color;
      ctx.globalAlpha = (1 - t) * 0.95;
      ellipse(ctx, b.x, b.y, b.size, b.size);
      drawGlow(ctx, b.kind === 'spark' ? EMBER : ICE, b.x, b.y, b.size * 5, (1 - t) * 0.7);
    }
    if (night > 0.3) {
      for (const f of FIREFLIES) {
        const x = f.x + Math.sin(time * f.speed + f.a) * 24 + Math.sin(time * f.speed * 2.3 + f.b) * 7;
        const y = f.y - 16 + Math.cos(time * f.speed * 0.8 + f.b) * 14;
        const shine = Math.max(0, Math.sin(time * 1.9 * f.speed + f.a * 3)) * (night - 0.3) * 1.4;
        ctx.fillStyle = '#e6ff9a';
        ctx.globalAlpha = shine;
        ellipse(ctx, x, y, 1.5, 1.5);
        drawGlow(ctx, FIREFLY, x, y, 11, shine * 0.75);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
