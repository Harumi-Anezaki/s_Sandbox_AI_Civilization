import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Command } from '../shared/protocol.ts';
import { Api } from './api.ts';
import { readConfig } from './config.ts';
import { ClaudeCliClient } from './llm/claude-cli.ts';
import { LlmClient } from './llm/client.ts';
import { LlmService } from './llm/service.ts';
import { Session } from './session.ts';

/** 起動と終了。 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENV_FILE = join(ROOT, '.env');
const DATA_DIR = process.env.DATA_DIR?.trim() || join(ROOT, 'data');
const SAVE_PATH = join(DATA_DIR, 'world.db');

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const { config, warnings } = readConfig(process.env);
for (const warning of warnings) console.warn(`[設定] ${warning}`);
mkdirSync(DATA_DIR, { recursive: true });

const llm = new LlmService({
  client: !config.llm ? null : config.llm.provider === 'claude' ? new ClaudeCliClient(config.llm) : new LlmClient(config.llm),
  concurrency: config.concurrency,
});
llm.pause();

let absence: NodeJS.Timeout | null = null;
const api = new Api({
  webRoot: join(ROOT, 'dist'),
  hello: () => session.hello(),
  memories: (agentId) => session.memories(agentId),
  command: (command) => run(command),
  onViewers: (count) => {
    if (absence) clearTimeout(absence);
    absence = null;
    if (count > 0) {
      // 画面が開かれたら動き出す。ユーザーが自分で止めた時は、止めたままにする
      if (session.loop.paused === 'no_viewer') session.loop.resume();
    } else if (config.autoPauseSeconds > 0) {
      absence = setTimeout(() => session.loop.pause('no_viewer'), config.autoPauseSeconds * 1000);
    }
  },
});

/** ポートを確保してから開く。二重に起動した時、動いている方のセーブデータに触れないため */
let session: Session;

function openSession(): Session {
  const opened = new Session({
    path: SAVE_PATH,
    maxDays: config.maxDays,
    dailyLimit: config.dailyLimit,
    llm,
    emit: (event, data) => api.emit(event, data),
  });
  opened.loop.start();
  return opened;
}

function run(command: Command): string | null {
  if (command.type !== 'restart') return session.run(command);
  // 今の世界は消さずに、日時の付いた名前で残す
  session.close();
  const stamp = new Date().toLocaleString('sv-SE').replace(/[-:]/g, '').replace(' ', '-'); // 20260101-093000
  renameSync(SAVE_PATH, join(DATA_DIR, `world-${stamp}.db`));
  llm.pause();
  session = openSession();
  api.emit('hello', session.hello());
  session.loop.resume();
  return null;
}

let closing = false;
function shutdown(): void {
  if (closing) return;
  closing = true;
  session?.close();
  llm.close();
  api.close();
  console.log('保存して終了しました');
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, shutdown);

api.server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`ポート ${config.port} は、ほかのアプリが使っています。.env の PORT を変えてください`);
  process.exit(1);
});
api.server.listen(config.port, '127.0.0.1', () => {
  try {
    session = openSession();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const hint = reason.includes('locked') ? '同じセーブデータを、別のウィンドウで開いていませんか？' : `セーブデータ（${SAVE_PATH}）を別の場所へ移すと、新しい世界で始められます`;
    console.error(`セーブデータを開けません: ${reason}\n${hint}`);
    process.exit(1);
  }
  // 開発時の画面は Vite が配信するので、dev.mjs がその URL を渡してくる
  console.log(`起動しました。ブラウザで開いてください: ${process.env.PAGE_URL ?? `http://127.0.0.1:${config.port}`}`);
  const target = config.llm ? `${config.llm.provider}（${config.llm.model || 'モデル未設定'}）` : 'なし（ルールベースだけ）';
  console.log(`LLM: ${target}  同時実行数: ${config.concurrency}  最大日数: ${config.maxDays}`);
  void llm.recheck();
});
