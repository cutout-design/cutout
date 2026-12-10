// The page comes up even when its first load goes wrong (main.js watchPageLoad): seen once on a Mac on
// the first start after an update, where the window showed but stayed empty. Cutout is started twice
// with CUTOUT_TEST_BAD_LOADS (read only when running from source): the first load fails (a missing
// file), then it comes up empty (a page without Cutout's code). Each time the real page must appear by
// itself. Run by tests/run.mjs (npm test).
import { spawn } from 'node:child_process';
import path from 'node:path';

export default async function loadTests({ electron, here, wait }) {
  const results = [];
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);

  // Starts Cutout with the first `bad` loads going wrong in `mode`; returns how long until the page was up (ms), or null
  const run = async (mode, bad) => {
    const port = 9950 + Math.floor(Math.random() * 40);
    const args = [path.join(here, 'harness.js'), `--remote-debugging-port=${port}`];
    if (process.platform === 'linux') args.push('--no-sandbox');
    const app = spawn(electron, args, { cwd: path.join(here, '..'), stdio: 'ignore', env: { ...process.env, CUTOUT_TEST_BAD_LOADS: String(bad), CUTOUT_TEST_BAD_LOAD_MODE: mode } });
    const t0 = Date.now();
    try {
      // Up = a page at index.html where Cutout's code runs. A missing file or an empty page never is.
      for (let i = 0; i < 150; i++) {
        let page = null;
        try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && /cutout\/index\.html/.test(t.url.replace(/\\/g, '/'))); } catch (_) { /* not yet */ }
        if (page) {
          const ws = new WebSocket(page.webSocketDebuggerUrl);
          try {
            await new Promise((ok, no) => { ws.addEventListener('open', ok); ws.addEventListener('error', no); });
            const up = await new Promise(r => {
              ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id === 1) r(!!(m.result && m.result.result && m.result.result.value)); });
              ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: '!!window.Cutout', returnByValue: true } }));
              setTimeout(() => r(false), 2000);
            });
            if (up) return Date.now() - t0;
          } catch (_) { /* reloading */ } finally { try { ws.close(); } catch (_) { /* closed */ } }
        }
        await wait(200);
      }
      return null;
    } finally {
      app.kill();
      await wait(500);
    }
  };

  const failed = await run('fail', 1);
  check('a first load that fails is loaded again, and the page comes up', failed !== null, failed !== null ? `${failed} ms` : 'never came up');
  const empty = await run('empty', 1);
  check('a first load that comes up empty is loaded again, and the page comes up', empty !== null, empty !== null ? `${empty} ms` : 'never came up');
  const twice = await run('fail', 2);
  check('...also when the second load goes wrong too', twice !== null, twice !== null ? `${twice} ms` : 'never came up');
  return results;
}
