// Plays holes with real Space presses at the caddie's green mark and saves a contact sheet row per shot:
// aim, top of the swing, 1 s into flight, landing, rest. node tools/playsheet.mjs <holes a-b> <outdir>
import { chromium } from 'playwright-core';
import fs from 'fs';
const [holes = '1-1', out = '/tmp/playsheet'] = process.argv.slice(2);
const [h0, h1] = holes.split('-').map(Number); fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await page.goto(`http://127.0.0.1:5199/?hole=${h0}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
const st = () => page.evaluate(() => window.__game.game.state);
const snap = async (n) => page.screenshot({ path: `${out}/${n}.jpg`, type: 'jpeg', quality: 72 });
for (let h = h0; h <= (h1 || h0); h++) {
  for (let k = 0; k < 10; k++) {
    await page.waitForFunction(() => ['aim', 'card', 'done', 'preview'].includes(window.__game.game.state), null, { timeout: 120000 });
    await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); });
    if (await st() !== 'aim') break;
    await page.waitForFunction(() => window.__game.game.caddie?.done, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(600);
    const tag = `h${String(h).padStart(2, '0')}s${k}`;
    await snap(tag + 'a');
    const sweet = await page.evaluate(() => window.__game.game.sweetBar() ?? 0.8);
    await page.keyboard.press('Space');
    await page.waitForFunction((s) => window.__game.game.meter.pos >= s - 0.02, sweet, { timeout: 10000, polling: 'raf' });
    await page.keyboard.press('Space');
    await page.waitForTimeout(250); await snap(tag + 'b');
    await page.waitForFunction(() => window.__game.game.state === 'flight', null, { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1000); await snap(tag + 'c');
    await page.waitForFunction(() => { const g = window.__game.game; return g.state !== 'flight' || (g.shot?.events || []).some(e => e.type === 'bounce' && e.t <= g.shotT); }, null, { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(200); await snap(tag + 'd');
    await page.waitForFunction(() => window.__game.game.state !== 'flight', null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(500); await snap(tag + 'e');
    const s = await st(); if (s === 'card' || s === 'done' || s === 'holed') { await page.waitForTimeout(1200); await snap(tag + 'f'); break; }
  }
  await page.waitForFunction(() => ['card', 'done'].includes(window.__game.game.state), null, { timeout: 60000 }).catch(() => {});
  const sc = await page.evaluate((h) => window.__game.game.scores[h - 1], h); console.log(`H${h}: ${sc}`);
  await page.evaluate(() => window.__game.game.nextHole());
}
console.log('ERRORS', errs.length, errs.slice(0, 5)); await browser.close();
