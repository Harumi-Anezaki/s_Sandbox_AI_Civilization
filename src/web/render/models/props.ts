import { ball, box, cone, face, type Face, type Light, Model } from '../mesh.ts';
import { rgb, scatter, type V3 } from '../space.ts';

/** 村に置く物の模型（屋台・灯籠・掲示板・柵など）。 */

const WOOD = rgb('#9a6b43');
const WOOD_DARK = rgb('#7a5236');
const WOOD_LIGHT = rgb('#c4935f');
const STONE = rgb('#b3aba6');
const STONE_LIGHT = rgb('#cbc4bb');
const CLOTH = rgb('#fbf1dc');

const GOODS = { food: ['#f2b53a', '#e0633c', '#8fb346', '#f2b53a'], wood: ['#b98452', '#a26f42'], star: '#bfe9ff' } as const;

/** 屋台。品物の数は、市場の在庫に合わせて変わる */
export function makeStall(light: Light, stripe: string, goods: { food: number; wood: number; stardust: number }): Model {
  const color = rgb(stripe);
  const random = scatter(17);
  const [w, d] = [88, 26];
  const faces: Face[] = [
    ...[[0, 0], [w - 3.5, 0]].flatMap(([x, y]) => box([x!, y!, 0], [3.5, 3.5, 86], WOOD_DARK)),
    ...[[0, d - 3.5], [w - 3.5, d - 3.5]].flatMap(([x, y]) => box([x!, y!, 0], [3.5, 3.5, 70], WOOD_DARK)),
    ...box([2, 6, 0], [w - 4, d - 8, 25], WOOD, WOOD_LIGHT),
    ...box([0, 4, 25], [w, d - 4, 3], WOOD_LIGHT, rgb('#d9ab74')),
  ];
  // 台の上は3つに分けて、左から食料・木材・星のかけらを並べる
  for (let i = 0; i < Math.min(9, Math.ceil(goods.food * 0.7)); i += 1) {
    const at: V3 = [8 + (i % 5) * 7.6, 9 + Math.floor(i / 5) * 8.5, 32];
    faces.push(...ball(at, 4.4, rgb(GOODS.food[i % 4]!), { rough: 0.12, random, coarse: true }));
  }
  for (let i = 0; i < Math.min(6, Math.ceil(goods.wood * 0.45)); i += 1) {
    faces.push(...box([48 + (i % 3) * 7, 8, 28 + Math.floor(i / 3) * 6], [6, 15, 5.5], rgb(GOODS.wood[i % 2]!)));
  }
  for (let i = 0; i < Math.min(3, goods.stardust); i += 1) faces.push(...ball([74 + i * 4.5, 12 + (i % 2) * 6, 32], 3.2, rgb(GOODS.star), { coarse: true, glow: true }));
  // しま模様の屋根。手前へ傾けて、端を波形に垂らす
  const strips = 8;
  for (let i = 0; i < strips; i += 1) {
    const x0 = -5 + ((w + 10) / strips) * i;
    const x1 = x0 + (w + 10) / strips;
    const fill = i % 2 ? CLOTH : color;
    faces.push(face([[x0, -4, 92], [x1, -4, 92], [x1, d + 8, 70], [x0, d + 8, 70]], fill, 'both'));
    faces.push(face([[x0, d + 8, 70], [x1, d + 8, 70], [x1, d + 8.4, 63], [(x0 + x1) / 2, d + 8.6, 59.5], [x0, d + 8.4, 63]], fill, 'both'));
  }
  return new Model(faces, light);
}

