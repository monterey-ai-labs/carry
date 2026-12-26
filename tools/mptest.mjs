// Headless check of local multiplayer through the real menu: N golfers play holes a..b with the AI caddie.
// Usage: node tools/mptest.mjs <golfers> <a-b> <outDir>
import { chromium } from 'playwright-core';
import fs from 'fs';
const [ng = '2', holes = '7-8', outDir = '/tmp/mptest'] = process.argv.slice(2);
const [a, b] = holes.split('-').map(Number);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.addInitScript((n) => {
  localStorage.setItem('carry.settings.v1', JSON.stringify({ golfers: n, names: ['Graham', 'Ana', 'Theo', 'Kai'] }));
  localStorage.removeItem('carry.rounds.v1');
}, +ng);
await page.goto('http://127.0.0.1:5199/?speed=10');
await page.waitForFunction(() => window.__game?.ready && window.__game.menu, null, { timeout: 120000 });
await page.screenshot({ path: `${outDir}/menu.png` });
await page.evaluate(([a, b]) => window.__game.menu.play(a, b), [a, b]);
let shots = 0, shotPng = 0;
const order = [];
const t0 = Date.now();
while (Date.now() - t0 < 600000) {
  const st = await page.evaluate(() => window.__game.game.state);
  if (st === 'done') break;
  if (st === 'preview') { await page.evaluate(() => window.__game.game.key('Space', true)); continue; }
  if (st === 'card') { await page.screenshot({ path: `${outDir}/card_${shots}.png` }); await page.evaluate(() => window.__game.game.key('Space', true)); continue; }
  if (st === 'aim') {
    const who = await page.evaluate(() => { const g = window.__game.game; g.updateHud(); const tot = document.querySelector('.panel.hole')?.innerText.split('\n').slice(-1)[0]; return { name: g.seat()?.name, hole: g.holeIdx + 1, d: g.yardsToPin(), s: g.strokes, tot }; });
    order.push(`${who.hole}:${who.name}@${who.d}[${who.tot}]`);
    if (shotPng < 3 && shots >= 1) { await page.screenshot({ path: `${outDir}/aim_${shots}.png` }); shotPng++; }
    await page.evaluate(() => window.__game.game.autoShot(0.25));
    shots++;
  }
  await page.waitForTimeout(150);
}
const res = await page.evaluate(() => {
  const g = window.__game.game;
  return { seats: g.seats.map(s => ({ name: s.name, scores: s.scores.filter(x => x != null) })), rounds: JSON.parse(localStorage.getItem('carry.rounds.v1') || '[]').length };
});
await page.waitForTimeout(800);
await page.screenshot({ path: `${outDir}/final.png` });
// menu Rounds tab
await page.evaluate(() => { window.__game.menu.show(); window.__game.menu.tab('rounds'); });
await page.waitForTimeout(500);
await page.screenshot({ path: `${outDir}/rounds.png` });
console.log('ORDER', order.join(' '));
console.log('RESULT', JSON.stringify(res));
console.log('ERRORS', errs.length, JSON.stringify(errs.slice(0, 5)));
await browser.close();
