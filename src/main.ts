// Stippla Spread. SPDX-License-Identifier: GPL-3.0-or-later
import './style.css';
import { Editor } from './editor';
import type { Prefs } from './view';
import { build, TOOLS } from './work';
import { renderHome } from './home';
import { about, busy, exportDialog, newDoc, settings } from './dialogs';
import { closeMenu, dialog, h, toast } from './ui';
import { setLang, t, type Lang } from './i18n';
import { pack, unpack, used } from './io';
import { desktop, disk, fontData, fromFile, pickFiles, readPath, recovery, saveAs, startup, systemFonts, win, writePath, type Picked } from './platform';
import { recents } from './files';
import { extOf } from './media';
import { bring, PICTURES } from './rasters';
import { names, template, type Template } from './templates';
import { MM, mkDoc, mkItem, mkPage, figures, where } from './doc';
import { fonts } from './fonts';
import { BUNDLED } from './bundled';
import { uid, type AssetInfo, type Doc } from './types';
import { drawPage } from './render';
import { decode, docx, plainParas } from './textfile';
import { readIdml } from './idml';
import { readIndd } from './indd';
import { exportPdf } from './pdf';
import { stamp } from './links';
import { gridDialog } from './pictures';
import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';

type Theme = 'system' | 'light' | 'dark'; const KEY = 'stippla-spread-prefs';
const p: Prefs = { theme: '', lang: '', guides: true, grid: false, rulers: true, frames: true, snap: true, hidden: false, pages: true, side: true, tools: TOOLS.map(x => x[0]), tab: 'props', recentFonts: [], ...((): Partial<Prefs> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>; } catch { return {}; } })() }; p.hidden = false;
let pt = 0; const persist = () => { clearTimeout(pt); pt = window.setTimeout(() => localStorage.setItem(KEY, JSON.stringify(p)), 200); };
const app = document.getElementById('app')!, E = new Editor(p, persist), s = E.s; let version = '', studio: string | null = null, home = true;
const dark = matchMedia('(prefers-color-scheme: dark)'), themeOf = () => (p.theme || studio || 'system') as Theme, applyTheme = () => { document.documentElement.dataset.theme = themeOf() === 'system' ? dark.matches ? 'dark' : 'light' : themeOf(); if (win) void invoke('paint_window', { dark: document.documentElement.dataset.theme === 'dark' }); if (!home) E.v.draw(); }; dark.addEventListener('change', applyTheme);
const setTheme = (x: Theme) => { p.theme = x; persist(); applyTheme(); }, nameOf = () => s.name.replace(/\.(stpspread|idml|ind[dt])$/i, '') || t('untitled');
const api = { home: () => void leave().then(ok => { if (ok) show(true); }), save: (as: boolean) => void save(as), open: () => void openAny(), newDoc: () => void create(), settings: () => openSettings(), export: () => void exportDialog(E, nameOf()), place: () => void place(), placeGrid: () => void placeGrid(), name: nameOf, about: () => void about(version) };
let W = build(E, api);
function relabel() { W.dispose(); W = build(E, api); if (!home) W.mount(app); }
function openSettings() { void settings(home ? null : E, themeOf(), x => { setTheme(x); if (home) show(true); }, (l: Lang) => { p.lang = l; persist(); setLang(l); relabel(); document.querySelector<HTMLDialogElement>('dialog[open]')?.close(); if (home) show(true); openSettings(); }).then(() => { if (home) show(true); }); }
function show(x: boolean) { home = x; closeMenu(); if (!x) { W.mount(app); return; } if (s.text) s.text = null; renderHome(app, { version, theme: themeOf, setTheme: v => { setTheme(v); show(true); }, newDoc: api.newDoc, template: k => void start(k), openAny: api.open, openPath: q => void openPath(q), settings: openSettings, about: api.about }); }
function enter(doc: Doc, bytes: Map<string, Uint8Array>, path: string | null, name: string, saved: boolean) { E.media.clear(); E.tool = 'select'; E.gun = []; E.v.inner = null; s.open(doc, bytes, path, name, saved); show(false); look(); requestAnimationFrame(() => { E.v.resize(); doc.facing && doc.pages.length === 1 ? E.v.fitPage(0) : E.v.fitSpread(0); }); }
async function start(k: Template) { if (!home && !await leave()) return; enter(template(k), new Map(), null, '', true); }
async function create() { const r = await newDoc(); if (!r || (!home && !await leave())) return; const d = mkDoc({ w: r.w, h: r.h, unit: r.unit, facing: r.facing, bleed: r.bleed, cols: r.cols, gut: r.gut, m: { t: r.margin, b: r.margin, i: r.margin, o: r.margin }, base: { start: r.margin, step: 14 } }, names(), document.documentElement.lang); d.pages = Array.from({ length: r.pages }, () => mkPage(d.parents[0].id)); enter(d, new Map(), null, '', true); }
const DOCS = ['stpspread', 'indd', 'indt', 'idml'], PLACE = [...PICTURES, 'txt', 'md', 'docx'];
async function openAny() { const f = await pickFiles([...DOCS, ...PLACE], 'Stippla Spread', true).catch(() => []); if (f.length) await load(f); }
async function openPath(path: string) { try { await load([await readPath(path)]); } catch (e) { console.error(e); toast(t('errOpen'), true); } }
/** Belge açar; diğer dosyalar açık belgeye yerleştirilir. */
async function load(f: Picked[], at?: { x: number; y: number }) {
  try {
    const doc = f.find(x => DOCS.includes(extOf(x.name))); if (doc) {
      if (!home && !await leave()) return; if (extOf(doc.name) !== 'stpspread') { const r = await busy(async () => { const x = /^ind[dt]$/.test(extOf(doc.name)) ? await readIndd(doc.data) : null; if (x?.warnings.length) console.warn(x.warnings.join('\n')); return readIdml(x?.idml ?? doc.data, doc.path, names(), desktop ? async q => { try { return (await readPath(q)).data; } catch { return null; } } : async () => null, x?.previews); }); await stamp(Object.values(r.doc.assets).filter(a => !a.low && r.bytes.size).map(info => ({ info, path: info.path }))); enter(r.doc, r.bytes, null, doc.name.replace(/\.(idml|ind[dt])$/i, ''), true); if (r.missing.length) toast(t('missingLinks').replace('%', String(r.missing.length)), true); return; }
      const r = unpack(doc.data); enter(r.doc, r.bytes, doc.path, doc.name, true); if (doc.path) setTimeout(() => recents.add(doc.path!, nameOf(), thumb()), 1200); return;
    }
    const ok = f.filter(x => PLACE.includes(extOf(x.name))); if (!ok.length) { toast(t('errOpen'), true); return; }
    if (home) { const one = ok.length === 1 && extOf(ok[0].name) === 'pdf' ? (await bring(ok[0].name, ok[0].data)).info : null; if (one) { await fromPdf(ok[0], one); return; } enter(mkDoc({}, names(), document.documentElement.lang), new Map(), null, '', true); await new Promise(r => setTimeout(r, 60)); }
    await loadGun(ok, at);
  } catch (e) { console.error(e); toast(t('errOpen'), true); }
}
/** PDF'ten belge: her sayfa, sayfa boyunda yerleştirilir. */
async function fromPdf(f: Picked, info: AssetInfo) { const id = uid(), d = mkDoc({ w: info.w, h: info.h, bleed: 0, m: { t: 10 * MM, b: 10 * MM, i: 10 * MM, o: 10 * MM } }, names(), document.documentElement.lang); d.assets = { [id]: info }; d.pages = Array.from({ length: info.pages }, (_, i) => ({ ...mkPage(d.parents[0].id), items: [mkItem(d.layers[0].id, { x: 0, y: 0, w: info.w, h: info.h, lock: true, c: { k: 'img', asset: id, pg: i + 1, x: 0, y: 0, sx: 1, sy: 1, rot: 0 } })] })); enter(d, new Map([[id, f.data]]), null, f.name.replace(/\.pdf$/i, ''), false); }
async function loadGun(f: Picked[], at?: { x: number; y: number }, grid = false) {
  if (s.text && f.length === 1 && /^(txt|md|docx)$/.test(extOf(f[0].name))) { E.pasteParas(extOf(f[0].name) === 'docx' ? docx(E.d, f[0].data) : plainParas(E.d, decode(f[0].data)), extOf(f[0].name) !== 'docx'); return; }
  const gun: typeof E.gun = [], fresh: Parameters<typeof stamp>[0] = []; let bad = 0, assets = { ...E.d.assets }; for (const x of f) try { const e = extOf(x.name); if (e === 'docx') gun.push({ k: 'text', paras: docx(E.d, x.data) }); else if (e === 'txt' || e === 'md') gun.push({ k: 'text', paras: plainParas(E.d, decode(x.data)) }); else { const id = uid(), r = await bring(x.name, x.data); assets = { ...assets, [id]: r.info }; s.bytes.set(id, r.data); fresh.push({ info: r.info, path: x.path }); gun.push({ k: 'img', asset: id, pg: 1 }); } } catch (err) { console.error(err); bad++; } if (bad) toast(t('errOpen'), true); if (!gun.length) return; await stamp(fresh); s.doc = { ...s.doc, assets };
  look(); if (grid) { const l = gun.filter(q => q.k === 'img'); if (l.length) await gridDialog(E, l); return; }
  const it = E.one, g = gun[0]; if (at && g.k === 'img') { const r = E.v.el.getBoundingClientRect(), hit = E.v.hits(at.x - r.left, at.y - r.top)[0], [wx, wy] = E.v.toWorld(at.x - r.left, at.y - r.top), row = E.v.rowAt(wy), j = E.v.pageAt(row, wx), pi = row.pages[j]; if (hit && hit.it.shape !== 'line' && hit.it.c?.k !== 'text' && gun.length === 1) { s.commit(s.mapItems(new Set([hit.it.id]), i => ({ ...i, c: E.imgC(g.asset, i.w, i.h) }))); s.select([hit.it.id]); return; } let n = 0; const items = gun.flatMap(q => { if (q.k !== 'img') return []; const a = assets[q.asset], k = Math.min(1, E.d.w * 0.5 / a.w, E.d.h * 0.5 / a.h), w = a.w * k, hh = a.h * k, o = 14 * n++; return [mkItem(E.curLayer(), { x: wx - row.x[j] - w / 2 + o, y: wy - row.y - hh / 2 + o, w, h: hh, c: E.imgC(q.asset, w, hh) })]; }); s.commit(s.addItems(pi, items)); s.select(items.map(i => i.id)); E.setTool('select'); return; }
  if (g.k === 'img' && gun.length === 1 && it && it.shape !== 'line' && it.c?.k !== 'text') { s.commit(s.mapItems(new Set([it.id]), i => ({ ...i, c: E.imgC(g.asset, i.w, i.h) }))); return; }
  E.setTool('select'); s.select([]); E.gun = gun; E.cursor(); E.ui();
}
async function place() { const f = await pickFiles(PLACE, t('place').replace('…', ''), true).catch(() => []); if (f.length) await loadGun(f); }
async function placeGrid() { const f = await pickFiles(PICTURES, t('placeGrid').replace('…', ''), true).catch(() => []); if (f.length) await loadGun(f, undefined, true); }
/** Yerleştirilen dosyalar diskte değişti mi? Pencereye her dönüşte bakılır. */
const look = () => { if (!home && s.doc) void E.links.poll().then(ch => { if (ch && !home) s.emit(), E.thumbs(); }).catch(console.error); }; window.addEventListener('focus', look);
/** Görseli çerçevesini ve ölçeğini koruyarak değiştirir. */
E.replace = () => void (async () => { const it = E.one; if (!it || it.c?.k !== 'img') return; const [f] = await pickFiles(PICTURES, t('replace').replace('…', '')).catch(() => []); if (!f) return; try { const r = await bring(f.name, f.data), a = r.info, id = uid(); await stamp([{ info: a, path: f.path }]); const o = E.d.assets[it.c.asset], C = it.c, same = o && Math.abs(o.w / o.h - a.w / a.h) < 0.01, k = same ? o.w / a.w : 1; const d = E.addAsset(id, a, r.data); s.commit(s.mapItems(new Set([it.id]), i => ({ ...i, c: same ? { ...C, asset: id, pg: 1, sx: C.sx * k, sy: C.sy * k } : E.imgC(id, i.w, i.h) }), d)); } catch (e) { console.error(e); toast(t('errOpen'), true); } })();
const thumb = () => { try { const d = E.d, c = document.createElement('canvas'), k = Math.min(352 / d.w, 248 / d.h); c.width = d.w * k; c.height = d.h * k; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.scale(k, k); drawPage(g, d, 0, { image: E.media.get, frames: false }); return c.toDataURL('image/webp', 0.85); } catch { return ''; } };
let saving = false;
async function save(as = false): Promise<boolean> { if (saving || home) return false; saving = true; const d = s.doc; try { const data = () => pack(d, s.bytes); if (s.path && !as) await writePath(s.path, await data()); else { const r = await saveAs(nameOf(), 'stpspread', 'Stippla Spread', data); if (!r) return false; if (desktop) s.path = r; s.name = r.split(/[\\/]/).pop()!; } s.markSaved(d); void recovery.clear(); toast(t('saved')); if (s.path) recents.add(s.path, nameOf(), thumb()); return true; } catch (e) { console.error(e); toast(t('errSave'), true); return false; } finally { saving = false; } }
/** Kaydedilmemiş iş varsa sorar; devam edilebilirse true. */
async function leave(): Promise<boolean> { if (home || !s.doc || !s.dirty) return true; const r = await dialog(t('saveQ'), [h('p', {}, t('saveQ2'))], [{ label: t('dontSave'), value: 'no', cls: 'left' }, { label: t('cancel'), value: '' }, { label: t('save'), value: 'ok' }]); if (r === 'no') { void recovery.clear(); return true; } return r === 'ok' ? save() : false; }
// Beklenmedik kapanmaya karşı: durunca kurtarma dosyası.
let last: unknown = null, idle = 0; s.on(() => { clearTimeout(idle); idle = window.setTimeout(() => { if (!home && s.dirty && s.doc !== last) { const d = last = s.doc; void pack(d, s.bytes).then(z => s.dirty && s.doc === d ? recovery.write(z) : undefined).catch(console.error); } }, 4000); });
document.addEventListener('contextmenu', e => { if (!(e.target as HTMLElement).closest('input,textarea')) e.preventDefault(); });
document.addEventListener('keydown', e => { const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(); if (c && !e.altKey && !document.querySelector('dialog[open]')) { if (k === 'n' && !e.shiftKey) { e.preventDefault(); api.newDoc(); return; } if (k === 'o') { e.preventDefault(); api.open(); return; } if (k === ',' && home) { e.preventDefault(); openSettings(); return; } } if (!home) W.key(e); });
document.addEventListener('paste', e => { if ((e.target as HTMLElement).closest('input,dialog')) return; const f = [...e.clipboardData!.files].filter(x => PLACE.includes(extOf(x.name))); if (f.length) { e.preventDefault(); void Promise.all(f.map(fromFile)).then(x => load(x, home ? undefined : { x: innerWidth / 2, y: innerHeight / 2 })); } });
const drop = (on: boolean) => { app.dataset.drop = t(home ? 'drop' : 'dropPlace'); app.classList.toggle('dropping', on); };
document.addEventListener('dragover', e => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); drop(true); }); document.addEventListener('dragleave', e => { if (!e.relatedTarget) drop(false); }); document.addEventListener('drop', e => { e.preventDefault(); drop(false); const f = [...(e.dataTransfer?.files ?? [])], at = { x: e.clientX, y: e.clientY }; if (f.length) void Promise.all(f.map(fromFile)).then(x => load(x, home ? undefined : at)); });
async function boot() {
  const st = await startup(); version = st.version; studio = st.theme; setLang(p.lang || (st.language as Lang) || 'en'); relabel(); applyTheme(); fonts.add(BUNDLED); fonts.fetch = async i => i.path.startsWith('fonts/') ? new Uint8Array(await (await fetch(i.path)).arrayBuffer()) : fontData(i.path); show(true);
  if (win) {
    await win.onCloseRequested(async e => { e.preventDefault(); if (await leave()) await win!.destroy(); });
    await win.onDragDropEvent(e => { const d = e.payload; if (d.type === 'enter' || d.type === 'over') drop(true); else { drop(false); if (d.type === 'drop' && d.paths.length) { const at = { x: d.position.x / devicePixelRatio, y: d.position.y / devicePixelRatio }; void Promise.all(d.paths.map(readPath)).then(x => load(x, home ? undefined : at), () => toast(t('errOpen'), true)); } } });
    await listen<string>('open-file', e => void openPath(e.payload)); await listen('studio-settings', async () => { const n = await invoke<{ theme: string | null; language: string | null }>('startup'); studio = n.theme; if (!p.lang && n.language) { setLang(n.language as Lang); relabel(); } applyTheme(); if (home) show(true); });
  }
  fonts.get('Inter', 'Regular'); await fonts.settled(); void systemFonts().then(l => { fonts.add(l); if (!home) { E.v.draw(); E.ui(); } });
  // Dönüştürülen belgeler arayüzü saniyelerce meşgul eder; önce pencere görünür, sonra açılırlar.
  const late = !!st.file && /\.(idml|ind[dt])$/i.test(st.file); let opening = st.file && !late ? openPath(st.file) : null;
  // Pencere perdeli açılır; sayfa (açılışta istenen belgeyle birlikte) çizilince görünür. Büyük belge pencereyi bekletmesin.
  if (win) {
    const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms)), frame = () => new Promise<void>(r => requestAnimationFrame(() => r()));
    await Promise.race([opening, wait(opening ? 1000 : 0)]); const [w, h] = await invoke<[number, number]>('settle'), k = () => devicePixelRatio;
    for (let i = 0; i < 60 && (Math.abs(innerWidth * k() - w) > 3 || Math.abs(innerHeight * k() - h) > 3); i++) await wait(16);
    // İki kare: ilki çizer, ikincisi onun ekrana verildiğini gösterir.
    await Promise.race([document.fonts.ready.then(frame).then(frame).then(() => wait(40)), wait(1500)]); void invoke('shown');
  }
  if (late) opening = openPath(st.file!);
  if (opening) await opening; else if (st.recovery) { const r = await dialog(t('recovered'), [h('p', {}, t('recovered2'))], [{ label: t('discard'), value: 'no' }, { label: t('recover'), value: 'ok' }]); if (r === 'ok') try { const x = unpack(await recovery.read()); enter(x.doc, x.bytes, null, '', false); } catch (e) { console.error(e); toast(t('errOpen'), true); } else void recovery.clear(); }
}
// Uçtan uca testler için; ağdan erişilmez.
Object.assign(window, { stp: { figures, disk, look, placeFiles: loadGun, E, s, fonts, pack, unpack, used, load, openPath, start, exportPdf, where, ready: () => fonts.settled(), pdfNow: async (o: object) => { await fonts.settled(); return exportPdf(s.doc, s.bytes, { pages: s.doc.pages.map((_, i) => i), spreads: false, bleed: true, marks: true, dpi: 300, quality: 0.92, title: 'Test', ...o }); } } });
void boot();
