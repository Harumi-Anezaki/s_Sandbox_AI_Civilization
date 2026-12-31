import { MAP } from '../../shared/map.ts';
import { face, type Face } from './mesh.ts';
import { mix, mixRgb, noise, rgb, scatter, TILT, type Ctx, type Rgb, type V3 } from './space.ts';

/** 空に浮かぶ島の輪郭と、手前に見える崖。 */

/** 島の輪郭が通る点。歩ける範囲を必ず含み、角ばって見えないように、少しずつずらす */
const CORNERS: [number, number][] = [
  [10, 52], [66, 2], [170, -20], [300, -8], [420, 10], [540, -6], [665, -26], [800, -22], [905, 0], [968, 56],
  [990, 158], [976, 262], [998, 372], [1006, 486], [984, 588], [926, 650], [828, 672], [722, 656], [620, 640],
  [502, 654], [380, 666], [240, 672], [112, 656], [26, 618], [-20, 538], [-14, 430], [-34, 330], [-16, 220], [-26, 128],
];

/** 点の間を、なめらかな曲線でつなぐ */
function curve(points: [number, number][], steps: number): [number, number][] {
  return points.flatMap((p1, i) => {
    const p0 = points[(i - 1 + points.length) % points.length]!;
    const p2 = points[(i + 1) % points.length]!;
    const p3 = points[(i + 2) % points.length]!;
    return Array.from({ length: steps }, (_, s): [number, number] => {
      const t = s / steps;
      const at = (a: number, b: number, c: number, d: number): number =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      return [at(p0[0], p1[0], p2[0], p3[0]), at(p0[1], p1[1], p2[1], p3[1])];
    });
  });
}

export const OUTLINE = curve(CORNERS, 8);
/** 左端から手前を通って右端まで。崖が見えるのはここだけ */
export const FRONT = (() => {
  const left = OUTLINE.reduce((best, p, i) => (p[0] < OUTLINE[best]![0] && p[1] > 250 ? i : best), OUTLINE.findIndex((p) => p[1] > 300 && p[0] < 0));
  const right = OUTLINE.reduce((best, p, i) => (p[0] > OUTLINE[best]![0] ? i : best), 0);
  const between = OUTLINE.slice(right, left + 1);
  return between.toReversed();
})();

export function tracePlane(ctx: Ctx, points: readonly (readonly [number, number])[]): void {
  ctx.beginPath();
  for (const [x, y] of points) ctx.lineTo(x, y * TILT);
  ctx.closePath();
}

const CENTER = { x: MAP.width / 2, y: MAP.height / 2 };
const STRATA: { depth: number; shrink: number; color: Rgb }[] = [
  { depth: 0, shrink: 1, color: rgb('#6b4a35') },
  { depth: 0.09, shrink: 0.992, color: rgb('#8b5f41') },
  { depth: 0.26, shrink: 0.965, color: rgb('#a5744f') },
  { depth: 0.45, shrink: 0.925, color: rgb('#8a7480') },
  { depth: 0.66, shrink: 0.87, color: rgb('#74688a') },
  { depth: 0.85, shrink: 0.8, color: rgb('#5d5a80') },
  { depth: 1, shrink: 0.72, color: rgb('#4c4f78') },
];
const DEEPEST = 300;

/** 島の下は、中央ほど深く垂れ下がる岩になる */
function depthAt(u: number): number {
  const spikes = Math.abs(noise(u * 23, 4.2) - 0.5) * 0.5 + noise(u * 9, 1.7) * 0.32;
  return DEEPEST * (0.16 + Math.sin(u * Math.PI) ** 0.85 * (0.5 + spikes));
}

export function cliffFaces(): Face[] {
  const random = scatter(77);
  const columns = FRONT.filter((_, i) => i % 2 === 0 || i === FRONT.length - 1);
  const grid = columns.map(([x, y], i) => {
    const depth = depthAt(i / (columns.length - 1));
    return STRATA.map((s, row): V3 => {
      const loose = row === 0 ? 0 : 7;
      return [
        CENTER.x + (x - CENTER.x) * s.shrink + (random() - 0.5) * loose,
        CENTER.y + (y - CENTER.y) * s.shrink + (random() - 0.5) * loose,
        -depth * s.depth + (random() - 0.5) * loose,
      ];
    });
  });
  const faces: Face[] = [];
  for (let i = 0; i < grid.length - 1; i += 1) {
    for (let row = 0; row < STRATA.length - 1; row += 1) {
      const [a, b, c, d] = [grid[i]![row]!, grid[i + 1]![row]!, grid[i + 1]![row + 1]!, grid[i]![row + 1]!];
      const inside: V3 = [CENTER.x, CENTER.y - 200, (a[2] + d[2]) / 2 + 60];
      const tint = (): Rgb => mixRgb(STRATA[row]!.color, STRATA[row + 1]!.color, random() * 0.7).map((v) => v * mix(0.88, 1.12, random())) as unknown as Rgb;
      if (random() > 0.5) faces.push(face([a, b, c], tint(), inside), face([a, c, d], tint(), inside));
      else faces.push(face([a, b, d], tint(), inside), face([b, c, d], tint(), inside));
    }
  }
  return faces;
}

/** 崖に埋まった、夜に光る星のかけら。島が浮いている理由 */
export const CRYSTALS = [0.16, 0.29, 0.41, 0.52, 0.66, 0.79, 0.88].map((u, i) => {
  const [x, y] = FRONT[Math.floor(u * (FRONT.length - 1))]!;
  const depth = depthAt(u) * [0.42, 0.6, 0.36, 0.66, 0.44, 0.58, 0.4][i]!;
  const shrink = 1 - (depth / DEEPEST) * 0.16;
  return {
    x: CENTER.x + (x - CENTER.x) * shrink,
    y: (CENTER.y + (y - CENTER.y) * shrink) * TILT + depth * Math.sqrt(1 - TILT * TILT),
    size: 5 + (i % 3) * 2.4,
    lean: (i % 2 ? 1 : -1) * 0.4,
  };
});
