// Mac Window menu: after the window is closed (Cutout keeps running, as Mac apps do), Window → Cutout
// opens it again; while the window is open the item is gone (macOS lists the window there itself).
// Starts its own Electron with tests/window-menu-main.js, which runs main.js as if on a Mac, so it
// runs on every platform. Run by tests/run.mjs (npm test).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export default async function windowMenuTests({ electron, here }) {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-winmenu-out-')), 'results.txt');
  const args = [path.join(here, 'window-menu-main.js')];
  if (process.platform === 'linux') args.push('--no-sandbox');
  const app = spawn(electron, args, { cwd: path.join(here, '..'), stdio: 'ignore', env: { ...process.env, CUTOUT_OUT: out } });
  const done = await new Promise(r => {
    const t = setTimeout(() => { app.kill(); r(false); }, 60000);
    app.on('exit', () => { clearTimeout(t); r(true); });
  });
  let lines = [];
  try { lines = fs.readFileSync(out, 'utf8').split('\n').filter(Boolean); } catch (_) { /* none */ }
  if (!done) lines.push('FAIL  timed out');
  if (!lines.length) lines.push('FAIL  no results (Cutout quit when its window closed?)');
  fs.rmSync(path.dirname(out), { recursive: true, force: true });
  return lines;
}
