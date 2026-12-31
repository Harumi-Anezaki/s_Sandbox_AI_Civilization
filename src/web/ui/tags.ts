import { AREAS } from '../../shared/map.ts';
import type { Frame, PersonInfo } from '../../shared/protocol.ts';
import { RESOURCE_NAME } from '../../shared/labels.ts';
import type { AreaId } from '../../shared/types.ts';
import type { Safe } from '../render/camera.ts';
import { FIGURE_HEIGHT } from '../render/figure.ts';
import { clamp, TILT } from '../render/space.ts';
import type { Stage } from '../render/stage.ts';
import { hasGranary } from '../render/village.ts';
import { lookOf } from '../theme.ts';
import { apart, beside, overlaps, reservedBoxes, TAIL, type Box } from './boxes.ts';
import { byId, el, setHidden, setText } from './dom.ts';

/** 島の上に重ねる文字。場所の名前・キャラの名前・吹き出しを、カメラに合わせて動かす。 */

/** 場所の名前を置く位置。斜めから見た平面の座標で、絵に重ならない所 */
const PLACES: Record<AreaId, { x: number; y: number }> = {
  forest: { x: 205, y: -58 },
  farm: { x: 168, y: 221 },
  plaza: { x: 570, y: 356 },
  market: { x: 812, y: 170 },
};
/** これより寄ると、場所の名前は邪魔になる */
const PLACE_FADES = 1.35;
const BUBBLE_GAP = 9;
/** 文字の部品に、これより深く隠れている人は、いないものとみなす */
const BEHIND = 24;
const EDGE = 10;
/** 右上のボタンの下へ、吹き出しがもぐらないようにする範囲 */
const TOOLS = { w: 520, h: 72 } as const;

interface Tag {
  name: HTMLElement;
  bubble: HTMLElement;
  /** いま吹き出しに入っている文。変わった時だけ作り直し、大きさも測り直す */
  text: string | null;
  size: { w: number; h: number };
  tail: number;
}

const root = byId('tags');

export class Tags {
  #stage: Stage;
  #tags = new Map<string, Tag>();
  #places: { id: AreaId; node: HTMLElement; count: HTMLElement }[] = [];

  constructor(stage: Stage) {
    this.#stage = stage;
  }

