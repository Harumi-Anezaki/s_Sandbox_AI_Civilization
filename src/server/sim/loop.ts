import { EXTEND_DAYS, MAX_DAYS_LIMIT, TICK_MS } from '../../shared/balance.ts';
import type { PauseReason } from '../../shared/protocol.ts';
import { clamp, type Signal, type World } from './state.ts';
import { nightIsOver, stepWorld } from './step.ts';

/**
 * ゲームループ。決まった刻みで世界を進め、一時停止と最大日数を管理する。
 * 途中で何かの返事を待つことはない（この中に await を書かない）。
 */

export interface LoopHooks {
  /** 1刻みの前に呼ぶ。届いている LLM の返事は、ここで反映する */
  beforeStep(): void;
  afterStep(signals: Signal[]): void;
  /** 止まった時は理由、動き出した時は null */
  onPauseChange(reason: PauseReason | null): void;
  /** 刻みの処理が終わるたびに呼ぶ（止まっている間も） */
  onFrame(): void;
}

/** PC のスリープ明けなどで大きく遅れても、まとめて取り戻すのはここまで */
const MAX_STEPS_PER_TICK = 3;

export class GameLoop {
  readonly world: World;
  #hooks: LoopHooks;
  #maxDays: number;
  #paused: PauseReason | null = 'no_viewer';
  #timer: NodeJS.Timeout | null = null;
  #last = 0;
  #debt = 0;

  constructor(world: World, maxDays: number, hooks: LoopHooks) {
    this.world = world;
    this.#maxDays = clamp(Math.floor(maxDays), 1, MAX_DAYS_LIMIT);
    this.#hooks = hooks;
  }

  get paused(): PauseReason | null {
    return this.#paused;
  }

  get maxDays(): number {
    return this.#maxDays;
  }

  start(): void {
    if (this.#timer) return;
    this.#last = performance.now();
    this.#timer = setInterval(() => this.#tick(), TICK_MS);
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  pause(reason: PauseReason): void {
    if (this.#paused) return;
    this.#paused = reason;
    this.#hooks.onPauseChange(reason);
  }

  /** 最大日数に達している時は、延長するまで再開しない */
  resume(): boolean {
    if (!this.#paused) return true;
    if (this.#reachedLimit()) {
      this.#paused = 'max_days';
      return false;
    }
    this.#paused = null;
    this.#last = performance.now();
    this.#debt = 0;
    this.#hooks.onPauseChange(null);
    return true;
  }

  extendDays(): number {
    this.#maxDays = Math.min(MAX_DAYS_LIMIT, Math.max(this.#maxDays, this.world.day) + EXTEND_DAYS);
    return this.#maxDays;
  }

  #reachedLimit(): boolean {
    return this.world.day > this.#maxDays || (this.world.day === this.#maxDays && nightIsOver(this.world));
  }

  #tick(): void {
    const now = performance.now();
    this.#debt = Math.min(this.#debt + now - this.#last, TICK_MS * MAX_STEPS_PER_TICK);
    this.#last = now;
    while (!this.#paused && this.#debt >= TICK_MS) {
      this.#debt -= TICK_MS;
      if (this.#reachedLimit()) {
        this.pause('max_days');
        break;
      }
      this.#hooks.beforeStep();
      this.#hooks.afterStep(stepWorld(this.world, TICK_MS / 1000));
    }
    this.#hooks.onFrame();
  }
}
