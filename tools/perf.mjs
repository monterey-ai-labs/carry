// Frame-time check at Retina scale: node tools/perf.mjs <hole> <quality> [w h dsf]
import { chromium } from 'playwright-core';
const [hole = '18', quality = 'High', w = '1512', h = '945', dsf = '2'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dsf });
await page.addInitScript((q) => localStorage.setItem('carry.settings.v1', JSON.stringify({ quality: q })), quality);
await page.goto(`http://127.0.0.1:5199/?hole=${hole}${process.env.EXTRA || ""}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.evaluate((q) => window.__game.applyQuality?.(q), quality);
if (process.env.PEVAL) await page.evaluate(process.env.PEVAL);
await page.waitForTimeout(2500);
const r = await page.evaluate(() => new Promise((res) => {
  const ts = []; let last = performance.now();
  const f = () => { const n = performance.now(); ts.push(n - last); last = n; if (ts.length < 240) requestAnimationFrame(f); else res(ts); };
  requestAnimationFrame(f);
}));
r.sort((a, b) => a - b);
const med = r[r.length >> 1], p90 = r[Math.floor(r.length * 0.9)];
const px = await page.evaluate(() => { const c = document.querySelector('canvas'); return [c.width, c.height]; });
console.log(`hole ${hole} ${quality} canvas ${px.join('x')} median ${med.toFixed(1)} ms (${(1000 / med).toFixed(0)} fps) p90 ${p90.toFixed(1)} ms`);
const cpu = await page.evaluate(() => { const c = (window.__cpu || []).slice(-150).sort((a, b) => a - b); return c.length ? c[c.length >> 1].toFixed(1) : null; });
if (cpu) console.log('  js render call median', cpu, 'ms');
await browser.close();
