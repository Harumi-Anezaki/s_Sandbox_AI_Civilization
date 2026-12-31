import type { Daylight } from './daylight.ts';
import { clamp, cloudNoise, css, makeCanvas, ramp, scatter, type Ctx } from './space.ts';

/** 雲海。ノイズから作った雲の形を使い回し、時刻に合わせて色だけを塗り替える。 */

const WIDTH = 340;
const HEIGHT = 150;

interface Shape {
  body: HTMLCanvasElement;
  lit: HTMLCanvasElement;
  tinted: HTMLCanvasElement;
  ctx: Ctx;
}

/** 雲の濃さから、輪郭と、上から日が当たる所を作る */
function makeShape(seed: number): Shape {
  const density = new Float32Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const nx = (x / WIDTH - 0.5) * 2;
      const ny = (y / HEIGHT - 0.56) * 2;
      const falloff = 1 - nx * nx * 1.02 - ny * ny * (ny > 0 ? 2.1 : 1.25);
      density[y * WIDTH + x] = falloff * 1.15 + (cloudNoise(x * 0.021 + seed * 31, y * 0.034 + seed * 17, 5) - 0.5) * 1.75;
    }
  }
  const [body, bodyCtx] = makeCanvas(WIDTH, HEIGHT);
  const [lit, litCtx] = makeCanvas(WIDTH, HEIGHT);
  const bodyData = bodyCtx.createImageData(WIDTH, HEIGHT);
  const litData = litCtx.createImageData(WIDTH, HEIGHT);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const i = y * WIDTH + x;
      const d = density[i]!;
      const above = density[Math.max(0, y - 9) * WIDTH + Math.max(0, x - 2)]!;
      const alpha = ramp(d, 0.2, 0.72);
      const light = clamp(0.62 + (d - above) * 1.15 - ramp(d, 0.7, 1.7) * 0.2 - (y / HEIGHT) * 0.34);
      bodyData.data.set([255, 255, 255, alpha * 255], i * 4);
      litData.data.set([255, 255, 255, alpha * light * 255], i * 4);
    }
  }
  bodyCtx.putImageData(bodyData, 0, 0);
  litCtx.putImageData(litData, 0, 0);
  const [tinted, ctx] = makeCanvas(WIDTH, HEIGHT);
  return { body, lit, tinted, ctx };
}

interface Cloud {
  shape: number;
  /** 画面の幅・高さに対する割合 */
  x: number;
  y: number;
  size: number;
  speed: number;
  alpha: number;
  flip: boolean;
}

function row(seed: number, count: number, y: [number, number], size: [number, number], speed: [number, number], alpha: number): Cloud[] {
  const random = scatter(seed);
  const pick = ([a, b]: [number, number]): number => a + random() * (b - a);
  return Array.from({ length: count }, (_, i) => ({
    shape: Math.floor(random() * 5),
    x: (i + random() * 0.7) / count,
    y: pick(y),
    size: pick(size),
    speed: pick(speed),
    alpha: alpha * (0.75 + random() * 0.25),
    flip: random() > 0.5,
  }));
}

export class Clouds {
  #shapes = Array.from({ length: 5 }, (_, i) => makeShape(i + 1));
  #scratch = makeCanvas(WIDTH, HEIGHT);
  #next = 0;
  #behind = [
    ...row(4, 7, [0.4, 0.58], [0.2, 0.34], [0.0009, 0.0018], 0.62),
    ...row(9, 7, [0.6, 0.84], [0.36, 0.56], [0.002, 0.0036], 0.88),
  ].sort((a, b) => a.y - b.y);
  #front = row(15, 6, [1.0, 1.08], [0.34, 0.56], [0.0045, 0.0075], 0.9);

  /** 1回に1つずつ塗り替える。色はゆっくり変わるので、順番待ちの遅れは見えない */
  tint(day: Daylight, all = false): void {
    for (let i = 0; i < (all ? this.#shapes.length : 1); i += 1) {
      const shape = this.#shapes[this.#next % this.#shapes.length]!;
      this.#next += 1;
      const { ctx } = shape;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(shape.body, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = css(day.cloudShade);
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      const [scratch, sctx] = this.#scratch;
      sctx.globalCompositeOperation = 'copy';
      sctx.drawImage(shape.lit, 0, 0);
      sctx.globalCompositeOperation = 'source-in';
      sctx.fillStyle = css(day.cloud);
      sctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(scratch, 0, 0);
    }
  }

  drawBehind(ctx: Ctx, width: number, height: number, time: number, fade: number, shift: { x: number; y: number }): void {
    this.#draw(ctx, this.#behind, width, height, time, fade, shift);
  }

  drawFront(ctx: Ctx, width: number, height: number, time: number, fade: number, shift: { x: number; y: number }): void {
    this.#draw(ctx, this.#front, width, height, time, fade, shift);
  }

  #draw(ctx: Ctx, clouds: Cloud[], width: number, height: number, time: number, fade: number, shift: { x: number; y: number }): void {
    // 横長の画面でも縦長の画面でも、雲の大きさが極端にならないようにする
    const unit = Math.max(width, height * 1.5);
    for (const c of clouds) {
      const w = c.size * unit;
      const h = w * (HEIGHT / WIDTH) * 0.92;
      const span = width + w;
      const x = (((c.x * span + time * c.speed * unit + shift.x * c.size * 2) % span) + span) % span - w;
      const y = c.y * height - h / 2 + shift.y * c.size * 2;
      if (y > height || y + h < 0) continue;
      ctx.globalAlpha = c.alpha * fade;
      if (c.flip) {
        ctx.save();
        ctx.translate(x + w, y);
        ctx.scale(-1, 1);
        ctx.drawImage(this.#shapes[c.shape]!.tinted, 0, 0, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(this.#shapes[c.shape]!.tinted, x, y, w, h);
      }
    }
    ctx.globalAlpha = 1;
  }
}
