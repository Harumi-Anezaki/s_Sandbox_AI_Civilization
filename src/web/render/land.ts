import { AREAS, POND } from '../../shared/map.ts';
import { FRONT, OUTLINE, tracePlane } from './island.ts';
import { drawShore } from './pond.ts';
import { clamp, css, ellipse, line, mix, mixRgb, noise, ramp, rgb, scatter, TILT, type Ctx, type Rgb } from './space.ts';
import { drawDeck, drawFieldBed, drawPaving, PLAZA } from './yards.ts';

/** 島の地面。動かないので、大きさが変わった時だけ描く。座標は、斜めから見た平面。 */

export const CHERRY = { x: 938, y: 432 } as const;

const GRASS = { deep: rgb('#5f9457'), mid: rgb('#86b25a'), light: rgb('#b7cf6f') };

type Route = [x1: number, y1: number, cx: number, cy: number, x2: number, y2: number];
const ROUTES: Route[] = [
  [470, 340, 400, 318, 330, 322],
  [330, 322, 268, 322, 238, 252],
  [334, 322, 290, 336, 288, 392],
  [640, 262, 700, 236, 770, 196],
  [636, 436, 690, 470, 748, 500],
];

export function drawLand(ctx: Ctx): void {
  ctx.save();
  drawLip(ctx);
  tracePlane(ctx, OUTLINE);
  ctx.clip();
  drawTurf(ctx);
  // ここから先は、マップの座標のまま描けるように、奥行きだけを縮める
  ctx.scale(1, TILT);
  drawForestFloor(ctx);
  drawRoutes(ctx);
  drawFieldBed(ctx);
  drawPaving(ctx);
  drawDeck(ctx);
  drawShore(ctx);
  drawFlora(ctx);
  ctx.restore();
}

/** 崖のふちから垂れる草 */
function drawLip(ctx: Ctx): void {
  const random = scatter(8);
  for (const [length, color] of [[13, GRASS.deep], [8, GRASS.mid]] as const) {
    ctx.fillStyle = css(color);
    for (let i = 0; i < FRONT.length - 1; i += 1) {
      const [x, y] = FRONT[i]!;
      const [nx, ny] = FRONT[i + 1]!;
      for (let k = 0; k < 3; k += 1) {
        const px = mix(x, nx, k / 3);
        const py = mix(y, ny, k / 3) * TILT;
        ctx.beginPath();
        ctx.moveTo(px - 5, py - 4);
        ctx.lineTo(px + 5, py - 4);
        ctx.lineTo(px + (random() - 0.5) * 4, py + length * (0.35 + random() * 0.8));
        ctx.fill();
      }
    }
  }
}

/** 色の少しずつ違う三角形を敷きつめる。なだらかな起伏があるように見える */
function drawTurf(ctx: Ctx): void {
  const random = scatter(11);
  const cell = 27;
  const [columns, rows] = [42, 29];
  const grid = Array.from({ length: rows }, (_, j) =>
    Array.from({ length: columns }, (_, i): [number, number] => [-52 + (i + (random() - 0.5) * 0.7) * cell, -48 + (j + (random() - 0.5) * 0.7) * cell]),
  );
  const tile = (a: [number, number], b: [number, number], c: [number, number]): void => {
    const [x, y] = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    const hill = noise(x * 0.0075 + 3, y * 0.0095) * 0.8 + noise(x * 0.03, y * 0.03 + 7) * 0.2;
    const color = hill < 0.5 ? mixRgb(GRASS.deep, GRASS.mid, hill * 2) : mixRgb(GRASS.mid, GRASS.light, (hill - 0.5) * 1.7);
    const shade = 0.955 + random() * 0.09;
    ctx.fillStyle = ctx.strokeStyle = css(color.map((v) => v * shade) as unknown as Rgb);
    ctx.beginPath();
    for (const [px, py] of [a, b, c]) ctx.lineTo(px, py * TILT);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };
  ctx.lineWidth = 0.8;
  for (let j = 0; j < rows - 1; j += 1) {
    for (let i = 0; i < columns - 1; i += 1) {
      const [a, b, c, d] = [grid[j]![i]!, grid[j]![i + 1]!, grid[j + 1]![i + 1]!, grid[j + 1]![i]!];
      if ((i + j) % 2) {
        tile(a, b, c);
        tile(a, c, d);
      } else {
        tile(a, b, d);
        tile(b, c, d);
      }
    }
  }
  // 島のふちに、日を受ける明るい線を入れて、厚みを出す
  tracePlane(ctx, OUTLINE);
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgb(232 240 160 / 0.32)';
  ctx.stroke();
}

/** 角を丸めた形を、ふちがでこぼこになるように描く */
function patch(ctx: Ctx, x: number, y: number, w: number, h: number, rough: number, seed: number): void {
  const [cx, cy] = [x + w / 2, y + h / 2];
  ctx.beginPath();
  for (let i = 0; i < 64; i += 1) {
    const angle = (i / 64) * Math.PI * 2;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    // 楕円と四角の中間の形
    const reach = 1 / (Math.abs(c) ** 3.2 + Math.abs(s) ** 3.2) ** (1 / 3.2);
    const wobble = 1 + (noise(c * 2.4 + seed, s * 2.4 + seed) - 0.5) * rough;
    ctx.lineTo(cx + (c * reach * wobble * w) / 2, cy + (s * reach * wobble * h) / 2);
  }
  ctx.closePath();
}

