// 'Perfect' putts: on several greens, place the ball at given distances, wait for the caddie, tap exactly on the green
// mark (real randomness in the stroke), and count how many drop. node tools/puttsweep.mjs [holes] [dists m]
import { chromium } from 'playwright-core';
const [holesArg = '7,9,17,18', distArg = '2,4,6,9,13'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
let made = 0, tot = 0; const ctimes = [];
for (const hole of holesArg.split(',').map(Number)) {
  await page.goto(`http://127.0.0.1:5199/?hole=${hole}&nohud`);
  await page.waitForFunction(() => window.__game?.ready && ['aim', 'preview'].includes(window.__game.game.state), null, { timeout: 120000 });
  const row = [];
  for (const R of distArg.split(',').map(Number)) {
    for (const a0 of [0.4, 2.5, 4.4]) {
      const ok = await page.evaluate(([R, a0]) => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); clearTimeout(g.restTimer); const p = g.pin;
        for (let a = a0; a < a0 + 6.28; a += 0.2) { const x = p.x + Math.cos(a) * R, z = p.z + Math.sin(a) * R;
          if (g.course.surfaceName(x, z) === 'green') { g.ballPos.set(x, g.course.height(x, z) + 0.021, z); g.onTee = false; g.strokes = 1; g.state = 'rest'; g.nextShot(); return true; } }
        return false; }, [R, a0]);
      if (!ok) continue;
      const tc0 = Date.now(); await page.waitForFunction(() => window.__game.game.caddie?.done, null, { timeout: 30000, polling: 50 }); ctimes.push(Date.now() - tc0);
      const r = await page.evaluate(async () => { const g = window.__game.game, m = g.meter, bar = g.sweetBar(), score = g.caddie.score;
        g.swingPress(); m.pos = bar; g.swingPress();
        const t0 = performance.now();
        while (!['holed', 'rest', 'aim'].includes(g.state) || g.strokes < 2) { await new Promise(z => setTimeout(z, 100)); if (performance.now() - t0 > 20000) break; }
        await new Promise(z => setTimeout(z, 200));
        return { holed: g.state === 'holed', left: Math.hypot(g.pin.x - g.ballPos.x, g.pin.z - g.ballPos.z), bar, score, lip: (g.shot?.events || []).some(e => e.type === 'lip') };
      });
      tot++; if (r.holed) made++;
      row.push(r.holed ? `${R}m✓` : `${R}m✗${(r.left / 0.3048).toFixed(1)}ft(plan ${r.score?.toFixed(2)}${r.lip ? ' lip' : ''})`);
    }
  }
  console.log(`H${hole}: ${row.join(' ')}`);
}
console.log(`MADE ${made}/${tot}  caddie ms: median ${ctimes.sort((a, b) => a - b)[ctimes.length >> 1]} max ${ctimes[ctimes.length - 1]}`);
console.log('ERRORS', errs.length, errs.slice(0, 3));
await browser.close();
