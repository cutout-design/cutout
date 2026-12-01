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
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(dir, 'out.png') });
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
  if (typeof message !== 'string' || !message.startsWith('cutout-test:menu ')) return;
  const menu = Menu.getApplicationMenu(), item = menu && findItem(menu.items, message.slice(17));
  if (item) item.click();
}));
require('../main.js');
