import type { Command, ServerEvents } from '../shared/protocol.ts';
import type { AgentId, Memory } from '../shared/types.ts';

/** サーバーとの通信。 */

const RETRY_MS = 2000;

export type Handlers = { [K in keyof ServerEvents]: (data: ServerEvents[K]) => void };

export function connect(handlers: Handlers, onLink: (connected: boolean) => void): void {
  const source = new EventSource('/api/stream');
  for (const name of Object.keys(handlers) as (keyof ServerEvents)[]) {
    source.addEventListener(name, (event) => {
      (handlers[name] as (data: unknown) => void)(JSON.parse((event as MessageEvent<string>).data));
    });
  }
  source.addEventListener('open', () => onLink(true));
  source.addEventListener('error', () => {
    onLink(false);
    // 途切れただけなら EventSource が自動でつなぎ直す。エラーの返事を受け取った時（開発時の中継など）は、やめてしまうので、こちらで続ける
    if (source.readyState === EventSource.CLOSED) setTimeout(() => connect(handlers, onLink), RETRY_MS);
  });
}

/** 操作を送る。うまくいかなければ、画面に出せる文で理由を返す */
export async function send(command: Command): Promise<string | null> {
  try {
    const response = await fetch('/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    if (response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    return body.error ?? `操作に失敗しました（${response.status}）`;
  } catch {
    return 'サーバーに届きませんでした。起動しているか確かめてください';
  }
}

export async function fetchMemories(agentId: AgentId): Promise<Memory[] | null> {
  try {
    const response = await fetch(`/api/memories/${encodeURIComponent(agentId)}`);
    return response.ok ? ((await response.json()) as Memory[]) : null;
  } catch {
    return null;
  }
}
