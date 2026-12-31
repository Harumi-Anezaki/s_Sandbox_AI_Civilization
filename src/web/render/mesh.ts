import { clamp, makeCanvas, RISE, scatter, TILT, type Ctx, type Rgb, type V3 } from './space.ts';

/**
 * 小さな立体を組み立てて、1枚の絵に焼く道具。
 * 向きは x:右 y:手前 z:上。太陽が動いたら、色だけを計算し直して焼き直す。
 */

export interface Face {
  points: V3[];
  normal: V3;
  color: Rgb;
  /** 自分で光る面。陰影を付けない */
  glow: boolean;
  /** 板に貼った紙のように、すぐ後ろの面より必ず手前に描く時に足す量 */
  lift?: number;
}

export interface Light {
  /** 太陽（夜は月）のある向き。長さ1 */
  sun: V3;
  /** 日なたと日陰の差。0〜1 */
  power: number;
}

/** 色は、面の中心の位置で変えられる（上ほど明るい葉など） */
export type Paint = Rgb | ((center: V3) => Rgb);

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const TO_EYE: V3 = [0, RISE, TILT];

function middle(points: V3[]): V3 {
  const sum = points.reduce<[number, number, number]>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
  return [sum[0] / points.length, sum[1] / points.length, sum[2] / points.length];
}

/** 面を作る。inside から見て外を向くようにそろえるので、頂点の順番は気にしなくてよい */
export function face(points: V3[], paint: Paint, inside: V3 | 'both', glow = false): Face {
  const a = minus(points[1]!, points[0]!);
  const b = minus(points[2]!, points[0]!);
  const cross: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = Math.hypot(...cross) || 1;
  const center = middle(points);
  const outward = inside === 'both' ? dot(cross, TO_EYE) >= 0 : dot(cross, minus(center, inside)) >= 0;
  const k = (outward ? 1 : -1) / length;
  return {
    points,
    normal: [cross[0] * k, cross[1] * k, cross[2] * k],
    color: typeof paint === 'function' ? paint(center) : paint,
    glow,
  };
}

export function box([x, y, z]: V3, [w, d, h]: V3, side: Paint, top: Paint = side, glow = false): Face[] {
  const inside: V3 = [x + w / 2, y + d / 2, z + h / 2];
  const p = (i: number, j: number, k: number): V3 => [x + w * i, y + d * j, z + h * k];
  return [
    face([p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)], top, inside, glow),
    face([p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1)], side, inside, glow),
    face([p(0, 0, 0), p(0, 1, 0), p(0, 1, 1), p(0, 0, 1)], side, inside, glow),
    face([p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)], side, inside, glow),
  ];
}

interface ConeOptions {
  sides?: number;
  /** 頂点を不ぞろいにする割合 */
  rough?: number;
  random?: () => number;
  glow?: boolean;
}

/** 円すい・円柱。上の半径が0なら、とがった形になる */
export function cone([x, y, z]: V3, height: number, below: number, above: number, paint: Paint, options: ConeOptions = {}): Face[] {
  const { sides = 7, rough = 0, random = scatter(1), glow = false } = options;
  const turn = random() * Math.PI;
  const ring = (radius: number, level: number): V3[] =>
    Array.from({ length: sides }, (_, i) => {
      const angle = turn + (i / sides) * Math.PI * 2;
      const r = radius * (1 + (random() - 0.5) * rough);
      return [x + Math.cos(angle) * r, y + Math.sin(angle) * r, level + (random() - 0.5) * rough * radius * 0.5];
    });
  const low = ring(below, z);
  const high = above > 0 ? ring(above, z + height) : [];
  const inside: V3 = [x, y, z + height * 0.3];
  const tip: V3 = [x, y, z + height];
  const faces = low.map((p, i) => {
    const next = (i + 1) % sides;
    return face(above > 0 ? [p, low[next]!, high[next]!, high[i]!] : [p, low[next]!, tip], paint, inside, glow);
  });
  if (above > 0) faces.push(face(high, paint, inside, glow));
  return faces;
}

