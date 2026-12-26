// Resume-round check: start the front nine from the menu, auto-play two holes, reload, resume, expect hole 3 with scores kept.
import { chromium } from 'playwright-core';
import fs from 'fs';
const [outDir = '/tmp/resume', golfers = '1'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.addInitScript((g) => { if (!sessionStorage.getItem('rt')) { sessionStorage.setItem('rt', '1'); localStorage.removeItem('carry.resume.v1'); const s = JSON.parse(localStorage.getItem('carry.settings.v1') || '{}'); s.golfers = +g; localStorage.setItem('carry.settings.v1', JSON.stringify(s)); } }, golfers);
const menuReady = () => page.waitForFunction(() => window.__game?.ready && window.__game.game.state === 'menu', null, { timeout: 120000 });
await page.goto('http://127.0.0.1:5199/?speed=6'); await menuReady();
await page.click('[data-act=front]');
for (let h = 0; h < 2; h++) {
  for (let k = 0; k < 40; k++) {
    await page.waitForFunction(() => ['aim', 'card'].includes(window.__game.game.state), null, { timeout: 120000 });
    if (await page.evaluate(() => window.__game.game.state) === 'card') break;
    await page.evaluate(() => window.__game.game.autoShot(0.25));
    await page.waitForFunction(() => !['aim', 'swing', 'swinging', 'flight'].includes(window.__game.game.state), null, { timeout: 120000 });
  }
  console.log('hole', h + 1, 'scores', JSON.stringify(await page.evaluate(() => window.__game.game.seats.map(s => s.scores.slice(0, 3)))));
  await page.evaluate(() => window.__game.game.nextHole());
}
const before = await page.evaluate(() => window.__game.game.seats.map(s => s.scores.slice(0, 2)));
console.log('SAVED', (await page.evaluate(() => localStorage.getItem('carry.resume.v1'))).slice(0, 160));
await page.reload(); await menuReady(); await page.waitForTimeout(1200);
await page.screenshot({ path: `${outDir}/menu_resume.png` });
console.log('BUTTON', await page.evaluate(() => document.querySelector('[data-act=resume]').innerText.replace(/\n/g, ' / ')));
await page.click('[data-act=resume]');
await page.waitForFunction(() => ['aim', 'preview'].includes(window.__game.game.state), null, { timeout: 60000 });
await page.waitForTimeout(3500);
await page.screenshot({ path: `${outDir}/resumed.png` });
const after = await page.evaluate(() => ({ hole: window.__game.game.holeIdx + 1, scores: window.__game.game.seats.map(s => s.scores.slice(0, 2)), range: window.__game.game.range, hud: document.querySelector('.hole')?.innerText.replace(/\n/g, ' ') }));
console.log('AFTER', JSON.stringify(after), 'MATCH', JSON.stringify(before) === JSON.stringify(after.scores));
console.log('ERRORS', errs.length, errs.slice(0, 6));
await browser.close();
