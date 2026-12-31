import type { AgentId } from '../shared/types.ts';

/** キャラの見た目の色。地面の上でも、暗い空の上の文字でも、見分けられる組み合わせにする。 */

export interface Look {
  coat: string;
  coatLight: string;
  coatDark: string;
  /** すそや襟の飾りの色 */
  accent: string;
  hair: string;
  hairDark: string;
}

const LOOKS: Record<AgentId, Look> = {
  haru: { coat: '#f0993a', coatLight: '#ffc873', coatDark: '#bd661b', accent: '#fff0cd', hair: '#85552f', hairDark: '#5b371d' },
  mina: { coat: '#dc4756', coatLight: '#ff8e95', coatDark: '#992639', accent: '#ffe0bf', hair: '#4a343b', hairDark: '#2b1d24' },
  sora: { coat: '#3c7fdc', coatLight: '#8abcff', coatDark: '#23509b', accent: '#ffd27a', hair: '#75604c', hairDark: '#4b3c2f' },
  tsuki: { coat: '#946ad2', coatLight: '#cbaef5', coatDark: '#5d3a96', accent: '#f1e3ff', hair: '#e4e0f2', hairDark: '#aaa3c9' },
  riku: { coat: '#1caf96', coatLight: '#74e3cc', coatDark: '#0b7062', accent: '#ffd166', hair: '#ea8a3f', hairDark: '#b55a1c' },
};

const FALLBACK: Look = { coat: '#7b8791', coatLight: '#b6c0c8', coatDark: '#4c565e', accent: '#ffffff', hair: '#555555', hairDark: '#333333' };

export function lookOf(id: AgentId): Look {
  return LOOKS[id] ?? FALLBACK;
}
