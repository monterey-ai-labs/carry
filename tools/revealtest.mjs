// When does the loading card lift, and what does the first revealed frame look like? node tools/revealtest.mjs <out.png>
import { chromium } from 'playwright-core';
const out = process.argv[2] || '/tmp/reveal.png';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }); const errs = []; page.on('pageerror', e => errs.push(e.message));
const t0 = Date.now();
await page.goto('http://127.0.0.1:5199/');
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 }); const tr = Date.now() - t0;
await page.waitForFunction(() => window.__game?.revealed, null, { timeout: 60000 }); const tv = Date.now() - t0;
await page.waitForTimeout(400); await page.screenshot({ path: out });
console.log('ready ms', tr, 'revealed ms', tv, 'ERR', errs);
await browser.close();
