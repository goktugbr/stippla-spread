// Belge modeli. Bütün ölçüler nokta (pt, 1/72 inç); belge değişmezdir, her düzenleme yeni nesne üretir.
export type Unit = 'mm' | 'cm' | 'in' | 'pt' | 'px';
export type Mat = [number, number, number, number, number, number];
export interface Box { x: number; y: number; w: number; h: number }

export interface Swatch { id: string; name: string; mode: 'cmyk' | 'rgb'; v: number[] } // cmyk 0-100, rgb 0-255
export interface Ink { s: string; t: number } // renk örneği + ton (0-100)

export type Align = 'l' | 'c' | 'r' | 'j' | 'jj';
export interface Tab { x: number; a: 'l' | 'c' | 'r' | 'd'; lead: string }
/** Karakter özellikleri. */
export interface CharA {
  font: string; style: string; size: number; lead: number; // lead 0 = otomatik (%120)
  track: number; shift: number; sx: number; ink: Ink; caps: '' | 'upper' | 'small'; pos: '' | 'sup' | 'sub';
  under: boolean; strike: boolean; liga: boolean; lang: string;
}
/** Paragraf özellikleri. */
export interface ParaA {
  align: Align; il: number; ir: number; first: number; before: number; after: number; hyph: boolean; grid: boolean;
  list: '' | 'bullet' | 'num'; bullet: string; numStart: number; tabs: Tab[]; keep: boolean; brk: '' | 'col' | 'frame';
  rule: number; // paragraf altı çizgi kalınlığı, 0 = yok
}
export type Attr = CharA & ParaA;
export type PA = Partial<Attr>;
export interface Style { id: string; name: string; base: string | null; a: PA }

export interface Run { t: string; cs?: string; a?: Partial<CharA> }
export interface Para { s: string; a?: PA; runs: Run[] }
export interface Story { id: string; paras: Para[]; frames: string[]; toc?: { styles: string[]; title: string } }

export interface TextC { k: 'text'; story: string; cols: number; gut: number; ins: [number, number, number, number]; va: 't' | 'c' | 'b'; fb?: 'cap' | 'lead' | 'x' | 'fix'; fmin?: number } // ins: üst, sol, alt, sağ; fb: ilk satırın üst kenara uzaklığı (yoksa harf üst çıkıntısı), fmin: en az
/** of: çizim dosyadaki hâliyle 1:of ölçeğinde. İçerik çerçeveye göre: x, y sol üst köşe; sx, sy doğal boyuta göre ölçek; rot derece (merkez etrafında). */
export interface ImgC { k: 'img'; asset: string; pg: number; x: number; y: number; sx: number; sy: number; rot: number; of?: number }
/** Hücre kenarları: üst, sağ, alt, sol. */
export interface Edge { ink: Ink; w: number; dash: Dash }
export interface Cell { id: string; r: number; c: number; rs: number; cs: number; story: string; fill: Ink | null; ins: TextC['ins']; va: TextC['va']; e: [Edge | null, Edge | null, Edge | null, Edge | null] }
export interface TableC { k: 'table'; cols: number[]; rows: { h: number; fix?: boolean }[]; cells: Cell[] } // cells[].ins çerçevedeki sırayla; h: en az yükseklik; fix: metne göre büyümez
export type Shape = 'rect' | 'ellipse' | 'line' | 'path';
/** 0-1 arası kutuya göre: [x, y, girişX, girişY, çıkışX, çıkışY] × nokta. */
export interface Sub { closed: boolean; p: number[] }
export type Dash = 'solid' | 'dash' | 'dot';
export interface Item {
  id: string; name?: string; layer: string; g: string[]; shape: Shape; subs?: Sub[];
  x: number; y: number; w: number; h: number; rot: number; fx: boolean; fy: boolean;
  fill: Ink | null; stroke: Ink | null; sw: number; dash: Dash; al: 'c' | 'i' | 'o'; r: number; arrow: [boolean, boolean];
  o: number; mul: boolean; lock: boolean; hide: boolean; wrap: '' | 'box' | 'shape'; woff: number; c: TextC | ImgC | TableC | null;
  cap?: string; // bu metin, kimliği verilen nesnenin alt yazısı: onunla taşınır
  from?: string; // ana sayfadan koparıldıysa oradaki kimlik
}
export interface Page { id: string; parent: string | null; items: Item[]; gv: number[]; gh: number[]; hidden: string[] }
/** Ana sayfa: karşılıklı düzende [sol, sağ], değilse [tek]. */
export interface Parent { id: string; name: string; pages: Page[] }
export interface Layer { id: string; name: string; on: boolean; lock: boolean; color: string }
export interface AssetInfo { name: string; mime: string; w: number; h: number; px: number; py: number; pages: number; low?: true; path?: string; mt?: number } // low: bağlı dosya bulunamadı, belgedeki küçük önizleme duruyor; path: diskteki asıl dosya, mt: alındığı andaki değişme zamanı (ms); w,h doğal boyut (pt); px,py piksel (PDF'te 0)
export interface Doc {
  v: 1; w: number; h: number; facing: boolean; start: number; unit: Unit; bleed: number;
  m: { t: number; b: number; i: number; o: number }; cols: number; gut: number;
  base: { start: number; step: number };
  pages: Page[]; parents: Parent[]; stories: Record<string, Story>; ps: Style[]; cs: Style[]; sw: Swatch[]; layers: Layer[]; assets: Record<string, AssetInfo>;
}
let n = 0;
export const uid = () => (Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 6));
export const PAGE_NO = '\uE010', PAGE_COUNT = '\uE011', FIG = '\uE012', BR = '\u2028';
