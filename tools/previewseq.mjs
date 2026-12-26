// Headless: frames of a hole's intro flyover. node tools/previewseq.mjs <hole> <outDir> [every=800] [count=12]
import { chromium } from 'playwright-core';
import fs from 'fs';
const [hole = '7', outDir = '/tmp/pv', every = '800', count = '12'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const killer = setTimeout(() => { console.log('TIMEOUT'); browser.close(); process.exit(2); }, 300000);
await page.goto(`http://127.0.0.1:5199/?hole=${hole}&preview`);
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
for (let k = 0; k < +count; k++) {
  await page.screenshot({ path: `${outDir}/p${String(k).padStart(2, '0')}.jpg`, quality: 82 });
  const st = await page.evaluate(() => window.__game.game.state);
  if (st !== 'preview' && k > 1) break;
  await page.waitForTimeout(+every);
}
console.log('ERR', errs.length, errs.slice(0, 3)); clearTimeout(killer); await browser.close();
