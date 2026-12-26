// Yerleştirme pencereleri: görseller listesi, ızgara ve alt yazı.
import type { Editor } from './editor';
import { t, type Key } from './i18n';
import { btn, dialog, h, icon, row, segment, toast, toggle } from './ui';
import { num, parse, PER } from './units';
import { effective } from './check';
import { isImg } from './doc';
import { columnsFor, type Fit } from './arrange';
import type { CapOpts } from './captions';
import type { LinkState } from './links';
import { desktop, disk } from './platform';
import { busy } from './dialogs';
import { MM, pageLabel } from './doc';

const field = (l: string, v: string, on: (s: string) => void) => h('input', { className: 'field', value: v, 'aria-label': l, onchange: (e: Event) => on((e.target as HTMLInputElement).value) });
let cap: CapOpts | null = null; const capNow = (): CapOpts => cap ??= { label: t('figWord'), number: true, name: false, above: false, gap: 2 * MM };
const capForm = (E: Editor, c: CapOpts) => [row(t('capLabel'), field(t('capLabel'), c.label, s => { c.label = s; })), toggle(t('capNumber'), c.number, v => { c.number = v; }), toggle(t('capName'), c.name, v => { c.name = v; }), row(t('capPlace'), segment([['b', t('below')], ['a', t('above')]], c.above ? 'a' : 'b', v => { c.above = v === 'a'; })), row(t('distance'), field(t('distance'), `${num(c.gap / PER[E.d.unit])} ${E.d.unit}`, s => { c.gap = Math.max(0, parse(s, E.d.unit) ?? c.gap); }))];
export async function captionDialog(E: Editor) {
  const c = { ...capNow() }; if (await dialog(t('addCap').replace('…', ''), [h('div', { className: 'form' }, ...capForm(E, c))], [{ label: t('cancel'), value: '' }, { label: t('insert'), value: 'ok' }]) !== 'ok') return;
  cap = c; if (!E.caption(c)) toast(t('capNone'));
}
/** add boşsa seçili görseller dizilir. */
export async function gridDialog(E: Editor, add: { asset: string; pg: number }[] | null): Promise<boolean> {
  const list = add ?? E.items.filter(isImg).map(i => i.c); if (!list.length) return false; const A = E.marginOf(E.s.page), R = list.map(x => { const a = E.d.assets[x.asset]; return a.w / a.h; }), n = list.length, auto = columnsFor(R, A);
  let fit: Fit = 'fill', cols = auto, rows = Math.ceil(n / auto), gap = E.d.gut, on = false; const c = { ...capNow() }, body = h('div', { className: 'form' }), int = (l: string, v: number, set: (n: number) => void) => row(l, field(l, String(v), s => { set(Math.max(1, Math.min(50, Math.round(+s) || v))); draw(); }));
  const draw = () => { const over = Math.ceil(n / (cols * rows)) - 1; body.replaceChildren(segment<Fit>([['fill', t('gFill')], ['fit', t('gFit')], ['rows', t('gRows')]], fit, v => { fit = v; draw(); }), h('p', { className: 'muted' }, t(fit === 'fill' ? 'gFill2' : fit === 'fit' ? 'gFit2' : 'gRows2')), int(t('columns'), cols, v => { cols = v; rows = Math.max(1, Math.ceil(n / v)); }), int(t('rows'), rows, v => { rows = v; }), row(t('distance'), field(t('distance'), `${num(gap / PER[E.d.unit])} ${E.d.unit}`, s => { gap = Math.max(0, parse(s, E.d.unit) ?? gap); })), toggle(t('withCaps'), on, v => { on = v; draw(); }), ...(on ? capForm(E, c) : []), h('p', { className: 'muted' }, t('gCount').replace('%', String(n)) + (add && over > 0 && !E.s.P ? ' ' + t('gMore').replace('%', String(over)) : ''))); };
  draw(); if (await dialog(t(add ? 'placeGrid' : 'arrangeGrid').replace('…', ''), [body], [{ label: t('cancel'), value: '' }, { label: t(add ? 'insert' : 'done'), value: 'ok' }]) !== 'ok') return false;
  if (on) cap = c; E.layGrid(add, { fit, cols, rows, gap }, on ? c : null); return true;
}
const ORDER: LinkState[] = ['stale', 'gone', 'low', 'ok', 'inside'], NAME: Record<LinkState, Key> = { stale: 'l_stale', gone: 'l_gone', low: 'l_low', ok: 'l_ok', inside: 'l_inside' };
export async function picturesDialog(E: Editor, go: (id: string) => void) {
  await E.links.poll(); const body = h('div', { className: 'pics' }), update = async (ids: string[]) => { const r = await busy(() => E.links.refresh(ids)); report(r); draw(); }, report = (r: { done: number; bad: string[] }) => toast(r.done ? t('picsDone').replace('%', String(r.done)) : t('picsNone'), !r.done);
  const draw = () => {
    const d = E.d, use = new Map<string, { id: string; pi: number; ppi: number }[]>(); d.pages.forEach((p, pi) => p.items.forEach(i => { if (isImg(i)) use.set(i.c.asset, [...use.get(i.c.asset) ?? [], { id: i.id, pi, ppi: effective(d.assets[i.c.asset], i.c) }]); }));
    const l = [...use].map(([id, u]) => ({ id, u, a: d.assets[id], s: E.links.state(d.assets[id], E.s.bytes.has(id)) })).filter(x => x.a).sort((a, b) => ORDER.indexOf(a.s) - ORDER.indexOf(b.s) || a.u[0].pi - b.u[0].pi), old = l.filter(x => x.s === 'stale'), lost = l.some(x => x.s === 'gone' || x.s === 'low');
    body.replaceChildren(l.length ? h('div', { className: 'plinks' }, ...l.map(({ id, u, a, s }) => { const ppi = Math.min(...u.map(x => x.ppi || Infinity)); return h('div', { className: 'plink' }, h('button', { title: a.path ?? a.name, onclick: () => { dlg.el.close(); go(u[0].id); } }, h('span', {}, a.name), h('small', {}, `${t('page')} ${[...new Set(u.map(x => pageLabel(d, x.pi)))].join(', ')} · ${ppi < Infinity ? Math.round(ppi) + ' ppi' : t('vector')}`)), h('em', { className: s === 'ok' || s === 'inside' ? 'muted' : 'bad' }, t(NAME[s])), s === 'stale' ? h('button', { className: 'tool', type: 'button', title: t('update'), 'aria-label': t('update'), onclick: () => void update([id]) }, icon('refresh')) : h('i')); })) : h('p', { className: 'muted' }, t('noPics')),
      h('div', { className: 'pbtns' }, ...[old.length > 0 && btn(`${t('updateAll')} (${old.length})`, () => void update(old.map(x => x.id))), desktop && lost && btn(t('findFolder'), () => void (async () => { const dir = await disk.dir(); if (!dir) return; report(await busy(() => E.links.relink(dir))); draw(); })())].filter((x): x is HTMLButtonElement => !!x)));
    body.querySelectorAll('button').forEach(b => { b.type = 'button'; });
  };
  draw(); const dlg = dialog(t('pictures').replace('…', ''), [body], [{ label: t('done'), value: 'ok' }], 620); await dlg;
}
