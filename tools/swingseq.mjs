// Frames of a real two-tap tee shot through the menu (Play 18 holes): every <step> ms from the first tap.
// node tools/swingseq.mjs <dir> [step] [n]
import { chromium } from 'playwright-core';
import fs from 'fs';
const [dir = '/tmp/sseq', step = '120', n = '24'] = process.argv.slice(2);
fs.mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('http://127.0.0.1:5199/');
await page.waitForFunction(() => window.__game?.ready && window.__game.game.state === 'menu', null, { timeout: 120000 });
await page.waitForTimeout(1500);
await page.click('[data-act=round]');
await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); });
await page.waitForFunction(() => window.__game.game.state === 'aim', null, { timeout: 30000 }); await page.waitForTimeout(1200);
const log = [];
const t0 = Date.now(); let tapped = 0;
await page.keyboard.press('Space');
for (let i = 0; i < +n; i++) {
  if (!tapped && Date.now() - t0 > 1000) { await page.keyboard.press('Space'); tapped = 1; }
  await page.screenshot({ path: `${dir}/f${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 70 });
  log.push(await page.evaluate(() => { const G = window.__game, g = G.game, c = G.camera.position, r = G.golfer.root.position, b = g.ball.position; return `${g.state} cam=${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)} golfer-ball=${Math.hypot(r.x - g.ballPos.x, r.z - g.ballPos.z).toFixed(2)} ballmesh-ballPos=${Math.hypot(b.x - g.ballPos.x, b.z - g.ballPos.z).toFixed(1)}`; }));
  await page.waitForTimeout(+step);
}
log.forEach((l, i) => console.log(i, l));
console.log('ERRORS', errs.length, errs.slice(0, 3));
await browser.close();
