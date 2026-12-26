import type { Doc, Ink, Swatch } from './types';
/** CMYK → ekran: tipik kuşe baskıya yakın bir eğri (PDF.js, Apache-2.0). */
export function cmyk(c: number, m: number, y: number, k: number): [number, number, number] {
  if (!c && !m && !y) { const v = Math.round(255 - 229 * k); return [v, v, v]; }
  const r = 255 + c * (-4.387332384609988 * c + 54.48615194189176 * m + 18.82290502165302 * y + 212.25662451639585 * k - 285.2331026137004) + m * (1.7149763477362134 * m - 5.6096736904047315 * y - 17.873870861415444 * k - 5.497006427196366) + y * (-2.5217340131683033 * y - 21.248923337353073 * k + 17.5119270841813) + k * (-21.86122147463605 * k - 189.48180835922747);
  const g = 255 + c * (8.841041422036149 * c + 60.118027045597366 * m + 6.871425592049007 * y + 31.159100130055922 * k - 79.2970844816548) + m * (-15.310361306967817 * m + 17.575251261109482 * y + 131.35250912493976 * k - 190.9453302588951) + y * (4.444339102852739 * y + 9.8632861493405 * k - 24.86741582555878) + k * (-20.737325471181034 * k - 187.80453709719578);
  const b = 255 + c * (0.8842522430003296 * c + 8.078677503112928 * m + 30.89978309703729 * y - 0.23883238689178934 * k - 14.183576799673286) + m * (10.49593273432072 * m + 63.02378494754052 * y + 50.606957656360734 * k - 112.23884253719248) + y * (0.03296041114873217 * y + 115.60384449646641 * k - 193.58209356861505) + k * (-22.33816807309886 * k - 180.12613974708367);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v))); return [f(r), f(g), f(b)];
}
export const rgbOf = (s: Swatch, t = 100): [number, number, number] => { const k = t / 100; if (s.mode === 'cmyk') return cmyk(s.v[0] / 100 * k, s.v[1] / 100 * k, s.v[2] / 100 * k, s.v[3] / 100 * k); return s.v.map(v => Math.round(255 - (255 - v) * k)) as [number, number, number]; };
export const swatch = (d: Pick<Doc, 'sw'>, id: string) => d.sw.find(s => s.id === id) ?? d.sw[0];
export const css = (d: Pick<Doc, 'sw'>, i: Ink) => `rgb(${rgbOf(swatch(d, i.s), i.t).join(' ')})`;
export const hex = (s: Swatch) => '#' + rgbOf(s).map(v => v.toString(16).padStart(2, '0')).join('');
export function pdfInk(d: Pick<Doc, 'sw'>, i: Ink, stroke: boolean): string { const s = swatch(d, i.s), f = (v: number) => String(+v.toFixed(4)); if (s.mode === 'cmyk') return s.v.map(v => f(v / 100 * i.t / 100)).join(' ') + (stroke ? ' K' : ' k'); return s.v.map(v => f((255 - (255 - v) * i.t / 100) / 255)).join(' ') + (stroke ? ' RG' : ' rg'); }
export const hexRgb = (h: string): number[] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const toCmyk = (r: number, g: number, b: number): number[] => { const k = 1 - Math.max(r, g, b) / 255; return k >= 1 ? [0, 0, 0, 100] : [r, g, b].map(v => Math.round((1 - v / 255 - k) / (1 - k) * 100)).concat(Math.round(k * 100)); };
