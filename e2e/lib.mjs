// Ortak: Chrome'u açar, sayfa hatalarını toplar.
import { chromium } from 'playwright-core';
export async function start({ theme = 'dark', lang = 'en', width = 1440, height = 900 } = {}) {
  const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width, height }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage(), errors = [];
  p.on('pageerror', e => errors.push('page: ' + e.message + '\n' + (e.stack ?? '').split('\n').slice(1, 4).join('\n')));
  p.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await p.addInitScript(([t, l]) => { if (!localStorage.getItem('stippla-spread-prefs')) localStorage.setItem('stippla-spread-prefs', JSON.stringify({ theme: t, lang: l })); }, [theme, lang]);
  p.setDefaultTimeout(5000);
  await p.goto(process.env.URL ?? 'http://localhost:5197/'); await p.waitForSelector('.home'); await p.waitForTimeout(400);
  return { b, p, errors };
}
