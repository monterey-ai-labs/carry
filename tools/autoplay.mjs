// Headless autoplay of a round: AI caddie plays every shot; logs strokes, penalties, errors; screenshots key moments.
import { chromium } from 'playwright-core';
const [holes = '1-18', outDir = '/tmp/autoplay', speed = '6'] = process.argv.slice(2);
const [h0, h1] = holes.split('-').map(Number);
import fs from 'fs'; fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); });
await page.goto(`http://127.0.0.1:5199/?hole=${h0}&speed=${speed}${process.env.EXTRA || ""}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
const total = [];
for (let h = h0; h <= (h1 || h0); h++) {
  const shots = [];
  for (let k = 0; k < 12; k++) {
    await page.waitForFunction(() => ['aim', 'card', 'done'].includes(window.__game.game.state), null, { timeout: 120000 });
    const st = await page.evaluate(() => window.__game.game.state);
    if (st !== 'aim') break;
    if (k === 0 && h === h0) await page.screenshot({ path: `${outDir}/h${h}_aim.png` });
    const r = await page.evaluate(() => { const g = window.__game.game; const lie = g.lie(); const club = g.club().id; const t0 = performance.now(); const b = g.autoShot(0.25); return { lie, club, plan: b, ms: Math.round(performance.now() - t0), yds: g.yardsToPin() }; });
    if (k === 0 && h === h0) { await page.waitForTimeout(1500); await page.screenshot({ path: `${outDir}/h${h}_flight.png` }); }
    await page.waitForFunction(() => ['rest', 'card', 'done'].includes(window.__game.game.state), null, { timeout: 120000 });
    const res = await page.evaluate(() => { const g = window.__game.game; const r = g.shot.rest; return { holed: !!r.holed, pen: r.penalty || null, carry: Math.round(g.shot.carry / 0.9144), total: Math.round(g.shot.total / 0.9144), surf: g.course.surfaceName(r.p[0], r.p[2]) }; });
    shots.push(`${r.club}@${r.lie}(${r.yds}y,p${r.plan.power.toFixed(2)},${r.ms}ms)->${res.surf}${res.pen ? '!' + res.pen : ''}${res.holed ? ' HOLED' : ''} c${res.carry}/t${res.total}`);
    if (res.holed) break;
  }
  await page.waitForFunction(() => ['card', 'done'].includes(window.__game.game.state), null, { timeout: 60000 }).catch(() => {});
  const sc = await page.evaluate((h) => ({ s: window.__game.game.scores[h - 1], par: window.__game.course.holes[h - 1].par }), h);
  total.push(sc);
  console.log(`H${h} par ${sc.par}: ${sc.s}  | ${shots.join(' | ')}`);
  if (h === h0) await page.screenshot({ path: `${outDir}/h${h}_card.png` });
  await page.evaluate(() => window.__game.game.nextHole());
}
await page.waitForTimeout(1500); await page.screenshot({ path: `${outDir}/final.png` });   // end-of-round card
console.log('STATE', await page.evaluate(() => window.__game.game.state));
const s = total.reduce((a, x) => a + (x.s || 0), 0), p = total.reduce((a, x) => a + x.par, 0);
console.log(`TOTAL ${s} (par ${p})`);
console.log('ERRORS', errs.length, errs.slice(0, 8));
await browser.close();
