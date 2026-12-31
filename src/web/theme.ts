import type { AgentId } from '../shared/types.ts';

/** キャラの見た目。緑の地面の上で、色だけでも見分けやすい組み合わせにする。 */

export interface Look {
  coat: string;
  coatDark: string;
  hair: string;
}

const LOOKS: Record<AgentId, Look> = {
  haru: { coat: '#f0912d', coatDark: '#b8640f', hair: '#6b4423' },
  mina: { coat: '#d8434e', coatDark: '#9c2531', hair: '#3a2a28' },
  sora: { coat: '#3f7fd6', coatDark: '#2657a0', hair: '#54493f' },
  tsuki: { coat: '#9463c9', coatDark: '#67409a', hair: '#d8d3e6' },
  riku: { coat: '#15a8a0', coatDark: '#0a746e', hair: '#c9772b' },
};

const FALLBACK: Look = { coat: '#66727a', coatDark: '#434c52', hair: '#3a3a3a' };

export function lookOf(id: AgentId): Look {
  return LOOKS[id] ?? FALLBACK;
}

export const FONT = '"BIZ UDPGothic", "Yu Gothic UI", "Hiragino Sans", "Noto Sans JP", sans-serif';