/** 石の灯籠。火袋は、夜に別の光を重ねて光らせる */
export function makeLantern(light: Light, lit: boolean): Model {
  const glass = lit ? rgb('#ffdf9a') : rgb('#6d6663');
  return new Model(
    [
      ...cone([0, 0, 0], 5, 9, 7.5, STONE, { sides: 6 }),
      ...cone([0, 0, 5], 22, 4.4, 3.8, STONE_LIGHT, { sides: 6 }),
      ...cone([0, 0, 27], 4, 6, 9, STONE, { sides: 6 }),
      ...cone([0, 0, 31], 11, 6.4, 6.4, glass, { sides: 6, glow: lit }),
      ...cone([0, 0, 42], 9, 12.5, 3, STONE, { sides: 6 }),
      ...ball([0, 0, 53], 3, STONE_LIGHT, { coarse: true }),
    ],
    light,
  );
}

export const LANTERN_FLAME = 36;

export function makeBoard(light: Light, notices: number): Model {
  const random = scatter(9);
  const faces: Face[] = [
    ...box([-36, -2, 0], [4, 4, 66], WOOD_DARK),
    ...box([32, -2, 0], [4, 4, 66], WOOD_DARK),
    ...box([-33, -1, 22], [66, 3, 38], WOOD, WOOD_LIGHT),
    face([[-42, -9, 66], [42, -9, 66], [42, 0, 76], [-42, 0, 76]], rgb('#8d4a3e'), 'both'),
    face([[-42, 9, 64], [42, 9, 64], [42, 0, 76], [-42, 0, 76]], rgb('#b45f4c'), 'both'),
  ];
  for (let i = 0; i < notices; i += 1) {
    const x = -29 + i * 12.4 + random() * 2;
    const z = 27 + random() * 6;
    const lean = (random() - 0.5) * 3;
    const paper = i === notices - 1 ? rgb('#fff9e2') : rgb('#efe6d0');
    faces.push({ ...face([[x, 2.4, z], [x + 10, 2.4, z + lean], [x + 10 - lean * 0.4, 2.4, z + 20 + lean], [x - lean * 0.4, 2.4, z + 20]], paper, 'both'), lift: 40 });
    for (const row of [5, 9, 13]) faces.push({ ...face([[x + 2, 2.6, z + row], [x + 8, 2.6, z + row], [x + 8, 2.6, z + row + 1.2], [x + 2, 2.6, z + row + 1.2]], rgb('#a5967c'), 'both'), lift: 41 });
    faces.push(...box([x + 4, 2.4, z + 17], [2, 1, 2], rgb('#d2503f')).map((f) => ({ ...f, lift: 42 })));
  }
  return new Model(faces, light);
}

export function makeScarecrow(light: Light): Model {
  const random = scatter(2);
  return new Model(
    [
      ...box([-1.5, -1.5, 0], [3, 3, 58], WOOD_DARK),
      ...box([-21, -1, 40], [42, 2.4, 2.8], WOOD_DARK),
      ...cone([0, 0, 24], 22, 11, 6, rgb('#5f83b4'), { sides: 7, rough: 0.12, random }),
      ...ball([0, 0, 56], 8, rgb('#ecd3a0'), { rough: 0.08, random }),
      ...cone([0, 0, 60], 3, 14, 12, rgb('#d8a94c'), { sides: 9, rough: 0.12, random }),
      ...cone([0, 0, 62], 10, 7, 3.4, rgb('#e3ba62'), { sides: 8, random }),
    ],
    light,
  );
}

export function makeHay(light: Light): Model {
  const [outer, end] = [rgb('#dcb052'), rgb('#f0cf7f')];
  const ring = Array.from({ length: 12 }, (_, i): [number, number] => {
    const angle = (i / 12) * Math.PI * 2;
    return [Math.cos(angle) * 14, Math.sin(angle) * 14 + 13];
  });
  // 横に倒した円柱。cone は立てた形しか作れないので、面を直接並べる
  const inside: V3 = [0, 0, 13];
  const faces = ring.map(([x, z], i) => {
    const [nx, nz] = ring[(i + 1) % ring.length]!;
    return face([[x, -12, z], [x, 12, z], [nx, 12, nz], [nx, -12, nz]], outer, inside);
  });
  // 手前の丸い面。巻いた筋が見えるように、輪を重ねる
  for (const [n, size] of [1, 0.72, 0.42].entries()) {
    faces.push({ ...face(ring.map(([x, z]): V3 => [x * size, 12 + n * 0.1, (z - 13) * size + 13]), n === 1 ? outer : end, inside), lift: n * 20 });
  }
  return new Model(faces, light);
}

