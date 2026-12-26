// Headless screenshot of the game (never opens a visible window). Usage: node tools/shot.mjs "<query>" out.png [w h waitMs]
import { chromium } from 'playwright-core';
const [q = '', out = '/tmp/shot.png', w = '1600', h = '900', wait = '2500'] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader=false'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
page.on('response', r => { if (r.status() >= 400) logs.push('[http ' + r.status() + '] ' + r.url()); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
const url = `http://127.0.0.1:5199/?${q}`;
await page.goto(url);
const t0 = Date.now();
await page.waitForFunction(() => window.__game && (window.__game.ready || window.__game.error), null, { timeout: 120000 }).catch(() => logs.push('TIMEOUT waiting ready'));
if (process.env.EVAL) logs.push('[eval] ' + JSON.stringify(await page.evaluate(process.env.EVAL).catch(e => String(e))));
await page.waitForTimeout(+wait);
const info = await page.evaluate(() => ({ err: window.__game?.error, frames: window.__game?.frames, nodes: window.__game?.terrain?.nodeCount, calls: window.__game?.renderer?.info?.render?.calls, tris: window.__game?.renderer?.info?.render?.triangles, extra: window.__game?.debug }));
await page.screenshot({ path: out });
console.log(JSON.stringify({ ...info, loadMs: Date.now() - t0 }));
for (const l of logs.slice(0, 40)) console.log(l.slice(0, +(process.env.LOGLEN || 400)));
await browser.close();
