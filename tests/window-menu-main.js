// Started by tests/window-menu.mjs as Electron's main script: runs Cutout's main.js as on a Mac (where
// closing the window leaves the app running) and checks the Window menu. App Review refused 2.1.0
// because nothing in the menus brought the window back after closing it.
Object.defineProperty(process, 'platform', { value: 'darwin' });
const path = require('path');
const os = require('os');
const fs = require('fs');
const { app, Menu, BrowserWindow } = require('electron');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-winmenu-'));
app.setPath('userData', tmp);
const repo = path.join(__dirname, '..');
const out = [];
const check = (ok, what, info = '') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${what}${info && !ok ? '  (' + info + ')' : ''}`);
const windowItems = () => {
  const m = Menu.getApplicationMenu();
  const w = m && m.items.find(i => i.role === 'window' || i.label === 'Window');
  return w ? w.submenu.items.map(i => i.label || i.role || i.type) : null;
};
const cutoutItem = () => {
  const m = Menu.getApplicationMenu();
  const w = m.items.find(i => i.role === 'window' || i.label === 'Window');
  return w.submenu.items.find(i => i.label === 'Cutout');
};
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(100); } return false; }

// Updates on (as in the installed app) with a feed nobody answers, for Check for Updates
fs.writeFileSync(path.join(tmp, 'app-update.yml'), 'provider: generic\nurl: http://127.0.0.1:9/\n');
process.env.CUTOUT_UPDATE_CONFIG = path.join(tmp, 'app-update.yml');
process.env.CUTOUT_UPDATE_TIMEOUT = '2000';
const sent = []; // what main.js sends the page
app.on('browser-window-created', (_e, w) => {
  const send = w.webContents.send.bind(w.webContents);
  w.webContents.send = (channel, ...args) => { sent.push([channel, ...args]); return send(channel, ...args); };
});
const appItem = label => Menu.getApplicationMenu().items[0].submenu.items.find(i => i.label === label);
require(path.join(repo, 'main.js'));
app.whenReady().then(async () => {
  try {
    await until(() => BrowserWindow.getAllWindows().length === 1);
    await until(() => BrowserWindow.getAllWindows()[0].isVisible());
    check(!cutoutItem(), 'no Cutout item while the window is open');
    BrowserWindow.getAllWindows()[0].close();
    await until(() => BrowserWindow.getAllWindows().length === 0);
    await wait(300);
    check(BrowserWindow.getAllWindows().length === 0, 'window closed (Cutout keeps running: a quit leaves no results)');
    const item = cutoutItem();
    check(!!item, 'Cutout item offered with no window', JSON.stringify(windowItems()));
    item.click();
    const back = await until(() => BrowserWindow.getAllWindows().length === 1 && BrowserWindow.getAllWindows()[0].isVisible());
    check(back, 'Window → Cutout reopens the window');
    check(!cutoutItem(), 'Cutout item gone again once reopened');
    item.click(); // a stale item clicked again must not open a second window
    await wait(500);
    check(BrowserWindow.getAllWindows().length === 1, 'clicking again opens no second window');
    app.emit('activate'); // Dock click with the window open
    await wait(500);
    check(BrowserWindow.getAllWindows().length === 1, 'Dock click with the window open opens no second one');

    // Check for Updates with the window closed: the page does the check, so the window comes back first
    BrowserWindow.getAllWindows()[0].close();
    await until(() => BrowserWindow.getAllWindows().length === 0);
    sent.length = 0;
    appItem('Check for Updates').click();
    check('Check for Updates with the window closed opens it', await until(() => BrowserWindow.getAllWindows().length === 1));
    check('...and then checks', await until(() => sent.some(m => m[0] === 'menu:command' && m[1] === 'checkUpdates')), JSON.stringify(sent));
    sent.length = 0;
    appItem('Check for Updates').click();
    check('with the window open it checks at once, in the same window', sent.some(m => m[0] === 'menu:command' && m[1] === 'checkUpdates') && BrowserWindow.getAllWindows().length === 1);
  } catch (e) { out.push('FAIL  the check stopped: ' + (e && e.stack || e)); }
  fs.writeFileSync(process.env.CUTOUT_OUT, out.join('\n'));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* still in use */ }
  app.exit(0);
});
