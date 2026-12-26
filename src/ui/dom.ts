import type { Art } from '../render/manifest';

type Child = Node | string | null | false | undefined;
type Props = { class?: string; onclick?: () => void; pressed?: boolean; disabled?: boolean; label?: string };

/** Builds an element: h('button', { class: 'x', onclick }, 'text', child). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props?.class) node.className = props.class;
  if (props?.onclick) node.onclick = props.onclick;
  if (props?.pressed !== undefined) node.setAttribute('aria-pressed', String(props.pressed));
  if (props?.label) node.setAttribute('aria-label', props.label);
  if (props?.disabled) node.setAttribute('disabled', '');
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}

export function icon(art: Art, id: string, className = ''): HTMLImageElement {
  const sprite = art.get(id);
  const img = document.createElement('img');
  img.src = sprite.url;
  img.alt = '';
  img.className = className;
  img.style.width = `${sprite.entry.frameWidth}px`;
  img.style.height = `${sprite.entry.frameHeight}px`;
  return img;
}
