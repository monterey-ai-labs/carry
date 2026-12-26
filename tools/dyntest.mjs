import { chromium } from 'playwright-core';
// dynamic resolution check on a Retina-like page (deviceScaleFactor 2): pixel ratio should step down from 1.5 while frames are slow
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(`http://127.0.0.1:5199/?hole=${process.argv[2] || 18}&dynres`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(3200);
  console.log(await page.evaluate(() => { const c = document.querySelector('canvas'); return `pr ${window.__dyn.pr} max ${window.__dyn.max} canvas ${c.width}x${c.height}`; }));
}
console.log('ERR', errs.length); await browser.close();
