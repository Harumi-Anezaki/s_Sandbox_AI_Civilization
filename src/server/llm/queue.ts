import type { ChatReply, ChatRequest } from './client.ts';

/**
 * LLM へのリクエストキュー。
 * 同時実行数を守ること、待たせすぎないこと、止めたらすぐ止まることに責任を持つ。
 */

export const MAX_CONCURRENCY = 2;

export type TaskFailure = 'expired' | 'dropped' | 'timeout' | 'failed' | 'cancelled' | 'unavailable';
export type TaskResult = { ok: true; reply: ChatReply } | { ok: false; reason: TaskFailure; error?: unknown };

export interface LlmTask {
  /** 同じ key の依頼は1件だけ。新しい依頼が来たら、古い方を取り消す */
  key: string;
  /** 小さいほど先 */
  priority: number;
  /** 画面に出す短い説明 */
  label: string;
  request: ChatRequest;
  /** 順番を待てる時間（ミリ秒）。一時停止中は数えない */
  maxWaitMs: number;
  /** 必ず1回だけ呼ばれる */
  settle(result: TaskResult): void;
}

export interface QueueOptions {
  concurrency: number;
  /** 1件終わってから、次を始めるまでの間（ミリ秒） */
  gapMs: number;
  maxWaiting: number;
  timeoutMs: number;
  /** モデルの準備に時間がかかる最初の1件だけの制限時間 */
  firstTimeoutMs: number;
  run(request: ChatRequest, signal: AbortSignal): Promise<ChatReply>;
  onResult?(result: TaskResult): void;
}

interface Waiting {
  task: LlmTask;
  order: number;
  expiresAt: number;
}

interface Running extends Waiting {
  controller: AbortController;
  startedAt: number;
  stop: 'timeout' | 'cancelled' | 'unavailable' | 'paused' | null;
}

export class LlmQueue {
  readonly concurrency: number;
  #options: QueueOptions;
  #waiting: Waiting[] = [];
  #running = new Set<Running>();
  #pausedAt: number | null = null;
  #nextStartAt = 0;
  #order = 0;
  #warm = false;
  #timer: NodeJS.Timeout | null = null;

  constructor(options: QueueOptions) {
    this.#options = options;
    this.concurrency = Math.min(MAX_CONCURRENCY, Math.max(1, Math.floor(options.concurrency) || 1));
  }

  get waiting(): number {
    return this.#waiting.length;
  }

  get running(): { label: string; seconds: number }[] {
    const now = performance.now();
    return [...this.#running].map((r) => ({ label: r.task.label, seconds: (now - r.startedAt) / 1000 }));
  }

  submit(task: LlmTask): void {
    this.cancel(task.key);
    this.#order += 1;
    this.#waiting.push({ task, order: this.#order, expiresAt: this.#now() + task.maxWaitMs });
    if (this.#waiting.length > this.#options.maxWaiting) {
      const last = this.#sorted().at(-1)!;
      this.#drop(last, 'dropped');
    }
    this.#pump();
  }

  cancel(key: string): void {
    for (const w of this.#waiting.filter((x) => x.task.key === key)) this.#drop(w, 'cancelled');
    for (const r of this.#running) if (r.task.key === key) this.#stop(r, 'cancelled');
  }

  /** 待っている依頼も、実行中の依頼も、すべてやめる */
  clear(reason: 'cancelled' | 'unavailable'): void {
    for (const w of [...this.#waiting]) this.#drop(w, reason);
    for (const r of this.#running) this.#stop(r, reason);
  }

  /** 実行中の依頼も通信を切って止める。再開した時に、最初からやり直す */
  pause(): void {
    if (this.#pausedAt !== null) return;
    this.#pausedAt = performance.now();
    if (this.#timer) clearTimeout(this.#timer);
    for (const r of this.#running) this.#stop(r, 'paused');
  }

  resume(): void {
    if (this.#pausedAt === null) return;
    const stopped = performance.now() - this.#pausedAt;
    this.#pausedAt = null;
    for (const w of this.#waiting) w.expiresAt += stopped;
    this.#pump();
  }

  /** 一時停止中は進まない時計 */
  #now(): number {
    return this.#pausedAt ?? performance.now();
  }

  #sorted(): Waiting[] {
    return [...this.#waiting].sort((a, b) => a.task.priority - b.task.priority || a.order - b.order);
  }

  #drop(entry: Waiting, reason: TaskFailure): void {
    this.#waiting = this.#waiting.filter((w) => w !== entry);
    entry.task.settle({ ok: false, reason });
  }

  #stop(entry: Running, reason: NonNullable<Running['stop']>): void {
    // 一時停止で止めた依頼を、その後で取り消すことはできる。逆はしない
    if (entry.stop === null || entry.stop === 'paused') entry.stop = reason;
    entry.controller.abort();
  }

  #pump(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#pausedAt !== null) return;

    const now = performance.now();
    for (const w of this.#waiting.filter((x) => x.expiresAt <= now)) this.#drop(w, 'expired');
    while (this.#waiting.length > 0 && this.#running.size < this.concurrency && now >= this.#nextStartAt) {
      const next = this.#sorted()[0]!;
      this.#waiting = this.#waiting.filter((w) => w !== next);
      void this.#start(next);
    }
    if (this.#waiting.length === 0) return;
    // 次に何かが起きる時刻（間隔が明ける、または期限が切れる）に、もう一度見直す
    const times = this.#waiting.map((w) => w.expiresAt);
    if (this.#running.size < this.concurrency) times.push(this.#nextStartAt);
    this.#timer = setTimeout(() => this.#pump(), Math.max(5, Math.min(...times) - now));
  }

  async #start(waiting: Waiting): Promise<void> {
    const entry: Running = { ...waiting, controller: new AbortController(), startedAt: performance.now(), stop: null };
    this.#running.add(entry);
    const limit = this.#warm ? this.#options.timeoutMs : this.#options.firstTimeoutMs;
    const timer = setTimeout(() => this.#stop(entry, 'timeout'), limit);

    let result: TaskResult;
    try {
      const reply = await this.#options.run(entry.task.request, entry.controller.signal);
      this.#warm = true;
      result = entry.stop && entry.stop !== 'paused' ? { ok: false, reason: entry.stop } : { ok: true, reply };
    } catch (error) {
      result = entry.stop === 'paused' ? { ok: false, reason: 'cancelled' } : { ok: false, reason: entry.stop ?? 'failed', error };
    }
    clearTimeout(timer);

    // 通信が本当に終わるまで running に残す。止めてすぐ再開しても、同時実行数を超えないようにするため
    this.#running.delete(entry);
    this.#nextStartAt = performance.now() + this.#options.gapMs;
    if (!result.ok && entry.stop === 'paused') {
      // 通信が切れるまでの間に再開していても、待てる時間が縮まないようにする
      this.#waiting.push({ task: entry.task, order: entry.order, expiresAt: this.#now() + entry.task.maxWaitMs });
    } else {
      entry.task.settle(result);
      this.#options.onResult?.(result);
    }
    this.#pump();
  }
}
