// Cutout's page tests in real Safari (macOS only), for .github/workflows/safari.yml. Safari is not a
// supported browser: this shows how Cutout does on WebKit (Safari-based Figma running the plugin, a
// possible Tauri app on the Mac). Drives Safari through safaridriver (WebDriver, port 4444; enable it
// once with `sudo safaridriver --enable`) against this checkout served on a local port:
//   the page suites in tests/page/ (not save-tests: it needs the desktop app's Save dialog),
//   Figma paste (tests/figma.mjs), the host mode suite (the page with tests/host-stub.js loaded
//   first) and the Figma plugin's window (figma-plugin/dist/ui.html; build it first).
// Not covered: tests/a11y.mjs (real keys through Chromium's DevTools), the desktop app's own checks.
// usage: node tests/safari/run.mjs [suite...]   (exit 1 if any check failed)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const DRIVER = process.env.SAFARIDRIVER || 'http://127.0.0.1:4444';
const SUITES = [
  ['app-tests.js', 'appTests'], ['clip-tests.js', 'clipTests'], ['shrink-tests.js', 'shrinkTests'], ['scan-tests.js', 'scanTests'],
  ['fill-tests.js', 'fillTests'], ['seam-tests.js', 'seamTests'], ['layer-sel-tests.js', 'layerSelTests'], ['review-tests.js', 'reviewTests'],
  ['more-tests.js', 'moreTests'], ['autoscroll-tests.js', 'autoScrollTests'], ['pixels-tests.js', 'pixelsTests'], ['panel-tests.js', 'panelTests'],
  ['wide-color-tests.js', 'wideColorTests'], ['hardening-tests.js', 'hardeningTests'], ['cancel-fill-tests.js', 'cancelFillTests'],
  ['rows-tests.js', 'rowsTests'], ['command-tests.js', 'commandTests'], ['scan-core-tests.js', 'scanCoreTests'], ['snap-tests.js', 'snapTests'],
  ['labels-tests.js', 'labelsTests'], ['scale-tests.js', 'scaleTests'],
];
const only = process.argv.slice(2);
const wanted = name => !only.length || only.some(o => name.toLowerCase().includes(o.toLowerCase()));
const wait = ms => new Promise(r => setTimeout(r, ms));

