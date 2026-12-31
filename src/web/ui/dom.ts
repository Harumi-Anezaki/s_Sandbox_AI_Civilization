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

const SVG = 'http://www.w3.org/2000/svg';

/** index.html に置いた絵記号（<symbol>）を使う */
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(document.createElementNS(SVG, 'use'));
  setIcon(svg, name);
  return svg;
}

export function setIcon(svg: SVGSVGElement, name: string): void {
  const use = svg.querySelector('use')!;
  if (use.getAttribute('href') !== `#i-${name}`) use.setAttribute('href', `#i-${name}`);
}

/** 変わった時だけ書き換える。毎秒10回呼んでも、選択中の文字が外れない */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function setHidden(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}

export function setAttribute(node: HTMLElement, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

/** LLM が決めたのか、ルールベースの代役が決めたのかを示す印 */
export function mark(by: 'llm' | 'rule'): HTMLElement {
  return by === 'llm'
    ? el('span', { class: 'mark llm-mark', title: 'LLM が作った文' }, 'LLM')
    : el('span', { class: 'mark', title: 'ルールベースの代役が作った文' }, 'ルール');
}
