// Type check (npm run typecheck, run by the tests workflow): TypeScript's checker over the plain .js files
// (tsconfig.json), compared with tests/typecheck-baseline.txt, the errors already known when the check was
// added. Those are limits of type inference on untyped code (properties added to functions, event.target
// read as an element, spread arguments), not bugs; clearing them would mean type comments all through
// app.js and figma.js. So the check fails only on a NEW error: same file, same error, more of them than
// the baseline has. Line numbers are left out, so edits elsewhere don't matter.
//   node scripts/typecheck.mjs            check
//   node scripts/typecheck.mjs --update   rewrite the baseline (after fixing some, or to accept new ones)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselineFile = path.join(root, 'tests', 'typecheck-baseline.txt');
const tsPkg = path.join(root, 'node_modules', 'typescript');
const tsc = path.join(tsPkg, JSON.parse(fs.readFileSync(path.join(tsPkg, 'package.json'), 'utf8')).bin.tsc);
const r = spawnSync(process.execPath, [tsc, '-p', path.join(root, 'tsconfig.json'), '--pretty', 'false'], { cwd: root, encoding: 'utf8' });
const out = (r.stdout || '') + (r.stderr || '');
const errors = out.split(/\r?\n/).map(l => l.match(/^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/)).filter(Boolean)
  .map(m => `${m[1].replace(/\\/g, '/')} ${m[2]} ${m[3]}`);
if (!errors.length && r.status) { console.error(out.trim() || 'tsc failed'); process.exit(1); } // tsc itself failed

const count = list => list.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());
const now = count(errors);
const dump = m => [...m].sort(([a], [b]) => a.localeCompare(b)).map(([k, n]) => `${n}\t${k}`).join('\n') + '\n';
if (process.argv.includes('--update')) {
  fs.writeFileSync(baselineFile, dump(now));
  console.log(`Baseline written: ${errors.length} known errors.`);
  process.exit(0);
}
const known = new Map(fs.readFileSync(baselineFile, 'utf8').split('\n').filter(Boolean).map(l => { const [n, ...k] = l.split('\t'); return [k.join('\t'), Number(n)]; }));
const added = [...now].filter(([k, n]) => n > (known.get(k) || 0));
const fixed = [...known].filter(([k, n]) => (now.get(k) || 0) < n);
if (added.length) {
  console.log('New type errors (not in tests/typecheck-baseline.txt):');
  for (const [k, n] of added) {
    console.log(`  ${k}  (${n}, baseline ${known.get(k) || 0})`);
    const [file, code] = k.split(' ');
    for (const l of out.split(/\r?\n/)) if (l.replace(/\\/g, '/').startsWith(file + '(') && l.includes(code + ':') && l.includes(k.split(' ').slice(2).join(' '))) console.log('    ' + l);
  }
  console.log('Fix them, or if one is only a limit of type inference, run: node scripts/typecheck.mjs --update');
  process.exit(1);
}
console.log(`Type check: no new errors (${errors.length} known${fixed.length ? `; ${fixed.length} kinds now fewer than the baseline, run with --update to lower it` : ''}).`);
