// Biçem zinciri: varsayılan < paragraf biçemi (üst biçemler dahil) < paragraf < karakter biçemi < karakter.
import type { Attr, Doc, PA, Para, Run, Style } from './types';
export const BASE: Attr = {
  font: 'Inter', style: 'Regular', size: 10, lead: 0, track: 0, shift: 0, sx: 100, ink: { s: 'black', t: 100 }, caps: '', pos: '', under: false, strike: false, liga: true, lang: 'en',
  align: 'l', il: 0, ir: 0, first: 0, before: 0, after: 0, hyph: false, grid: false, list: '', bullet: '•', numStart: 0, tabs: [], keep: false, brk: '', rule: 0,
};
export const CHAR_KEYS = ['font', 'style', 'size', 'lead', 'track', 'shift', 'sx', 'ink', 'caps', 'pos', 'under', 'strike', 'liga', 'lang'] as const;
const chains = new WeakMap<Style[], Map<string, PA>>();
export function styleAttr(list: Style[], id: string | null | undefined): PA {
  if (!id) return {}; let m = chains.get(list); if (!m) chains.set(list, m = new Map()); const c = m.get(id); if (c) return c;
  const seen = new Set<string>(), parts: PA[] = []; let s = list.find(x => x.id === id); while (s && !seen.has(s.id)) { seen.add(s.id); parts.unshift(s.a); const b: string | null = s.base; s = list.find(x => x.id === b); }
  const r = Object.assign({}, ...parts) as PA; m.set(id, r); return r;
}
export const paraAttr = (d: Pick<Doc, 'ps'>, p: Para): Attr => ({ ...BASE, ...styleAttr(d.ps, p.s), ...p.a });
export const runAttr = (d: Pick<Doc, 'ps' | 'cs'>, p: Para, r: Run | undefined, pa = paraAttr(d, p)): Attr => r && (r.cs || r.a) ? { ...pa, ...styleAttr(d.cs, r.cs), ...r.a } : pa;
export const leadOf = (a: Attr) => a.lead || a.size * 1.2;
