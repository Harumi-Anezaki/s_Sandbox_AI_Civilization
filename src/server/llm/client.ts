/** OpenAI 互換 API（LM Studio / Ollama）の呼び出し。ゲームのことは知らない。 */

export type Provider = 'lmstudio' | 'ollama';

/** 接続先ごとの違いを隠す、呼び出し側から見た形 */
export interface ChatClient {
  readonly provider: Provider | 'claude';
  readonly model: string;
  check(): Promise<Readiness>;
  chat(request: ChatRequest, signal: AbortSignal): Promise<ChatReply>;
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  temperature: number;
}

export interface ChatReply {
  text: string;
  /** 送ってから終わるまで（ミリ秒） */
  ms: number;
  outputTokens: number | null;
  /** 思考モードの出力が混ざっていたか */
  reasoned: boolean;
}

export type Readiness = 'ready' | 'not_loaded' | 'no_model' | 'offline';

/** つながらない、モデルがない、など。待っても直らないので、すぐ代役に切り替える */
export class NotReadyError extends Error {
  readonly readiness: Exclude<Readiness, 'ready'>;

  constructor(readiness: Exclude<Readiness, 'ready'>) {
    super(`LLM を使えません: ${readiness}`);
    this.readiness = readiness;
  }
}

export interface ClientOptions {
  provider: Provider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

const CHECK_TIMEOUT_MS = 4000;
/** 異常に長い返事が来た時は、ここで打ち切る */
const MAX_REPLY_CHARS = 6000;

interface StreamChunk {
  choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null } }[];
  usage?: { completion_tokens?: number } | null;
  error?: { message?: string } | string;
}

export class LlmClient implements ChatClient {
  readonly provider: Provider;
  readonly model: string;
  #baseUrl: string;
  #apiKey: string;
  /** 思考モードを切る指定。受け付けない接続先とわかったら、次から送らない */
  #sendEffort = true;

  constructor(options: ClientOptions) {
    this.provider = options.provider;
    this.model = options.model;
    this.#baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.#apiKey = options.apiKey;
  }

  /**
   * 今すぐ頼める状態か。
   * LM Studio は、読み込んでいないモデルに依頼すると、その場で読み込みを始める。
   * 大きなモデルで PC が固まるのを防ぐため、読み込み済みの時だけ ready にする。
   */
  async check(): Promise<Readiness> {
    if (!this.model) return 'no_model';
    try {
      if (this.provider === 'lmstudio') {
        const root = this.#baseUrl.replace(/\/v1$/, '');
        const list = (await this.#getJson(`${root}/api/v0/models`)) as { data?: { id: string; state?: string }[] };
        const found = list.data?.find((m) => m.id === this.model);
        if (!found) return 'no_model';
        return found.state === 'loaded' ? 'ready' : 'not_loaded';
      }
      const list = (await this.#getJson(`${this.#baseUrl}/models`)) as { data?: { id: string }[] };
      return list.data?.some((m) => m.id === this.model || m.id === `${this.model}:latest`) ? 'ready' : 'no_model';
    } catch {
      return 'offline';
    }
  }

  async chat(request: ChatRequest, signal: AbortSignal): Promise<ChatReply> {
    const readiness = await this.check();
    if (readiness !== 'ready') throw new NotReadyError(readiness);
    signal.throwIfAborted();

    const startedAt = performance.now();
    const response = await this.#post(request, signal);
    if (!response.body) throw new Error('返事の本文がありません');
    return { ...(await readStream(response.body)), ms: performance.now() - startedAt };
  }

  async #post(request: ChatRequest, signal: AbortSignal): Promise<Response> {
    const withEffort = this.#sendEffort;
    const response = await fetch(`${this.#baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.#headers(),
      signal,
      body: JSON.stringify({
        model: this.model,
        messages: request.messages,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        // 途中で通信を切れば、サーバー側の計算も止められるように、少しずつ受け取る
        stream: true,
        stream_options: { include_usage: true },
        response_format: {
          type: 'json_schema',
          json_schema: { name: request.schemaName, strict: true, schema: request.schema },
        },
        ...(withEffort ? { reasoning_effort: 'none' } : {}),
      }),
    });
    if (response.ok) return response;
    const detail = (await response.text()).slice(0, 300);
    if (withEffort && response.status === 400 && /reasoning/i.test(detail)) {
      this.#sendEffort = false;
      return this.#post(request, signal);
    }
    throw new Error(`HTTP ${response.status}: ${detail}`);
  }

  async #getJson(url: string): Promise<unknown> {
    const response = await fetch(url, { headers: this.#headers(), signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  #headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.#apiKey ? { Authorization: `Bearer ${this.#apiKey}` } : {}),
    };
  }
}

async function readStream(body: ReadableStream<Uint8Array>): Promise<Omit<ChatReply, 'ms'>> {
  const decoder = new TextDecoder();
  let rest = '';
  let content = '';
  let reasoning = '';
  let outputTokens: number | null = null;

  const readLine = (line: string): void => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    const chunk = JSON.parse(data) as StreamChunk;
    if (chunk.error) throw new Error(typeof chunk.error === 'string' ? chunk.error : (chunk.error.message ?? '不明なエラー'));
    const delta = chunk.choices?.[0]?.delta;
    content += delta?.content ?? '';
    reasoning += delta?.reasoning_content ?? delta?.reasoning ?? '';
    if (chunk.usage?.completion_tokens !== undefined) outputTokens = chunk.usage.completion_tokens;
    if (content.length + reasoning.length > MAX_REPLY_CHARS) throw new Error('返事が長すぎるため打ち切りました');
  };

  // for await を例外で抜けると body が閉じられ、サーバー側の生成も止まる
  for await (const chunk of body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop() ?? '';
    lines.forEach(readLine);
  }
  readLine(rest);

  // 思考モードのまま形式を固定すると、JSON が思考の欄に入ることがある
  const text = content.trim() || reasoning.trim();
  return { text, outputTokens, reasoned: reasoning.trim().length > 0 };
}
