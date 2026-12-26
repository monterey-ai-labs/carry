import { chromium } from 'playwright-core';
import fs from 'fs';
// splash/sand/turf effect viewed from a debug camera, stepping fx by hand (game.update does not run in debug view)
const [outDir, kind = 'splash'] = process.argv.slice(2); fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const X = -66, Z = 425;
await page.goto(`http://127.0.0.1:5199/?hole=7&nohud&cam=${X - 7},2.6,${Z + 9},${X},1.6,${Z}`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.waitForTimeout(1500);
await page.evaluate(([X, Z, kind]) => { const g = window.__game.game; const G = window.__game; g.fx.setScale(G.renderer, G.camera); g.fx.setLight(G.sky.sunColor, G.sky.sunI);
  if (kind === 'splash') g.fx.splash([X, 0, Z], 22); }, [X, Z, kind]);
for (let k = 0; k < 8; k++) {
  await page.screenshot({ path: `${outDir}/f${k}.jpg`, quality: 88 });
  await page.evaluate(() => { const g = window.__game.game; for (let i = 0; i < 9; i++) g.fx.update(1 / 60); });
  await page.waitForTimeout(60);
}
console.log('ERR', errs.length, errs.slice(0, 2)); await browser.close();
