import { clamp } from './space.ts';

/** 画面に映す範囲。島全体が、文字の部品に隠れない場所へ収まるようにし、寄る時はなめらかに動かす。 */

export interface Point {
  x: number;
  y: number;
}

/** 画面のうち、文字の部品がかぶらない範囲。CSS のピクセル */
export interface Safe {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 引いた時に収める範囲（斜めから見た平面の座標） */
const WHOLE = { x: 486, y: 226, w: 1080, h: 600 } as const;
const MAX_ZOOM = 3.2;
/** 動きの速さ。大きいほど、早く追いつく。手で動かす時は、指に付いてくる速さにする */
const PULL = 2.3;
const PULL_BY_HAND = 11;
/** 手で動かせる範囲。島が画面の外へ消えないようにする */
const ROAM = { x: 520, y: 300 } as const;

/** cx・cy は、画面のどこを中心にするか */
type Motion = Record<'x' | 'y' | 'zoom' | 'cx' | 'cy', number>;
const PARTS = ['x', 'y', 'zoom', 'cx', 'cy'] as const;

export class Camera {
  #center: Point = { x: 1, y: 1 };
  #fit = 1;
  #now: Motion = { x: WHOLE.x, y: WHOLE.y, zoom: 1, cx: 0, cy: 0 };
  #speed: Motion = { x: 0, y: 0, zoom: 0, cx: 0, cy: 0 };
  #goal = { x: WHOLE.x as number, y: WHOLE.y as number, zoom: 1 };
  #pull = PULL;
  #placed = false;

  /** 使える範囲が変わった（窓の大きさや、右のパネルの開閉） */
  layout(safe: Safe): void {
    const [w, h] = [Math.max(120, safe.right - safe.left), Math.max(120, safe.bottom - safe.top)];
    this.#fit = Math.min(w / WHOLE.w, h / WHOLE.h);
    this.#center = { x: safe.left + w / 2, y: safe.top + h / 2 };
    if (this.#placed) return;
    this.#placed = true;
    this.#now.cx = this.#center.x;
    this.#now.cy = this.#center.y;
  }

  /** zoom は、1が島全体の見える大きさ。pull を小さくすると、ゆっくり近づく */
  look(at: Point | null, zoom = 1, pull = PULL): void {
    this.#pull = pull;
    this.#goal = at ? { x: at.x, y: at.y, zoom: clamp(zoom, 1, MAX_ZOOM) } : { x: WHOLE.x, y: WHOLE.y, zoom: 1 };
  }

  /** つかんで動かす。画面のピクセルで受け取る */
  drag(dx: number, dy: number): void {
    this.#byHand(this.#goal.x - dx / this.scale, this.#goal.y - dy / this.scale, this.#goal.zoom);
  }

  /** 指した場所が画面の同じ所に残るように、拡大・縮小する */
  zoomAt(point: Point, factor: number): void {
    const zoom = clamp(this.#goal.zoom * factor, 1, MAX_ZOOM);
    const scale = this.#fit * zoom;
    const under = { x: this.#goal.x + (point.x - this.#center.x) / (this.#fit * this.#goal.zoom), y: this.#goal.y + (point.y - this.#center.y) / (this.#fit * this.#goal.zoom) };
    this.#byHand(under.x - (point.x - this.#center.x) / scale, under.y - (point.y - this.#center.y) / scale, zoom);
  }

  #byHand(x: number, y: number, zoom: number): void {
    this.#pull = PULL_BY_HAND;
    this.#goal = { x: clamp(x, WHOLE.x - ROAM.x, WHOLE.x + ROAM.x), y: clamp(y, WHOLE.y - ROAM.y, WHOLE.y + ROAM.y), zoom };
  }

  /** 島が空の低い所に小さく見える、遠い位置へ下がる。始まりに、ここから近づいていく */
  withdraw(): void {
    this.jump();
    this.#now.zoom = 0.56;
    this.#now.y -= 215;
  }

  /** 今すぐそこへ移す（動きを減らす設定の時） */
  jump(): void {
    Object.assign(this.#now, this.#goal, { cx: this.#center.x, cy: this.#center.y });
    for (const part of PARTS) this.#speed[part] = 0;
  }

  step(dt: number): void {
    const goal: Motion = { ...this.#goal, cx: this.#center.x, cy: this.#center.y };
    for (const part of PARTS) {
      // 行きすぎずに止まる、ばねの動き
      const pull = -2 * this.#pull * this.#speed[part] - this.#pull ** 2 * (this.#now[part] - goal[part]);
      this.#speed[part] += pull * dt;
      this.#now[part] += this.#speed[part] * dt;
    }
  }

  get zoom(): number {
    return this.#now.zoom;
  }

  /** 島全体を映した時の、平面の1の大きさ */
  get fit(): number {
    return this.#fit;
  }

  /** 平面の1が、画面で何ピクセルか */
  get scale(): number {
    return this.#fit * this.#now.zoom;
  }

  get goal(): { x: number; y: number; zoom: number } {
    return this.#goal;
  }

  toScreen(p: Point): Point {
    return { x: (p.x - this.#now.x) * this.scale + this.#now.cx, y: (p.y - this.#now.y) * this.scale + this.#now.cy };
  }

  toPlane(p: Point): Point {
    return { x: (p.x - this.#now.cx) / this.scale + this.#now.x, y: (p.y - this.#now.cy) / this.scale + this.#now.y };
  }

  /** 空が、島より少しだけ遅れて動くためのずれ */
  get drift(): Point {
    return { x: (WHOLE.x - this.#now.x) * this.#fit * 0.1, y: (WHOLE.y - this.#now.y) * this.#fit * 0.1 };
  }
}
