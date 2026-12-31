/** 斜め上から見た絵にするための座標と、絵づくりの小道具（乱数・ノイズ・色）。 */

export type Ctx = CanvasRenderingContext2D;
export type V3 = readonly [x: number, y: number, z: number];
export type Rgb = readonly [r: number, g: number, b: number];

/** 地面の奥行きが画面で縮む割合。マップの (x, y) は、画面では (x, y * TILT) に来る */
export const TILT = 0.72;
/** 高さが画面で縮む割合。奥行きの縮み方と、同じ角度から見たことになる値 */
export const RISE = Math.sqrt(1 - TILT * TILT);

/** 毎回同じ並びになる乱数。描き直しても、草や石の位置が変わらない */
export function scatter(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function lattice(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** なめらかに変わる乱数。0〜1 */
export function noise(x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const u = smooth(x - x0);
  const v = smooth(y - y0);
  const top = mix(lattice(x0, y0), lattice(x0 + 1, y0), u);
  const bottom = mix(lattice(x0, y0 + 1), lattice(x0 + 1, y0 + 1), u);
  return mix(top, bottom, v);
}

/** 細かさの違うノイズを重ねたもの。雲や天の川に使う。0〜1 */
export function cloudNoise(x: number, y: number, octaves: number): number {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += noise(x, y) * weight;
    total += weight;
    weight *= 0.5;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
  }
  return sum / total;
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(value: number, low = 0, high = 1): number {
  return Math.min(high, Math.max(low, value));
}

/** 0〜1 を、始まりと終わりがゆるやかな 0〜1 にする */
export function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** value が from から to へ進む間に、0 から 1 へなめらかに変わる */
export function ramp(value: number, from: number, to: number): number {
  return smooth(clamp((value - from) / (to - from)));
}

export function rgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

export function css([r, g, b]: Rgb, alpha = 1): string {
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${Math.round(alpha * 1000) / 1000})`;
}

export function makeCanvas(width: number, height: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return [canvas, canvas.getContext('2d')!];
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, turn = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(rx, 0), Math.max(ry, 0), turn, 0, Math.PI * 2);
  ctx.fill();
}

export function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

const glows = new Map<string, HTMLCanvasElement>();

/** 中心ほど明るい、丸い光。色ごとに1回だけ作って使い回す */
function glowImage(color: Rgb): HTMLCanvasElement {
  const key = color.join();
  const known = glows.get(key);
  if (known) return known;
  const [canvas, ctx] = makeCanvas(128, 128);
  const glow = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, power] of [[0, 1], [0.18, 0.74], [0.45, 0.3], [0.75, 0.07], [1, 0]] as const) glow.addColorStop(at, css(color, power));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);
  glows.set(key, canvas);
  return canvas;
}

export function drawGlow(ctx: Ctx, color: Rgb, x: number, y: number, reach: number, power: number, flat = 1): void {
  if (power <= 0.004) return;
  ctx.globalAlpha = Math.min(1, power);
  ctx.drawImage(glowImage(color), x - reach, y - reach * flat, reach * 2, reach * 2 * flat);
  ctx.globalAlpha = 1;
}
