'use strict';
// Starts Cutout for the tests: a throwaway settings folder (so a test run never touches your own
// preferences, and runs alongside an open Cutout), and a Save dialog that answers by itself with a
// file in that folder. Then hands over to the real main.js.
const { app, dialog } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-test-'));
app.setPath('userData', dir);
process.stderr.write(`CUTOUT_TEST_DIR=${dir}\n`); // (run.mjs checks the settings file there)
// A test can name the next answer (what a user types or picks there) by logging "cutout-test:save-as <name>".
let nextSaveName = null;
dialog.showSaveDialog = async () => { const name = nextSaveName || 'out.png'; nextSaveName = null; return { canceled: false, filePath: path.join(dir, name) }; };
app.on('will-quit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* in use */ } });
// The Mac menu bar (main.js buildMacMenu) is outside the page, where the tests can't click it. A test asks
// for an item by logging "cutout-test:menu <label>" in the page; this clicks that item of the real menu.
const { Menu } = require('electron');
const findItem = (items, label) => {
  for (const it of items || []) { if (it.label === label) return it; const sub = findItem(it.submenu && it.submenu.items, label); if (sub) return sub; }
  return null;
};
app.on('web-contents-created', (_e, wc) => wc.on('console-message', (e, _level, legacyMessage) => {
  const message = typeof e.message === 'string' ? e.message : legacyMessage; // Electron 35+: on the event
  if (typeof message === 'string' && message.startsWith('cutout-test:save-as ')) { nextSaveName = path.basename(message.slice(20)); return; }
  if (typeof message !== 'string' || !message.startsWith('cutout-test:menu ')) return;
  const menu = Menu.getApplicationMenu(), item = menu && findItem(menu.items, message.slice(17));
  if (item) item.click();
}));
require('../main.js');

// Another window with Cutout's preload (as a stray or injected page would have) must be refused by
// main.js's IPC handlers: it asks for the version and the clipboard, and reports what it got.
app.whenReady().then(async () => {
  const { BrowserWindow } = require('electron');
  for (let i = 0; i < 100 && !BrowserWindow.getAllWindows().length; i++) await new Promise(r => setTimeout(r, 100));
  const other = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, sandbox: true } });
  try {
    await other.loadURL('data:text/html,<title>other</title>');
    const r = await other.webContents.executeJavaScript(`Promise.all([
      window.cutoutNative.getVersion().then(v => 'answered ' + v, () => 'refused'),
      window.cutoutNative.readClipboard().then(() => 'answered', () => 'refused'),
    ]).then(a => a.join(','))`);
    process.stderr.write(`CUTOUT_TEST_OTHER_WINDOW=${r}\n`);
  } catch (e) { process.stderr.write(`CUTOUT_TEST_OTHER_WINDOW=error ${e.message}\n`); }
  other.destroy();
});
