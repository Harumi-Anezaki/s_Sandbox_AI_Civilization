import type { LlmState, LlmView } from '../../shared/protocol.ts';
import { NotReadyError, type ChatClient } from './client.ts';
import { LlmQueue, type LlmTask, type TaskResult } from './queue.ts';

/** 接続の状態を見張り、使えない時は依頼を受けない。連続で失敗したら、しばらく LLM を切り離す。 */

export interface ServiceOptions {
  /** null なら、LLM を使わずにルールベースだけで動かす */
  client: ChatClient | null;
  concurrency: number;
  gapMs?: number;
  timeoutMs?: number;
  firstTimeoutMs?: number;
  recheckMs?: number;
}

const FAILURES_TO_TRIP = 3;
const MAX_WAITING = 12;
const TIMES_KEPT = 20;

export class LlmService {
  #client: ChatClient | null;
  #queue: LlmQueue;
  #state: LlmState;
  #recheckMs: number;
  #failures = 0;
  #badReplies = 0;
  #seconds: number[] = [];
  #reasoned = false;
  #timer: NodeJS.Timeout | null = null;
  #closed = false;

  constructor(options: ServiceOptions) {
    const client = options.client;
    this.#client = client;
    this.#state = client ? 'checking' : 'off';
    this.#recheckMs = options.recheckMs ?? 30_000;
    this.#queue = new LlmQueue({
      concurrency: options.concurrency,
      gapMs: options.gapMs ?? 1000,
      maxWaiting: MAX_WAITING,
      timeoutMs: options.timeoutMs ?? 60_000,
      firstTimeoutMs: options.firstTimeoutMs ?? 120_000,
      run: (request, signal) => {
        if (!client) throw new Error('LLM は無効です');
        return client.chat(request, signal);
      },
      onResult: (result) => this.#onResult(result),
    });
  }

  get ready(): boolean {
    return this.#state === 'ready';
  }

  get waiting(): number {
    return this.#queue.waiting;
  }

  /** 受け付けなければ false。その場合 settle は呼ばれない */
  submit(task: LlmTask): boolean {
    if (!this.ready) return false;
    this.#queue.submit(task);
    return true;
  }

  cancel(key: string): void {
    this.#queue.cancel(key);
  }

  cancelAll(): void {
    this.#queue.clear('cancelled');
  }

  pause(): void {
    this.#queue.pause();
  }

  resume(): void {
    this.#queue.resume();
  }

  /** 返事の中身が使えたかどうか。形式の壊れた返事が続く時も、連続失敗として扱う */
  report(usable: boolean): void {
    if (usable) {
      this.#failures = 0;
      return;
    }
    this.#badReplies += 1;
    this.#countFailure();
  }

  async recheck(): Promise<void> {
    if (!this.#client || this.#closed) return;
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    this.#leave(await this.#client.check());
  }

  close(): void {
    this.#closed = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#queue.clear('cancelled');
  }

  view(): Omit<LlmView, 'callsToday' | 'dailyLimit'> {
    const total = this.#seconds.reduce((sum, s) => sum + s, 0);
    return {
      state: this.#state,
      provider: this.#client?.provider ?? null,
      model: this.#client?.model ?? '',
      running: this.#queue.running,
      waiting: this.#queue.waiting,
      averageSeconds: this.#seconds.length ? total / this.#seconds.length : null,
      badReplies: this.#badReplies,
      reasoned: this.#reasoned,
    };
  }

  #onResult(result: TaskResult): void {
    if (result.ok) {
      this.#seconds = [...this.#seconds, result.reply.ms / 1000].slice(-TIMES_KEPT);
      this.#reasoned = result.reply.reasoned;
    } else if (result.reason === 'failed' && result.error instanceof NotReadyError) {
      this.#leave(result.error.readiness);
    } else if (result.reason === 'failed' || result.reason === 'timeout') {
      this.#countFailure();
    }
  }

  #countFailure(): void {
    this.#failures += 1;
    if (this.#failures >= FAILURES_TO_TRIP && this.#state === 'ready') this.#leave('tripped');
  }

  /** 状態を切り替える。ready 以外になったら待っている依頼を返し、しばらくして確かめ直す */
  #leave(state: LlmState): void {
    if (this.#closed) return;
    this.#state = state;
    if (state === 'ready') {
      this.#failures = 0;
      return;
    }
    this.#queue.clear('unavailable');
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.recheck(), this.#recheckMs);
  }
}
