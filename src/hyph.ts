import createHyphenator from 'hyphen';
import gb from 'hyphen/patterns/en-gb';
import de from 'hyphen/patterns/de-1996';
/** Türkçe hece kuralı: her hecede bir ünlü vardır, ünlüden önceki tek ünsüz onunla yeni heceye geçer (kont-rol, sa-at). */
const tr = (w: string) => { let out = '', seen = false; for (let i = 0; i < w.length; i++) { const v = V.test(w[i]), next = i + 1 < w.length && V.test(w[i + 1]); if (seen && (v ? V.test(w[i - 1]) : next)) out += '\u00AD'; if (v) seen = true; out += w[i]; } return out; }, V = /[aeıioöuüâîû]/;
const mk = (p: unknown) => (createHyphenator as (p: unknown, o: object) => (t: string) => string)(p, { hyphenChar: '\u00AD', minWordLength: 5 });
const L: Record<string, (t: string) => string> = { tr }, src: Record<string, unknown> = { en: gb, de }, cache = new Map<string, number[]>();
/** Kelimenin bölünebileceği yerler (karakter sayısı); baştan 2, sondan 3 harf korunur. */
export function hyphenate(word: string, lang: string): number[] {
  if (!src[lang] && !L[lang] || word.length < 5) return []; const k = lang + word; let r = cache.get(k); if (r) return r;
  const f = L[lang] ??= mk(src[lang]), low = word.toLocaleLowerCase(lang), out: number[] = []; let n = 0; if (low.length === word.length) for (const c of f(low)) c === '\u00AD' ? n >= 2 && n <= word.length - 3 && out.push(n) : n += c.length;
  if (cache.size > 20000) cache.clear(); cache.set(k, r = out); return r;
}
