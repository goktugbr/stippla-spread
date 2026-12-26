// INDD dosyalarını IDML paketine çevirir. Okuyucunun kaynağı ve sürümü: tools/indd.
import Work from './inddworker?worker';
export interface Indd { idml: Uint8Array; warnings: string[]; previews: Map<string, Uint8Array> } // önizleme: bağlı dosyası bulunamayan görselin belgede duran küçük kopyası
export function readIndd(data: Uint8Array): Promise<Indd> {
  return new Promise<Uint8Array>((ok, no) => {
    const w = new Work(); w.onmessage = (m: MessageEvent<{ out?: Uint8Array; error?: string }>) => { w.terminate(); m.data.out ? ok(m.data.out) : no(new Error(m.data.error)); }; w.onerror = e => { w.terminate(); no(new Error(e.message)); }; w.postMessage(data);
  }).then(unpackIndd);
}
export function unpackIndd(b: Uint8Array): Indd {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), text = new TextDecoder(); let o = 0; const next = () => { const n = v.getUint32(o, true), p = b.subarray(o + 4, o + 4 + n); o += 4 + n; return p; };
  const idml = next(), warnings = text.decode(next()).split('\n').filter(Boolean), previews = new Map<string, Uint8Array>(); while (o < b.length) { const ids = text.decode(next()), d = next(); for (const id of ids.split(' ')) previews.set(id, d); } return { idml, warnings, previews };
}
