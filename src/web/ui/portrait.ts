import type { AgentView, PersonInfo } from '../../shared/protocol.ts';
import { shownActivity } from '../render/crowd.ts';
import { drawFigure } from '../render/figure.ts';
import { makeCanvas, type Ctx } from '../render/space.ts';

/** キャラの顔の絵。島の上と同じ描き方を大きく使うので、表情や動きも同じになる。 */

interface Crop {
  /** 絵の大きさ。CSS のピクセル */
  width: number;
  height: number;
  scale: number;
  /** 足元の位置。絵の下へはみ出させると、上半身だけになる */
  x: number;
  y: number;
}

const SHOWN_AS_IS = new Set(['talking', 'eating']);

export class Portrait {
  readonly canvas: HTMLCanvasElement;
  #ctx: Ctx;
  #info: PersonInfo;
  #crop: Crop;
  #seed: number;
  #backdrop: ((ctx: Ctx, time: number) => void) | null;

  constructor(info: PersonInfo, seed: number, crop: Crop, backdrop: ((ctx: Ctx, time: number) => void) | null = null) {
    [this.canvas, this.#ctx] = makeCanvas(crop.width, crop.height);
    this.canvas.setAttribute('aria-hidden', 'true');
    this.#info = info;
    this.#crop = crop;
    this.#seed = seed * 1.7;
    this.#backdrop = backdrop;
  }

  draw(agent: AgentView, time: number): void {
    const { width, height, scale, x, y } = this.#crop;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (this.canvas.width !== Math.round(width * ratio)) {
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
    }
    const ctx = this.#ctx;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    this.#backdrop?.(ctx, time);
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    drawFigure(
      ctx,
      {
        id: this.#info.id, job: this.#info.job, facing: 1, back: false, hunger: agent.hunger, stride: 0, moving: false, tool: 'hand', seed: this.#seed,
        activity: SHOWN_AS_IS.has(shownActivity(agent)) ? shownActivity(agent) : 'idle', dozing: agent.activity === 'sleeping',
      },
      time,
      1,
    );
  }
}