// This checkout over http (Safari won't run the app's scripts from file:// pages). With ?host the app's
// page gets the stand-in host first, the way the plugin's page sets window.cutoutHost before app.js.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
// Safari's automation runs its scripts in a world of its own, which can't see the page's variables
// (window.Cutout), so test code reaches the page as a script file (/__run/<id>.js, allowed by the app's
// script-src 'self') and the page posts its result back (/__result/<id>, allowed by connect-src 'self').
// GitHub's Mac machines are virtual, with no real graphics chip: there Safari can't read back a canvas
// drawn on the GPU (getImageData and createPattern throw InvalidStateError, so Cutout doesn't even start),
// while canvases drawn on the CPU work. So every page here asks for CPU canvases (willReadFrequently),
// unless code asks otherwise. Real Macs don't need this; it only changes where Safari draws.
const CPU_CANVASES = `for (const C of [HTMLCanvasElement, window.OffscreenCanvas].filter(Boolean)) {
  const get = C.prototype.getContext;
  C.prototype.getContext = function (type, opts) { return get.call(this, type, type === '2d' ? { willReadFrequently: true, ...opts } : opts); };
}
`;
const jobs = new Map();
let nextJob = 1;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let m;
  if ((m = /^\/__run\/(\d+)\.js$/.exec(url.pathname)) && jobs.has(+m[1])) {
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    res.end(jobs.get(+m[1]).code);
    return;
  }
  if ((m = /^\/__result\/(\d+)$/.exec(url.pathname)) && req.method === 'POST' && jobs.has(+m[1])) {
    let data = '';
    req.on('data', d => { data += d; });
    req.on('end', () => { res.writeHead(204); res.end(); const j = jobs.get(+m[1]); if (!j) return; jobs.delete(+m[1]); let r; try { r = JSON.parse(data); } catch (_) { r = { e: 'unreadable answer from the page' }; } j.done(r); });
    return;
  }
  if (url.pathname === '/__errors.js') { // loaded first by every page: records page errors (for the diagnostics below) and is the bridge for run()
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
    res.end(CPU_CANVASES + "{ const post = window.fetch.bind(window); Object.defineProperty(window, '__cutoutPost', { value: (id, body) => post('/__result/' + id, { method: 'POST', body }) }); }" // (tests replace fetch)
      + "document.documentElement.setAttribute('data-bridge', 'loaded'); window.__errors = []; addEventListener('error', e => __errors.push(String(e.message) + ' @ ' + e.filename + ':' + e.lineno)); addEventListener('unhandledrejection', e => __errors.push('rejection: ' + String(e.reason && e.reason.stack || e.reason)));"
      // the bridge: a script element made here, by the page's own code, runs in the page's world
      + "document.addEventListener('cutout-run', () => { document.documentElement.setAttribute('data-bridge', 'event ' + document.documentElement.getAttribute('data-cutout-run')); const s = document.createElement('script'); s.src = '/__run/' + document.documentElement.getAttribute('data-cutout-run') + '.js'; const id = document.documentElement.getAttribute('data-cutout-run'); s.onload = () => s.remove(); s.onerror = () => { s.remove(); window.__cutoutPost(id, JSON.stringify({ e: 'the test code did not load' })); }; window.__cutoutJob = id; document.head.appendChild(s); });"
      // a syntax error in the test code shows only as an error event: answer for that job
      + "addEventListener('error', e => { if (window.__cutoutJob && /^SyntaxError/.test(e.message || '') && /\\/__run\\//.test(e.filename || '')) window.__cutoutPost(window.__cutoutJob, JSON.stringify({ e: 'SyntaxError in the test code: ' + e.message })); });");
    return;
  }
  let file;
  try { file = path.join(root, decodeURIComponent(url.pathname)); } catch (_) { res.writeHead(400); res.end(); return; }
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  let body = fs.readFileSync(file);
  if (file.endsWith('.html')) {
    const first = url.searchParams.has('host') ? '<script src="/__errors.js"></script>\n<script src="../tests/host-stub.js"></script>\n' : '<script src="/__errors.js"></script>\n';
    body = body.toString().replace(/<script\b/, first + '<script');
    // The plugin's page allows only its own inline scripts and no connections: this test copy also allows
    // the local server, for the bridge and the results (the real plugin is unchanged)
    if (file.includes('figma-plugin')) {
      const before = body;
      body = body.replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'self'");
      const mid = body;
      body = body.replace('connect-src data: blob:', "connect-src 'self' data: blob:");
      if (mid === before || body === mid) { res.writeHead(500); res.end(); console.log("FAIL  the plugin page's security policy changed: update tests/safari/run.mjs"); return; }
    }
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// WebDriver
let session;
const wd = async (method, p, body) => {
  const r = await fetch(`${DRIVER}/session${session ? '/' + session : ''}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (j.value && j.value.error) throw new Error(`${j.value.error}: ${String(j.value.message).slice(0, 500)}`);
  return j.value;
};
// Runs page code as an async function body in the page itself; returns its value
const run = (body, ms = 600000) => new Promise((done, fail) => {
  const id = nextJob++;
  const timer = setTimeout(() => { jobs.delete(id); fail(new Error('no answer from the page in ' + Math.round(ms / 1000) + ' s to: ' + body.replace(/\s+/g, ' ').slice(0, 160))); }, ms);
  jobs.set(id, {
    code: `document.documentElement.setAttribute('data-bridge', 'ran ${id}'); (async () => { ${body}\n})().then(v => ({ v }), e => ({ e: e && e.message ? e.name + ': ' + e.message + ' ' + String(e.stack || '').split('\\n')[0] : String(e) }))
      .then(r => window.__cutoutPost(${id}, JSON.stringify(r === undefined ? {} : r)));`,
    done: r => { clearTimeout(timer); if (r.e) fail(new Error(r.e.split('\n')[0])); else done(r.v); },
  });
  wd('POST', '/execute/sync', { args: [], script: `document.documentElement.setAttribute('data-cutout-run', '${id}'); document.dispatchEvent(new Event('cutout-run'));` })
    .catch(e => { clearTimeout(timer); jobs.delete(id); fail(e); });
});
// An expression the way DevTools takes one: it may be several statements (`a = 1; b; true`), whose last
// value is returned, and may end with a comment (hence the line breaks). Node only checks the syntax here.
const parses = code => { try { new Function(`return async () => { ${code}\n}`); return true; } catch (_) { return false; } };
const asBody = expr => {
  expr = expr.trim().replace(/;+$/, '');
  if (parses(`return (${expr}\n);`)) return `return (${expr}\n);`;
  for (let i = expr.lastIndexOf(';'); i > 0; i = expr.lastIndexOf(';', i - 1)) {
    const body = `${expr.slice(0, i + 1)}\nreturn (${expr.slice(i + 1)}\n);`;
    if (expr.slice(i + 1).trim() && parses(body)) return body;
  }
  return `return (${expr}\n);`;
};
const ev = (expr, ms) => run(asBody(expr), ms);
const open = async (url, ready) => {
  await ev('window.Cutout && (Cutout.state.layers.length = 0), true', 3000).catch(() => {}); // nothing unsaved: no prompt
  await wd('POST', '/url', { url });
  let ok = false, last = '';
  for (let i = 0; i < 100 && !(ok = await ev(ready, 3000).catch(e => { last = e.message; return false; })); i++) await wait(200);
  if (!ok) {
    const direct = await wd('POST', '/execute/sync', { args: [], script: `return { attrs: [...document.documentElement.attributes].map(a => a.name + '=' + a.value).join(' '), cutout: typeof window.Cutout, errors: typeof window.__errors, scripts: [...document.scripts].map(s => s.getAttribute('src')).join(' ') }` }).catch(e => e.message);
    console.log('direct:', JSON.stringify(direct));
    const info = await ev(`({ url: location.href, title: document.title, state: document.readyState, cutout: typeof window.Cutout, scripts: document.scripts.length, errors: window.__errors, html: [...document.documentElement.attributes].map(a => a.name + '=' + a.value).join(' '), loaded: performance.getEntriesByType('resource').map(r => r.name.split('/').pop() + ':' + (r.responseStatus || '') + ':' + Math.round(r.duration)).join(' '), csp: (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content })`, 3000).catch(e => 'unreadable: ' + e.message);
    const probe = await ev(`(() => {
      const t = f => { try { const r = f(); return r === null ? 'null' : r === undefined ? 'ok' : typeof r === 'object' ? (r.constructor && r.constructor.name) : String(r); } catch (e) { return e.name + ': ' + e.message; } };
      const src = (w, h, opts) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', opts); g.fillStyle = '#f00'; g.fillRect(0, 0, w, h); return c; };
      const view = document.querySelector('#view');
      const g = document.createElement('canvas').getContext('2d');
      return {
        view: view && (view.width + 'x' + view.height), dpr: devicePixelRatio,
        pattern16: t(() => g.createPattern(src(16, 16), 'repeat')),
        patternOnView: t(() => view.getContext('2d').createPattern(src(16, 16), 'repeat')),
        patternWRF: t(() => g.createPattern(src(16, 16, { willReadFrequently: true }), 'repeat')),
        patternP3: t(() => g.createPattern(src(16, 16, { colorSpace: 'display-p3' }), 'repeat')),
        patternEmptyCtx: t(() => { const c = document.createElement('canvas'); c.width = c.height = 16; return g.createPattern(c, 'repeat'); }),
        drawImage: t(() => g.drawImage(src(16, 16), 0, 0)),
        getImageData: t(() => src(4, 4).getContext('2d').getImageData(0, 0, 1, 1).data.join(',')),
        bitmap: t(() => typeof createImageBitmap),
      };
    })()`, 3000).catch(e => 'probe failed: ' + e.message);
    console.log('probe:', JSON.stringify(probe));
    throw new Error('the page did not open: ' + url + '\n  last check: ' + (last || 'false') + '\n  page: ' + JSON.stringify(info));
  }
  await wait(1200); // the Smart fill worker warms up at idle after launch
};

let passed = 0, failed = 0;
const report = (name, out) => {
  const lines = Array.isArray(out) ? out : String(out ?? '').split('\n').filter(Boolean);
  console.log(`\n== ${name}`);
  for (const l of lines) {
    if (l.startsWith('FAIL')) { failed++; console.log(l); } else if (l.startsWith('PASS')) { passed++; if (process.env.VERBOSE) console.log(l); } else console.log(l);
  }
  console.log(`   ${lines.filter(l => l.startsWith('PASS')).length} passed, ${lines.filter(l => l.startsWith('FAIL')).length} failed`);
};
const suite = async (name, file, fn) => {
  try {
    await run(fs.readFileSync(path.join(root, 'tests', 'page', file), 'utf8') + '\nreturn true;');
    await ev('(window.__errors = []), true', 5000).catch(() => {});
    report(name, await ev(`${fn}()`));
  } catch (e) { report(name, [`FAIL  the suite stopped: ${e.message}`]); }
  const errors = await ev('window.__errors || []', 5000).catch(() => []);
  if (errors.length) console.log('   page errors: ' + [...new Set(errors)].slice(0, 5).join(' | ').slice(0, 1500));
};

try {
  session = null;
  const s = await wd('POST', '', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  session = s.sessionId;
  console.log(`Safari ${s.capabilities.browserVersion} on macOS ${s.capabilities.platformVersion || ''}`);
  await wd('POST', '/timeouts', { script: 600000, pageLoad: 60000 });
  await wd('POST', '/window/rect', { x: 0, y: 0, width: 1440, height: 900 });
  const app = `${base}/cutout/index.html`;
  await open(app, '!!window.Cutout && document.readyState === "complete"');
  console.log('page:', JSON.stringify(await ev(`({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio,
    filter: 'filter' in document.createElement('canvas').getContext('2d'),
    p3: matchMedia('(color-gamut: p3)').matches, eyeDropper: 'EyeDropper' in window,
    clipboardPng: !!(window.ClipboardItem && (!ClipboardItem.supports || ClipboardItem.supports('image/png'))),
    savePicker: 'showSaveFilePicker' in window })`)));

  for (const [file, fn] of SUITES) if (wanted(fn)) await suite(fn, file, fn);
  // TEMPORARY probe
  try { await run(fs.readFileSync(path.join(here, 'probe-app.js'), 'utf8') + '\nreturn true;'); report('probeApp', await ev('probeApp()')); } catch (e) { report('probeApp', ['FAIL  ' + e.message]); }
  if (wanted('figma')) {
    try { report('figma paste (copies built from scratch)', await (await import('../figma.mjs')).default({ ev: expr => ev(expr, 60000), wait })); } catch (e) { report('figma', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('host')) {
    try {
      await open(`${app}?host`, '!!(window.Cutout && window.__host && document.readyState === "complete")');
      await suite('hostTests (inside a host, e.g. the Figma plugin)', 'host-tests.js', 'hostTests');
    } catch (e) { report('hostTests', [`FAIL  the suite stopped: ${e.message}`]); }
  }
  if (wanted('plugin')) {
    try {
      if (!fs.existsSync(path.join(root, 'figma-plugin', 'dist', 'ui.html'))) throw new Error('build the plugin first: node figma-plugin/build.mjs');
      await open(`${base}/figma-plugin/dist/ui.html`, '!!(window.Cutout && window.cutoutHost && document.readyState === "complete")');
      // TEMPORARY probe
      try { await run(fs.readFileSync(path.join(here, 'probe-plugin.js'), 'utf8') + '\nreturn true;'); report('probePlugin', await ev('probePlugin()')); } catch (e) { report('probePlugin', ['FAIL  ' + e.message]); }
      await suite('pluginTests (the Figma plugin window, Figma played by the suite)', 'plugin-tests.js', 'pluginTests');
    } catch (e) { report('pluginTests', [`FAIL  the suite stopped: ${e.message}`]); }
  }
} catch (e) {
  failed++; console.error(e.message);
} finally {
  if (session) await wd('DELETE', '').catch(() => {});
  server.close();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
