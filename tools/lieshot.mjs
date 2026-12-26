// Headless: put the ball on <surface> near the pin of <hole> and save the address frame as <outDir>/lie.png
import { chromium } from 'playwright-core';
import fs from 'fs';
const [hole, lieName, outDir, clubId] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await page.goto(`http://127.0.0.1:5199/?hole=${hole}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.waitForTimeout(1500);
const info = await page.evaluate(([lieName, clubId]) => {
  const G = window.__game, g = G.game, C = g.course;
  if (g.state === 'preview') g.endPreview?.();
  // nearest cell of the wanted surface toward the pin, 8-60 m out
  let best = null;
  for (let r = 6; r < 70 && !best; r += 1) for (let a = 0; a < 64; a++) {
    const x = g.pin.x + Math.cos(a / 64 * 6.283) * r, z = g.pin.z + Math.sin(a / 64 * 6.283) * r;
    if (C.surfaceName(x, z) === lieName && C.surfaceName(x + 0.6, z) === lieName && C.surfaceName(x - 0.6, z) === lieName) { best = [x, z]; break; }
  }
  if (!best) return 'none';
  g.ballPos.set(best[0], C.height(best[0], best[1]) + 0.021, best[1]); g.onTee = false; g.aimAtPin(); g.state = 'aim';
  for (let i = 0; i < 20 && g.club().id !== clubId; i++) { g.clubIdx = (g.clubIdx + 1) % 15; }
  g.previewDirty = true;
  return [best, g.club().id, g.lie()];
}, [lieName, clubId]);
console.log('INFO', JSON.stringify(info));
await page.waitForTimeout(1500);
await page.waitForTimeout(2500); await page.screenshot({ path: `${outDir}/lie.png` }); process.exit(0);
for (let k = 0; k < 10; k++) { await page.screenshot({ path: `${outDir}/f${String(k).padStart(2, "0")}.jpg`, quality: 85 }); await page.waitForTimeout(+(process.env.EVERY || 150)); }
console.log('ERRORS', errs.length, JSON.stringify(errs.slice(0, 3)));
await browser.close();
