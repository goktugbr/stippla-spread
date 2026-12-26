import { ago, lang, t, type Key } from './i18n';
import { h, icon, segment } from './ui';
import type { Icon } from './icons';
import { recents } from './files';
import { win } from './platform';
import { TEMPLATES, type Template } from './templates';
import logo from './logo.png';
export interface HomeApi { version: string; theme(): string; setTheme(t: 'system' | 'light' | 'dark'): void; newDoc(): void; template(id: Template): void; openAny(): void; openPath(p: string): void; settings(): void; about(): void }
export function windowButtons() {
  if (!win) return null; const b = (l: Key, d: string, on: () => void, c = '') => h('button', { className: 'wc ' + c, title: t(l), 'aria-label': t(l), onclick: on, innerHTML: `<svg viewBox="0 0 12 12"><path d="${d}"/></svg>` });
  return h('div', { className: 'wcs', 'data-tauri-drag-region': '' }, b('minimise', 'M1 6h10', () => void win!.minimize()), b('maximise', 'M1.500 1.500h9v9h-9z', () => void win!.toggleMaximize()), b('close', 'M1.500 1.500l9 9M10.500 1.500l-9 9', () => void win!.close(), 'x'));
}
let section: 'home' | 'recent' = 'home', query = '';
export function renderHome(host: HTMLElement, a: HomeApi) {
  const draw = () => renderHome(host, a);
  const nav = (i: Icon, l: Key, on: () => void, cur = false) => h('button', { className: 'nav', 'aria-current': cur ? 'page' : undefined, onclick: on }, icon(i), t(l));
  const card = (i: Icon, l: Key, on: () => void, size: string) => h('button', { className: 'card', onclick: on }, icon(i), h('span', {}, t(l), h('small', {}, size)));
  const files = h('div', { className: 'files' }), none = h('p', { className: 'none' }, t('noRecent'));
  const fill = () => {
    const l = recents.list().filter(r => r.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())); none.hidden = l.length > 0;
    files.replaceChildren(...l.map(r => h('div', { className: 'fwrap' },
      h('button', { className: 'file', title: `${r.path}\n${new Date(r.time).toLocaleString(lang === 'en' ? 'en-GB' : lang, { dateStyle: 'medium', timeStyle: 'short' })}`, onclick: () => a.openPath(r.path) }, h('span', { className: 'thumb' }, r.thumb ? h('img', { src: r.thumb, alt: '' }) : icon('sheet')), h('b', {}, r.name), h('small', {}, [ago(r.time), r.path.split(/[\\/]/).at(-2)].filter(Boolean).join(' · '))),
      h('div', { className: 'acts' + (r.pin ? ' on' : '') }, h('button', { className: r.pin ? 'on' : '', title: t(r.pin ? 'unpin' : 'pin'), 'aria-label': t(r.pin ? 'unpin' : 'pin'), onclick: () => { recents.pin(r.path); fill(); } }, icon('pin')), h('button', { title: t('removeList'), 'aria-label': t('removeList'), onclick: () => { recents.drop(r.path); fill(); } }, icon('close'))))));
  }; fill();
  const go = (s: typeof section) => () => { section = s; query = ''; draw(); };
  const theme = segment([['system', 'system', t('system')], ['light', 'light', t('light')], ['dark', 'dark', t('dark')]], a.theme() as 'system', v => a.setTheme(v), true);
  host.replaceChildren(h('div', { className: 'home' },
    h('nav', { className: 'rail', 'data-tauri-drag-region': '' }, h('div', { className: 'brand', 'data-tauri-drag-region': '' }, h('img', { src: logo, alt: '' }), 'Stippla Spread'), h('button', { className: 'primary', onclick: a.newDoc }, t('newDoc')), nav('home', 'home', go('home'), section === 'home'), nav('open', 'open', a.openAny), nav('recent', 'recent', go('recent'), section === 'recent'),
      h('div', { className: 'foot' }, theme, nav('settings', 'settings', a.settings), nav('about', 'about', a.about), h('div', { className: 'version' }, `${t('version')} ${a.version}`))),
    windowButtons(),
    h('main', { className: 'main' }, section === 'home' && [h('h1', {}, t('welcome')), h('p', { className: 'lead' }, t('lead')), h('h2', {}, t('quick')), h('div', { className: 'quick' }, ...TEMPLATES.map(k => card(k.icon, k.name, () => a.template(k.id), k.size)))],
      h('div', { className: 'bar' }, section === 'home' ? h('h2', {}, t('recent')) : h('h1', {}, t('recent')), h('input', { className: 'search', type: 'search', placeholder: t('searchRecent'), 'aria-label': t('searchRecent'), value: query, oninput: (e: Event) => { query = (e.target as HTMLInputElement).value; fill(); } })), files, none)));
}
