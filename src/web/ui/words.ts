import type { AgentView, Frame, PersonInfo } from '../../shared/protocol.ts';
import { areaAt } from '../../shared/map.ts';
import type { GoalKind, Motion, Thought } from '../../shared/types.ts';
import { partnerOf } from '../render/crowd.ts';

/** 世界の状態を、眺める人向けの短い言葉にする。画面の部品には触らない。 */

const DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

/** 日付に使う漢数字。最大日数は100日 */
export function kanji(n: number): string {
  if (n > 100 || n < 1) return String(n);
  if (n === 100) return '百';
  const tens = Math.floor(n / 10);
  return `${tens > 1 ? DIGITS[tens] : ''}${tens > 0 ? '十' : ''}${DIGITS[n % 10]}`;
}

const HOURS: [until: number, word: string][] = [
  [4, '真夜中'], [6, '夜明け前'], [10, '朝'], [14, '昼'], [17, '昼下がり'], [19, '夕暮れ'], [22, '宵'], [24, '夜更け'],
];

export function timeOfDay(minute: number): string {
  return HOURS.find(([until]) => minute < until * 60)?.[1] ?? '夜更け';
}

const HEADING: Record<GoalKind, string> = {
  gather_food: '畑へ向かっている',
  gather_wood: '森へ向かっている',
  pick_stardust: '星のかけらを探している',
  trade: '市場へ向かっている',
  socialize: '広場へ向かっている',
  rest: 'ひと休みしに行く',
};

/** 今していること。LLM が書いた文ではなく、世界の状態から作る */
export function doingOf(agent: AgentView, frame: Frame, nameOf: (id: string) => string): string {
  switch (agent.activity) {
    case 'walking': {
      if (frame.phase === 'night') return 'たき火へ向かっている';
      const { kind, targetId } = agent.goal;
      return kind === 'socialize' && targetId ? `${nameOf(targetId)}に会いに行く` : HEADING[kind];
    }
    case 'gathering': {
      const area = areaAt(agent)?.id;
      if (agent.goal.kind === 'pick_stardust') return '星のかけらを拾っている';
      return area === 'forest' ? '森で木を切っている' : area === 'farm' ? '畑で収穫している' : '何かを拾っている';
    }
    case 'talking':
    case 'waiting': {
      const partner = partnerOf(agent, frame);
      const name = partner ? nameOf(partner.id) : 'だれか';
      return agent.activity === 'talking' ? `${name}と話している` : `${name}と話し始める`;
    }
    case 'eating': return '食事をしている';
    case 'trading': return '市場で交換している';
    case 'reading': return '掲示板を読んでいる';
    case 'meeting': return frame.council?.proposerId === agent.id ? '村の掟を提案している' : '村の集まりに出ている';
    case 'sleeping': return '眠っている';
    case 'idle': return agent.goal.kind === 'rest' ? 'ひと休みしている' : 'あたりを眺めている';
  }
}

/** 左の一覧に1行で出す、掟の短い言い方。くわしい言い方は labels の motionText */
export function lawInShort({ kind, level }: Motion): string {
  switch (kind) {
    case 'reserve': return `余る食料を毎晩${level}つ蔵へ`;
    case 'limit': return `1人1日${level}つまで`;
    case 'rate': return `食料1つ＝木材${level}つ`;
    case 'ration': return `ない人に毎朝${level}つ`;
  }
}

/** LLM が今、この人の行動や会話を考えているか。依頼の名前に、キャラの名前が入っている */
export function isPondered(info: PersonInfo, frame: Frame): boolean {
  return frame.llm.running.some((r) => r.label.includes(info.name));
}

/** 字幕を出しておく秒数。長い文ほど、読む時間を取る */
export function readingSeconds(thought: Thought): number {
  return Math.min(7.5, Math.max(3.8, 2 + thought.text.length * 0.1));
}

export type Happening =
  | { kind: 'morning'; day: number }
  | { kind: 'crisis' }
  | { kind: 'stardust'; x: number; y: number }
  | { kind: 'notice'; text: string }
  | { kind: 'council'; proposerId: string }
  | { kind: 'verdict'; motion: Motion; passed: boolean; yes: number; no: number };

/** 前に届いた様子と見比べて、画面で大きく知らせる出来事を見つける */
export function happeningsBetween(before: Frame, now: Frame): Happening[] {
  const found: Happening[] = [];
  if (before.phase === 'night' && now.phase === 'day') found.push({ kind: 'morning', day: now.day });
  if (!before.council && now.council) found.push({ kind: 'council', proposerId: now.council.proposerId });
  // 票は、終わる直前の様子に出そろっている
  const closed = now.council ? null : before.council;
  if (closed?.motion) found.push({ kind: 'verdict', motion: closed.motion, passed: closed.yes > closed.no, yes: closed.yes, no: closed.no });
  if (!before.crisis && now.crisis) found.push({ kind: 'crisis' });
  for (const pile of now.piles) if (!before.piles.some((p) => p.id === pile.id)) found.push({ kind: 'stardust', x: pile.x, y: pile.y });
  for (const notice of now.notices) if (!before.notices.some((n) => n.id === notice.id)) found.push({ kind: 'notice', text: notice.text });
  return found;
}
