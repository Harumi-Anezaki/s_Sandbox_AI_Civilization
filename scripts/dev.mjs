// シミュレーションサーバーと、画面の開発サーバー（Vite）をまとめて起動する。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const commands = [
  ['--watch-path=src/server', '--watch-path=src/shared', '--disable-warning=ExperimentalWarning', 'src/server/main.ts'],
  ['node_modules/vite/bin/vite.js'],
];
const env = { ...process.env, PAGE_URL: 'http://127.0.0.1:5180' };
const children = commands.map((args) => spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' }));
const exits = children.map((child) => once(child, 'exit'));

let stopping = false;
function stop(code, graceMs) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  const timer = setTimeout(() => children.forEach((child) => child.kill()), graceMs);
  Promise.all(exits).then(() => clearTimeout(timer));
}
// 片方が終わったら、もう片方も止める
for (const child of children) child.on('exit', (code) => stop(code ?? 0, 0));
// Ctrl+C は子にも届く。サーバーが保存を終えるのを待ってから、残っている分だけ止める
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0, 3000));
