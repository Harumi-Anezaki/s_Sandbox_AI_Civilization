/** 島の上に重ねる文字を、互いに隠さないように置く計算。測り方は、文字を出す側が渡す。 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 吹き出しのしっぽを付けてよい範囲（幅に対する割合）。角に近すぎると、丸みからはみ出す */
export const TAIL = { from: 0.14, to: 0.86 } as const;
/** これより近い箱は、重なっているとみなす */
const NEAR = 4;

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w + NEAR && a.x + a.w + NEAR > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** ほかの箱と重ならなくなるまで、上（-1）か下（1）へずらす */
export function apart(box: Box, others: Box[], way: 1 | -1, gap = 0): Box {
  for (let tries = 0; tries < others.length; tries += 1) {
    const hit = others.find((o) => overlaps(box, o));
    if (!hit) break;
    box = { ...box, y: way === 1 ? hit.y + hit.h + gap : hit.y - box.h - gap };
  }
  return box;
}

/**
 * 少しの重なりなら、しっぽが頭（head）を指したままでいられる範囲で、横へよける。
 * 上へ逃がすと、話している人から離れたり、出来事の見出しに重なったりするため、先にこちらを試す。
 */
export function beside(box: Box, others: Box[], head: number, left: number, right: number): Box {
  const ways = others
    .filter((o) => overlaps(box, o))
    .flatMap((o) => [o.x - box.w - NEAR - 1, o.x + o.w + NEAR + 1])
    .map((x) => ({ ...box, x }))
    .filter((b) => b.x >= left && b.x <= right)
    .filter((b) => head >= b.x + b.w * TAIL.from && head <= b.x + b.w * TAIL.to)
    .filter((b) => !others.some((o) => overlaps(b, o)))
    .sort((a, b) => Math.abs(a.x - box.x) - Math.abs(b.x - box.x));
  return ways[0] ?? box;
}

const reserved = new Map<string, { measure: () => Box; box: Box }>();

/** 見出しや字幕の文字がある範囲を登録する。吹き出しは、ここに重ならない。消えたら null を渡す */
export function reserve(name: string, measure: (() => Box) | null): void {
  if (measure) reserved.set(name, { measure, box: measure() });
  else reserved.delete(name);
}

/** 窓の大きさや、右のパネルの開閉で位置が変わった時に測り直す（1枚描くたびに測ると重い） */
export function remeasure(): void {
  for (const one of reserved.values()) one.box = one.measure();
}

export const reservedBoxes = (): Box[] => [...reserved.values()].map((one) => one.box);
