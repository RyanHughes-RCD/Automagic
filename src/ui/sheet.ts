import { h } from './dom';

type Content = Node | string | null | false | undefined;
export interface SheetButton { text: string; onclick?: () => void; kind?: 'primary' | 'danger'; disabled?: boolean; stay?: boolean }

/** A panel over the bottom of the screen. Sheets stack, and tapping outside closes the top one. */
export function openSheet(title: Content, content: Content[], buttons: SheetButton[] = []): () => void {
  const close = () => shade.remove();
  const closeButton = h('button', { class: 'close', label: 'Close', onclick: close }, '✕');
  const panel = h('div', { class: 'sheet' }, h('header', null, h('h2', null, title), closeButton), h('div', { class: 'sheet-body' }, ...content),
    buttons.length > 0 && h('div', { class: 'row' }, ...buttons.map((b) => h('button', {
      class: b.kind ?? '', disabled: b.disabled, onclick: () => { if (!b.stay) close(); b.onclick?.(); },
    }, b.text))));
  panel.setAttribute('role', 'dialog');
  const shade = h('div', { class: 'shade' }, panel);
  shade.onclick = (event) => { if (event.target === shade) close(); };
  document.querySelector('#app')!.append(shade);
  closeButton.focus({ preventScroll: true });
  return close;
}
export const closeSheets = () => document.querySelectorAll('.shade').forEach((s) => s.remove());

/** Big losses need a second tap. */
export const confirm = (title: string, text: Content[], yes: string, onYes: () => void, kind: 'primary' | 'danger' = 'danger') =>
  openSheet(title, text, [{ text: 'Cancel' }, { text: yes, kind, onclick: onYes }]);
