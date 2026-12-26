// Space after a shot: fast-forwards a moving ball and skips the rest wait. Times swing -> next 'aim' with and without.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
for (const skip of [false, true]) {
  await page.goto('http://127.0.0.1:5199/?hole=4');
  await page.waitForFunction(() => window.__game?.ready && ['aim', 'preview'].includes(window.__game.game.state), null, { timeout: 120000 });
  await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); });
  await page.waitForFunction(() => window.__game.game.caddie?.done, null, { timeout: 30000 });
  const t0 = Date.now();
  await page.evaluate(() => window.__game.game.autoShot(0.02));
  await page.waitForFunction(() => window.__game.game.state === 'flight', null, { timeout: 30000 });
  const seen = new Set();
  while (true) {
    const st = await page.evaluate(() => { const g = window.__game.game, p = document.querySelector('.swingprompt'); return [g.state, g.strokes, p?.classList.contains('show') ? p.textContent : '', g.ffwd, !!g.restTimer, g.restReady]; });
    seen.add(st[0] + (st[2] ? ':' + st[2] : '') + (st[3] ? ' ffwd' : '') + (st[0]==='rest' ? ` timer=${st[4]} ready=${st[5]}` : ''));
    if (st[0] === 'aim' && st[1] > 0) break;
    if (skip && (st[0] === 'flight' || st[0] === 'rest')) await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    if (Date.now() - t0 > 40000) { console.log('TIMEOUT'); break; }
  }
  console.log(skip ? 'with Space' : 'no keys', ((Date.now() - t0) / 1000).toFixed(1), 's', [...seen].join(' | '));
}
console.log('ERRORS', errs.length, errs.slice(0, 3));
await browser.close();
