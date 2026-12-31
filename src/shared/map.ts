import type { Area, AreaId, Vec } from './types.ts';

/** マップの大きさと、場所の配置。サーバーの移動計算と画面の描画が同じ値を使う。 */

export const MAP = { width: 960, height: 640 } as const;

export const AREAS: Record<AreaId, Area> = {
  forest: { id: 'forest', name: '森', x: 30, y: 40, w: 350, h: 225 },
  farm: { id: 'farm', name: '畑', x: 30, y: 380, w: 350, h: 220 },
  plaza: { id: 'plaza', name: '広場', x: 455, y: 230, w: 230, h: 230 },
  market: { id: 'market', name: '市場', x: 690, y: 48, w: 236, h: 160 },
};

export const CAMPFIRE: Vec = { x: 570, y: 356 };
export const BOARD: Vec = { x: 570, y: 262 };
/** 右下の池。ここには星のかけらを落とさない */
export const POND = { x: 838, y: 540, rx: 96, ry: 62 } as const;

/** 夜に眠る席。たき火を囲んで並ぶ */
export function campfireSeat(index: number, total: number): Vec {
  const angle = Math.PI * (0.12 + (index / Math.max(total, 1)) * 2);
  return { x: CAMPFIRE.x + Math.cos(angle) * 66, y: CAMPFIRE.y + Math.sin(angle) * 50 };
}

export function areaAt(p: Vec): Area | null {
  return (
    Object.values(AREAS).find((a) => p.x >= a.x && p.x <= a.x + a.w && p.y >= a.y && p.y <= a.y + a.h) ?? null
  );
}

/** 「畑の中」「広場の東」のような、場所の言い方 */
export function describePlace(p: Vec): string {
  const inside = areaAt(p);
  if (inside) return inside.name;
  let nearest = AREAS.plaza;
  let best = Infinity;
  for (const area of Object.values(AREAS)) {
    const d = Math.hypot(p.x - (area.x + area.w / 2), p.y - (area.y + area.h / 2));
    if (d < best) {
      best = d;
      nearest = area;
    }
  }
  const dx = p.x - (nearest.x + nearest.w / 2);
  const dy = p.y - (nearest.y + nearest.h / 2);
  const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '東' : '西') : dy > 0 ? '南' : '北';
  return `${nearest.name}の${side}`;
}
