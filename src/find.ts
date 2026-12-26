// Komut arama: bütün menülerdeki komutlar tek kutudan bulunur.
import { closeMenu, h, pop, type Item } from './ui';
import { t } from './i18n';
import { match } from './match';
export interface Cmd extends Item { group: string }
export function commands(anchor: Element, list: Cmd[]) {
  let cur = 0, l: Cmd[] = []; const box = h('div', { className: 'cmds', role: 'listbox' }), run = (c: Cmd | undefined) => { if (!c || c.disabled) return; closeMenu(); c.on?.(); };
  const draw = () => { l = match(list, q.value); cur = 0; box.replaceChildren(...(l.length ? l.map((c, i) => h('button', { role: 'option', disabled: c.disabled, 'aria-selected': String(i === cur), onclick: () => run(c) }, h('span', {}, c.label), h('small', {}, c.group), c.kbd && h('kbd', {}, c.kbd))) : [h('p', { className: 'muted' }, t('noMatch'))])); };
  const go = (d: number) => { const b = [...box.querySelectorAll('button')]; if (!b.length) return; cur = (cur + d + b.length) % b.length; b.forEach((x, i) => x.setAttribute('aria-selected', String(i === cur))); b[cur].scrollIntoView({ block: 'nearest' }); };
  const q = h('input', { className: 'field', placeholder: t('findCmd'), 'aria-label': t('findCmd'), oninput: draw, onkeydown: (e: KeyboardEvent) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(e.key === 'ArrowDown' ? 1 : -1); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); run(l[cur]); } } });
  draw(); pop(anchor, h('div', { className: 'cmdp' }, q, box));
}
