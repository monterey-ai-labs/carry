// Tour-field leaderboard check: front nine from the menu (one golfer), auto-play N holes, screenshot each card.
import { chromium } from 'playwright-core';
import fs from 'fs';
const [outDir = '/tmp/field', holes = '3'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.addInitScript(() => { if (!sessionStorage.getItem('ft')) { sessionStorage.setItem('ft', '1'); localStorage.removeItem('carry.resume.v1'); const s = JSON.parse(localStorage.getItem('carry.settings.v1') || '{}'); s.golfers = 1; localStorage.setItem('carry.settings.v1', JSON.stringify(s)); } });
await page.goto('http://127.0.0.1:5199/?speed=6');
await page.waitForFunction(() => window.__game?.ready && window.__game.game.state === 'menu', null, { timeout: 120000 });
await page.click('[data-act=front]');
console.log('FIELD', JSON.stringify(await page.evaluate(() => window.__game.game.field?.map(f => [f.name, f.scores.slice(0, 9).reduce((a, b) => a + b, 0)]))));
for (let h = 0; h < +holes; h++) {
  for (let k = 0; k < 40; k++) {
    await page.waitForFunction(() => ['aim', 'card'].includes(window.__game.game.state), null, { timeout: 120000 });
    if (await page.evaluate(() => window.__game.game.state) === 'card') break;
    await page.evaluate(() => window.__game.game.autoShot(0.25));
    await page.waitForFunction(() => !['aim', 'swing', 'swinging', 'flight'].includes(window.__game.game.state), null, { timeout: 120000 });
  }
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${outDir}/card${h + 1}.png` });
  console.log('HOLE', h + 1, await page.evaluate(() => document.querySelector('.scorecard .lb')?.innerText.replace(/\n/g, ' | ')));
  await page.evaluate(() => window.__game.game.nextHole());
}
await page.waitForTimeout(1500); await page.screenshot({ path: `${outDir}/final.png` });
console.log('FINAL', await page.evaluate(() => [window.__game.game.state, document.querySelector('.scorecard')?.innerText.split('\n').slice(-3).join(' | ')]));
console.log('RESUME_FIELD', await page.evaluate(() => !!JSON.parse(localStorage.getItem('carry.resume.v1') || '{}').field));
console.log('ERRORS', errs.length, errs.slice(0, 6));
await browser.close();
