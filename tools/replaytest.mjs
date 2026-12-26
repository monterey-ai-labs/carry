// Headless: play one shot on <hole>, then press V at the next address and grab the replay. node tools/replaytest.mjs <hole> <outDir>
import { chromium } from 'playwright-core';
import fs from 'fs';
const [hole = '7', outDir = '/tmp/rp'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
const killer = setTimeout(() => { console.log('TIMEOUT'); browser.close(); process.exit(2); }, 300000);
await page.goto(`http://127.0.0.1:5199/?hole=${hole}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.waitForTimeout(1500);
for (let i = 0; i < (+process.env.SHOTS || 1); i++) {
  await page.evaluate(() => { window.__game.game.replayShot = null; window.__game.game.autoShot(0.2); });
  await page.waitForFunction(() => ['aim', 'card', 'done'].includes(window.__game.game.state) && window.__game.game.replayShot, null, { timeout: 90000 });
}
const before = await page.evaluate(() => window.__game.game.ballPos.toArray());
await page.waitForTimeout(800);
await page.keyboard.press('KeyV');
const st = await page.evaluate(() => window.__game.game.state);
let k = 0;
for (; k < 16; k++) {
  await page.screenshot({ path: `${outDir}/r${String(k).padStart(2, '0')}.jpg`, quality: 82 });
  if (await page.evaluate(() => window.__game.game.state) !== 'replay') break;
  await page.waitForTimeout(600);
}
const after = await page.evaluate(() => [window.__game.game.state, window.__game.game.ballPos.toArray(), window.__game.game.strokes]);
console.log('STATE_AFTER_V', st, 'FRAMES', k, 'BEFORE', JSON.stringify(before), 'AFTER', JSON.stringify(after));
// skip test: start again and press a key mid-way
await page.keyboard.press('KeyV'); await page.waitForTimeout(1200); await page.keyboard.press('KeyA');
console.log('SKIP', await page.evaluate(() => window.__game.game.state));
console.log('ERR', errs.length, errs.slice(0, 3)); clearTimeout(killer); await browser.close();
