// Closest-to-the-pin mode check: open the menu, click a par-3 challenge, auto-hit five balls, expect the menu back.
import { chromium } from 'playwright-core';
import fs from 'fs';
const [hole = '7', outDir = '/tmp/ctp'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.goto('http://127.0.0.1:5199/?speed=6');
await page.waitForFunction(() => window.__game?.ready && window.__game.game.state === 'menu', null, { timeout: 120000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${outDir}/menu.png` });
await page.click(`[data-ctp="${hole}"]`);
for (let k = 0; k < 5; k++) {
  await page.waitForFunction(() => window.__game.game.state === 'aim', null, { timeout: 60000 });
  if (k === 0) await page.screenshot({ path: `${outDir}/aim.png` });
  await page.evaluate(() => window.__game.game.autoShot(0.25));
  await page.waitForFunction(() => window.__game.game.state === 'rest', null, { timeout: 60000 });
  await page.waitForTimeout(400);
  const f = await page.evaluate(() => [document.querySelector('.flash')?.innerText?.replace(/\n/g, ' / '), JSON.stringify(window.__game.game.ctp?.res)]);
  console.log('ball', k + 1, f);
  if (k === 1) await page.screenshot({ path: `${outDir}/ball2.png` });
}
await page.waitForFunction(() => window.__game.game.state === 'done', null, { timeout: 60000 });
await page.waitForTimeout(500);
await page.screenshot({ path: `${outDir}/result.png` });
console.log('RESULT', await page.evaluate(() => document.querySelector('.flash')?.innerText?.replace(/\n/g, ' / ')));
await page.waitForFunction(() => window.__game.game.state === 'menu', null, { timeout: 20000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: `${outDir}/menu_after.png` });
console.log('SAVED', await page.evaluate(() => localStorage.getItem('carry.ctp.v1')), 'MENU', await page.evaluate(() => document.querySelector('.m-ctpb').innerText.replace(/\n/g, ' ')));
console.log('ERRORS', errs.length, errs.slice(0, 6));
await browser.close();
