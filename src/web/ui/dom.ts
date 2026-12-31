/** 画面の部品を作る道具。文は必ず textContent で入れる（噂や LLM の文を HTML として解釈させない）。 */

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`画面に #${id} がありません`);
  return node as T;
}

type Child = Node | string | null;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: { class?: string; [attribute: string]: string | undefined } = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) if (value !== undefined) node.setAttribute(name, value);
  node.append(...children.filter((c): c is Node | string => c !== null));
  return node;
}

/** 変わった時だけ書き換える。毎秒10回呼んでも、選択中の文字が外れない */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function setHidden(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}

/** LLM が決めたのか、ルールベースの代役が決めたのかを示す印 */
export function mark(by: 'llm' | 'rule'): HTMLElement {
  return by === 'llm'
    ? el('span', { class: 'mark llm-mark', title: 'LLM が作った文' }, 'LLM')
    : el('span', { class: 'mark', title: 'ルールベースの代役が作った文' }, 'ルール');
}
