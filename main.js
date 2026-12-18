'use strict';
/*
 * Cutout desktop app (Electron). Loads the same cutout/ web app and adds native behavior
 * through preload.js → window.cutoutNative, which cutout/app.js uses via its Platform object:
 * clipboard reads, native Save dialog, themed title bar, Open with, drag a layer out as a file,
 * and updates from GitHub Releases.
 */
const { app, BrowserWindow, ipcMain, clipboard, dialog, nativeTheme, nativeImage, Menu, shell, screen, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

const APP_ID = 'app.cutout'; // same as build.appId in package.json (taskbar icon + grouping)
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const THEMES = ['system', 'light', 'dark'];

app.setAppUserModelId(APP_ID);
if (!app.requestSingleInstanceLock()) { app.quit(); return; } // a second launch hands its files to the first

/* ---------- small settings file (theme for the title bar before the page loads, window size) */
const settingsFile = () => path.join(app.getPath('userData'), 'window.json');
let settings = {};
try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (_) { /* first run */ }
function saveSettings() {
  // To a temporary file, then renamed over the old one: a crash or power loss mid-write never leaves
  // a broken file (the next start would quietly go back to defaults).
  const file = settingsFile(), tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(settings));
    try { fs.renameSync(tmp, file); }
    catch (_) { fs.writeFileSync(file, JSON.stringify(settings)); fs.rmSync(tmp, { force: true }); } // held by another program for a moment
  } catch (_) { /* ignore */ }
}

/* ---------- files passed on the command line / Open with / second launch */
function filesFromArgv(argv, cwd = process.cwd()) {
  return argv.slice(1)
    .filter(a => !a.startsWith('-') && IMAGE_EXT.test(a))
    .map(a => path.resolve(cwd, a))
    .filter(p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } });
}
function readEntry(p) {
  try {
    const ext = path.extname(p).slice(1).toLowerCase();
    return { name: path.basename(p), type: MIME[ext] || 'application/octet-stream', data: fs.readFileSync(p) };
  } catch (_) { return null; }
}
let pendingFiles = filesFromArgv(process.argv);
let rendererReady = false;
function openPaths(paths) {
  if (!paths.length) return;
  if (!win || !rendererReady) {
    pendingFiles.push(...paths);
    // Mac: the app keeps running with no window; opening a file brings one back (it picks the file up)
    if (!win && app.isReady()) createWindow();
    return;
  }
  win.webContents.send('files:open', paths.map(readEntry).filter(Boolean));
}
function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
}
app.on('second-instance', (_e, argv, cwd) => { openPaths(filesFromArgv(argv, cwd)); focusWindow(); });
app.on('open-file', (e, p) => { e.preventDefault(); openPaths([p]); }); // macOS

