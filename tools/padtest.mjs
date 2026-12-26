// Controller check with a fake standard-mapping gamepad: stick aims, D-pad changes club, A twice swings.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--headless=new', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; page.on('pageerror', e => errs.push(e.message));
await page.addInitScript(() => {
  const pad = { index: 0, connected: true, id: 'fake', mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  window.__pad = pad; navigator.getGamepads = () => [pad];
});
await page.goto('http://127.0.0.1:5199/?hole=1&speed=6');
await page.waitForFunction(() => window.__game?.ready, null, { timeout: 120000 });
await page.evaluate(() => { window.dispatchEvent(new Event('gamepadconnected')); const g = window.__game.game; if (g.state === 'preview') g.endPreview(); });
await page.waitForFunction(() => window.__game.game.state === 'aim', null, { timeout: 30000 });
const press = async (i) => { await page.evaluate((i) => { window.__pad.buttons[i] = { pressed: true, value: 1 }; }, i); await page.waitForTimeout(120); await page.evaluate((i) => { window.__pad.buttons[i] = { pressed: false, value: 0 }; }, i); await page.waitForTimeout(120); };
const a0 = await page.evaluate(() => window.__game.game.aimAngle);
await page.evaluate(() => { window.__pad.axes[0] = 1; }); await page.waitForTimeout(600); await page.evaluate(() => { window.__pad.axes[0] = 0; });
const a1 = await page.evaluate(() => window.__game.game.aimAngle);
const c0 = await page.evaluate(() => window.__game.game.club().id); await press(13); const c1 = await page.evaluate(() => window.__game.game.club().id); await press(12);
console.log('AIM', (a1 - a0).toFixed(3), 'CLUB', c0, '->', c1, '->', await page.evaluate(() => window.__game.game.club().id));
await press(0); await page.waitForTimeout(900); await press(0);
await page.waitForTimeout(300);
console.log('STATE', await page.evaluate(() => window.__game.game.state));
await page.waitForFunction(() => ['rest', 'aim'].includes(window.__game.game.state) && window.__game.game.strokes > 0, null, { timeout: 60000 }).catch(() => {});
console.log('AFTER', await page.evaluate(() => [window.__game.game.state, window.__game.game.strokes, window.__game.game.shot?.rest?.penalty || 'no penalty', window.__game.game.meter.power]));
console.log('ERRORS', errs.length, errs.slice(0, 4));
await browser.close();
