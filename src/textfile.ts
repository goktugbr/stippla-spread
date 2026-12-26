// Metin dosyaları: düz metin ve DOCX (başlıklar, kalın, italik, listeler).
import { strFromU8, unzipSync } from 'fflate';
import type { Doc, Para, Run } from './types';
import { fonts } from './fonts';
import { paraAttr } from './attrs';
import { BR } from './types';
export function decode(b: Uint8Array): string { if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1254').decode(b); } }
export const plainParas = (d: Doc, t: string): Para[] => t.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map(x => ({ s: d.ps[0].id, runs: [{ t: x }] }));
export function docx(d: Doc, data: Uint8Array): Para[] {
  const z = unzipSync(data), raw = z['word/document.xml']; if (!raw) throw new Error('format'); const x = new DOMParser().parseFromString(strFromU8(raw), 'application/xml'), body = d.ps[0].id, id = (n: string) => d.ps.find(s => s.id === n)?.id ?? body, out: Para[] = [];
  const names = new Map<string, string>(); if (z['word/styles.xml']) for (const s of new DOMParser().parseFromString(strFromU8(z['word/styles.xml']), 'application/xml').getElementsByTagName('w:style')) names.set(s.getAttribute('w:styleId') ?? '', (s.getElementsByTagName('w:name')[0]?.getAttribute('w:val') ?? '').toLowerCase());
  for (const p of x.getElementsByTagName('w:p')) {
    const sid = p.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') ?? '', nm = names.get(sid) ?? sid.toLowerCase(), lv = +(nm.match(/heading (\d)/)?.[1] ?? 0), s = nm === 'title' ? id('title') : lv === 1 ? id('h1') : lv > 1 ? id('h2') : nm.includes('caption') ? id('caption') : body, pa = paraAttr(d, { s, runs: [] }), runs: Run[] = [];
    for (const r of p.getElementsByTagName('w:r')) { let t = ''; for (const c of r.children) { if (c.tagName === 'w:t') t += c.textContent; else if (c.tagName === 'w:tab') t += '\t'; else if (c.tagName === 'w:br' && c.getAttribute('w:type') !== 'page') t += BR; } if (!t) continue; const pr = r.getElementsByTagName('w:rPr')[0], on = (n: string) => { const e = pr?.getElementsByTagName(n)[0]; return !!e && !['0', 'false', 'none'].includes(e.getAttribute('w:val') ?? ''); }; let st = pa.style; if (on('w:b') && s === body) st = fonts.toggled(pa.font, st, 'bold') ?? st; if (on('w:i')) st = fonts.toggled(pa.font, st, 'italic') ?? st; runs.push({ t, ...(st !== pa.style || on('w:u') ? { a: { ...(st !== pa.style ? { style: st } : {}), ...(on('w:u') ? { under: true } : {}) } } : {}) }); }
    const li = p.getElementsByTagName('w:numPr').length > 0; out.push({ s, ...(li && s === body ? { a: { list: 'bullet', il: 12, first: -12 } } : {}), runs: runs.length ? runs : [{ t: '' }] });
  } return out;
}
