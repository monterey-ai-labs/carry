// Headless: play the first two shots of a hole at real speed and grab a frame every `every` ms (contact sheet input).
// node tools/shotseq.mjs <hole> <outDir> [every=600] [count=16] [extra query]
import { chromium } from 'playwright-core';
import fs from 'fs';
const [hole = '7', outDir = '/tmp/shotseq', every = '600', count = '16', extra = ''] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
const killer = setTimeout(() => { console.log("TIMEOUT"); browser.close(); process.exit(2); }, 420000);
await page.goto(`http://127.0.0.1:5199/?hole=${hole}${extra}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.waitForTimeout(2500);
let n = 0;
for (let shot = 0; shot < (+process.env.SHOTS || 2); shot++) {
  const st0 = await page.evaluate(() => window.__game.game.state); if (st0 === "card" || st0 === "done") break;
  await page.waitForFunction(() => ['aim', 'card', 'done'].includes(window.__game.game.state), null, { timeout: 60000 });
  if (await page.evaluate(() => window.__game.game.state !== 'aim')) break;
  await page.evaluate(() => window.__game.game.autoShot(0.25));
  const t0 = Date.now();
  for (let k = 0; k < +count; k++) {
    await page.screenshot({ path: `${outDir}/s${shot}_${String(k).padStart(2, '0')}.jpg`, quality: 80 });
    n++;
    const st = await page.evaluate(() => window.__game.game.state);
    if (st === 'aim' && Date.now() - t0 > 3000) break;
    await page.waitForTimeout(+every);
  }
}
console.log('FRAMES', n, 'ERRORS', errs.length, errs.slice(0, 5));
clearTimeout(killer);
await browser.close();