  reset(people: PersonInfo[]): void {
    this.#places = (Object.keys(PLACES) as AreaId[]).map((id) => {
      const count = el('small');
      return { id, node: el('div', { class: 'place' }, el('b', {}, AREAS[id].name), count), count };
    });
    this.#tags = new Map(
      people.map((p) => {
        const name = el('div', { class: 'name' }, p.name);
        const bubble = el('div', { class: 'bubble', hidden: '' });
        const look = lookOf(p.id);
        for (const node of [name, bubble]) {
          node.style.setProperty('--coat', look.coat);
          node.style.setProperty('--coat-light', look.coatLight);
        }
        return [p.id, { name, bubble, text: null, size: { w: 0, h: 0 }, tail: 50 }];
      }),
    );
    const tags = [...this.#tags.values()];
    root.replaceChildren(...this.#places.map((p) => p.node), ...tags.map((t) => t.name), ...tags.map((t) => t.bubble));
  }

  update(frame: Frame): void {
    const { stocks, market } = frame;
    for (const { id, count } of this.#places) {
      if (id === 'forest') setText(count, `${RESOURCE_NAME.wood} ${stocks.wood}`);
      if (id === 'farm') setText(count, `${RESOURCE_NAME.food} ${stocks.food}`);
      if (id === 'plaza') setText(count, hasGranary(frame) ? `蔵の${RESOURCE_NAME.food} ${frame.granary}` : '');
      if (id === 'market') setText(count, `${RESOURCE_NAME.food} ${market.food}・${RESOURCE_NAME.wood} ${market.wood}・${RESOURCE_NAME.stardust} ${market.stardust}`);
    }
    for (const agent of frame.agents) {
      const tag = this.#tags.get(agent.id);
      if (!tag) continue;
      tag.name.classList.toggle('hungry', agent.hunger >= 80);
      const bubble = agent.bubble;
      const text = bubble ? `${bubble.tone}${bubble.text}` : null;
      if (text === tag.text) continue;
      tag.text = text;
      setHidden(tag.bubble, !bubble);
      if (!bubble) continue;
      tag.bubble.classList.toggle('waiting', bubble.tone === 'wait');
      const vote = bubble.tone === 'yes' ? '賛成' : bubble.tone === 'no' ? '反対' : null;
      // 中身を入れ替えるのではなく作り直して、せりふが変わるたびに現れる動きを付ける
      tag.bubble.replaceChildren(bubble.tone === 'wait' ? el('p', { 'aria-label': '話すことを考え中' }, el('i'), el('i'), el('i')) : el('p', {}, vote && el('b', { class: `vote ${bubble.tone}` }, vote), bubble.text));
      tag.size = { w: tag.bubble.offsetWidth, h: tag.bubble.offsetHeight };
    }
  }

  /** 1枚描くたびに、位置だけを合わせる */
  place(safe: Safe): void {
    const { camera, crowd } = this.#stage;
    const seen = clamp((PLACE_FADES + 0.15 - camera.zoom) / 0.3);
    for (const { id, node } of this.#places) {
      node.style.opacity = seen.toFixed(2);
      if (seen > 0) move(node, camera.toScreen(PLACES[id]), true);
    }
    const people = crowd.people.sort((a, b) => a.y - b.y);
    const names: Box[] = [];
    for (const p of people) {
      const tag = this.#tags.get(p.id);
      if (!tag) continue;
      const at = camera.toScreen({ x: p.x, y: p.y * TILT + 9 });
      const box = apart({ x: at.x - 24, y: at.y, w: 48, h: 14 }, names, 1);
      names.push(box);
      move(tag.name, { x: at.x, y: box.y }, true);
    }
    // 手前の人の吹き出しから順に置く。重なる分は、奥の人のものを横へよけ、よけきれなければ上へ逃がす
    const taken: Box[] = [];
    const reserved = reservedBoxes();
    for (const p of people.reverse()) {
      const tag = this.#tags.get(p.id);
      if (!tag || tag.text === null) continue;
      const tall = p.activity === 'sleeping' ? 34 : FIGURE_HEIGHT + 6;
      const head = camera.toScreen({ x: p.x, y: p.y * TILT - tall });
      const { w, h } = tag.size;
      // 寄っている間、画面の外や、左の記録・右のパネルの裏にいる人のせりふは出さない
      const away = head.x < safe.left - BEHIND || head.x > safe.right + BEHIND || head.y < -40 || head.y > root.clientHeight;
      setHidden(tag.bubble, away);
      if (away) continue;
      const left = safe.left - EDGE;
      const right = Math.max(safe.left, safe.right - w - EDGE);
      const spot = { x: clamp(head.x - w / 2, left, right), y: head.y - h - BUBBLE_GAP, w, h };
      const box = apart(beside(spot, taken, head.x, left, right), taken, -1, BUBBLE_GAP);
      box.y = Math.max(box.x + w > root.clientWidth - TOOLS.w ? TOOLS.h : EDGE, box.y);
      move(tag.bubble, box, false);
      // 重なると、両方とも読めない。手前の人・見出し・字幕をよける場所がなければ、その間だけ消えて、ゆずる
      const crowded = [...taken, ...reserved].some((o) => overlaps(box, o));
      tag.bubble.classList.toggle('yielding', crowded);
      if (!crowded) taken.push(box);
      const tail = Math.round(clamp((head.x - box.x) / Math.max(1, w), TAIL.from, TAIL.to) * 100);
      if (tail !== tag.tail) {
        tag.tail = tail;
        tag.bubble.style.setProperty('--tail', `${tail}%`);
      }
    }
  }
}

/** 文字がにじまないように、ピクセルの境目に合わせる */
function move(node: HTMLElement, at: { x: number; y: number }, centered: boolean): void {
  node.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)${centered ? ' translateX(-50%)' : ''}`;
}
