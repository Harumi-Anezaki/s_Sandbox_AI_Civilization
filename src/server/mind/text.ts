/** 文の長さをそろえる道具。文の途中で切れた記憶やせりふを作らないようにする。 */

/** 改行と、全体を囲むかぎかっこを取り、max 文字に収める。切る時は、句読点の所で切る */
export function tidy(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\s+/g, ' ').trim();
  const quoted = text.match(/^「([^「」]*)」$/);
  if (quoted) text = quoted[1]!.trim();
  const chars = [...text];
  if (chars.length <= max) return text;
  const head = chars.slice(0, max).join('');
  const cut = Math.max(...['。', '！', '？', '、'].map((mark) => head.lastIndexOf(mark)));
  if (cut >= max * 0.4) return head.slice(0, cut + 1).replace(/、$/, '…');
  return `${chars.slice(0, max - 1).join('')}…`;
}

/** 文を「。」でつなぐ。max 文字を超える分は、文ごと入れない */
export function joinSentences(sentences: string[], max: number): string {
  let joined = '';
  for (const sentence of sentences) {
    const next = `${joined}${sentence.replace(/。+$/, '')}。`;
    if ([...next].length > max) continue;
    joined = next;
  }
  return joined;
}

/** ひらがなかカタカナを含むか。中国語や英語で返ってきた文を見分けるために使う */
export function hasKana(text: string): boolean {
  return /[ぁ-んァ-ヶ]/.test(text);
}
