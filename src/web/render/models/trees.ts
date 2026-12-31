import { ball, cone, type Face, type Light, Model } from '../mesh.ts';
import { clamp, mixRgb, rgb, scatter, type Rgb, type V3 } from '../space.ts';

/** 木と岩の模型。 */

const BARK = rgb('#7c5b45');

/** 下は濃く、上は明るい葉の色 */
function leaves(dark: string, bright: string, from: number, to: number): (center: V3) => Rgb {
  const [a, b] = [rgb(dark), rgb(bright)];
  return ([, , z]) => mixRgb(a, b, clamp((z - from) / (to - from)));
}

/** 丸い木。大きさの違う葉のかたまりを重ねる */
function broadleaf(seed: number, dark: string, bright: string): Face[] {
  const random = scatter(seed);
  const paint = leaves(dark, bright, 24, 92);
  const puff = (x: number, y: number, z: number, r: number) =>
    ball([x + (random() - 0.5) * 5, y + (random() - 0.5) * 5, z + (random() - 0.5) * 5], r, paint, { rough: 0.17, random, squash: 0.92 });
  return [
    ...cone([0, 0, 0], 34, 4.6, 2.8, BARK, { sides: 6, rough: 0.2, random }),
    ...puff(0, 0, 50, 21),
    ...puff(-12, 4, 42, 14),
    ...puff(13, 3, 44, 14.5),
    ...puff(2, -4, 71, 15.5),
  ];
}

function conifer(seed: number, dark: string, bright: string, height: number): Face[] {
  const random = scatter(seed);
  const paint = leaves(dark, bright, 14, height);
  const tiers = [[0.13, 0.42, 20, 6], [0.33, 0.36, 16, 4.6], [0.52, 0.32, 12, 3.2], [0.7, 0.3, 8, 0]] as const;
  return [
    ...cone([0, 0, 0], height * 0.2, 4, 3.4, BARK, { sides: 6, rough: 0.15, random }),
    ...tiers.flatMap(([from, length, below, above]) =>
      cone([0, 0, height * from], height * length, below, above, paint, { sides: 9, rough: 0.2, random }),
    ),
  ];
}

export function makeTrees(light: Light): Model[] {
  return [
    new Model(conifer(3, '#1f5a5a', '#5fa878', 112), light),
    new Model(broadleaf(7, '#2c6f58', '#8cc069'), light),
    new Model(conifer(12, '#23645a', '#79b577', 98), light),
    new Model(broadleaf(19, '#3a7f55', '#b4cf68'), light),
    new Model(conifer(27, '#1c5058', '#4f9a7c', 122), light),
    new Model(broadleaf(41, '#28685c', '#74b56e'), light),
  ];
}

/** 池のほとりに1本だけ立つ、大きな桜 */
export function makeCherry(light: Light): Model {
  const random = scatter(5);
  const paint = leaves('#c4577f', '#ffe3ea', 44, 126);
  const puffs = [
    [0, 0, 86, 23], [-22, 4, 78, 17], [23, 3, 80, 17], [-11, -5, 106, 16], [12, -4, 108, 16], [1, 13, 72, 15], [-17, 12, 66, 12], [18, 12, 67, 12.5],
    [-38, 2, 66, 12.5], [40, 3, 68, 12.5], [-31, -3, 92, 12], [32, -2, 94, 12.5], [0, -4, 121, 11], [-49, 4, 57, 8], [51, 4, 58, 8.5],
  ] as const;
  return new Model(
    [
      ...cone([0, 0, 0], 40, 7.5, 5, rgb('#6b4a48'), { sides: 7, rough: 0.25, random }),
      ...cone([-5, 0, 34], 34, 4, 2.4, rgb('#6b4a48'), { sides: 5, random }),
      ...cone([6, 0, 34], 36, 4, 2.4, rgb('#6b4a48'), { sides: 5, random }),
      ...puffs.flatMap(([x, y, z, r]) => ball([x, y, z], r, paint, { rough: 0.2, random, squash: 0.86 })),
    ],
    light,
  );
}

export function makeStump(light: Light): Model {
  const ring = rgb('#d9ae78');
  const side = rgb('#80583c');
  return new Model(cone([0, 0, 0], 9, 6.4, 5.2, ([, , z]) => (z > 8 ? ring : side), { sides: 8, rough: 0.1 }), light);
}

export function makeBush(light: Light, seed: number, dark: string, bright: string): Model {
  const random = scatter(seed);
  const paint = leaves(dark, bright, 0, 24);
  return new Model(
    [[0, 0, 9, 12], [-11, 3, 6, 8.5], [11, 2, 7, 9]].flatMap(([x, y, z, r]) => ball([x!, y!, z!], r!, paint, { rough: 0.22, random, squash: 0.85 })),
    light,
  );
}

export function makeRock(light: Light, seed: number, size: number): Model {
  const random = scatter(seed);
  const [stone, moss] = [rgb('#968f9c'), rgb('#8fa868')];
  const paint = ([, , z]: V3): Rgb => (z > size * 0.55 ? moss : stone);
  return new Model(
    [
      ...ball([0, 0, size * 0.3], size, paint, { rough: 0.3, random, squash: 0.72, coarse: size < 7 }),
      ...ball([size * 0.95, size * 0.3, size * 0.12], size * 0.5, stone, { rough: 0.3, random, squash: 0.8, coarse: true }),
    ],
    light,
  );
}
