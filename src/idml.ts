// IDML açma: sayfalar, ana düzenler, çerçeveler, metin, stiller, renkler, katmanlar ve bağlı görseller.
// Alınmayanlar: yazıyla aynı çerçevedeki tablonun ızgarası (metni sekmeyle gelir), satır içi nesne, eğik (shear) dönüşüm, degrade (ilk rengi alınır).
import { strFromU8, unzipSync } from 'fflate';
import type { AssetInfo, Cell, CharA, Doc, Edge, ImgC, Ink, Item, Layer, Mat, PA, Page, Para, Parent, Run, Story, Style, Sub, Swatch, Tab, TextC } from './types';
import { BR, PAGE_COUNT, PAGE_NO, uid } from './types';
import { at, boxOf, I, mul } from './geom';
import { LAYER_COLORS, mkDoc, mkItem, mkText, SWATCHES } from './doc';
import { bring } from './rasters';

export type Reader = (path: string) => Promise<Uint8Array | null>;
export interface Imported { doc: Doc; bytes: Map<string, Uint8Array>; missing: string[] }

const kids = (e: Element | null | undefined, tag?: string) => e ? [...e.children].filter(c => !tag || c.tagName === tag) : [];
const kid = (e: Element | null | undefined, tag: string) => kids(e, tag)[0] as Element | undefined;
const num = (s: string | null | undefined, d = 0) => { const v = parseFloat(s ?? ''); return Number.isFinite(v) ? v : d; };
const nums = (s: string | null | undefined) => (s ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
const matOf = (e: Element | undefined | null): Mat => { const m = nums(e?.getAttribute('ItemTransform')); return m.length === 6 && m.every(Number.isFinite) ? m as Mat : I; };
const prop = (e: Element, tag: string) => kid(kid(e, 'Properties'), tag);
const clean = (n: string) => n.replace(/^\$ID\//, '').replace(/^\[(.*)\]$/, '$1').replace(/%3a/gi, ': ');

export async function readIdml(data: Uint8Array, path: string | null, names: Parameters<typeof mkDoc>[1], read: Reader, previews?: Map<string, Uint8Array>): Promise<Imported> {
  const zip = unzipSync(data);
  const xml = (name: string): Element | null => {
    const raw = zip[name];
    if (!raw) return null;
    const d = new DOMParser().parseFromString(strFromU8(raw), 'application/xml');
    if (d.getElementsByTagName('parsererror').length) throw new Error('xml ' + name);
    return d.documentElement;
  };
  const map = xml('designmap.xml');
  if (!map) throw new Error('format');
  const parts = (tag: string) => kids(map, 'idPkg:' + tag).map(e => xml(e.getAttribute('src') ?? '')).filter((e): e is Element => !!e);

  // ---------- renkler ----------
  const sw: Swatch[] = SWATCHES().slice(0, 2), inks = new Map<string, Ink | null>([['Color/Black', { s: 'black', t: 100 }], ['Color/Paper', { s: 'white', t: 100 }], ['Color/Registration', { s: 'black', t: 100 }], ['Swatch/None', null]]);
  const graphic = parts('Graphic')[0], unnamed = new Set<string>();
  for (const c of kids(graphic, 'Color')) {
    const self = c.getAttribute('Self')!;
    if (inks.has(self)) continue;
    const alt = c.getAttribute('AlternateSpace'), useAlt = alt && alt !== 'NoAlternateColor' && c.getAttribute('Space') !== 'CMYK' && c.getAttribute('Space') !== 'RGB';
    const space = useAlt ? alt : c.getAttribute('Space'), v = nums(c.getAttribute(useAlt ? 'AlternateColorValue' : 'ColorValue'));
    const col = space === 'CMYK' && v.length === 4 ? { mode: 'cmyk' as const, v } : space === 'LAB' && v.length === 3 ? { mode: 'rgb' as const, v: labRgb(v) } : v.length >= 3 ? { mode: 'rgb' as const, v: v.slice(0, 3) } : null;
    if (!col) continue;
    const id = uid(), name = clean(c.getAttribute('Name') ?? '');
    if (!name || /^u[0-9a-f]+$/.test(name)) unnamed.add(id);
    sw.push({ id, name: !name || /^u[0-9a-f]+$/.test(name) ? (col.mode === 'cmyk' ? 'C% M% Y% K%' : 'R% G% B%').replace(/%/g, (n => () => String(Math.round(col.v[n++])))(0)) : name, ...col });
    inks.set(self, { s: id, t: 100 });
  }
  for (const c of kids(graphic, 'Tint')) { const b = inks.get(c.getAttribute('BaseColor') ?? ''); inks.set(c.getAttribute('Self')!, b ? { s: b.s, t: num(c.getAttribute('TintValue'), 100) } : null); }
  for (const c of kids(graphic, 'Gradient')) inks.set(c.getAttribute('Self')!, inks.get(kid(c, 'GradientStop')?.getAttribute('StopColor') ?? '') ?? null);
  const ink = (ref: string | null, tint: string | null): Ink | null => { const i = inks.get(ref ?? '') ?? null, t = num(tint, -1); return i && t >= 0 ? { s: i.s, t: i.t * t / 100 } : i; };

  // ---------- stiller ----------
  const langOf = (s: string) => /turk/i.test(s) ? 'tr' : /german|deutsch|^\$ID\/de/i.test(s) ? 'de' : /english|^\$ID\/en/i.test(s) ? 'en' : '';
  const JUST: Record<string, PA['align']> = { LeftAlign: 'l', CenterAlign: 'c', RightAlign: 'r', LeftJustified: 'j', CenterJustified: 'j', RightJustified: 'j', FullyJustified: 'jj', ToBindingSide: 'l', AwayFromBindingSide: 'r' };
  const attrs = (e: Element): PA => {
    const a: PA = {}, g = (k: string) => e.getAttribute(k), n = (k: string, f: (v: number) => void) => { if (g(k) !== null) f(num(g(k))); }, b = (k: string, f: (v: boolean) => void) => { if (g(k) !== null) f(g(k) === 'true'); };
    const font = prop(e, 'AppliedFont')?.textContent, lead = prop(e, 'Leading');
    if (font) a.font = font;
    if (g('FontStyle')) a.style = g('FontStyle')!;
    n('PointSize', v => { a.size = v; });
    if (lead) a.lead = lead.textContent === 'Auto' ? 0 : num(lead.textContent);
    n('Tracking', v => { a.track = v; }); n('BaselineShift', v => { a.shift = v; }); n('HorizontalScale', v => { a.sx = v; });
    if (g('FillColor') !== null || g('FillTint') !== null) { const i = ink(g('FillColor') ?? 'Color/Black', g('FillTint')); if (i) a.ink = i; }
    if (g('Capitalization')) a.caps = ({ AllCaps: 'upper', SmallCaps: 'small', CapToSmallCap: 'small' } as Record<string, CharA['caps']>)[g('Capitalization')!] ?? '';
    if (g('Position')) a.pos = ({ Superscript: 'sup', OTSuperscript: 'sup', Subscript: 'sub', OTSubscript: 'sub' } as Record<string, CharA['pos']>)[g('Position')!] ?? '';
    b('Underline', v => { a.under = v; }); b('StrikeThru', v => { a.strike = v; }); b('Ligatures', v => { a.liga = v; });
    if (g('AppliedLanguage')) a.lang = langOf(g('AppliedLanguage')!);
    if (g('Justification')) a.align = JUST[g('Justification')!] ?? 'l';
    n('LeftIndent', v => { a.il = v; }); n('RightIndent', v => { a.ir = v; }); n('FirstLineIndent', v => { a.first = v; }); n('SpaceBefore', v => { a.before = v; }); n('SpaceAfter', v => { a.after = v; }); n('KeepWithNext', v => { a.keep = v > 0; });
    b('Hyphenation', v => { a.hyph = v; });
    if (g('GridAlignment')) a.grid = g('GridAlignment') !== 'None';
    if (g('BulletsAndNumberingListType')) a.list = ({ BulletList: 'bullet', NumberedList: 'num' } as Record<string, PA['list']>)[g('BulletsAndNumberingListType')!] ?? '';
    const bullet = prop(e, 'BulletChar');
    if (bullet?.getAttribute('BulletCharacterType')?.startsWith('Unicode')) a.bullet = String.fromCodePoint(num(bullet.getAttribute('BulletCharacterValue'), 8226));
    if (g('NumberingContinue') === 'false') a.numStart = num(g('NumberingStartAt'), 1);
    if (g('StartParagraph')) a.brk = ({ NextColumn: 'col', NextFrame: 'frame', NextPage: 'frame', NextOddPage: 'frame', NextEvenPage: 'frame' } as Record<string, PA['brk']>)[g('StartParagraph')!] ?? '';
    if (g('RuleBelow') !== null) a.rule = g('RuleBelow') === 'true' ? num(g('RuleBelowLineWeight'), 1) : 0;
    const tabs = prop(e, 'TabList');
    if (tabs) a.tabs = kids(tabs, 'ListItem').map((l): Tab => ({ x: num(kid(l, 'Position')?.textContent), a: ({ CenterAlign: 'c', RightAlign: 'r', CharacterAlign: 'd' } as Record<string, Tab['a']>)[kid(l, 'Alignment')?.textContent ?? ''] ?? 'l', lead: kid(l, 'Leader')?.textContent ?? '' })).filter(x => x.x > 0).sort((p, q) => p.x - q.x);
    return a;
  };
  const styles = parts('Styles')[0], psId = new Map<string, string>(), csId = new Map<string, string>();
  const collect = (group: string, tag: string, ids: Map<string, string>): Style[] => {
    const els = styles ? [...styles.getElementsByTagName(tag)].filter(e => e.closest(group)) : [];
    for (const e of els) ids.set(e.getAttribute('Self')!, uid());
    return els.map(e => { const based = prop(e, 'BasedOn')?.textContent ?? '', base = ids.get(based) ?? ids.get(`${tag}/${based}`) ?? null, id = ids.get(e.getAttribute('Self')!)!; return { id, name: clean(e.getAttribute('Name') ?? ''), base: base === id ? null : base, a: attrs(e) }; });
  };
  const ps = collect('RootParagraphStyleGroup', 'ParagraphStyle', psId), normal = psId.get('ParagraphStyle/$ID/NormalParagraphStyle');
  const cs = collect('RootCharacterStyleGroup', 'CharacterStyle', csId).filter(s => s.id !== csId.get('CharacterStyle/$ID/[No character style]'));
  csId.delete('CharacterStyle/$ID/[No character style]');
  for (const s of cs) if (s.base && !cs.some(x => x.id === s.base)) s.base = null;
  const main = ps.find(s => s.id === normal);
  if (main) { main.name = names.styles.body; ps.splice(ps.indexOf(main), 1); ps.unshift(main); }

  // ---------- katmanlar ----------
  const layers: Layer[] = [], layerId = new Map<string, string>();
  for (const l of kids(map, 'Layer')) { const id = uid(); layerId.set(l.getAttribute('Self')!, id); layers.push({ id, name: l.getAttribute('Name') ?? '', on: l.getAttribute('Visible') !== 'false', lock: l.getAttribute('Locked') === 'true', color: LAYER_COLORS[layers.length % LAYER_COLORS.length] }); }

  // ---------- belge ayarları ----------
  const prefs = parts('Preferences')[0], dp = kid(prefs, 'DocumentPreference'), gp = kid(prefs, 'GridPreference'), vp = kid(prefs, 'ViewPreference');
  const spreads = parts('Spread').map(e => kid(e, 'Spread')!).filter(Boolean), masters = parts('MasterSpread').map(e => kid(e, 'MasterSpread')!).filter(Boolean);
  const first = spreads.flatMap(s => kids(s, 'Page'))[0], gb = nums(first?.getAttribute('GeometricBounds')), mp = kid(first, 'MarginPreference') ?? kid(prefs, 'MarginPreference');
  const facing = dp?.getAttribute('FacingPages') === 'true' && spreads.some(s => kids(s, 'Page').length > 1), start = num(kids(map, 'Section')[0]?.getAttribute('PageNumberStart'), 1);
  const doc = mkDoc({
    w: gb.length === 4 ? gb[3] - gb[1] : num(dp?.getAttribute('PageWidth'), 595), h: gb.length === 4 ? gb[2] - gb[0] : num(dp?.getAttribute('PageHeight'), 842), facing, start: Math.max(0, start), bleed: num(dp?.getAttribute('DocumentBleedTopOffset')),
    unit: ({ Centimeters: 'cm', Inches: 'in', InchesDecimal: 'in', Points: 'pt', Picas: 'pt', Pixels: 'px' } as Record<string, Doc['unit']>)[vp?.getAttribute('HorizontalMeasurementUnits') ?? ''] ?? 'mm',
    m: { t: num(mp?.getAttribute('Top')), b: num(mp?.getAttribute('Bottom')), i: num(mp?.getAttribute('Left')), o: num(mp?.getAttribute('Right')) }, cols: Math.max(1, num(mp?.getAttribute('ColumnCount'), 1)), gut: num(mp?.getAttribute('ColumnGutter'), 12),
    base: { start: num(gp?.getAttribute('BaselineStart'), 36), step: Math.max(1, num(gp?.getAttribute('BaselineDivision'), 12)) }, sw, cs, ...(ps.length ? { ps } : {}), ...(layers.length ? { layers } : {}),
  }, names, document.documentElement.lang);
  const defPs = doc.ps[0].id;

  // ---------- nesne stilleri ----------
  const objs = new Map<string, Element>();
  if (styles) for (const e of styles.getElementsByTagName('ObjectStyle')) objs.set(e.getAttribute('Self')!, e);
  const chain = (e: Element): Element[] => { const out = [e]; let k = e.getAttribute('AppliedObjectStyle') ?? ''; for (let i = 0; i < 12; i++) { const s = objs.get(k) ?? objs.get('ObjectStyle/' + k); if (!s || out.includes(s)) break; out.push(s); k = prop(s, 'BasedOn')?.textContent ?? ''; } return out; };
  const attr = (c: Element[], k: string, sub?: string) => { for (const e of c) { const v = (sub ? kid(e, sub) : e)?.getAttribute(k); if (v !== null && v !== undefined) return v; } return null; };

  // ---------- görseller ----------
  const bytes = new Map<string, Uint8Array>(), assets: Record<string, AssetInfo> = {}, missing: string[] = [], byPath = new Map<string, string | null>();
  const dir = path?.replace(/[\\/][^\\/]*$/, '') ?? null;
  const addAsset = async (name: string, d: Uint8Array): Promise<string | null> => { try { const r = await bring(name, d), id = uid(); assets[id] = r.info; bytes.set(id, r.data); return id; } catch (e) { console.warn('link', name, e); return null; } };
  const linked = async (uri: string): Promise<string | null> => {
    const c = byPath.get(uri);
    if (c !== undefined) return c;
    let file = uri.replace(/^file:\/*/i, '');
    try { file = decodeURIComponent(file); } catch { /* yüzde işareti addadır */ }
    const seg = file.split(/[\\/]/).filter(Boolean), name = seg.at(-1) ?? '', tries = dir ? [...moved(dir, seg), `${dir}\\Links\\${name}`, `${dir}\\${name}`] : [];
    // Dosyanın içindeki adres yalnızca yerel sürücüyse okunur; ağ adresine kendiliğinden bağlanılmaz.
    if (/^[a-z]:[\\/]/i.test(file)) tries.unshift(file.replace(/\//g, '\\'));
    let id: string | null = null;
    for (const p of tries) { const d = await read(p); if (d) { id = await addAsset(name, d); if (id) assets[id].path = p; break; } }
    byPath.set(uri, id);
    return id;
  };
  /** Bulunamayan dosyanın belgede yazan yolu; dosya geri gelirse yenilenebilsin. */
  const where = (uri: string): { path?: string } => { const f = decodeURIComponentSafe(uri.replace(/^file:\/*/i, '')); return /^[a-z]:[\\/]/i.test(f) ? { path: f.replace(/\//g, '\\') } : {}; };
  const GRAPHIC = ['Image', 'PDF', 'EPS', 'WMF', 'PICT', 'ImportedPage'];
  async function content(frame: Element, box: { x: number; y: number }, sx: number, sy: number): Promise<ImgC | null> {
    const g = kids(frame).find(e => GRAPHIC.includes(e.tagName));
    if (!g) return null;
    const uri = kid(g, 'Link')?.getAttribute('LinkResourceURI') ?? '', raw = prop(g, 'Contents')?.textContent?.replace(/\s+/g, ''), name = decodeURIComponentSafe(uri.split(/[\\/]/).pop() ?? '') || 'image';
    let id = raw ? await addAsset(/\.[a-z]{3,4}$/i.test(name) ? name : name + '.png', Uint8Array.from(atob(raw), c => c.charCodeAt(0))) : null;
    if (!id && uri) id = await linked(uri);
    const b = prop(g, 'GraphicBounds'), gx = num(b?.getAttribute('Left')), gy = num(b?.getAttribute('Top')), gw = Math.max(1, num(b?.getAttribute('Right'), 100) - gx), gh = Math.max(1, num(b?.getAttribute('Bottom'), 100) - gy);
    const small = !id && previews?.get(g.getAttribute('Self') ?? '');
    if (small) { id = await addAsset(name.replace(/\.[^.]*$/, '') + (small[0] === 0xFF ? '.jpg' : small[0] === 0x89 ? '.png' : small[0] === 0x47 ? '.gif' : '.tif'), small); if (id) { missing.push(name); assets[id] = { ...assets[id], name, low: true, ...where(uri) }; } }
    if (!id) { id = uid(); assets[id] = { name, mime: '', w: gw, h: gh, px: 0, py: 0, pages: 1, ...where(uri) }; missing.push(name); }
    const a = assets[id], m = mul([sx, 0, 0, sy, -box.x * sx, -box.y * sy], matOf(g)), k = split(m), [cx, cy] = at(m, gx + gw / 2, gy + gh / 2), w = gw / a.w * k.sx, h = gh / a.h * k.sy;
    return { k: 'img', asset: id, pg: Math.min(a.pages, Math.max(1, num(kid(g, 'PDFAttribute')?.getAttribute('PageNumber'), 1))), sx: w, sy: k.flip ? -h : h, rot: k.rot, x: cx - a.w * w / 2, y: cy - a.h * (k.flip ? -h : h) / 2 };
  }

  // ---------- çerçeveler ----------
  const frameOf = new Map<string, { item: Item; story: string; prev: string; next: string }>(), itemOf = new Map<string, string>();
  interface Out { item: Item; cx: number }
  async function shapes(host: Element, parent: Mat, groups: string[], out: Out[]) {
    for (const e of kids(host)) {
      if (e.tagName === 'Group') { await shapes(e, mul(parent, matOf(e)), [...groups, uid()], out); continue; }
      if (!['Rectangle', 'TextFrame', 'Oval', 'Polygon', 'GraphicLine'].includes(e.tagName)) continue;
      const c = chain(e), M = mul(parent, matOf(e)), k = split(M), paths = [...prop(e, 'PathGeometry')?.getElementsByTagName('GeometryPathType') ?? []].map(p => ({ closed: p.getAttribute('PathOpen') !== 'true', pts: [...p.getElementsByTagName('PathPointType')].map(q => [...nums(q.getAttribute('Anchor')), ...nums(q.getAttribute('LeftDirection')), ...nums(q.getAttribute('RightDirection'))]).filter(q => q.length === 6) })).filter(p => p.pts.length > 1);
      if (!paths.length) continue;
      const anchors = paths.flatMap(p => p.pts.map(q => [q[0], q[1]] as [number, number])), box = boxOf(anchors), w = box.w * k.sx, h = box.h * k.sy, [cx, cy] = at(M, box.x + box.w / 2, box.y + box.h / 2);
      const layer = layerId.get(e.getAttribute('ItemLayer') ?? '') ?? doc.layers[0].id, curved = paths.some(p => p.pts.some(q => q[0] !== q[2] || q[1] !== q[3] || q[0] !== q[4] || q[1] !== q[5]));
      const weight = num(attr(c, 'StrokeWeight')) * (k.sx + k.sy) / 2, stroke = ink(attr(c, 'StrokeColor'), attr(c, 'StrokeTint')), dash = attr(c, 'StrokeType') ?? '', alpha = blend(c, 'Opacity');
      const item = mkItem(layer, { x: cx - w / 2, y: cy - h / 2, w, h, rot: k.rot, fy: k.flip, g: groups, fill: ink(attr(c, 'FillColor'), attr(c, 'FillTint')), stroke: weight > 0 ? stroke : null, sw: weight || 1, dash: /dot/i.test(dash) ? 'dot' : /dash/i.test(dash) ? 'dash' : 'solid', al: ({ InsideAlignment: 'i', OutsideAlignment: 'o' } as Record<string, Item['al']>)[attr(c, 'StrokeAlignment') ?? ''] ?? 'c', o: alpha === null ? 1 : num(alpha, 100) / 100, mul: blend(c, 'BlendMode') === 'Multiply', lock: e.getAttribute('Locked') === 'true', hide: e.getAttribute('Visible') === 'false' });
      const label = e.getAttribute('Name');
      if (label && label !== '$ID/') item.name = clean(label);
      const wrap = attr(c, 'TextWrapMode', 'TextWrapPreference'), off = c.map(x => kid(x, 'TextWrapPreference')).map(x => x && prop(x, 'TextWrapOffset')).find(Boolean);
      if (wrap && wrap !== 'None') { item.wrap = wrap === 'Contour' ? 'shape' : 'box'; item.woff = Math.max(0, ...['Top', 'Left', 'Bottom', 'Right'].map(s => num(off?.getAttribute(s)))); }
      if (e.tagName === 'GraphicLine' && paths.length === 1 && paths[0].pts.length === 2 && !curved) {
        const [p, q] = paths[0].pts.map(r => at(M, r[0], r[1])), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        Object.assign(item, { shape: 'line', w: len, h: 0, x: (p[0] + q[0] - len) / 2, y: (p[1] + q[1]) / 2, rot: Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI, fy: false, fill: null, arrow: [/arrow|triangle/i.test(attr(c, 'LeftLineEnd') ?? ''), /arrow|triangle/i.test(attr(c, 'RightLineEnd') ?? '')] });
      } else if (e.tagName === 'Oval' && paths[0].pts.length === 4) item.shape = 'ellipse';
      else if (!(paths.length === 1 && paths[0].closed && paths[0].pts.length === 4 && !curved && anchors.every(([x, y]) => near(x, box.x, box.x + box.w) && near(y, box.y, box.y + box.h)))) {
        item.shape = 'path';
        item.subs = paths.map((p): Sub => ({ closed: p.closed, p: p.pts.flatMap(q => q.map((v, i) => i % 2 ? (v - box.y) / (box.h || 1) : (v - box.x) / (box.w || 1))) }));
      } else if (/Rounded/.test(attr(c, 'TopLeftCornerOption') ?? attr(c, 'CornerOption') ?? '')) item.r = num(attr(c, 'TopLeftCornerRadius') ?? attr(c, 'CornerRadius')) * k.sx;
      itemOf.set(e.getAttribute('Self')!, item.id);
      if (e.tagName === 'TextFrame') {
        const T = 'TextFramePreference', ins = c.map(x => kid(x, T)).map(x => x && prop(x, 'InsetSpacing')).find(Boolean), iv = ins ? ins.children.length ? kids(ins).map(x => num(x.textContent)) : [num(ins.textContent)] : [0];
        const tc: TextC = mkText('', { cols: Math.max(1, num(attr(c, 'TextColumnCount', T), 1)), gut: num(attr(c, 'TextColumnGutter', T), 12), ins: iv.length === 4 ? iv as TextC['ins'] : [iv[0], iv[0], iv[0], iv[0]], va: ({ CenterAlign: 'c', BottomAlign: 'b' } as Record<string, TextC['va']>)[attr(c, 'VerticalJustification', T) ?? ''] ?? 't' });
        const fb = ({ CapHeight: 'cap', LeadingOffset: 'lead', EmboxHeight: 'lead', XHeight: 'x', FixedHeight: 'fix' } as Record<string, TextC['fb']>)[attr(c, 'FirstBaselineOffset', T) ?? ''], fmin = num(attr(c, 'MinimumFirstBaselineOffset', T)); if (fb) tc.fb = fb; if (fmin) tc.fmin = fmin;
        item.c = tc;
        frameOf.set(e.getAttribute('Self')!, { item, story: e.getAttribute('ParentStory') ?? '', prev: e.getAttribute('PreviousTextFrame') ?? 'n', next: e.getAttribute('NextTextFrame') ?? 'n' });
      } else if (item.shape !== 'line') item.c = await content(e, box, k.sx, k.sy);
      out.push({ item, cx });
      // Resmin içine yapıştırılmış nesneler ayrı nesne olarak gelir.
      await shapes(e, M, groups, out);
    }
  }
  /** Yayılımdaki nesneleri sayfalarına dağıtır. */
  async function lay(spread: Element): Promise<{ page: Page; el: Element }[]> {
    const list: Out[] = [];
    await shapes(spread, I, [], list);
    const pages = kids(spread, 'Page').map(el => { const b = nums(el.getAttribute('GeometricBounds')), [x, y] = at(matOf(el), b[1] ?? 0, b[0] ?? 0); return { el, x, y, w: (b[3] ?? doc.w) - (b[1] ?? 0), page: { id: uid(), parent: null, items: [], gv: [], gh: [], hidden: [] } as Page }; });
    if (!pages.length) return [];
    for (const { item, cx } of list) { const p = pages.find(q => cx >= q.x && cx < q.x + q.w) ?? pages.reduce((a, b) => Math.abs(cx - b.x - b.w / 2) < Math.abs(cx - a.x - a.w / 2) ? b : a); item.x -= p.x; item.y -= p.y; p.page.items.push(item); }
    for (const g of kids(spread, 'Guide')) { const p = pages[num(g.getAttribute('PageIndex'))] ?? pages[0]; (g.getAttribute('Orientation') === 'Vertical' ? p.page.gv : p.page.gh).push(num(g.getAttribute('Location'))); }
    return pages;
  }
  const parents: Parent[] = [], parentId = new Map<string, string>();
  for (const m of masters) {
    const pages = (await lay(m)).map(p => p.page), id = uid();
    if (!pages.length) continue;
    parentId.set(m.getAttribute('Self')!, id);
    const blank = (): Page => ({ id: uid(), parent: null, items: [], gv: [], gh: [], hidden: [] });
    parents.push({ id, name: m.getAttribute('NamePrefix') || clean(m.getAttribute('Name') ?? 'A'), pages: facing ? [pages[0], pages[1] ?? blank()] : [pages.at(-1)!] });
  }
  if (parents.length) doc.parents = parents;
  const pages: Page[] = [];
  for (const s of spreads) for (const { page, el } of await lay(s)) {
    page.parent = s.getAttribute('ShowMasterItems') === 'false' ? null : parentId.get(el.getAttribute('AppliedMaster') ?? '') ?? null;
    page.hidden = (el.getAttribute('OverrideList') ?? '').split(/\s+/).map(x => itemOf.get(x)).filter((x): x is string => !!x && parents.some(p => p.pages.some(q => q.items.some(i => i.id === x))));
    pages.push(page);
  }
  if (pages.length) doc.pages = pages;
  // Bizde ilk sayfa tek başına sağdadır; belge çift sayfayla başlıyorsa öne boş sayfa eklenir.
  if (facing && kids(spreads[0], 'Page').length > 1) { doc.pages.unshift({ id: uid(), parent: null, items: [], gv: [], gh: [], hidden: [] }); doc.start = Math.max(0, doc.start - 1); }

  // ---------- metin ----------
  const texts = new Map<string, Element>();
  for (const e of parts('Story')) { const s = kid(e, 'Story'); if (s) texts.set(s.getAttribute('Self')!, s); }
  const paras = (story: Element): Para[] => {
    const out: Para[] = [];
    let cur: Para | null = null, pe: Element | null = null;
    const open = (): Para => { if (cur) return cur; const a = pe ? attrs(pe) : {}; cur = { s: psId.get(pe?.getAttribute('AppliedParagraphStyle') ?? '') ?? defPs, ...(Object.keys(a).length ? { a } : {}), runs: [] }; out.push(cur); return cur; };
    const add = (t: string, like: Omit<Run, 't'>) => { if (t) open().runs.push({ ...like, t }); }, end = () => { open(); cur = null; };
    const walk = (e: Element, like: Omit<Run, 't'>) => {
      for (const c of e.childNodes) {
        if (c.nodeType !== 1) continue;
        const x = c as Element;
        switch (x.tagName) {
          case 'ParagraphStyleRange': { const old = pe; pe = x; walk(x, {}); pe = old; break; }
          case 'CharacterStyleRange': { const a = attrs(x) as Partial<CharA>, id = csId.get(x.getAttribute('AppliedCharacterStyle') ?? ''); walk(x, { ...(id ? { cs: id } : {}), ...(Object.keys(a).length ? { a } : {}) }); break; }
          case 'Content': for (const n of x.childNodes) { if (n.nodeType === 7) { const k = (n as ProcessingInstruction).data.trim(); add(k === '18' ? PAGE_NO : k === '8' ? '\t' : '', like); } else String(n.nodeValue ?? '').split('\u2029').forEach((s, i) => { if (i) end(); add(s.replace(/[\uFEFF\uFFFC\u0003-\u0008]/g, '').replace(/\n/g, BR), like); }); } break;
          case 'Br': end(); break;
          case 'TextVariableInstance': add(/page count|last page/i.test(x.getAttribute('Name') ?? '') ? PAGE_COUNT : x.getAttribute('ResultText') ?? '', like); break;
          case 'Change': if (x.getAttribute('ChangeType') !== 'DeletedText') walk(x, like); break;
          case 'Table': table(x); break;
          case 'Properties': case 'Footnote': case 'Note': case 'Rectangle': case 'TextFrame': case 'Group': case 'Oval': case 'Polygon': case 'GraphicLine': break;
          default: walk(x, like);
        }
      }
    };
    const table = (e: Element) => { const cells = kids(e, 'Cell').map(c => ({ at: (c.getAttribute('Name') ?? '0:0').split(':').map(Number), text: paras(c).map(p => p.runs.map(r => r.t).join('')).join(' ') })), rows = new Map<number, typeof cells>(); for (const c of cells) rows.set(c.at[1], [...rows.get(c.at[1]) ?? [], c]); for (const r of [...rows.keys()].sort((a, b) => a - b)) { add(rows.get(r)!.sort((a, b) => a.at[0] - b.at[0]).map(c => c.text).join('\t'), {}); end(); } };
    walk(story, {});
    for (const p of out) if (!p.runs.length) p.runs.push({ t: '' });
    return out.length ? out : [{ s: defPs, runs: [{ t: '' }] }];
  };
  const stories: Record<string, Story> = {}, seen = new Set<string>(), tables = new Map<string, Item>();
  // ---------- tablolar ----------
  const styleOf = (kind: 'CellStyle' | 'TableStyle') => { const all = new Map<string, Element>(); if (styles) for (const e of styles.getElementsByTagName(kind)) all.set(e.getAttribute('Self')!, e); return (e: Element): Element[] => { const out = [e]; let k = e.getAttribute('Applied' + kind) ?? ''; for (let i = 0; i < 12; i++) { const s = all.get(k) ?? all.get(kind + '/' + k); if (!s || out.includes(s)) break; out.push(s); k = prop(s, 'BasedOn')?.textContent ?? ''; } return out; }; };
  const cellStyles = styleOf('CellStyle'), tableStyles = styleOf('TableStyle');
  /** Metinde yalnızca bir tablo varsa onu verir. */
  const lone = (story: Element): Element | null => { const l = [...story.getElementsByTagName('Table')].filter(t => { for (let p = t.parentElement; p && p !== story; p = p.parentElement) if (p.tagName === 'Cell') return false; return true; }); if (l.length !== 1) return null; for (const c of story.getElementsByTagName('Content')) if (!l[0].contains(c) && c.textContent!.replace(/[\s\uFEFF\uFFFC\u0003-\u0008]/g, '')) return null; return l[0]; };
  function tableItem(e: Element, f: Item): Item | null {
    const rowsE = kids(e, 'Row'), colsE = kids(e, 'Column'), T = tableStyles(e), tc = f.c as TextC, id = uid(), cells: Cell[] = []; if (!rowsE.length || !colsE.length) return null;
    const rows = rowsE.map(r => ({ h: num(r.getAttribute('SingleRowHeight') ?? r.getAttribute('MinimumHeight')), ...(r.getAttribute('AutoGrow') === 'false' ? { fix: true } : {}) })), cols = colsE.map(c => Math.max(1, num(c.getAttribute('SingleColumnWidth'), 40)));
    const head = num(e.getAttribute('HeaderRowCount')), foot = num(e.getAttribute('FooterRowCount'));
    const edge = (c: Element[], side: string, border: boolean): Edge | null => { const own = attr(c, side + 'EdgeStrokeWeight'), w = num(own ?? (border ? attr(T, side + 'BorderStrokeWeight') : null), 1), col = ink(attr(c, side + 'EdgeStrokeColor') ?? (border && own === null ? attr(T, side + 'BorderStrokeColor') : null) ?? 'Color/Black', attr(c, side + 'EdgeStrokeTint') ?? '100'), ty = attr(c, side + 'EdgeStrokeType') ?? ''; return w > 0 && col ? { ink: col, w, dash: /dot/i.test(ty) ? 'dot' : /dash/i.test(ty) ? 'dash' : 'solid' } : null; };
    // Sırayla değişen satır zemini: önce "Start", sonra "End" satırları.
    const band = (r: number): Ink | null => { const a = num(attr(T, 'StartRowFillCount')), b = num(attr(T, 'EndRowFillCount')), n = r - head - num(attr(T, 'SkipFirstAlternatingFillRows')); if (!(a + b) || n < 0 || r >= rows.length - foot - num(attr(T, 'SkipLastAlternatingFillRows'))) return null; const k = n % (a + b) < a ? 'Start' : 'End'; return ink(attr(T, k + 'RowFillColor'), attr(T, k + 'RowFillTint')); };
    for (const x of kids(e, 'Cell')) {
      const [c, r] = (x.getAttribute('Name') ?? '').split(':').map(Number); if (!(c < cols.length && r < rows.length)) continue; const C = cellStyles(x), rs = Math.max(1, num(x.getAttribute('RowSpan'), 1)), cs = Math.max(1, num(x.getAttribute('ColumnSpan'), 1)), sid = uid(), cid = `${id}/${uid()}`;
      const inset = (s: string) => num(attr(C, `Text${s}Inset`) ?? attr(C, `${s}Inset`), 4), fill = attr(C, 'FillColor');
      cells.push({ id: cid, r, c, rs, cs, story: sid, fill: fill === null ? band(r) : ink(fill, attr(C, 'FillTint')), ins: [inset('Top'), inset('Left'), inset('Bottom'), inset('Right')], va: ({ CenterAlign: 'c', BottomAlign: 'b' } as Record<string, Cell['va']>)[attr(C, 'VerticalJustification') ?? ''] ?? 't', e: [edge(C, 'Top', r === 0), edge(C, 'Right', c + cs >= cols.length), edge(C, 'Bottom', r + rs >= rows.length), edge(C, 'Left', c === 0)] });
      stories[sid] = { id: sid, frames: [cid], paras: paras(x) };
    }
    if (!cells.length) return null;
    const w = cols.reduce((a, b) => a + b, 0), h = rows.reduce((a, b) => a + b.h, 0), [it, ir, ib, il] = tc.ins, room = f.h - it - ib - h, dy = it + (tc.va === 'c' ? room / 2 : tc.va === 'b' ? room : 0), al = e.closest('ParagraphStyleRange')?.getAttribute('Justification') ?? '', dx = il + (/Center/.test(al) ? (f.w - il - ir - w) / 2 : /^Right/.test(al) ? f.w - il - ir - w : 0);
    const a = f.rot * Math.PI / 180, ox = dx + w / 2 - f.w / 2, oy = dy + h / 2 - f.h / 2, cx = f.x + f.w / 2 + ox * Math.cos(a) - oy * Math.sin(a), cy = f.y + f.h / 2 + ox * Math.sin(a) + oy * Math.cos(a);
    return { ...f, id, x: cx - w / 2, y: cy - h / 2, w, h, fill: null, stroke: null, r: 0, shape: 'rect', c: { k: 'table', cols, rows, cells } };
  }
  for (const [self, f] of frameOf) {
    if (seen.has(f.story)) continue;
    seen.add(f.story);
    let head = self;
    for (let i = 0; i < 5000; i++) { const p = frameOf.get(head)!.prev; if (p === 'n' || !frameOf.has(p) || p === self) break; head = p; }
    const id = uid(), frames: string[] = [], el = texts.get(f.story), only = el && f.prev === 'n' && f.next === 'n' ? lone(el) : null, made = only && tableItem(only, f.item);
    if (made) { tables.set(f.item.id, made); continue; }
    for (let k = head; frameOf.has(k) && frames.length < 5000; k = frameOf.get(k)!.next) { const it = frameOf.get(k)!.item; if (frames.includes(it.id)) break; frames.push(it.id); (it.c as TextC).story = id; }
    stories[id] = { id, frames, paras: el ? paras(el) : [{ s: defPs, runs: [{ t: '' }] }] };
  }
  // Çerçevenin kendi rengi ya da çizgisi varsa tablonun arkasında kutu olarak kalır.
  if (tables.size) for (const p of [...doc.pages, ...doc.parents.flatMap(q => q.pages)]) p.items = p.items.flatMap(i => { const t = tables.get(i.id); return !t ? [i] : i.fill || i.stroke ? [{ ...i, c: null }, { ...t, wrap: '' as const }] : [t]; });
  doc.stories = stories; doc.assets = assets;
  const { sw: _, ...rest } = doc, text = JSON.stringify(rest);
  doc.sw = sw.filter(s => !unnamed.has(s.id) || text.includes(s.id));
  return { doc, bytes, missing: [...new Set(missing)] };
}

/** Klasör taşındıysa bağlı dosyanın yeni yeri: belge klasörünün adı eski yolda geçiyorsa ("…/pafta/img/a.jpg", belge "…\\pafta"), kalan yol oradan sürer. Üst klasörler de denenir. */
export function moved(dir: string, seg: string[]): string[] {
  const d = dir.split(/[\\/]/), out: string[] = []; for (let k = d.length - 1; k > 0 && k > d.length - 5; k--) { const j = seg.map(s => s.toLowerCase()).lastIndexOf(d[k].toLowerCase(), seg.length - 2); if (j >= 0) out.push([...d.slice(0, k + 1), ...seg.slice(j + 1)].join('\\')); } return out;
}
const near = (v: number, a: number, b: number) => Math.abs(v - a) < 0.01 || Math.abs(v - b) < 0.01;
const decodeURIComponentSafe = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const blend = (c: Element[], k: string) => { for (const e of c) { const v = kid(kid(e, 'TransparencySetting'), 'BlendingSetting')?.getAttribute(k); if (v !== null && v !== undefined) return v; } return null; };
/** Dönüşümü ölçek, düşey ayna ve dönüşe ayırır (eğiklik atılır). */
export function split(m: Mat): { sx: number; sy: number; rot: number; flip: boolean } {
  const sx = Math.hypot(m[0], m[1]) || 1e-6, det = m[0] * m[3] - m[1] * m[2];
  return { sx, sy: Math.abs(det) / sx, rot: Math.round(Math.atan2(m[1], m[0]) * 180 / Math.PI * 1e4) / 1e4, flip: det < 0 };
}
function labRgb([L, a, b]: number[]): number[] {
  const y = (L + 16) / 116, f = (t: number) => t > 6 / 29 ? t ** 3 : 3 * (6 / 29) ** 2 * (t - 4 / 29), X = 0.9642 * f(y + a / 500), Y = f(y), Z = 0.8249 * f(y - b / 200);
  return [3.1339 * X - 1.6169 * Y - 0.4906 * Z, -0.9788 * X + 1.9161 * Y + 0.0335 * Z, 0.0719 * X - 0.229 * Y + 1.4052 * Z].map(v => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
}