/** 正二十面体を1回細かくした球。面が大きめに残るので、手作りの模型のように見える */
const BALL = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const unit = (p: V3): V3 => {
    const length = Math.hypot(...p);
    return [p[0] / length, p[1] / length, p[2] / length];
  };
  const corners: V3[] = (
    [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]] as V3[]
  ).map(unit);
  const coarse = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ] as const;
  const halves = new Map<string, number>();
  const half = (a: number, b: number): number => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    const known = halves.get(key);
    if (known !== undefined) return known;
    const [p, q] = [corners[a]!, corners[b]!];
    corners.push(unit([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]));
    halves.set(key, corners.length - 1);
    return corners.length - 1;
  };
  const fine = coarse.flatMap(([a, b, c]) => {
    const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
    return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]] as [number, number, number][];
  });
  return { corners, coarse: coarse as readonly (readonly [number, number, number])[], fine };
})();

interface BallOptions {
  /** 縦につぶす割合。1 で球 */
  squash?: number;
  rough?: number;
  random?: () => number;
  coarse?: boolean;
  glow?: boolean;
}

export function ball(center: V3, radius: number, paint: Paint, options: BallOptions = {}): Face[] {
  const { squash = 1, rough = 0, random = scatter(1), coarse = false, glow = false } = options;
  const corners = BALL.corners.map((p): V3 => {
    const r = radius * (1 + (random() - 0.5) * rough);
    return [center[0] + p[0] * r, center[1] + p[1] * r, center[2] + p[2] * r * squash];
  });
  return (coarse ? BALL.coarse : BALL.fine).map(([a, b, c]) => face([corners[a]!, corners[b]!, corners[c]!], paint, center, glow));
}

function shadeOf(f: Face, light: Light): Rgb {
  if (f.glow) return f.color;
  const direct = Math.max(0, dot(f.normal, light.sun)) * light.power;
  const level = 0.52 + (0.5 + f.normal[2] * 0.5) * 0.17 + direct * 0.43;
  // 日なたは暖かく、日陰は青くすると、同じ緑でも立体に見える
  return [
    clamp(f.color[0] * level * (0.84 + direct * 0.24), 0, 255),
    clamp(f.color[1] * level * (0.92 + direct * 0.09), 0, 255),
    clamp(f.color[2] * level * (1.1 - direct * 0.2), 0, 255),
  ];
}

const nearness = (f: Face): number => dot(middle(f.points), TO_EYE) + (f.lift ?? 0);

/** 見える面だけを、奥から順に並べる */
export function visible(faces: Face[]): Face[] {
  return faces.filter((f) => dot(f.normal, TO_EYE) > 0.001).sort((a, b) => nearness(a) - nearness(b));
}

export function paintFaces(ctx: Ctx, faces: Face[], light: Light): void {
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.55;
  for (const f of faces) {
    const [r, g, b] = shadeOf(f, light);
    const color = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const [x, y, z] of f.points) ctx.lineTo(x, y * TILT - z * RISE);
    ctx.closePath();
    ctx.fill();
    // 隣の面との間にできる、細いすき間を埋める
    ctx.stroke();
  }
}

/** 影の伸びすぎを防ぐ、太陽の高さの下限 */
const LOWEST_SUN = 0.34;
const DENSITY = 2.6;
const SHADOW_DENSITY = 1;

/** 焼いた絵と、地面に落ちる影の組 */
export class Model {
  #faces: Face[];
  #solid: Face[];
  #image: HTMLCanvasElement;
  #ctx: Ctx;
  #shadow: HTMLCanvasElement;
  #shadowCtx: Ctx;
  #box: { x: number; y: number };
  #shadowBox: { x: number; y: number };
  #light: Light;
  /** 焼くのは重いので、最初に使う時か、光を合わせる時まで待つ */
  #baked = false;
  readonly height: number;
  readonly halfWidth: number;

