// Holes tab with yardage-book diagrams: open the tab and screenshot it (plus a big crop of three diagrams).
import { chromium } from 'playwright-core';
const out = process.argv[2] || '/tmp/holes';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('http://127.0.0.1:5199/');
await page.waitForFunction(() => window.__game?.ready && window.__game.game.state === 'menu', null, { timeout: 120000 });
const t0 = Date.now(); await page.click('[data-tab=holes]'); console.log('DRAW_MS', Date.now() - t0);
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}_tab.png` });
const urls = await page.evaluate(() => [...document.querySelectorAll('canvas.hd')].map(c => c.toDataURL('image/png')));
const fs = await import('fs'); urls.forEach((u, i) => fs.writeFileSync(`${out}_d${i + 1}.png`, Buffer.from(u.split(',')[1], 'base64')));
console.log('ERRORS', errs.length, errs.slice(0, 3));
await browser.close();
