// Derlenmiş uygulamada INDD/IDML dosyalarını açar, PDF ve ekran görüntüsü yazar. Uygulama 9335 CDP kapısıyla açık olmalı (e2e/app.mjs gibi).
// node e2e/indd.mjs <çıktı klasörü> <dosya>...   Verilen dosyalar yalnızca okunur.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
const [out, ...files] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const b = await chromium.connectOverCDP('http://127.0.0.1:9335'), p = b.contexts()[0].pages()[0], errors = []; p.on('pageerror', e => errors.push(e.message)); const log = [];
for (const f of files) {
  const t0 = Date.now(), n = join(out, basename(f).replace(/\.[^.]+$/, ''));
  try {
    await p.evaluate(async q => { if (stp.s.doc) stp.s.markSaved(stp.s.doc); await stp.openPath(q); await stp.ready(); }, f); const ms = Date.now() - t0;
    const r = await p.evaluate(async () => { const d = stp.s.doc, k = {}; for (const i of stp.E.issues()) (k[i.k] ??= []).push(i.text.slice(0, 60)); const pdf = await stp.pdfNow({ bleed: false, marks: false }); let s = ''; for (let i = 0; i < pdf.length; i += 32768) s += String.fromCharCode(...pdf.subarray(i, i + 32768)); return { name: stp.s.name, pages: d.pages.length, count: Object.fromEntries(Object.entries(k).map(([a, v]) => [a, v.length])), font: k.font, missing: k.missing, overset: k.overset?.slice(0, 12), pdf: btoa(s) }; });
    writeFileSync(n + '.pdf', Buffer.from(r.pdf, 'base64')); delete r.pdf; await p.waitForTimeout(400); await p.screenshot({ path: n + '.png' }); log.push({ file: basename(f), ms, ...r });
  } catch (e) { log.push({ file: basename(f), error: String(e).slice(0, 400) }); }
}
await p.evaluate(() => { if (stp.s.doc) stp.s.markSaved(stp.s.doc); }); writeFileSync(join(out, 'rapor.json'), JSON.stringify({ log, errors }, null, 1)); console.log(JSON.stringify({ log, errors })); await b.close();