  constructor(faces: Face[], light: Light) {
    this.#light = light;
    this.#faces = visible(faces);
    this.#solid = faces.filter((f) => !f.glow);
    const points = faces.flatMap((f) => f.points);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1] * TILT - p[2] * RISE);
    const tall = Math.max(...points.map((p) => p[2]));
    const [left, right, top, bottom] = [Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...ys) - 2, Math.max(...ys) + 2];
    this.#box = { x: left, y: top };
    this.height = -top;
    this.halfWidth = Math.max(-left, right);
    [this.#image, this.#ctx] = makeCanvas((right - left) * DENSITY, (bottom - top) * DENSITY);
    const reach = (tall / LOWEST_SUN) * 0.95;
    this.#shadowBox = { x: left - reach, y: top - 4 };
    [this.#shadow, this.#shadowCtx] = makeCanvas((right - left + reach * 2) * SHADOW_DENSITY, (bottom - top + 12) * SHADOW_DENSITY);
  }

  relight(light: Light): void {
    this.#baked = true;
    const ctx = this.#ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.#image.width, this.#image.height);
    ctx.setTransform(DENSITY, 0, 0, DENSITY, -this.#box.x * DENSITY, -this.#box.y * DENSITY);
    paintFaces(ctx, this.#faces, light);

    const shadow = this.#shadowCtx;
    const [sx, sy, sz] = light.sun;
    const height = Math.max(LOWEST_SUN, sz);
    shadow.setTransform(1, 0, 0, 1, 0, 0);
    shadow.clearRect(0, 0, this.#shadow.width, this.#shadow.height);
    shadow.setTransform(SHADOW_DENSITY, 0, 0, SHADOW_DENSITY, -this.#shadowBox.x * SHADOW_DENSITY, -this.#shadowBox.y * SHADOW_DENSITY);
    shadow.fillStyle = '#000';
    shadow.beginPath();
    for (const f of this.#solid) {
      const cast = f.points.map(([x, y, z]) => [x - (sx / height) * z, (y - (sy / height) * z) * TILT] as const);
      // 回る向きがそろっていないと、重なった所が打ち消し合って穴になる
      const area = cast.reduce((sum, [x, y], i) => {
        const [nx, ny] = cast[(i + 1) % cast.length]!;
        return sum + x * ny - nx * y;
      }, 0);
      if (area < 0) cast.reverse();
      cast.forEach(([x, y], i) => (i === 0 ? shadow.moveTo(x, y) : shadow.lineTo(x, y)));
      shadow.closePath();
    }
    shadow.fill();
  }

  /** 足元を、マップの (x, y) に置いて描く。lean は風で傾く量 */
  draw(ctx: Ctx, x: number, y: number, scale = 1, lean = 0): void {
    if (!this.#baked) this.relight(this.#light);
    const { width, height } = this.#image;
    if (lean === 0) {
      ctx.drawImage(this.#image, x + this.#box.x * scale, y * TILT + this.#box.y * scale, (width / DENSITY) * scale, (height / DENSITY) * scale);
      return;
    }
    ctx.save();
    ctx.transform(scale, 0, -lean * scale, scale, x, y * TILT);
    ctx.drawImage(this.#image, this.#box.x, this.#box.y, width / DENSITY, height / DENSITY);
    ctx.restore();
  }

  drawShadow(ctx: Ctx, x: number, y: number, scale = 1): void {
    if (!this.#baked) this.relight(this.#light);
    const { width, height } = this.#shadow;
    ctx.drawImage(
      this.#shadow, x + this.#shadowBox.x * scale, y * TILT + this.#shadowBox.y * scale,
      (width / SHADOW_DENSITY) * scale, (height / SHADOW_DENSITY) * scale,
    );
  }
}
