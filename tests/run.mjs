// Runs Cutout's tests: starts the app (tests/harness.js), drives it over the DevTools protocol, prints
// every check and exits with 1 if any failed. Usage: npm test   (or: node tests/run.mjs [suite...])
//
// Page suites (tests/page/*.js) each define window.<name>() returning ['PASS  …' | 'FAIL  …', …];
// they work on made-up images only. tests/a11y.mjs sends real key and mouse input instead.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const electron = createRequire(import.meta.url)('electron'); // the path to the Electron binary
const PAGE_SUITES = [ // file → the function it defines; saveTests first (it expects a document never saved)
  ['save-tests.js', 'saveTests'], ['app-tests.js', 'appTests'], ['clip-tests.js', 'clipTests'],
  ['shrink-tests.js', 'shrinkTests'], ['scan-tests.js', 'scanTests'], ['fill-tests.js', 'fillTests'],
  ['seam-tests.js', 'seamTests'], ['layer-sel-tests.js', 'layerSelTests'], ['review-tests.js', 'reviewTests'],
  ['more-tests.js', 'moreTests'], ['autoscroll-tests.js', 'autoScrollTests'], ['pixels-tests.js', 'pixelsTests'], ['panel-tests.js', 'panelTests'], ['wide-color-tests.js', 'wideColorTests'], ['hardening-tests.js', 'hardeningTests'],
  ['cancel-fill-tests.js', 'cancelFillTests'],
  ['rows-tests.js', 'rowsTests'],
  ['command-tests.js', 'commandTests'],
  ['scan-core-tests.js', 'scanCoreTests'],
  ['snap-tests.js', 'snapTests'],
  ['labels-tests.js', 'labelsTests'],
  ['scale-tests.js', 'scaleTests'],
];
const only = process.argv.slice(2);
const wanted = name => !only.length || only.some(o => name.toLowerCase().includes(o.toLowerCase()));

const port = 9400 + Math.floor(Math.random() * 400);
const args = [path.join(here, 'harness.js'), `--remote-debugging-port=${port}`];
if (process.platform === 'linux') args.push('--no-sandbox'); // CI containers have no setuid sandbox
const app = spawn(electron, args, { cwd: path.join(here, '..'), stdio: ['ignore', 'ignore', 'pipe'] });
let appErr = '';
app.stderr.on('data', d => { appErr += d; });

