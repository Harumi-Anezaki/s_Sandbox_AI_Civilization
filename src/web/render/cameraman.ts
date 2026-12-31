import { CAMPFIRE } from '../../shared/map.ts';
import type { AgentView, Frame } from '../../shared/protocol.ts';
import type { Camera, Point } from './camera.ts';
import { partnerOf, type Crowd } from './crowd.ts';
import { TILT } from './space.ts';

/** おまかせのカメラ。会話や出来事が起きた場所へ寄り、終わったら島全体に戻る。 */

export type CameraMode = 'auto' | 'whole' | 'free';

interface Shot extends Point {
  zoom: number;
  seconds: number;
}

/** 寄り続けると村の様子がわからなくなるので、間に必ず全体を見せる秒数 */
const WIDE_SECONDS = 6;
/** 始まりに、遠くから近づく秒数と、その速さ。続けて全体を見せてから、会話へ寄り始める */
const OPENING_SECONDS = 6;
const OPENING_PULL = 1.05;
const TALK_ZOOM = 1.75;
const PERSON_ZOOM = 1.9;
const COUNCIL_ZOOM = 1.6;
/** キャラの足元ではなく、体の真ん中あたりを画面の中心にする高さ */
const CHEST = 34;
/** 出来事の間は、見出しと吹き出しが上に出る。起きた場所を、画面の中心よりこれだけ下に置いて空ける（ピクセル） */
const HEADROOM = 80;

export class Cameraman {
  /** 選んでいるキャラ。いる間は、その人を追う */
  selected: string | null = null;
  #camera: Camera;
  #crowd: Pick<Crowd, 'find'>;
  /** 動きを減らす設定か。寄ったり動いたりせず、島全体を映し続ける */
  #isStill: () => boolean;
  #mode: CameraMode = 'auto';
  #shot: (Shot & { until: number }) | null = null;
  #talk: string | null = null;
  #wideUntil = 0;
  #openUntil = 0;
  onMode: (mode: CameraMode) => void = () => {};

  constructor(camera: Camera, crowd: Pick<Crowd, 'find'>, isStill: () => boolean) {
    this.#camera = camera;
    this.#crowd = crowd;
    this.#isStill = isStill;
  }

  get mode(): CameraMode {
    return this.#mode;
  }

  set mode(mode: CameraMode) {
    if (mode === this.#mode) return;
    this.#mode = mode;
    this.#shot = null;
    this.#talk = null;
    this.onMode(mode);
  }

  /** 画面を開いた時の演出。遠くから、島へ近づいていく */
  open(time: number): void {
    // 幕が開く前に始まっていた会話へは、まだ寄らない
    this.#talk = null;
    this.#openUntil = time + OPENING_SECONDS;
    this.#wideUntil = time + OPENING_SECONDS + WIDE_SECONDS / 2;
    this.#camera.withdraw();
  }

  /** 出来事の起きた場所を、しばらく映す。位置は、斜めから見た平面の座標 */
  cue(shot: Shot, time: number): void {
    this.#shot = { ...shot, y: shot.y - HEADROOM / (this.#camera.fit * shot.zoom), until: time + shot.seconds };
  }

  drag(dx: number, dy: number): void {
    this.mode = 'free';
    this.#camera.drag(dx, dy);
  }

  zoomAt(point: Point, factor: number): void {
    this.mode = 'free';
    this.#camera.zoomAt(point, factor);
  }

  step(frame: Frame, time: number): void {
    if (this.#mode === 'free') return;
    const still = this.#isStill();
    const at = this.#mode === 'auto' && !still ? this.#target(frame, time) : null;
    this.#camera.look(at, at?.zoom, time < this.#openUntil && !at ? OPENING_PULL : undefined);
    if (still) this.#camera.jump();
  }

  /** 映す場所を決める。先にあるものほど優先する */
  #target(frame: Frame, time: number): (Point & { zoom: number }) | null {
    const person = this.selected ? this.#crowd.find(this.selected) : null;
    if (person) return { x: person.x, y: person.y * TILT - CHEST, zoom: PERSON_ZOOM };
    if (this.#shot) {
      if (time < this.#shot.until) return this.#shot;
      this.#shot = null;
      this.#wideUntil = time + WIDE_SECONDS;
    }
    // 村の集まりは、終わるまで続けて映す。上の見出しと、下の提案の文の間に5人を収める
    if (frame.council) {
      this.#talk = null;
      this.#wideUntil = time + WIDE_SECONDS;
      return { x: CAMPFIRE.x, y: CAMPFIRE.y * TILT - CHEST, zoom: COUNCIL_ZOOM };
    }
    return this.#talkers(frame, time);
  }

  #talkers(frame: Frame, time: number): (Point & { zoom: number }) | null {
    const talking = (a: AgentView): boolean => a.activity === 'talking';
    const now = frame.agents.find((a) => a.id === this.#talk && talking(a));
    if (this.#talk && !now) {
      this.#talk = null;
      this.#wideUntil = time + WIDE_SECONDS;
    }
    const one = now ?? (time >= this.#wideUntil ? frame.agents.find(talking) : undefined);
    const other = one && partnerOf(one, frame);
    if (!one || !other) return null;
    this.#talk = one.id;
    // 吹き出しが頭の上に出るので、2人を中心より少し下に置く
    return { x: (one.x + other.x) / 2, y: ((one.y + other.y) / 2) * TILT - CHEST - 26, zoom: TALK_ZOOM };
  }
}
