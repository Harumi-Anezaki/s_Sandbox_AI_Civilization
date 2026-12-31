import type { Frame, LlmView } from '../../shared/protocol.ts';
import { formatClock } from '../../shared/labels.ts';
import { byId, setAttribute, setHidden, setIcon, setText } from './dom.ts';
import { kanji, timeOfDay } from './words.ts';

/** 左上の日付と時刻、右上の LLM の様子、止まった時に真ん中へ出す案内。 */

const day = byId('day');
const time = byId('time');
const phase = byId('phase');
const limit = byId('limit');
const sun = byId('sun');
const pause = byId<HTMLButtonElement>('pause');
const pauseIcon = pause.querySelector('svg')!;
const llm = byId('llm');
const llmState = byId('llm-state');
const llmDetail = byId('llm-detail');
const notice = byId('notice');
const noticeTitle = byId('notice-title');
const noticeText = byId('notice-text');
const extend = byId<HTMLButtonElement>('extend');
const resume = byId<HTMLButtonElement>('continue');

export function renderStatus(frame: Frame, connected: boolean): void {
  renderClock(frame);
  const paused = frame.paused !== null;
  setIcon(pauseIcon, paused ? 'play' : 'pause');
  setAttribute(pause, 'aria-label', paused ? '再開' : '一時停止');
  setAttribute(pause, 'title', paused ? '再開する' : '一時停止（LLM への依頼も止まる）');
  pause.disabled = !connected || frame.paused === 'max_days';
  renderNotice(frame, connected);
  renderLlm(frame);
}

function renderClock(frame: Frame): void {
  const word = `${kanji(frame.day)}日目`;
  if (day.textContent !== word) {
    day.textContent = word;
    // 字数が増えたら文字を小さくして、時刻を押し出さないようにする
    day.style.setProperty('--letters', String(word.length));
  }
  setText(time, formatClock(frame.minute));
  setText(phase, timeOfDay(frame.minute));
  setText(limit, frame.day >= frame.maxDays ? '今夜、自動で止まる' : `${frame.maxDays}日目の夜に、自動で止まる`);
  // 6時から翌6時までを、左から右へ進む1本の帯にする
  sun.style.left = `${((((frame.minute - 360 + 1440) % 1440) / 1440) * 100).toFixed(1)}%`;
  sun.classList.toggle('moon', frame.phase === 'night');
}

function renderNotice(frame: Frame, connected: boolean): void {
  const canExtend = frame.maxDays < 100;
  const [title, text] = !connected
    ? ['接続が切れました', 'つなぎ直しています。続く時は、サーバーが起動しているか確かめてください']
    : frame.paused === 'max_days'
      ? [`${frame.maxDays}日目が終わりました`, canExtend ? '決めた日数まで進んだので、自動で止まりました' : 'これ以上は延ばせません。右上の「…」から、新しい世界を始められます']
      : frame.paused === 'user'
        ? ['一時停止中', 'LLM への依頼も止まっています']
        : ['', ''];
  setHidden(notice, title === '');
  setText(noticeTitle, title);
  setText(noticeText, text);
  setHidden(extend, !connected || frame.paused !== 'max_days' || !canExtend);
  setHidden(resume, !connected || frame.paused !== 'user');
}

function renderLlm(frame: Frame): void {
  const { lamp, state, detail } = describe(frame.llm, frame.paused !== null);
  if (llm.dataset.lamp !== lamp) llm.dataset.lamp = lamp;
  setText(llmState, state);
  setText(llmDetail, detail);
}

const OFFLINE_HINT = {
  lmstudio: 'npm run llm:start で起動できます',
  ollama: 'Ollama を起動してください',
  claude: 'Claude Code を入れて、claude auth login でログインしてください',
} as const;

function describe(view: LlmView, paused: boolean): { lamp: 'on' | 'busy' | 'off' | 'warn'; state: string; detail: string } {
  switch (view.state) {
    case 'ready': {
      const running = view.running[0];
      const counts = [
        `今日 ${view.callsToday}/${view.dailyLimit}回`,
        view.averageSeconds === null ? '' : `平均 ${view.averageSeconds.toFixed(1)}秒`,
        view.waiting ? `順番待ち ${view.waiting}件` : '',
        view.badReplies ? `使えなかった返事 ${view.badReplies}件` : '',
        view.reasoned ? '思考モードが入っていて遅い' : '',
      ];
      const detail = counts.filter(Boolean).join('・');
      if (paused) return { lamp: 'on', state: 'LLM 停止中', detail };
      if (running) return { lamp: 'busy', state: `${running.label}を考え中（${Math.floor(running.seconds)}秒）`, detail };
      return { lamp: 'on', state: 'LLM 待機中', detail };
    }
    case 'off':
      return { lamp: 'off', state: 'LLM なし', detail: 'ルールベースだけで動いています' };
    case 'checking':
      return { lamp: 'off', state: 'LLM を確認中', detail: '' };
    case 'not_loaded':
      return { lamp: 'warn', state: 'モデル未読み込み', detail: 'npm run llm:start で読み込めます。今はルールベースで進行' };
    case 'no_model':
      return { lamp: 'warn', state: 'モデルが見つかりません', detail: `.env の LLM_MODEL を確かめてください（${view.model || '空'}）` };
    case 'offline':
      return {
        lamp: 'warn',
        state: 'LLM 未接続',
        detail: `${OFFLINE_HINT[view.provider ?? 'lmstudio']}。今はルールベースで進行`,
      };
    case 'tripped':
      return { lamp: 'warn', state: 'LLM を一時的に停止', detail: '失敗が続いたため、30秒後に確かめ直します' };
  }
}
