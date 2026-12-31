import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import type { Command, Hello, ServerEvents } from '../shared/protocol.ts';
import type { Memory } from '../shared/types.ts';

/** 画面との通信。状態の配信（SSE）、操作の受付（POST）、ビルド済みの画面の配信。 */

export interface ApiOptions {
  /** ビルド済みの画面があるフォルダ */
  webRoot: string;
  hello(): Hello;
  memories(agentId: string): Memory[] | null;
  /** できなければ理由を返す */
  command(command: Command): string | null;
  /** 開いている画面の数が変わった */
  onViewers(count: number): void;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_BODY_BYTES = 4096;
/** 受け取りが遅い画面には、この量がたまったら frame を送らない */
const MAX_BUFFERED_BYTES = 512 * 1024;
const SIMPLE_COMMANDS = ['pause', 'resume', 'extend', 'crisis', 'stardust', 'restart'] as const;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

export class Api {
  readonly server: Server;
  #options: ApiOptions;
  #viewers = new Set<ServerResponse>();

  constructor(options: ApiOptions) {
    this.#options = options;
    this.server = createServer((request, response) => {
      this.#handle(request, response).catch((error: unknown) => {
        console.error('[api]', error);
        if (!response.headersSent) sendJson(response, 500, { error: 'サーバーでエラーが起きました' });
        else response.end();
      });
    });
  }

  get viewers(): number {
    return this.#viewers.size;
  }

  emit<K extends keyof ServerEvents>(event: K, data: ServerEvents[K]): void {
    if (this.#viewers.size === 0) return;
    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const viewer of this.#viewers) {
      if (event === 'frame' && viewer.writableLength > MAX_BUFFERED_BYTES) continue;
      viewer.write(message);
    }
  }

  close(): void {
    for (const viewer of this.#viewers) viewer.end();
    this.server.close();
    this.server.closeAllConnections();
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // ほかのサイトを開いているブラウザから、勝手に操作されないようにする
    if (!isLocal(request.headers.host, 'http://') || !isLocal(request.headers.origin, '')) {
      return sendJson(response, 403, { error: 'このPCから開いてください' });
    }
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (request.method === 'GET' && pathname === '/api/stream') return this.#stream(request, response);
    if (request.method === 'GET' && pathname.startsWith('/api/memories/')) {
      const memories = this.#options.memories(decodeURIComponent(pathname.slice('/api/memories/'.length)));
      return memories ? sendJson(response, 200, memories) : sendJson(response, 404, { error: 'そのキャラはいません' });
    }
    if (request.method === 'POST' && pathname === '/api/command') return this.#command(request, response);
    if (request.method === 'GET' && !pathname.startsWith('/api/')) return this.#file(pathname, response);
    return sendJson(response, 404, { error: '見つかりません' });
  }

  #stream(request: IncomingMessage, response: ServerResponse): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    response.write(`event: hello\ndata: ${JSON.stringify(this.#options.hello())}\n\n`);
    this.#viewers.add(response);
    this.#options.onViewers(this.#viewers.size);
    request.on('close', () => {
      this.#viewers.delete(response);
      this.#options.onViewers(this.#viewers.size);
    });
  }

  async #command(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!request.headers['content-type']?.startsWith('application/json')) {
      return sendJson(response, 415, { error: 'JSON で送ってください' });
    }
    const command = parseCommand(await readBody(request));
    if (!command) return sendJson(response, 400, { error: '操作の形式が正しくありません' });
    const problem = this.#options.command(command);
    return problem ? sendJson(response, 409, { error: problem }) : sendJson(response, 200, { ok: true });
  }

  #file(pathname: string, response: ServerResponse): void {
    const root = resolve(this.#options.webRoot);
    const path = resolve(join(root, decodeURIComponent(pathname === '/' ? '/index.html' : pathname)));
    const inside = path.startsWith(root + sep);
    if (!inside || !existsSync(path) || !statSync(path).isFile()) {
      const hint = pathname === '/' ? '画面がまだビルドされていません。npm start で起動してください' : '見つかりません';
      return sendJson(response, 404, { error: hint });
    }
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[extname(path)] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    createReadStream(path).pipe(response);
  }
}

function isLocal(value: string | undefined, prefix: string): boolean {
  if (value === undefined) return prefix === '';
  try {
    return LOCAL_HOSTS.has(new URL(prefix + value).hostname);
  } catch {
    return false;
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return '';
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function parseCommand(body: string): Command | null {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { type, text } = data as Record<string, unknown>;
  if (type === 'notice') return typeof text === 'string' ? { type, text } : null;
  const simple = SIMPLE_COMMANDS.find((c) => c === type);
  return simple ? { type: simple } : null;
}

function sendJson(response: ServerResponse, status: number, data: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}