const wait = ms => new Promise(r => setTimeout(r, ms));
let failed = 0, passed = 0, ws;
try {
  // the app's page, once it's up
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && /index\.html/.test(t.url)); } catch (_) { /* not yet */ }
    if (!page) await wait(300);
  }
  if (!page) throw new Error('Cutout did not start' + (appErr ? `:\n${appErr.slice(-2000)}` : ''));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no); });
  let id = 0; const pending = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails).slice(0, 500));
    return r.result.result.value;
  };
  await send('Page.bringToFront'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  for (let i = 0; i < 50 && !(await ev('!!window.Cutout').catch(() => false)); i++) await wait(200);
  await wait(1200); // the Smart fill worker warms up at idle after launch

  const report = (name, out) => {
    const lines = Array.isArray(out) ? out : String(out ?? '').split('\n').filter(Boolean); // some suites return one text block
    console.log(`\n== ${name}`);
    for (const l of lines) {
      if (l.startsWith('FAIL')) { failed++; console.log(l); } else if (l.startsWith('PASS')) { passed++; if (process.env.VERBOSE) console.log(l); } else console.log(l);
    }
    console.log(`   ${lines.filter(l => l.startsWith('PASS')).length} passed, ${lines.filter(l => l.startsWith('FAIL')).length} failed`);
  };
  for (const [file, fn] of PAGE_SUITES) {
    if (!wanted(fn)) continue;
    try {
      await ev(fs.readFileSync(path.join(here, 'page', file), 'utf8'));
      report(fn, await ev(`${fn}()`));
    } catch (e) { report(fn, [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('hardening')) { // memory: needs a garbage collection between two page steps
    try {
      const out = [], check = (name, ok, info = '') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
      const p = await ev('hardeningGcPrepare()');
      check('Shrink to content still knows the selection already fits', p.fitted && p.fits, JSON.stringify(p));
      await send('HeapProfiler.collectGarbage'); await wait(100); await send('HeapProfiler.collectGarbage');
      check('...without keeping a replaced layer image in memory', p.replaced && await ev('hardeningGcCheck()'));
      report('hardening (memory)', out);
    } catch (e) { report('hardening (memory)', [`FAIL  the suite stopped: ${e.message}`]); }
    try { // the desktop app (main.js): permissions and the settings file
      const out = [], check = (name, ok, info = '') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
      const p = await ev(`(async () => {
        const out = {};
        for (const name of ['camera', 'microphone', 'geolocation', 'notifications', 'clipboard-write']) {
          try { out[name] = (await navigator.permissions.query({ name })).state; } catch (e) { out[name] = e.name; }
        }
        out.ask = await Notification.requestPermission();
        try { await navigator.mediaDevices.getUserMedia({ video: true }); out.use = 'granted'; } catch (e) { out.use = e.name; }
        return out;
      })()`);
      check('the app refuses permissions it doesn\'t use (camera, microphone, location, notifications)',
        p.camera === 'denied' && p.microphone === 'denied' && p.geolocation === 'denied' && p.notifications === 'denied' && p.ask === 'denied' && p.use !== 'granted', JSON.stringify(p)); // (the camera's error name depends on the machine: none attached gives another)
      check('...and keeps the clipboard (Copy)', p['clipboard-write'] === 'granted', p['clipboard-write']);
      const dir = (/CUTOUT_TEST_DIR=(.+)/.exec(appErr) || [])[1]?.trim();
      // (the theme to put back stays in the page, so no value is pasted into evaluated code)
      await ev(`(() => { const C = Cutout; window.__themeBefore = C.state.opts.theme || 'system'; C.state.opts.theme = 'dark'; C.applyTheme(); return true; })()`); await wait(300);
      const file = dir && path.join(dir, 'window.json');
      let saved = null; try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* checked below */ }
      check('the settings file is written whole (theme saved)', saved && saved.theme === 'dark', dir ? JSON.stringify(saved) : 'no settings folder reported');
      check('...through a temporary file that is gone afterwards', !!dir && !fs.existsSync(`${file}.tmp`));
      await ev(`(() => { const C = Cutout; C.state.opts.theme = window.__themeBefore; delete window.__themeBefore; C.applyTheme(); return true; })()`);
      // main.js answers only Cutout's own window (tests/harness.js asks from another one)
      for (let i = 0; i < 50 && !/CUTOUT_TEST_OTHER_WINDOW=/.test(appErr); i++) await wait(100);
      const other = (/CUTOUT_TEST_OTHER_WINDOW=(.*)/.exec(appErr) || [])[1]?.trim();
      check('the app refuses calls from any other window', other === 'refused,refused', other || 'no report');
      check('...and answers its own', /^\d+\.\d+\.\d+/.test(await ev('cutoutNative.getVersion()')));
      report('hardening (desktop app)', out);
    } catch (e) { report('hardening (desktop app)', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('figma')) {
    try {
      const figma = (await import('./figma.mjs')).default;
      report('figma paste (copies built from scratch)', await figma({ ev, wait }));
    } catch (e) { report('figma', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('a11y')) {
    try {
      const a11y = (await import('./a11y.mjs')).default;
      report('a11y (real key and mouse input)', await a11y({ send, ev, wait }));
    } catch (e) { report('a11y', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('host')) { // Cutout inside a host (the Figma plugin): the page reloads with a stand-in host
    let id = null;
    // Waits for the NEW page: with the stand-in host it has window.__host, without it it hasn't (the
    // old page is the opposite, so a reload that hasn't started yet can't pass for a finished one)
    const reload = async withHost => {
      await ev('window.Cutout && (Cutout.state.layers.length = 0), true'); // nothing unsaved: no prompt
      await send('Page.reload', { ignoreCache: true });
      const ready = `!!(window.Cutout && document.readyState === "complete" && ${withHost ? '' : '!'}window.__host)`;
      let ok = false;
      for (let i = 0; i < 100 && !(ok = await ev(ready).catch(() => false)); i++) await wait(200);
      if (!ok) throw new Error('the page did not reload');
      await wait(300);
    };
    try {
      await send('Page.enable');
      id = (await send('Page.addScriptToEvaluateOnNewDocument', { source: fs.readFileSync(path.join(here, 'host-stub.js'), 'utf8') })).result.identifier;
      await reload(true);
      await ev(fs.readFileSync(path.join(here, 'page', 'host-tests.js'), 'utf8'));
      report('hostTests (inside a host, e.g. the Figma plugin)', await ev('hostTests()'));
    } catch (e) { report('hostTests', [`FAIL  the suite stopped: ${e.message}`]); }
    finally {
      if (id) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }); await reload(false); }
    }
  }
  if (wanted('plugin')) { // the Figma plugin's window, built from this checkout, with this suite playing Figma
    let moved = false;
    const at = async (url, ready) => {
      await ev('window.Cutout && (Cutout.state.layers.length = 0), true'); // nothing unsaved: no prompt
      await send('Page.navigate', { url });
      let ok = false;
      for (let i = 0; i < 100 && !(ok = await ev(ready).catch(() => false)); i++) await wait(200);
      if (!ok) throw new Error('the page did not open: ' + url);
      await wait(300);
    };
    try {
      await new Promise((ok, no) => {
        let err = '';
        const b = spawn(process.execPath, [path.join(here, '..', 'figma-plugin', 'build.mjs')], { stdio: ['ignore', 'ignore', 'pipe'] });
        b.stderr.on('data', d => { err += d; });
        b.on('exit', c => (c ? no(new Error('the plugin build failed: ' + err.trim().slice(-500))) : ok()));
      });
      const home = await ev('location.href');
      moved = home;
      await at(new URL('../figma-plugin/dist/ui.html', import.meta.url).href, '!!(window.Cutout && window.cutoutHost && document.readyState === "complete")');
      await ev(fs.readFileSync(path.join(here, 'page', 'plugin-tests.js'), 'utf8'));
      report('pluginTests (the Figma plugin window, Figma played by the suite)', await ev('pluginTests()'));
    } catch (e) { report('pluginTests', [`FAIL  the suite stopped: ${e.message}`]); }
    finally {
      if (moved) await at(moved, '!!(window.Cutout && document.readyState === "complete" && !window.cutoutHost)').catch(e => report('pluginTests', [`FAIL  back to Cutout's page: ${e.message}`]));
    }
  }
  if (wanted('figjam')) { // the plugin's sandbox code on a FigJam board, FigJam played by a stand-in (Node only)
    try {
      await new Promise((ok, no) => {
        let err = '';
        const b = spawn(process.execPath, [path.join(here, '..', 'figma-plugin', 'build.mjs')], { stdio: ['ignore', 'ignore', 'pipe'] });
        b.stderr.on('data', d => { err += d; });
        b.on('exit', c => (c ? no(new Error('the plugin build failed: ' + err.trim().slice(-500))) : ok()));
      });
      const figjam = (await import('./figjam.mjs')).default;
      report('figjam (the plugin on a FigJam board, FigJam played by a stand-in)', await figjam({ root: path.join(here, '..') }));
    } catch (e) { report('figjam', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('versions')) { // vendored copies and the guide builder match what Dependabot watches (Node only)
    try {
      const versions = (await import('./versions.mjs')).default;
      report('versions (vendored code and the guide builder)', versions({ root: path.join(here, '..') }));
    } catch (e) { report('versions', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('load')) { // starts a Cutout of its own whose first loads go wrong
    try {
      const load = (await import('./load.mjs')).default;
      report('load (the page comes up even when its first load goes wrong)', await load({ electron, here, wait }));
    } catch (e) { report('load', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('window-menu')) { // starts a Cutout of its own, run as if on a Mac
    try {
      const windowMenu = (await import('./window-menu.mjs')).default;
      report('window-menu (Mac: Window → Cutout reopens a closed window)', await windowMenu({ electron, here }));
    } catch (e) { report('window-menu', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('updates')) { // starts a Cutout of its own, with a local update server
    try {
      const updates = (await import('./updates.mjs')).default;
      report('updates (local update server)', await updates({ electron, here, wait }));
    } catch (e) { report('updates', [`FAIL  the suite stopped: ${e.message}`]); }
  }
} catch (e) {
  failed++; console.error(e.message);
} finally {
  try { ws && ws.close(); } catch (_) { /* closed */ }
  app.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
