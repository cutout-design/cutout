// The page comes up even when its first load goes wrong (main.js watchPageLoad): seen once on a Mac on
// the first start after an update, where the window showed but stayed empty. Cutout is started twice
// with CUTOUT_TEST_BAD_LOADS (read only when running from source): the first load fails (a missing
// file), then it comes up empty (a page without Cutout's code). Each time the real page must appear by
// itself. Run by tests/run.mjs (npm test).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export default async function loadTests({ electron, here, wait }) {
  const results = [];
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);

  // Starts Cutout with the first `bad` loads going wrong in `mode`; returns { ms } (how long until the page
  // was up, or null) and { log }, its launch.log then (harness.js names its throwaway settings folder on stderr)
  const run = async (mode, bad) => {
    const port = 9950 + Math.floor(Math.random() * 40);
    const args = [path.join(here, 'harness.js'), `--remote-debugging-port=${port}`];
    if (process.platform === 'linux') args.push('--no-sandbox');
    const app = spawn(electron, args, { cwd: path.join(here, '..'), stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, CUTOUT_TEST_BAD_LOADS: String(bad), CUTOUT_TEST_BAD_LOAD_MODE: mode } });
    const t0 = Date.now();
    let dir = '';
    app.stderr.on('data', b => { const m = /CUTOUT_TEST_DIR=(.+)/.exec(String(b)); if (m) dir = m[1].trim(); });
    const readLog = () => { try { return fs.readFileSync(path.join(dir, 'launch.log'), 'utf8'); } catch (_) { return ''; } };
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
            if (up) { const ms = Date.now() - t0; await wait(300); return { ms, log: readLog() }; }
          } catch (_) { /* reloading */ } finally { try { ws.close(); } catch (_) { /* closed */ } }
        }
        await wait(200);
      }
      return { ms: null, log: readLog() };
    } finally {
      app.kill();
      await wait(500);
    }
  };

  const said = r => (r.ms !== null ? `${r.ms} ms` : 'never came up');
  const failed = await run('fail', 1);
  check('a first load that fails is loaded again, and the page comes up', failed.ms !== null, said(failed));
  check('...and launch.log says so', /page not up \(load failed[^\n]*loading it again[\s\S]*page up/.test(failed.log), failed.log.trim().replace(/\n/g, ' | '));
  const empty = await run('empty', 1);
  check('a first load that comes up empty is loaded again, and the page comes up', empty.ms !== null, said(empty));
  check('...and launch.log says so', /not up 8 s after loading started\); loading it again[\s\S]*page up/.test(empty.log), empty.log.trim().replace(/\n/g, ' | '));
  const twice = await run('fail', 2);
  check('...also when the second load goes wrong too', twice.ms !== null, said(twice));
  // A normal start leaves no log
  const normal = await run('fail', 0);
  check('a normal start comes up without a reload and writes no log', normal.ms !== null && normal.log === '', `${said(normal)}, log: ${normal.log.trim() || 'none'}`);
  return results;
}
