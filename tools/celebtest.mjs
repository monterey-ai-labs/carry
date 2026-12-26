import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
for (const hole of [7, 17]) {
await page.goto(`http://127.0.0.1:5199/?hole=${hole}`);
await page.waitForFunction(() => window.__game?.ready && ['aim', 'preview'].includes(window.__game.game.state), null, { timeout: 120000 });
await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); const p = g.pin;
  for (let a = 0; a < 6.28; a += 0.3) { const x = p.x + Math.cos(a) * 1.6, z = p.z + Math.sin(a) * 1.6; if (g.course.surfaceName(x, z) === 'green') { g.ballPos.set(x, g.course.height(x, z) + 0.021, z); break; } }
  g.onTee = false; g.strokes = 2; g.state = 'rest'; g.nextShot(); });
await page.waitForFunction(() => window.__game.game.caddie?.done, null, { timeout: 30000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__game.game.autoShot(0));
await page.waitForFunction(() => ['holed', 'aim'].includes(window.__game.game.state) && window.__game.game.strokes > 2, null, { timeout: 30000 });
await page.waitForTimeout(900); console.log(hole, await page.evaluate(() => { const g = window.__game.game; return [g.state, JSON.stringify(g.celeb), !!g.golferRef, g.golferRef?.root.visible]; }));
for (const t of [300, 900, 1800]) { await page.waitForTimeout(t === 300 ? 300 : t - (t === 900 ? 300 : 900)); await page.screenshot({ path: `.work/celeb${hole}_${t}.png` }); }
}
console.log('ERRORS', errs);
await browser.close();
