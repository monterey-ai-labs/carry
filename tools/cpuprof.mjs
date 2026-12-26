// Headless: per-frame JS time (whole rAF callback), renderer.render submit time, draw calls, triangles.
// node tools/cpuprof.mjs <hole> [quality]
import { chromium } from 'playwright-core';
const [hole = '18', q = 'High'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1512, height: 945 }, deviceScaleFactor: 2 });
const killer = setTimeout(() => { b.close(); process.exit(2); }, 200000);
await p.addInitScript(() => { window.__raf = []; const o = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => o((t) => { const a = performance.now(); cb(t); window.__raf.push(performance.now() - a); }); });
await p.goto(`http://127.0.0.1:5199/?hole=${hole}`);
await p.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await p.evaluate((q) => { window.__game.applyQuality(q); }, q);
await p.waitForTimeout(4000);
await p.evaluate(() => { const g = window.__game, r = g.renderer; window.__rd = []; const o = r.render.bind(r); r.render = (...a) => { const t = performance.now(); o(...a); window.__rd.push([performance.now() - t, r.info.render.calls, r.info.render.triangles]); }; window.__raf.length = 0; });
await p.waitForTimeout(5000);
const res = await p.evaluate(() => { const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const rd = window.__rd; return { frames: window.__raf.length, raf: med(window.__raf).toFixed(1), render: med(rd.map(x => x[0])).toFixed(1), renders: rd.length, calls: med(rd.map(x => x[1])), tris: med(rd.map(x => x[2])) }; });
console.log(JSON.stringify(res));
clearTimeout(killer); await b.close();
