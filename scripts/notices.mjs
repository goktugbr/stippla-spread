// Programla birlikte dağıtılan açık kaynak parçaların listesini ve lisans metinlerini yazar:
//   node scripts/notices.mjs   → public/licences/THIRD-PARTY-NOTICES.txt
// Paket sürümü değişince yeniden çalıştır. cargo gerekir.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), extra = join(root, 'scripts/licences'), read = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim();
const FILE = /^(licen[cs]e|copying|copyright|notice|unlicense)/i, texts = d => existsSync(d) ? readdirSync(d).filter(f => FILE.test(f) && !/\.spdx$/.test(f) && statSync(join(d, f)).isFile()).sort().map(f => read(join(d, f))) : [];
// Paketin içinde lisans dosyası yoksa kaynağındaki metin (scripts/licences).
const own = { '@tauri-apps/plugin-dialog': 'tauri-plugin.txt', 'alloc-stdlib': 'alloc-stdlib.txt', 'webview2-com': 'webview2-com.txt', 'webview2-com-macros': 'webview2-com.txt', 'webview2-com-sys': 'webview2-com.txt' };
// Lisans seçilebiliyorsa ve MIT dosyası varsa yalnızca o yazılır.
const pick = (d, name, licence) => { const mit = /\bOR\b|\//i.test(licence) && !/ AND /.test(licence) && existsSync(d) ? readdirSync(d).filter(f => /^licen[cs]e.*mit/i.test(f)) : []; const t = mit.length ? mit.map(f => read(join(d, f))) : texts(d); return t.length || !own[name] ? t : [read(join(extra, own[name]))]; };
const out = [], seen = new Map(), missing = [];
function add(group, list) {
  out.push('', '='.repeat(78), group, '='.repeat(78));
  for (const p of list) out.push(`- ${`${p.name} ${p.version}`.trim()} (${p.licence})${p.url ? ' ' + p.url : ''}`);
  for (const p of list) { if (!p.texts.length) missing.push(`${p.name} ${p.version} (${p.licence})`); for (const t of p.texts) { const k = t.replace(/\s+/g, ' ').toLowerCase(), e = seen.get(k) ?? { t, who: [] }; e.who.push(`${p.name} ${p.version}`.trim()); seen.set(k, e); } }
}
// npm: pakete giren bağımlılıklar. @napi-rs/canvas yalnızca Node içindir, uygulamaya girmez.
const npm = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;
add('npm packages', Object.entries(npm).filter(([k, v]) => k && !v.dev && !v.devOptional && !v.optional && !k.includes('@napi-rs/')).map(([k]) => {
  const d = join(root, k), j = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')), url = (typeof j.repository === 'string' ? j.repository : j.repository?.url ?? j.homepage ?? '').replace(/^git\+/, '').replace(/^(github:)?(?=[\w-]+\/[\w.-]+$)/, 'https://github.com/').replace(/\.git$/, '');
  return { name: j.name, version: j.version, licence: j.license, url, texts: pick(d, j.name, j.license) };
}));
const named = (name, version, licence, url, file) => ({ name, version, licence, url, texts: [read(file)] });
add('Parts inside those packages', [
  named('HarfBuzz', '', 'Old MIT', 'https://github.com/harfbuzz/harfbuzz', join(extra, 'harfbuzz.txt')),
  named('Hyphenation patterns, British English', '', 'MIT', 'https://www.hyphenation.org/tex', join(extra, 'hyph-en-gb.txt')),
  named('Hyphenation patterns, German', '', 'MIT', 'https://www.hyphenation.org/tex', join(extra, 'hyph-de-1996.txt')),
  ...['wasm', 'iccs', 'standard_fonts', 'cmaps'].flatMap(d => readdirSync(join(root, 'public/pdfjs', d)).filter(f => FILE.test(f)).map(f => named(f === 'LICENSE_LIBERATION' ? 'Liberation Sans 2.1.5' : `pdfjs/${d} ${f.replace(/^LICENSE_?/, '')}`.trim(), '', f === 'LICENSE_LIBERATION' ? 'OFL-1.1' : 'see text', '', join(root, 'public/pdfjs', d, f)))),
]);
add('Windows installer and web view', [named('Microsoft WebView2 loader', '', 'BSD-3-Clause', 'https://aka.ms/webview2', join(extra, 'webview2-sdk.txt')), named('NSIS (installer)', '', 'zlib/libpng', 'https://nsis.sourceforge.io', join(extra, 'nsis.txt'))]);
add('Icons', [named('Interface icons that follow Feather, Lucide and Tabler Icons', '', 'MIT and ISC', '', join(extra, 'icons.txt'))]);
add('Fonts', readdirSync(join(root, 'public/fonts')).filter(f => f.startsWith('OFL-')).map(f => named(f.slice(4, -4), '', 'OFL-1.1', '', join(root, 'public/fonts', f))));
const mpl = read(join(extra, 'mpl-2.0.txt'));
// Rust: Windows kabuğu ve INDD okuyucu.
const crates = (dir, target) => {
  const run = a => execFileSync('cargo', a, { cwd: join(root, dir), encoding: 'utf8', maxBuffer: 1 << 28 }), meta = new Map(JSON.parse(run(['metadata', '--locked', '--format-version', '1', '--filter-platform', target])).packages.map(p => [`${p.name} v${p.version}`, p]));
  return [...new Set(run(['tree', '--locked', '--target', target, '-e', 'normal', '--prefix', 'none', '-f', '{p}']).split('\n').map(l => l.split(' ').slice(0, 2).join(' ')).filter(Boolean))].sort().map(k => meta.get(k)).filter(p => p && !/^(stippla-spread|spread-indd)$/.test(p.name)).map(p => { const d = dirname(p.manifest_path); let t = pick(d, p.name, p.license); if (!t.length && p.license === 'MPL-2.0') t = [mpl]; if (p.name === 'indd') t = [read(join(root, 'tools/indd/LICENSE-indd-utils'))]; return { name: p.name, version: p.version, licence: p.license, url: p.repository, texts: t }; });
};
add('Rust crates', [...crates('src-tauri', 'x86_64-pc-windows-msvc'), ...crates('tools/indd', 'wasm32-unknown-unknown')]);
out.push('', '='.repeat(78), 'Licence texts', '='.repeat(78));
for (const { t, who } of seen.values()) out.push('', '-'.repeat(78), 'Applies to: ' + [...new Set(who)].join(', '), '-'.repeat(78), t);
writeFileSync(join(root, 'public/licences/THIRD-PARTY-NOTICES.txt'), `Stippla Spread: third-party notices\n\nStippla Spread is licensed under GPL-3.0-or-later (see LICENSE). It contains the open source parts below, each under its own licence.\nThe source of every part is at the address next to its name. The code of these parts was not changed.\nWhere a part offers a choice of licences, any of them may be used.\n${out.join('\n')}\n`);
console.log(`${seen.size} metin; metni olmayan ${missing.length}:\n${missing.join('\n')}`);
