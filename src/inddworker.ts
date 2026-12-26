// INDD → IDML dönüşümü ayrı iş parçacığında çalışır; bozuk dosya arayüzü etkilemez.
import url from './wasm/indd.wasm?url';
interface Reader { memory: WebAssembly.Memory; alloc(n: number): number; convert(at: number, n: number): number; output(): number }
self.onmessage = async (m: MessageEvent<Uint8Array>) => {
  try {
    const { instance } = await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {}), x = instance.exports as unknown as Reader, d = m.data, at = x.alloc(d.length);
    new Uint8Array(x.memory.buffer, at, d.length).set(d); const n = x.convert(at, d.length), out = new Uint8Array(x.memory.buffer, x.output(), Math.abs(n)).slice(); if (n < 0) throw new Error(new TextDecoder().decode(out));
    self.postMessage({ out }, { transfer: [out.buffer] });
  } catch (e) { self.postMessage({ error: String(e) }); }
};