function drawForestFloor(ctx: Ctx): void {
  const { x, y, w, h } = AREAS.forest;
  const random = scatter(61);
  for (const [grow, color] of [[26, 'rgb(74 122 78 / 0.45)'], [8, 'rgb(62 106 74 / 0.75)'], [-26, 'rgb(48 90 70 / 0.6)']] as const) {
    ctx.fillStyle = color;
    patch(ctx, x - grow, y - grow, w + grow * 2, h + grow * 2, 0.22, grow);
    ctx.fill();
  }
  for (let i = 0; i < 260; i += 1) {
    ctx.fillStyle = ['rgb(130 168 92 / 0.55)', 'rgb(40 76 62 / 0.5)', 'rgb(196 158 88 / 0.5)'][i % 3]!;
    ellipse(ctx, x + random() * w, y + random() * h, 1.2 + random() * 2.4, 1 + random() * 1.4, random() * 3);
  }
}

function drawRoutes(ctx: Ctx): void {
  const random = scatter(21);
  const at = ([x1, y1, cx, cy, x2, y2]: Route, t: number): [number, number] => [
    (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2,
    (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2,
  ];
  for (const [size, color] of [[21, '#8f8450'], [18.5, '#cbb583'], [13, '#dccb9c']] as const) {
    ctx.fillStyle = color;
    for (const route of ROUTES) {
      for (let i = 0; i <= 46; i += 1) {
        const [x, y] = at(route, i / 46);
        const r = size * (0.86 + noise(x * 0.09, y * 0.09 + size) * 0.34);
        ellipse(ctx, x, y, r, r);
      }
    }
  }
  for (const route of ROUTES) {
    for (let i = 0; i < 26; i += 1) {
      const [x, y] = at(route, random());
      const side = (random() - 0.5) * 30;
      ctx.fillStyle = random() > 0.4 ? 'rgb(170 148 104 / 0.7)' : 'rgb(240 226 188 / 0.8)';
      ellipse(ctx, x + side, y + side * 0.6, 1.4 + random() * 2.4, 1.2 + random() * 1.7);
    }
  }
}

function drawFlora(ctx: Ctx): void {
  const random = scatter(90);
  const free = (x: number, y: number): boolean => {
    const inField = x > 18 && x < 392 && y > 368 && y < 612;
    const inForest = x > 40 && x < 372 && y > 50 && y < 258;
    const inMarket = x > 680 && x < 940 && y > 40 && y < 224;
    const inPlaza = Math.hypot(x - PLAZA.x, y - PLAZA.y) < PLAZA.r + 14;
    const inPond = Math.hypot((x - POND.x) / (POND.rx + 22), (y - POND.y) / (POND.ry + 22)) < 1 || (x > 862 && x < 918 && y > 560);
    return !(inField || inForest || inMarket || inPlaza || inPond);
  };
  ctx.lineCap = 'round';
  for (let i = 0; i < 900; i += 1) {
    const [x, y] = [-20 + random() * 1010, -10 + random() * 670];
    if (!free(x, y)) continue;
    const bright = random() > 0.45;
    ctx.strokeStyle = bright ? 'rgb(205 224 128 / 0.75)' : 'rgb(70 120 70 / 0.6)';
    ctx.lineWidth = 1.2;
    const h = 5 + random() * 6;
    line(ctx, x, y, x - 2.6, y - h);
    line(ctx, x, y, x + 0.4, y - h * 1.25);
    line(ctx, x, y, x + 3, y - h * 0.9);
  }
  // 花は、ばらまくより、いくつかの群れにした方が咲いているように見える
  for (let cluster = 0; cluster < 26; cluster += 1) {
    const [cx, cy] = [10 + random() * 950, 10 + random() * 640];
    const color = ['#fff7df', '#ffd76a', '#f7a8b8', '#c9b3f2'][cluster % 4]!;
    for (let i = 0; i < 14; i += 1) {
      const [x, y] = [cx + (random() - 0.5) * 60, cy + (random() - 0.5) * 46];
      if (!free(x, y)) continue;
      ctx.fillStyle = 'rgb(60 104 62 / 0.45)';
      ellipse(ctx, x + 0.6, y + 2, 2.6, 1.6);
      ctx.fillStyle = color;
      ellipse(ctx, x, y - 1.4, 2.1, 2.5);
    }
  }
  for (let i = 0; i < 190; i += 1) {
    const angle = random() * Math.PI * 2;
    const r = random() ** 0.6 * 74;
    ctx.globalAlpha = clamp(1.1 - ramp(r, 20, 78)) * 0.85;
    ctx.fillStyle = random() > 0.4 ? '#ffc9d6' : '#f79db4';
    ellipse(ctx, CHERRY.x + Math.cos(angle) * r, CHERRY.y + Math.sin(angle) * r, 2, 1.5, angle);
  }
  ctx.globalAlpha = 1;
}
