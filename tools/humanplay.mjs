// Plays holes the way a person with caddie help does: keep the caddie's club and aim, tap, tap again with the bar near
// the green mark (normal error sd <sd> of the bar). node tools/humanplay.mjs <holes a-b> [sd=0.05] [speed=6]
import { chromium } from 'playwright-core';
const [holes = '1-3', sd = '0.05', speed = '6'] = process.argv.slice(2);
const [h0, h1] = holes.split('-').map(Number);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto(`http://127.0.0.1:5199/?hole=${h0}&speed=${speed}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); });
let tot = 0, par = 0, putts = 0, snaps = 0, shotsN = 0, pens = 0;
for (let h = h0; h <= (h1 || h0); h++) {
  const log = [];
  for (let k = 0; k < 14; k++) {
    await page.waitForFunction(() => ['aim', 'card', 'done', 'preview'].includes(window.__game.game.state), null, { timeout: 120000 });
    await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); });
    if (await page.evaluate(() => window.__game.game.state) !== 'aim') break;
    await page.waitForFunction(() => window.__game.game.caddie?.done, null, { timeout: 20000 }).catch(() => {});
    const r = await page.evaluate((sd) => {
      const g = window.__game.game, m = g.meter, n = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) / Math.sqrt(0.5); };
      const club = g.club().id, sweet = g.caddie?.sweet, bar = g.sweetBar(), ft = Math.round(Math.hypot(g.pin.x - g.ballPos.x, g.pin.z - g.ballPos.z) * 3.281);
      g.swingPress(); m.pos = Math.max(0.03, Math.min(1.1, (bar ?? 0.8) + n() * sd)); const tapped = m.pos; g.swingPress();
      return { club, ft, sweet: bar, tapped, snapped: Math.abs(m.power - (sweet ?? -9)) < 1e-9 };
    }, +sd);
    await page.waitForFunction(() => ['rest', 'card', 'done', 'holed', 'aim'].includes(window.__game.game.state) && window.__game.game.state !== 'swinging', null, { timeout: 120000 });
    await page.waitForFunction(() => ['rest', 'card', 'done'].includes(window.__game.game.state) || window.__game.game.state === 'aim', null, { timeout: 120000 });
    shotsN++; if (r.snapped) snaps++; if (r.club === 'PT') putts++;
    const pen = await page.evaluate(() => window.__game.game.shot?.rest?.penalty || '');
    if (pen) pens++;
    log.push(`${r.club} ${r.ft}ft ${r.sweet?.toFixed(2)}/${r.tapped.toFixed(2)}${r.snapped ? '*' : ''}${pen ? ' !' + pen : ''}`);
    const st = await page.evaluate(() => window.__game.game.state);
    if (st === 'card' || st === 'done') break;
  }
  await page.waitForFunction(() => ['card', 'done'].includes(window.__game.game.state), null, { timeout: 60000 }).catch(() => {});
  const sc = await page.evaluate((h) => ({ s: window.__game.game.scores[h - 1], par: window.__game.course.holes[h - 1].par }), h);
  tot += sc.s || 0; par += sc.par;
  console.log(`H${h} par ${sc.par}: ${sc.s} | ${log.join(' | ')}`);
  await page.evaluate(() => window.__game.game.nextHole());
}
console.log(`TOTAL ${tot} (par ${par}) putts ${putts} snapped ${snaps}/${shotsN} penalties ${pens}`);
console.log('ERRORS', errs.length, errs.slice(0, 5));
await browser.close();
