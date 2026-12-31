import { MAX_DAYS_LIMIT } from '../shared/balance.ts';
import { MAX_CONCURRENCY } from './llm/queue.ts';
import type { ClaudeCliOptions } from './llm/claude-cli.ts';
import type { ClientOptions } from './llm/client.ts';

/** 環境変数を読み、危ない値は範囲内に直す。 */

export interface Config {
  port: number;
  maxDays: number;
  /** 0 なら、画面を閉じても止めない */
  autoPauseSeconds: number;
  /** null なら LLM を使わない */
  llm: ClientOptions | ({ provider: 'claude' } & ClaudeCliOptions) | null;
  concurrency: number;
  dailyLimit: number;
}

const PROVIDERS = {
  lmstudio: { baseUrl: 'http://127.0.0.1:1234/v1', model: 'google/gemma-4-e4b' },
  ollama: { baseUrl: 'http://127.0.0.1:11434/v1', model: '' },
} as const;

export function readConfig(env: Record<string, string | undefined>): { config: Config; warnings: string[] } {
  const warnings: string[] = [];
  const read = (key: string) => env[key]?.trim() || undefined;

  const number = (key: string, fallback: number, min: number, max: number): number => {
    const raw = read(key);
    if (raw === undefined) return fallback;
    const value = Math.floor(Number(raw));
    if (!Number.isFinite(value)) {
      warnings.push(`${key}=${raw} は数字ではないので、${fallback} を使います`);
      return fallback;
    }
    const safe = Math.min(max, Math.max(min, value));
    if (safe !== value) warnings.push(`${key}=${raw} は範囲（${min}〜${max}）の外なので、${safe} を使います`);
    return safe;
  };

  return {
    config: {
      port: number('PORT', 8780, 1024, 65535),
      maxDays: number('MAX_DAYS', 10, 1, MAX_DAYS_LIMIT),
      autoPauseSeconds: number('AUTO_PAUSE_SECONDS', 60, 0, 3600),
      concurrency: number('LLM_CONCURRENCY', 1, 1, MAX_CONCURRENCY),
      dailyLimit: number('LLM_DAILY_LIMIT', 24, 0, 60),
      llm: readLlm(read, warnings),
    },
    warnings,
  };
}

function readLlm(read: (key: string) => string | undefined, warnings: string[]): Config['llm'] {
  const name = (read('LLM_PROVIDER') ?? 'lmstudio').toLowerCase();
  if (name === 'off') return null;
  if (name === 'claude') {
    // LM Studio 用のモデル名が残っていても動くように、CLI のモデルは別の変数にする
    return { provider: 'claude', model: read('LLM_CLAUDE_MODEL') ?? 'haiku', path: read('LLM_CLAUDE_PATH') ?? '' };
  }
  if (name !== 'lmstudio' && name !== 'ollama') {
    warnings.push(`LLM_PROVIDER=${name} は使えません（lmstudio / ollama / claude / off）。LLM なしで動かします`);
    return null;
  }
  const preset = PROVIDERS[name];
  const model = read('LLM_MODEL') ?? preset.model;
  if (!model) warnings.push('LLM_MODEL が空です。.env にモデル名を書いてください');
  return { provider: name, baseUrl: read('LLM_BASE_URL') ?? preset.baseUrl, model, apiKey: read('LLM_API_KEY') ?? '' };
}
