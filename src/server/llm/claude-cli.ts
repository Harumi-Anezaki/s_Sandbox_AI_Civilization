import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { NotReadyError, type ChatReply, type ChatRequest, type Readiness } from './client.ts';

/**
 * Claude Code の CLI（`claude -p`）を、裏で1件ずつ起動して返事をもらう。ゲームのことは知らない。
 * 使うのは、この PC でログインしている Claude の利用枠。
 */

export interface ClaudeCliOptions {
  model: string;
  /** 空なら、よくある場所から探す */
  path: string;
  /** テストで、CLI の代わりに node のスクリプトを呼ぶための前置きの引数 */
  prefix?: string[];
}

const CHECK_TIMEOUT_MS = 15_000;
const MAX_REPLY_CHARS = 6000;
/** JSON の包みには、利用量などの情報も入るので、返事より大きめに取る */
const MAX_OUTPUT_CHARS = 200_000;
const EXE = process.platform === 'win32' ? 'claude.exe' : 'claude';

/** 指定がなければ、PATH、公式の入れ先、IDE の拡張機能の中の順に探す */
export function findClaudeCli(explicit: string, home = homedir(), path = process.env.PATH ?? ''): string | null {
  if (explicit) return existsSync(explicit) ? explicit : null;
  const dirs = [...path.split(delimiter).filter(Boolean), join(home, '.local', 'bin')];
  const found = dirs.map((dir) => join(dir, EXE)).find((file) => existsSync(file));
  if (found) return found;
  // 拡張機能の中の CLI は、更新のたびにフォルダ名が変わるので、版の新しい順に探す
  for (const ide of ['.vscode', '.antigravity-ide', '.cursor']) {
    const root = join(home, ide, 'extensions');
    if (!existsSync(root)) continue;
    const names = readdirSync(root)
      .filter((name) => name.startsWith('anthropic.claude-code-'))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    const bundled = names.map((name) => join(root, name, 'resources', 'native-binary', EXE)).find((file) => existsSync(file));
    if (bundled) return bundled;
  }
  return null;
}

interface CliReply {
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  usage?: { output_tokens?: number };
}

export class ClaudeCliClient {
  readonly provider = 'claude';
  readonly model: string;
  #path: string;
  #prefix: string[];

  constructor(options: ClaudeCliOptions) {
    this.model = options.model;
    this.#path = options.path;
    this.#prefix = options.prefix ?? [];
  }

  /** CLI があり、ログインしているか。ログイン情報の中身は、調べた後に残さない */
  async check(): Promise<Readiness> {
    try {
      const output = await this.#run(['auth', 'status'], '', AbortSignal.timeout(CHECK_TIMEOUT_MS));
      return (JSON.parse(output) as { loggedIn?: boolean }).loggedIn ? 'ready' : 'offline';
    } catch {
      return 'offline';
    }
  }

  async chat(request: ChatRequest, signal: AbortSignal): Promise<ChatReply> {
    signal.throwIfAborted();
    const startedAt = performance.now();
    const pick = (role: string) => request.messages.filter((m) => m.role === role).map((m) => m.content).join('\n\n');
    // ツール・MCP・CLAUDE.md・フックをすべて切る。村の文に何が書かれていても、PC を操作できないようにする
    const args = [
      '-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
      '--model', this.model, '--effort', 'low', '--output-format', 'json',
      '--system-prompt', pick('system'), '--json-schema', JSON.stringify(request.schema),
    ];
    const output = await this.#run(args, pick('user'), signal);
    const reply = JSON.parse(output) as CliReply;
    if (reply.is_error) throw new Error(`Claude CLI: ${String(reply.result ?? '不明なエラー').slice(0, 300)}`);
    const text = reply.structured_output === undefined ? (reply.result ?? '') : JSON.stringify(reply.structured_output);
    if (text.length > MAX_REPLY_CHARS) throw new Error('返事が長すぎるため打ち切りました');
    return { text, ms: performance.now() - startedAt, outputTokens: reply.usage?.output_tokens ?? null, reasoned: false };
  }

  /** 中止の合図が来たら、CLI のプロセスごと止める */
  #run(args: string[], input: string, signal: AbortSignal): Promise<string> {
    const command = findClaudeCli(this.#path);
    if (!command) return Promise.reject(new NotReadyError('offline'));
    return new Promise((done, fail) => {
      // このプロジェクトの中で起動すると、設定や文脈が混ざるので、一時フォルダで動かす
      const child = spawn(command, [...this.#prefix, ...args], { cwd: tmpdir(), signal, windowsHide: true });
      let output = '';
      child.stdout.setEncoding('utf8').on('data', (part: string) => {
        output += part;
        if (output.length > MAX_OUTPUT_CHARS) child.kill();
      });
      // 読まないと、出力が詰まって CLI が終わらないことがある
      child.stderr.resume();
      child.stdin.on('error', () => {});
      child.on('error', fail);
      child.on('close', (code) => {
        // 失敗でも JSON が出ていれば、その中の理由を使う
        if (code === 0 || output.trimStart().startsWith('{')) done(output);
        else fail(new Error(`Claude CLI が失敗しました（終了コード ${code}）`));
      });
      child.stdin.end(input);
    });
  }
}