export function makeCrates(light: Light): Model {
  const crate = (x: number, y: number, z: number, s: number): Face[] => [
    ...box([x, y, z], [s, s, s], WOOD, WOOD_LIGHT),
    ...box([x - 0.6, y + s - 0.5, z + s * 0.38], [s + 1.2, 1.2, s * 0.18], WOOD_DARK),
  ];
  return new Model([...crate(-16, -6, 0, 18), ...crate(4, -4, 0, 15), ...crate(-9, -5, 18, 14)], light);
}

/** 高床の小さな蔵 */
export function makeGranary(light: Light): Model {
  const [wall, roof, ridge] = [rgb('#d9c7a2'), rgb('#7d6a8a'), rgb('#5f4f6d')];
  const legs = [[-17, -9], [13, -9], [-17, 7], [13, 7]].flatMap(([x, y]) => box([x!, y!, 0], [4, 4, 10], WOOD_DARK));
  return new Model(
    [
      ...legs,
      ...box([-20, -12, 10], [40, 25, 3], WOOD_LIGHT),
      ...box([-17, -9, 13], [34, 19, 24], wall, wall),
      ...box([-6, 9.6, 14], [12, 1.4, 17], WOOD_DARK).map((f) => ({ ...f, lift: 6 })),
      ...box([-17.4, 9.4, 33], [34.8, 1, 2.6], WOOD).map((f) => ({ ...f, lift: 6 })),
      face([[-24, -15, 35], [24, -15, 35], [24, 0, 54], [-24, 0, 54]], ridge, 'both'),
      face([[-24, 16, 34], [24, 16, 34], [24, 0, 54], [-24, 0, 54]], roof, 'both'),
      face([[17, 10, 37], [17, -9, 37], [17, 0, 50]], wall, 'both'),
      face([[-17, 10, 37], [-17, -9, 37], [-17, 0, 50]], wall, 'both'),
    ],
    light,
  );
}

export function makeBarrel(light: Light): Model {
  const hoop = rgb('#6e6a72');
  return new Model(
    [
      ...cone([0, 0, 0], 9, 7, 8.6, WOOD, { sides: 10 }),
      ...cone([0, 0, 9], 2.4, 9, 9, hoop, { sides: 10 }),
      ...cone([0, 0, 11.4], 9, 8.6, 7.2, WOOD, { sides: 10 }),
      ...cone([0, 0, 20.4], 0.8, 6, 6, rgb('#5d8fb0'), { sides: 10 }),
    ],
    light,
  );
}

/** 低い柵の1区切り。length の間を2本の横木でつなぐ */
export function makeFence(light: Light, dx: number, dy: number): Model {
  const post = (x: number, y: number): Face[] => box([x - 2.3, y - 2.3, 0], [4.6, 4.6, 24], WOOD, WOOD_LIGHT);
  const rail = (z: number): Face[] => {
    const wide = Math.abs(dx) > Math.abs(dy);
    return box([wide ? Math.min(0, dx) : -1, wide ? -1 : Math.min(0, dy), z], [wide ? Math.abs(dx) : 2.4, wide ? 2.4 : Math.abs(dy), 3.6], WOOD_LIGHT, rgb('#dcb27f'));
  };
  return new Model([...rail(6), ...rail(15), ...post(0, 0).map((f) => ({ ...f, lift: 12 }))], light);
}

/** 市場の四隅の柱。電球の線は、毎回描く側で張る */
export function makePole(light: Light): Model {
  return new Model([...cone([0, 0, 0], 96, 2.4, 1.8, WOOD_DARK, { sides: 6 }), ...ball([0, 0, 97], 3, rgb('#e2b04e'), { coarse: true })], light);
}

export const POLE_TOP = 92;
