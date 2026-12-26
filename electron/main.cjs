// Carry: macOS app shell. Serves the built game from an app:// protocol (fetch + module workers work), full-screen-capable window.
const { app, BrowserWindow, protocol, net, Menu, shell } = require('electron');
const path = require('path');
const url = require('url');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'dist') : path.join(__dirname, '..', 'dist');

function createWindow() {
  const win = new BrowserWindow({
    width: 1600, height: 960, minWidth: 1100, minHeight: 680,
    backgroundColor: '#0b0f0c', title: 'Carry',
    titleBarStyle: 'hiddenInset',
    show: !process.env.CARRY_SELFTEST,
    webPreferences: { contextIsolation: true, backgroundThrottling: false, offscreen: !!process.env.CARRY_SELFTEST },
  });
  win.loadURL('app://game/index.html' + (process.env.CARRY_QUERY ? '?' + process.env.CARRY_QUERY : ''));
  if (process.env.CARRY_SELFTEST) {
    // hidden self-test: wait for the game to be ready, capture a frame, report, quit (never shows a window)
    const fs = require('fs');
    const errs = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errs.push(String(e.message).slice(0, 200)); });
    const t0 = Date.now();
    const poll = setInterval(async () => {
      const st = await win.webContents.executeJavaScript('JSON.stringify({ready: !!window.__game?.ready, err: String(window.__game?.error || ""), frames: window.__game?.frames || 0})').catch(() => '{}');
      const o = JSON.parse(st);
      if ((o.ready && o.frames > 30) || Date.now() - t0 > 90000) {
        clearInterval(poll);
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.CARRY_SELFTEST, img.toPNG());
        console.log('SELFTEST', JSON.stringify({ ...o, ms: Date.now() - t0, errors: errs.slice(0, 5) }));
        app.quit();
      }
    }, 1000);
  }
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
    if (!file.startsWith(ROOT)) return new Response('forbidden', { status: 403 });
    return net.fetch(url.pathToFileURL(file).toString());
  });
  const tmpl = [
    { label: 'Carry', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, { role: 'resetZoom' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tmpl));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
