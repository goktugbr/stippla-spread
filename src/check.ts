// Ön kontrol: taşan metin, eksik yazı tipi, düşük çözünürlük, boş çerçeve.
import type { AssetInfo, Doc, ImgC } from './types';
import { isImg, isText, layout, where } from './doc';
import { fonts } from './fonts';
import { paraAttr, runAttr } from './attrs';
export const effective = (a: AssetInfo | undefined, c: ImgC) => a?.px ? a.px / (a.w * Math.max(Math.abs(c.sx), Math.abs(c.sy))) * 72 : 0;
export interface Issue { k: 'overset' | 'font' | 'ppi' | 'missing' | 'stale'; id?: string; pi?: number; par?: string; text: string }
export function check(d: Doc, has: (id: string) => boolean, stale: Set<string> = new Set()): Issue[] {
  const out: Issue[] = [], miss = new Map<string, string>(); for (const st of Object.values(d.stories)) { const last = st.frames.at(-1), w = last && where(d, last); if (!w) continue; const over = layout(d, st.id).over; if (over >= 0) out.push({ k: 'overset', id: last, pi: w.pi, par: w.par?.id, text: st.paras.map(p => p.runs.map(r => r.t).join('')).join(' ').slice(Math.max(0, over), over + 40) }); for (const p of st.paras) { const pa = paraAttr(d, p); for (const r of p.runs) { const a = runAttr(d, p, r, pa); if (r.t && !fonts.has(a.font) && !miss.has(a.font)) miss.set(a.font, w.it.id); } } }
  for (const [f, id] of miss) { const w = where(d, id)!; out.push({ k: 'font', id, pi: w.pi, par: w.par?.id, text: f }); }
  d.pages.forEach((p, pi) => p.items.forEach(i => { if (!isImg(i) || i.hide) return; const a = d.assets[i.c.asset]; if (!a || !has(i.c.asset)) out.push({ k: 'missing', id: i.id, pi, text: a?.name ?? '' }); else if (stale.has(i.c.asset)) out.push({ k: 'stale', id: i.id, pi, text: a.name }); else if (a.low) out.push({ k: 'missing', id: i.id, pi, text: a.name }); else { const e = effective(a, i.c); if (e && e < 120) out.push({ k: 'ppi', id: i.id, pi, text: `${a.name} · ${Math.round(e)} ppi` }); } })); void isText; return out;
}