/* ---------- window */
let win = null;
let askingMove = false; // the Move to Applications question is up (no window yet)
// Mac: no separate title strip with "Cutout" in it (Cutout ▾ already names the app); the window
// buttons sit at the left of Cutout's top bar (as Figma and Sketch do). The owner chose this over a
// see-through strip above the top bar ("Glass Strip", tried 2026-12-01).
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
// Windows 11 22H2 (build 22621) and later: the window material (Mica Alt). Earlier Windows keeps today's look.
const MATERIALS_ON = IS_WIN && Number(os.release().split('.')[2] || 0) >= 22621;
// Windows 11: the window's material behind the page (Cutout ▾ → Appearance).
const MATERIALS = ['mica', 'flat']; // shown as Translucent and Solid, as on the Mac
const material = () => (MATERIALS.includes(settings.material) ? settings.material : 'mica');
// ('Mica' is Windows' Mica Alt, the stronger tint Notepad uses)
const winMaterial = m => (m === 'flat' ? 'none' : 'tabbed');
// See-through for the material; Solid gets the theme's color, which shows where the page hasn't painted yet (a fast resize)
const winBackground = m => (m === 'flat' ? (nativeTheme.shouldUseDarkColors ? '#2b2b2b' : '#ffffff') : '#00000000');
// Mac: the window's material (macOS vibrancy) behind the page (Cutout ▾ → Appearance: Translucent = Under Window,
// the owner's pick after trying all of Electron's macOS materials on a Mac; Solid = none).
const MAC_MATERIALS = ['under-window', 'flat'];
const macMaterial = () => (MAC_MATERIALS.includes(settings.macMaterial) ? settings.macMaterial : 'under-window');
// The window buttons where other apps have them (within a point or two of Chrome, Finder and Office, measured on
// the owner's Mac), centered in the 44 px top bar.
const BUTTON_SPOT = { x: 16, y: 15 };
// Mac: the window buttons' spot and the material, and tells the page (app.js relayouts)
function applyTitleBar() {
  if (!win || !IS_MAC) return;
  win.setWindowButtonPosition(BUTTON_SPOT);
  const mat = macMaterial();
  win.setVibrancy(mat === 'flat' ? null : mat);
  // The material shows only through a see-through window; Solid keeps the themed color
  // (it shows while the window resizes, before the page catches up).
  win.setBackgroundColor(mat !== 'flat' ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#2b2b2b' : '#ffffff');
  win.webContents.send('titlebar:style', 'inline');
}
/** A short local record of start-up trouble (load retries, a dead graphics or page process), so an empty
 *  window can be explained afterwards: `launch.log` in the settings folder, the last 20 lines, time and
 *  reason only. It stays on this computer; nothing is sent anywhere. */
function launchLog(line) {
  try {
    const file = path.join(app.getPath('userData'), 'launch.log');
    let lines = [];
    try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch (_) { /* first line */ }
    lines.push(`${new Date().toISOString()} ${app.getVersion()} ${line}`);
    fs.writeFileSync(file, lines.slice(-20).join('\n') + '\n');
  } catch (_) { /* a log must never stop the app */ }
}
let pageUp = null; // called when the page asks for its start-up files (files:startup): its code is running
/** If Cutout's page doesn't come up, load it again (twice at most). Seen once on a Mac on the first start
 *  after an update: the window showed, empty, and nothing had crashed; the next start was fine. Up means
 *  the page's code ran far enough to ask for its start-up files (files:startup, the same handshake that
 *  hands it files opened from Finder or Explorer), so a page busy with a big file is never reloaded.
 *  Covers a load that fails, a page that isn't up 8 s after a load starts, and a page process that dies. */
function watchPageLoad(w, load) {
  const wc = w.webContents;
  let tries = 0, timer = null;
  const stop = () => clearTimeout(timer);
  const retry = why => {
    stop();
    rendererReady = false; // (files opened meanwhile wait for the new page to ask for them)
    if (w.isDestroyed()) return;
    if (tries >= 2) { launchLog(`page not up (${why}); no more retries`); return; }
    tries++;
    launchLog(`page not up (${why}); loading it again`);
    setTimeout(() => {
      if (w.isDestroyed()) return;
      load().catch(() => { /* did-fail-load retries */ });
      arm();
    }, 300);
  };
  const arm = () => { stop(); timer = setTimeout(() => { if (!rendererReady) retry('not up 8 s after loading started'); }, 8000); };
  pageUp = () => { stop(); if (tries) launchLog('page up'); };
  wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => { if (isMainFrame && code !== -3) retry(`load failed: ${code} ${desc}`); }); // -3: replaced by a newer load
  wc.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') retry(`page process gone: ${d.reason}`); });
  arm();
}
// The graphics process drawing the window: when it dies, the page may be up but show nothing
app.on('child-process-gone', (_e, d) => { if (d.type === 'GPU' && d.reason !== 'clean-exit') launchLog(`graphics process gone: ${d.reason} (${d.exitCode})`); });
function createWindow() {
  const b = settings.bounds;
  const onScreen = b && screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + 40 > a.y;
  });
  win = new BrowserWindow({
    ...(onScreen ? b : { width: 1400, height: 900 }),
    minWidth: 720,
    minHeight: 480,
    show: false,
    title: 'Cutout',
    icon: path.join(__dirname, 'cutout', 'icons', 'icon.ico'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#2b2b2b' : '#ffffff',
    autoHideMenuBar: true,
    ...(IS_MAC ? {
      titleBarStyle: 'hiddenInset',
      trafficLightPosition: BUTTON_SPOT,
      ...(macMaterial() !== 'flat' ? { vibrancy: macMaterial(), backgroundColor: '#00000000' } : {}),
    } : {}),
    // Windows 11: Mica in the title bar (the page itself stays solid, so only the title bar shows it)
    ...(MATERIALS_ON ? { backgroundMaterial: winMaterial(material()), backgroundColor: winBackground(material()) } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (onScreen && settings.maximized) win.maximize();
  // The page reads the Mac title bar look before its first paint (theme.js); later changes come by IPC.
  const loadPage = () => win.loadFile(path.join(__dirname, 'cutout', 'index.html'), IS_MAC ? { query: { titlebar: 'inline', material: macMaterial() } } : MATERIALS_ON ? { query: { titlebar: 'windows', material: material() } } : {});
  // Tests only (from source): the first N loads fail or come up empty, as the one seen on a Mac did
  let testBad = !app.isPackaged && Number(process.env.CUTOUT_TEST_BAD_LOADS) || 0;
  const testMode = process.env.CUTOUT_TEST_BAD_LOAD_MODE === 'empty' ? 'empty' : 'fail';
  const load = () => {
    if (testBad > 0) { testBad--; return testMode === 'empty' ? win.loadURL('data:text/html,<title>Cutout</title>') : win.loadFile(path.join(__dirname, 'cutout', 'missing.html')); }
    return loadPage();
  };
  load().catch(() => { /* did-fail-load handles it (watchPageLoad) */ });
  watchPageLoad(win, load);
  if (IS_MAC) {
    // Full screen hides the window buttons: the page drops the room it kept for them.
    win.on('enter-full-screen', () => win.webContents.send('titlebar:fullscreen', true));
    win.on('leave-full-screen', () => win.webContents.send('titlebar:fullscreen', false));
  }
  win.once('ready-to-show', () => win.show());
  if (IS_MAC) setAppMenu(); // the window lists itself in the Window menu now: drop the Cutout item

  const wc = win.webContents;
  wc.setVisualZoomLevelLimits(1, 1); // no pinch zoom of the whole UI (Cutout zooms the canvas itself)
  // Never navigate away from the app (e.g. a file dropped outside the canvas); links open in the browser.
  wc.on('will-navigate', e => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Developer tools (F12 / Ctrl+Shift+I) only when running from source.
  wc.on('before-input-event', (e, input) => {
    if (app.isPackaged || input.type !== 'keyDown') return;
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      wc.toggleDevTools();
      e.preventDefault();
    }
  });
  // The page asks before closing with unsaved changes (beforeunload). Electron doesn't show a
  // dialog for that by itself, so show one here.
  wc.on('will-prevent-unload', e => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: 'Cutout',
      message: 'You have unsaved changes',
      buttons: ['Close without saving', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    if (choice === 0) e.preventDefault(); // close anyway
    else installOnClose = moveOnClose = false; // Restart to Update waits for the next quit; no move
  });

  win.on('close', () => {
    settings.maximized = win.isMaximized();
    settings.bounds = win.getNormalBounds();
    saveSettings();
  });
  win.on('closed', () => {
    win = null; rendererReady = false;
    if (IS_MAC) setAppMenu(); // the Window menu offers Cutout again
    if (installOnClose) installUpdate();
    else if (moveOnClose) moveToApplications();
  });
}

/* ---------- IPC (see preload.js) */
// Every call must come from the top frame of the main window (never a frame inside it or another
// window). Anything else is refused. The page isn't checked: the window never navigates away from
// Cutout's own (will-navigate is prevented in createWindow).
const fromCutout = e => !!win && !win.isDestroyed() && e.sender === win.webContents && !!e.senderFrame && e.senderFrame === win.webContents.mainFrame;
function handle(channel, fn) {
  ipcMain.handle(channel, (e, ...args) => { if (!fromCutout(e)) throw new Error('Not allowed'); return fn(e, ...args); });
}
function listen(channel, fn) {
  ipcMain.on(channel, (e, ...args) => { if (fromCutout(e)) fn(e, ...args); });
}
// Electron 45+ clipboard: W3C-style read() → ClipboardItem[] with getType(mime) → Blob.
handle('clipboard:read', async () => {
  const items = await clipboard.read();
  const bytes = async (item, type) => Buffer.from(await (await item.getType(type)).arrayBuffer());
  for (const item of items) {
    const type = item.types.find(t => t.startsWith('image/'));
    if (!type) continue;
    const data = await bytes(item, type);
    return { png: type === 'image/png' ? data : nativeImage.createFromBuffer(data).toPNG() };
  }
  const text = async type => {
    for (const item of items) if (item.types.includes(type)) return (await bytes(item, type)).toString('utf8');
    return '';
  };
  return { text: await text('text/plain'), html: await text('text/html') };
});

const savePaths = new Set(); // only files the user picked in a Save dialog can be written
handle('file:save-dialog', async (_e, suggestedName) => {
  const png = { name: 'PNG image', extensions: ['png'] };
  const jpg = { name: 'JPEG image', extensions: ['jpg', 'jpeg'] };
  const dir = settings.saveDir && fs.existsSync(settings.saveDir) ? settings.saveDir : app.getPath('desktop');
  const name = String(suggestedName || 'cutout.png').replace(/[\\/:*?"<>|]/g, '-');
  const r = await dialog.showSaveDialog(win, {
    // Mac App Store build (sandboxed): the folder saved last may not be readable after a relaunch, so
    // pass only the name and let the system's Save panel open in the folder it remembers.
    defaultPath: process.mas ? name : path.join(dir, name),
    filters: /\.jpe?g$/i.test(name) ? [jpg, png] : [png, jpg],
  });
  if (r.canceled || !r.filePath) return null;
  settings.saveDir = path.dirname(r.filePath);
  saveSettings();
  savePaths.add(r.filePath);
  return r.filePath;
});
handle('file:write', async (_e, filePath, bytes) => {
  if (!savePaths.has(filePath)) throw new Error('Not a chosen save location');
  const data = Buffer.from(bytes);
  // Mac App Store build (sandboxed): the Save panel grants this one file, not its folder, so a temp file
  // next to it can't be created. Write the file itself (tests/mas/sandbox-check.mjs checks this).
  if (process.mas) { await fs.promises.writeFile(filePath, data); return; }
  const tmp = `${filePath}.cutout-tmp`;
  await fs.promises.writeFile(tmp, data);
  // Replace in one step, so a failed save never leaves half a file. Right after a write, Dropbox,
  // antivirus or Explorer thumbnails can hold either file for a moment (EPERM/EBUSY), so retry briefly.
  for (let i = 0; ; i++) {
    try { await fs.promises.rename(tmp, filePath); return; }
    catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { await fs.promises.rm(tmp, { force: true }); throw e; }
      if (i < 8) { await new Promise(r => setTimeout(r, 50 * (i + 1))); continue; }
      // Still locked: write straight to the file instead.
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      await fs.promises.writeFile(filePath, data);
      return;
    }
  }
});

listen('material:set', (_e, m) => {
  if (IS_MAC && MAC_MATERIALS.includes(m)) {
    settings.macMaterial = m;
    saveSettings();
    applyTitleBar();
    return;
  }
  if (!MATERIALS_ON || !MATERIALS.includes(m)) return;
  settings.material = m;
  saveSettings();
  if (win && !win.isDestroyed()) { win.setBackgroundMaterial(winMaterial(m)); win.setBackgroundColor(winBackground(m)); }
});
// Solid follows the theme (light or dark) for that color too, on Windows and the Mac
nativeTheme.on('updated', () => {
  if (!win || win.isDestroyed()) return;
  if (MATERIALS_ON) win.setBackgroundColor(winBackground(material()));
  if (IS_MAC && macMaterial() === 'flat') applyTitleBar();
});

listen('theme:set', (_e, pref) => {
  if (!THEMES.includes(pref) || nativeTheme.themeSource === pref) return;
  nativeTheme.themeSource = pref;
  settings.theme = pref;
  saveSettings();
});

handle('files:startup', () => {
  rendererReady = true;
  if (pageUp) pageUp();
  scheduleUpdateChecks();
  if (update.waiting) { // found while no window was open: offer it now (the page listens already)
    const r = update.waiting;
    update.waiting = null;
    setTimeout(() => { if (win && rendererReady && !update.ready && !update.downloading) win.webContents.send('update:available', r); }, 0);
  }
  if (checkOnOpen) { // Check for Updates chosen while the window was closed
    checkOnOpen = false;
    setTimeout(() => { if (win && rendererReady) win.webContents.send('menu:command', 'checkUpdates'); }, 0);
  }
  const list = pendingFiles.map(readEntry).filter(Boolean);
  pendingFiles = [];
  return list;
});

handle('app:version', () => app.getVersion());

// Drag a layer out as a real PNG file: write it to a temp folder and hand it to the OS drag.
const dragDirs = [];
listen('drag:start', async (e, name, bytes, iconBytes) => {
  try {
    // Earlier drags have been dropped by now: remove their files instead of keeping every one
    // until quit (a few recent ones stay, in case an app is still reading its drop).
    while (dragDirs.length > 2) { try { fs.rmSync(dragDirs.shift(), { recursive: true, force: true }); } catch (_) { /* in use */ } }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-drag-'));
    dragDirs.push(dir);
    const file = path.join(dir, String(name || 'layer.png').replace(/[\\/:*?"<>|]/g, '-'));
    // Written without blocking the app (a big layer is tens of MB); the icon comes small from the
    // page, so nothing here decodes or scales the whole image.
    await fs.promises.writeFile(file, Buffer.from(bytes));
    let icon = iconBytes ? nativeImage.createFromBuffer(Buffer.from(iconBytes)) : nativeImage.createEmpty();
    const s = icon.getSize();
    if (icon.isEmpty() || s.width > 96 || s.height > 96) icon = nativeImage.createFromPath(path.join(__dirname, 'cutout', 'icons', 'icon-48.png'));
    e.sender.startDrag({ file, icon });
  } catch (_) { /* ignore: the drag simply doesn't start */ }
});
app.on('will-quit', () => {
  for (const d of dragDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) { /* in use */ } }
});

/* ---------- updates (electron-updater, from this repository's GitHub Releases) */
// Once a day (at launch, and every 24 hours while Cutout stays open) Cutout asks GitHub whether a newer
// release is out. The check carries nothing about the user or the computer: user agent "Cutout", no
// version, no ID, no language, no cookies (electron-updater has a session of its own). Downloading an update
// first fetches the installed version's .blockmap (named after it) for a differential download; docs/privacy.md says so. The page shows the dialogs:
// "available" (Download Update / Later / Skip This Version), then "ready" (Restart to Update / Later;
// otherwise the update installs when Cutout quits). Off when running from source, except in tests, and in the
// Microsoft Store and Mac App Store versions: the store updates those (process.windowsStore / process.mas).
const DAY = 24 * 60 * 60 * 1000;
const testFeed = !app.isPackaged && process.env.CUTOUT_UPDATE_CONFIG; // tests: an app-update.yml for a local server
const fromStore = !!(process.windowsStore || process.mas);
const updatesOn = (app.isPackaged && process.platform !== 'linux' && !fromStore) || !!testFeed;
let updater = null;
let installOnClose = false, moveOnClose = false;
const update = { version: null, ready: null, downloading: null, timer: null, waiting: null };
function getUpdater() {
  if (updater || !updatesOn) return updater;
  updater = require('electron-updater').autoUpdater;
  updater.logger = null;
  updater.autoDownload = false; // only after Download Update
  updater.autoInstallOnAppQuit = true; // Later on "ready": it installs when Cutout quits
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  if (testFeed) {
    updater.forceDevUpdateConfig = true;
    updater.updateConfigPath = testFeed;
  }
  // electron-updater keeps a random ID per install (.updaterId, for staged rollouts) and sends it as
  // x-user-staging-id. Cutout has no staged rollouts: no ID file, and the header is removed below.
  updater.getOrCreateStagingUserId = async () => '00000000-0000-4000-8000-000000000000';
  session.fromPartition('electron-updater', { cache: false }).webRequest.onBeforeSendHeaders((d, done) => {
    const headers = {};
    for (const [k, v] of Object.entries(d.requestHeaders)) if (!/^(x-user-staging-id|user-agent|accept-language)$/i.test(k)) headers[k] = v;
    headers['User-Agent'] = 'Cutout';
    done({ requestHeaders: headers });
  });
  updater.requestHeaders = { 'User-Agent': 'Cutout' };
  updater.on('download-progress', p => { if (win) win.webContents.send('update:progress', Math.floor(p.percent || 0)); });
  return updater;
}
function scheduleUpdateChecks() {
  if (!updatesOn || update.timer) return;
  const auto = async () => {
    if (update.ready || update.downloading || Date.now() - (settings.lastUpdateCheck || 0) < DAY) return;
    const r = await checkForUpdate(false);
    if (!r) return;
    // Mac, no window open: keep the result for the next window (the day's check is used up)
    if (win && rendererReady) win.webContents.send('update:available', r); else update.waiting = r;
  };
  setTimeout(auto, testFeed ? 1000 : 5000); // once launch has settled
  update.timer = setInterval(auto, 60 * 60 * 1000); // hourly: has a day passed?
}
/** → { status: 'available', version, current } | { status: 'ready', version } | { status: 'current' }
 *  | { status: 'error' }. Automatic checks return null unless there is something to show. */
async function checkForUpdate(manual) {
  const u = getUpdater();
  if (!u) return manual ? { status: 'error' } : null;
  if (update.ready) return { status: 'ready', version: update.ready };
  try {
    // A server that never answers would leave Check for Updates waiting forever: give up after 30 s.
    // electron-updater hands a check that is still running to every later caller, so after a timeout
    // it is dropped (its checkForUpdatesPromise), or every later check would wait on the dead one too.
    const check = u.checkForUpdates();
    check.catch(() => {}); // a dropped check may still fail later: nobody waits for it then
    let timer;
    const r = await Promise.race([check, new Promise((_, no) => { timer = setTimeout(() => {
      if (u.checkForUpdatesPromise === check) u.checkForUpdatesPromise = null;
      no(new Error('timeout'));
    }, testFeed && process.env.CUTOUT_UPDATE_TIMEOUT ? Number(process.env.CUTOUT_UPDATE_TIMEOUT) : 30000); })])
      .finally(() => clearTimeout(timer));
    if (!manual) { settings.lastUpdateCheck = Date.now(); saveSettings(); } // a manual check doesn't use up the daily one
    const version = r && r.isUpdateAvailable ? String(r.updateInfo.version) : null;
    if (!version) return manual ? { status: 'current' } : null;
    if (!manual && settings.skipVersion === version) return null; // Skip This Version: only a manual check shows it
    update.version = version;
    return { status: 'available', version, current: app.getVersion() };
  } catch (_) {
    return manual ? { status: 'error' } : null; // offline is normal: automatic checks stay quiet
  }
}
function installUpdate() {
  installOnClose = false;
  // Not silent: the installer's progress window shows while it installs (silent, nothing showed for
  // 10 to 20 seconds, which looked like Cutout had quit). It starts the new version when done.
  if (update.ready && updater) updater.quitAndInstall(false, true);
}
handle('update:supported', () => updatesOn);
handle('update:check', () => checkForUpdate(true));
handle('update:download', async () => {
  const u = getUpdater();
  if (!u || !update.version) return { status: 'error' };
  if (update.ready) return { status: 'ready', version: update.ready };
  // Mac: the update can only replace Cutout in the Applications folder, so offer to move it there now.
  // Moving reopens Cutout from Applications; the window closes first, so unsaved changes get their question.
  if (process.platform === 'darwin' && app.isPackaged && !inApplications()) {
    const r = await dialog.showMessageBox(win, {
      type: 'question',
      message: 'Move Cutout to the Applications folder?',
      detail: 'Cutout can update itself only from the Applications folder. It reopens from there; then choose Check for Updates again.',
      buttons: ['Move to Applications', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response !== 0) return { status: 'cancel' };
    if (!win) { moveToApplications(); return { status: 'moving' }; }
    moveOnClose = true;
    win.close();
    return { status: 'moving' };
  }
  try {
    update.downloading = update.downloading || u.downloadUpdate();
    await update.downloading;
    update.ready = update.version;
    return { status: 'ready', version: update.ready };
  } catch (_) {
    return { status: 'error' };
  } finally {
    update.downloading = null;
  }
});
listen('update:skip', () => {
  if (!update.version) return;
  settings.skipVersion = update.version;
  saveSettings();
});
// Restart to Update: close the window first, so unsaved changes still get their question. If the
// user keeps the window open, nothing happens now (the update still installs on quit).
listen('update:restart', () => {
  if (!update.ready) return;
  if (!win) { installUpdate(); return; }
  installOnClose = true;
  win.close();
});

/* ---------- app */
// Windows/Linux: no menu bar (Cutout has its own menus; also drops Electron's default Reload/DevTools keys).
// Mac: a menu bar is expected, and without an Edit menu ⌘C / ⌘V don't even work in text fields.
// Cut / Copy / Paste use the system roles (the page gets cut / copy / paste events); Undo, Redo and
// Select all go to the page, which decides between text editing and Cutout's own commands.
function buildMacMenu() {
  const toPage = cmd => () => { if (win) win.webContents.send('menu:command', cmd); };
  return Menu.buildFromTemplate([
    {
      label: 'Cutout',
      submenu: [
        { role: 'about' },
        ...(updatesOn ? [{ label: 'Check for Updates', click: checkForUpdatesFromMenu }] : []),
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: toPage('undo') },
        { label: 'Redo', accelerator: 'Shift+CmdOrCtrl+Z', click: toPage('redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { label: 'Select All', accelerator: 'CmdOrCtrl+A', click: toPage('selectAll') },
      ],
    },
    {
      // macOS lists open windows in this menu by itself. With the window closed (the app keeps running,
      // as Mac apps do) the menu offers Cutout to bring it back: App Review asked for a menu item
      // (Guideline 4, 2026-12-18); the Dock icon alone wasn't enough.
      role: 'window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
        ...(win ? [] : /** @type {Electron.MenuItemConstructorOptions[]} */ ([{ type: 'separator' }, { label: 'Cutout', enabled: !askingMove, click: reopenWindow }])),
      ],
    },
    {
      role: 'help', // macOS adds its menu search field here
      submenu: [
        { label: 'User Guide', click: () => shell.openExternal('https://cutout.design/guide/') },
        // The system's About window can't hold a link, so the Mac app has Privacy here
        // (Windows and the browser: a link in Cutout's About box). App stores ask for one in the app.
        { label: 'Privacy Policy', click: () => shell.openExternal('https://cutout.design/privacy/') },
      ],
    },
  ]);
}
function setAppMenu() { Menu.setApplicationMenu(IS_MAC ? buildMacMenu() : null); }
setAppMenu();
app.whenReady().then(async () => {
  // Permissions: Electron says yes to every one unless told otherwise. Cutout needs only the clipboard:
  // writing an image (Copy, through the async clipboard API: refused, Copy fails) and reading it (refused,
  // pasting back what was just copied failed most of the time in the tests). Camera, microphone,
  // location, notifications and the rest are refused, asked or only checked.
  const allowed = new Set(['clipboard-sanitized-write', 'clipboard-read']);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));
  if (THEMES.includes(settings.theme)) nativeTheme.themeSource = settings.theme; // title bar right from the start
  // Mac About window: just "Cutout" and "Version x.y.z" (no build number in parentheses, no copyright).
  if (process.platform === 'darwin') {
    app.setAboutPanelOptions({ applicationName: 'Cutout', applicationVersion: app.getVersion(), version: '', copyright: '' });
    if (await offerMoveToApplications()) return; // moved: the copy in Applications starts instead
    if (settings.movedNotice && inApplications()) {
      settings.movedNotice = false;
      saveSettings();
      await dialog.showMessageBox({ type: 'info', message: 'Cutout is now in the Applications folder', detail: 'If the copy you opened is still there, you can delete it (in Downloads, for example), or eject its disk image.', buttons: ['OK'] });
    }
  }
  if (!win) createWindow(); // a file opened while the Move question showed may have opened it already
});
// Mac: updates can only replace Cutout when it runs from the Applications folder. Opened straight
// from Downloads, macOS runs a hidden read-only copy (App Translocation) and the update fails. So offer
// to move it there (as many Mac apps do). Do Not Move is remembered for this copy of Cutout only
// (noMoveCopy: which unpacked copy it was): deleting the app can't clear settings on a Mac (no code runs),
// so a fresh download asks again. 2.0.0 and 2.0.1 remembered it for good (noMoveOffer); that is dropped.
// Download Update still offers the move. Not when opened with files: moving restarts Cutout, and the
// files would be lost.
/** Tells copies of Cutout apart: the file number of this copy's Info.plist (new for every unzip or copy;
 *  APFS never reuses them). The same in macOS's translocated view of that copy. Not the creation time:
 *  unzipping can restore the times stored in the zip, which are the same for every download. */
function macCopyId() {
  try { return String(fs.statSync(path.join(macBundle(), 'Contents', 'Info.plist'), { bigint: true }).ino); } catch (_) { return ''; }
}
/** The Cutout.app this process runs from (…/Cutout.app/Contents/MacOS/Cutout → …/Cutout.app). */
function macBundle() { return path.resolve(process.execPath, '..', '..', '..'); }
/** True only when Cutout really runs from an Applications folder. A copy there that macOS still runs
 *  from a hidden translocated copy (it kept the "downloaded" flag) doesn't count: it can't update. */
function inApplications() {
  const b = macBundle();
  return ['/Applications', path.join(os.homedir(), 'Applications')].some(dir => b.startsWith(dir + '/'));
}
async function offerMoveToApplications() {
  if (settings.noMoveOffer !== undefined) { delete settings.noMoveOffer; saveSettings(); }
  if (!updatesOn || !app.isPackaged || pendingFiles.length) return false;
  if (settings.noMoveCopy && settings.noMoveCopy === macCopyId()) return false;
  if (inApplications()) return false;
  askingMove = true; // a Dock click meanwhile must not open a window behind the question
  setAppMenu(); // nor Window → Cutout
  const r = await dialog.showMessageBox({
    type: 'question',
    message: 'Move Cutout to the Applications folder?',
    detail: 'Cutout can update itself only from the Applications folder.',
    buttons: ['Move to Applications', 'Do Not Move'],
    defaultId: 0,
    cancelId: 1,
  }).finally(() => { askingMove = false; setAppMenu(); });
  if (r.response === 0) return moveToApplications();
  settings.noMoveCopy = macCopyId();
  saveSettings();
  return false;
}
/** Copies this Cutout.app to /Applications (replacing an older one, which goes to the Trash), removes
 *  the "downloaded from the Internet" flag from the copy, puts the original in the Trash when it can,
 *  and reopens from Applications. Electron's own app.moveToApplicationsFolder kept the flag, so macOS
 *  went on running the copy in Applications from a hidden translocated copy, and updates refused
 *  ("move Cutout to the Applications folder") although it was there. Returns false if it couldn't move. */
async function moveToApplications() {
  const src = macBundle();
  const dest = '/Applications/Cutout.app', tmp = '/Applications/.Cutout-moving.app';
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    execFileSync('/usr/bin/ditto', [src, tmp]); // keeps the code signature, symlinks and permissions
    try { execFileSync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', tmp]); } catch (_) { /* no flag to remove */ }
    if (fs.existsSync(dest)) await shell.trashItem(dest);
    fs.renameSync(tmp, dest);
  } catch (_) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (__) { /* nothing to clean */ }
    dialog.showMessageBoxSync({ type: 'warning', message: 'Couldn’t move Cutout', detail: 'Drag Cutout to the Applications folder in Finder.' });
    return false;
  }
  // The original: a translocated copy has no known real place, and macOS can refuse to trash one in
  // Downloads without asking. Either way the copy in Applications says once that it can be deleted.
  let leftBehind = src.includes('/AppTranslocation/');
  if (!leftBehind && src !== dest) leftBehind = !(await shell.trashItem(src).then(() => true, () => false));
  settings.movedNotice = leftBehind;
  saveSettings();
  app.relaunch({ execPath: path.join(dest, 'Contents', 'MacOS', 'Cutout'), args: [] });
  app.exit(0);
  return true;
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
// The page runs the check and shows its dialogs: with the window closed, open it and check once it's up.
let checkOnOpen = false;
function checkForUpdatesFromMenu() {
  if (win && rendererReady) { win.webContents.send('menu:command', 'checkUpdates'); return; }
  checkOnOpen = true;
  reopenWindow();
}
function reopenWindow() { if (!win && !askingMove) createWindow(); }
app.on('activate', reopenWindow); // Dock icon
