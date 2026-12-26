// Golfer vs ball position: after a fresh start, after a shot, after a mulligan (M), and after Esc -> Play 18 holes again.
// The golfer must stand at the ball (d ~1.1 m) whenever a shot is being aimed. node tools/posetest.mjs <outprefix>
import { chromium } from 'playwright-core';
const [out = '/tmp/pose'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.goto('http://127.0.0.1:5199/');
await page.waitForFunction(() => window.__game?.ready && window.__game.game.state === 'menu', null, { timeout: 120000 });
await page.waitForTimeout(1500);
const d = (tag) => page.evaluate((tag) => { const G = window.__game, g = G.game, r = G.golfer.root.position; return `${tag} st=${g.state} shot=${g.strokes + 1} d=${Math.hypot(r.x - g.ballPos.x, r.z - g.ballPos.z).toFixed(2)}`; }, tag);
const toAim = async () => { await page.evaluate(() => { const g = window.__game.game; if (g.state === 'preview') g.endPreview(); }); await page.waitForFunction(() => window.__game.game.state === 'aim', null, { timeout: 30000 }); await page.waitForTimeout(700); };
const shot = async () => { await page.evaluate(() => window.__game.game.autoShot(0.25)); await page.waitForFunction(() => ['aim', 'card'].includes(window.__game.game.state) && window.__game.game.strokes > 0, null, { timeout: 90000 }); await page.waitForTimeout(900); };
await page.click('[data-act=round]'); await toAim(); console.log(await d('start'));
await shot(); console.log(await d('after shot 1'));
await page.keyboard.press('KeyM'); await page.waitForTimeout(900); console.log(await d('after mulligan'));
await page.screenshot({ path: out + '_mull.png' });
await shot(); console.log(await d('after shot 1 again'));
await page.keyboard.press('Escape'); await page.waitForTimeout(800);
await page.click('[data-act=round]'); await toAim(); console.log(await d('replay 18 from menu'));
await page.screenshot({ path: out + '_restart.png' });
console.log('ERRORS', errs.length, errs.slice(0, 3));
await browser.close();
