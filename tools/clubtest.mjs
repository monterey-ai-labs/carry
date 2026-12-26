// Club head vs ground at address, per club and lie: lowest point of the visible head mesh minus terrain height under it,
// and its distance from the ball. node tools/clubtest.mjs
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
for (const [hole, setup] of [[1, 'tee'], [1, 'fairway'], [7, 'green'], [7, 'fringe'], [3, 'rough']]) {
  await page.goto(`http://127.0.0.1:5199/?hole=${hole}&nohud`);
  await page.waitForFunction(() => window.__game?.ready && ['aim', 'preview'].includes(window.__game.game.state), null, { timeout: 120000 });
  const r = await page.evaluate(async (setup) => {
    const G = window.__game, g = G.game, T = G.THREE; if (g.state === 'preview') g.endPreview();
    if (setup !== 'tee') { const p = g.pin; let best = null;
      for (let rr = 3; rr < 140 && !best; rr += 2) for (let a = 0; a < 6.28; a += 0.15) { const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        if (g.course.surfaceName(x, z) === setup) { best = [x, z]; break; } }
      if (!best) return setup + ' none';
      g.ballPos.set(best[0], g.course.height(best[0], best[1]) + 0.021, best[1]); g.onTee = false; g.state = 'rest'; g.nextShot(); }
    await new Promise((res) => setTimeout(res, 2500));
    const out = [];
    const clubs = setup === 'green' ? [g.clubIdx] : [0, 4, 9, g.clubIdx];
    for (const ci of clubs) { g.clubIdx = ci; g.previewDirty = true; G.golfer.place?.(); await new Promise((res) => setTimeout(res, 900));
      const m = Object.values(G.golfer.clubs).find((c) => c.visible); if (!m) { out.push('noclub'); continue; }
      m.updateWorldMatrix(true, true); let minY = 1e9, mp = null; const v = new T.Vector3();
      m.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); if (v.y < minY) { minY = v.y; mp = v.clone(); } } });
      const gy = g.course.height(mp.x, mp.z);
      out.push(`${g.club().name}: sole ${((minY - gy) * 100).toFixed(1)} cm vs ground, ${(Math.hypot(mp.x - g.ballPos.x, mp.z - g.ballPos.z) * 100).toFixed(0)} cm from ball`); }
    return `${setup} [${g.lie?.() ?? ''}] ` + out.join(' | ');
  }, setup);
  console.log(r);
}
console.log('ERRORS', errs.length, errs.slice(0, 3));
await browser.close();
