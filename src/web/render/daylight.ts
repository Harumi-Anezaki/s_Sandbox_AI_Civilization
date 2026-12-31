import type { Light } from './mesh.ts';
import { clamp, mix, mixRgb, ramp, rgb, smooth, type Rgb, type V3 } from './space.ts';

/** 時刻ごとの空と光の色。空・雲・島・画面の文字の下地が、すべてここの色に従う。 */

export interface Daylight {
  /** 空の上・中・下 */
  top: Rgb;
  middle: Rgb;
  low: Rgb;
  cloud: Rgb;
  cloudShade: Rgb;
  /** 島全体に掛ける光の色。白なら昼の色のまま */
  ambient: Rgb;
  /** 0:昼 〜 1:真夜中。灯り・星・ほたるの強さ */
  night: number;
  /** 太陽や月の、空での位置。0 が東（右）、1 が西（左） */
  travel: number;
  light: Light;
  shadow: number;
}

type Row = [minute: number, top: string, middle: string, low: string, cloud: string, cloudShade: string, ambient: string];

/** 朝4時から翌朝4時まで。夜は濃い藍、夜明けは桃色、日暮れは橙から紫へ移る */
const ROWS: Row[] = [
  [240, '#070c24', '#141d4d', '#2c3672', '#53619e', '#171e49', '#4a5cab'],
  [330, '#16215a', '#54468c', '#c0748f', '#c993ad', '#4a427f', '#8f86bd'],
  [370, '#2f569f', '#b98cb0', '#ffc19a', '#ffdcc6', '#9c7fae', '#ffd3b6'],
  [450, '#2f78c6', '#86b9e4', '#ffe6cb', '#fff6e9', '#9fb4dc', '#fff0de'],
  [660, '#1f6cc0', '#5aa5e2', '#bfe2f6', '#ffffff', '#a9c6e8', '#ffffff'],
  [900, '#2a70bd', '#74aede', '#e4ecec', '#fffdf6', '#acc0e0', '#fff8ea'],
  [1020, '#3a65ae', '#c79a9c', '#ffcf86', '#ffe6bb', '#a383a6', '#ffe0b4'],
  [1100, '#31408a', '#b85f7e', '#ff9a62', '#ffb286', '#74508f', '#f7ab8b'],
  [1160, '#1c2461', '#653f86', '#c25f80', '#a96a9d', '#3a2f6c', '#a481b6'],
  [1210, '#0b1132', '#22255f', '#4a3f80', '#5a609f', '#1d2250', '#5a64b0'],
  [1290, '#060a20', '#121b48', '#2a3570', '#4f5f9c', '#161d47', '#4657a6'],
];

const STOPS = ROWS.map(([minute, ...colors]) => ({ minute, colors: colors.map(rgb) as [Rgb, Rgb, Rgb, Rgb, Rgb, Rgb] }));

const DAWN = 345;
const DUSK = 1185;

export function daylightAt(clock: number): Daylight {
  const minute = clock < STOPS[0]!.minute ? clock + 1440 : clock;
  const next = STOPS.findIndex((s) => s.minute > minute);
  const from = next === -1 ? STOPS.at(-1)! : STOPS[next - 1]!;
  const to = next === -1 ? { ...STOPS[0]!, minute: STOPS[0]!.minute + 1440 } : STOPS[next]!;
  const t = smooth(clamp((minute - from.minute) / (to.minute - from.minute)));
  const [top, middle, low, cloud, cloudShade, ambient] = from.colors.map((c, i) => mixRgb(c, to.colors[i]!, t)) as [Rgb, Rgb, Rgb, Rgb, Rgb, Rgb];

  const night = minute < 720 ? 1 - ramp(minute, 300, 385) : ramp(minute, 1095, 1215);
  const daytime = minute >= DAWN && minute <= DUSK;
  const travel = daytime ? (minute - DAWN) / (DUSK - DAWN) : ((minute < DAWN ? minute + 1440 : minute) - DUSK) / (1440 - DUSK + DAWN);
  // 日の出と日の入りの間は、太陽と月の入れ替わりが見えないように、陰影を弱める
  const edge = Math.min(ramp(Math.abs(minute - DAWN), 0, 45), ramp(Math.abs(minute - DUSK), 0, 45));
  return {
    top, middle, low, cloud, cloudShade, ambient, night, travel,
    light: { sun: sunAt(travel), power: mix(0.25, daytime ? 1 : 0.6, edge) },
    shadow: mix(0.04, daytime ? 0.34 : 0.26, edge),
  };
}

/** 東から昇り、手前（南）の空を通って、西へ沈む */
function sunAt(travel: number): V3 {
  const angle = travel * Math.PI;
  const [x, y, z] = [Math.cos(angle) * 0.95, 0.42, 0.3 + Math.sin(angle) * 0.85];
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** 不作の間は、空も地面も、ほこりっぽい黄土色へ寄せる */
export function parched(day: Daylight, strength: number): Daylight {
  if (strength <= 0) return day;
  const dust = rgb('#c79a5b');
  const toward = (c: Rgb, t: number): Rgb => mixRgb(c, mixRgb(c, dust, 0.7), t * strength * (1 - day.night * 0.7));
  return {
    ...day,
    top: toward(day.top, 0.55),
    middle: toward(day.middle, 0.75),
    low: toward(day.low, 0.8),
    cloud: toward(day.cloud, 0.55),
    cloudShade: toward(day.cloudShade, 0.7),
    ambient: toward(day.ambient, 0.42),
  };
}
