// LM Studio の API サーバーとモデルを、PC に無理のない設定で起動・停止する。
//   npm run llm:start             空きメモリを確かめてから、モデルを読み込む
//   npm run llm:start -- --force  空きメモリが足りなくても読み込む（PC が重くなることがある）
//   npm run llm:stop              モデルをメモリから降ろし、サーバーを止める
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const GIB = 2 ** 30;
/** 読み込んだ後も、ほかのアプリのために残しておく空き */
const SPARE_GIB = 2;
/** 空きがこれより少なければ、調べるまでもなく足りない。LM Studio 本体（約0.7GB）も起動せずに断る */
const HOPELESS_GIB = 4;
/** 1件の依頼は、入力と出力を合わせてこの長さに収まるように作ってある */
const CONTEXT_PER_REQUEST = 4096;
/** これだけ使われなければ、モデルは自動でメモリから降りる */
const IDLE_SECONDS = 30 * 60;

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const setting = (key, fallback) => process.env[key]?.trim() || fallback;
const model = setting('LLM_MODEL', 'google/gemma-4-e4b');
const api = new URL(setting('LLM_BASE_URL', 'http://127.0.0.1:1234/v1'));
const parallel = Number(setting('LLM_CONCURRENCY', '1')) >= 2 ? 2 : 1;

const bundled = join(homedir(), '.lmstudio', 'bin', process.platform === 'win32' ? 'lms.exe' : 'lms');
const cli = existsSync(bundled) ? bundled : 'lms';

function lms(args, show = false) {
  const done = spawnSync(cli, args, { encoding: 'utf8', stdio: show ? 'inherit' : 'pipe', timeout: 10 * 60_000 });
  if (done.error?.code === 'ENOENT') fail('LM Studio のコマンド（lms）が見つかりません。LM Studio を入れて、一度起動してください');
  return { ok: done.status === 0, text: `${done.stdout ?? ''}${done.stderr ?? ''}`.trim() };
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** 読み込み済みのモデル。サーバーが動いていなければ null */
async function loadedModels() {
  try {
    const response = await fetch(new URL('/api/v0/models', api), { signal: AbortSignal.timeout(4000) });
    return (await response.json()).data.filter((m) => m.state === 'loaded').map((m) => m.id);
  } catch {
    return null;
  }
}

/** 空きメモリは、ほかのアプリの動きで揺れる。数秒見て、いちばん少ない時の値を使う */
async function lowestFreeGib() {
  let lowest = Infinity;
  for (let i = 0; i < 8; i += 1) {
    lowest = Math.min(lowest, freemem() / GIB);
    await sleep(500);
  }
  return lowest;
}

async function start(force) {
  const before = await loadedModels();
  if (before?.includes(model)) return console.log(`${model} は、もう使えます`);

  const current = freemem() / GIB;
  if (current < HOPELESS_GIB && !force) fail(`メモリの空きが ${current.toFixed(1)}GB しかないので、読み込みませんでした。ほかのアプリを閉じてから、もう一度試してください`);

  const options = ['--context-length', String(CONTEXT_PER_REQUEST * parallel), '--parallel', String(parallel), '-y'];
  console.log('必要なメモリを調べています…');
  const estimate = lms(['load', model, ...options, '--estimate-only']);
  const [, amount, unit] = estimate.text.match(/Total Memory:\s*([\d.,]+)\s*([MG])iB/i) ?? [];
  const size = Number(amount?.replaceAll(',', '')) / (unit === 'M' ? 1024 : 1);
  if (!estimate.ok || !size) fail(`${model} の大きさを調べられません。モデル名が合っているか、lms ls で確かめてください\n${estimate.text}`);

  const free = await lowestFreeGib();
  const needed = size + SPARE_GIB;
  console.log(`モデル ${size.toFixed(1)}GB ＋ 余裕 ${SPARE_GIB}GB ＝ ${needed.toFixed(1)}GB が必要。今の空きは ${free.toFixed(1)}GB`);
  if (free < needed && !force) {
    fail(`空きが ${(needed - free).toFixed(1)}GB 足りないので、読み込みませんでした。ほかのアプリを閉じてから、もう一度試してください`);
  }

  if (!before && !lms(['server', 'start', '--port', api.port || '80', '--bind', '127.0.0.1'], true).ok) fail('サーバーを起動できませんでした');
  const loaded = lms(['load', model, ...options, '--ttl', String(IDLE_SECONDS)], true).ok;
  if (!loaded || !(await loadedModels())?.includes(model)) {
    if (!before) lms(['server', 'stop']);
    fail('モデルを読み込めませんでした');
  }
  console.log(`準備ができました。${IDLE_SECONDS / 60}分使わなければ、モデルは自動でメモリから降ります。すぐに降ろす時は npm run llm:stop`);
}

async function stop() {
  const loaded = await loadedModels();
  if (!loaded) return console.log('サーバーは動いていません');
  if (loaded.includes(model)) lms(['unload', model], true);
  const others = loaded.filter((id) => id !== model);
  if (others.length > 0) return console.log(`ほかのモデル（${others.join('、')}）が使われているので、サーバーは止めませんでした`);
  lms(['server', 'stop'], true);
}

if (setting('LLM_PROVIDER', 'lmstudio').toLowerCase() !== 'lmstudio') fail('.env の LLM_PROVIDER が lmstudio ではありません');
if (!['127.0.0.1', 'localhost'].includes(api.hostname)) fail('LLM_BASE_URL がこの PC を指していません。LM Studio は、その PC で起動してください');
const [action, flag] = process.argv.slice(2);
if (action === 'start') await start(flag === '--force');
else if (action === 'stop') await stop();
else fail('使い方：npm run llm:start / npm run llm:stop');
