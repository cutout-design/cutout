// Third-party code that doesn't come through npm at run time, checked against the npm package
// Dependabot watches (package.json devDependencies), so a Dependabot update fails here until the
// copy is redone (Node only, no app):
//   cutout/vendor/fzstd.js  = fzstd's umd/index.js with a license header (cutout/vendor/VERSIONS.txt)
//   cutout/vendor/kiwi.js   = a bundle of two kiwi-schema functions; its header names the version
//   marked                  = the website's guide builder (scripts/build-guide.mjs); website.yml installs
//                             the version in package-lock.json, so the guide is built here the same way
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Also: nothing is published before a release's approval (the "release" environment in release.yml).
export default function versions({ root }) {
  const out = [], check = (name, ok, info = '') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const installed = name => JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
  const vendor = file => fs.readFileSync(path.join(root, 'cutout/vendor', file), 'utf8');
  const headerVersion = (text, name) => (text.match(new RegExp(`^/\\*! ${name} (\\S+) `)) || [])[1];

  const fz = vendor('fzstd.js'), fzv = installed('fzstd');
  check('fzstd.js header names the installed fzstd', headerVersion(fz, 'fzstd') === fzv, `header ${headerVersion(fz, 'fzstd')}, npm ${fzv}`);
  const body = fz.slice(fz.indexOf('*/') + 2).replace(/^\r?\n/, '');
  const upstream = fs.readFileSync(path.join(root, 'node_modules/fzstd/umd/index.js'), 'utf8');
  check('fzstd.js is umd/index.js of that version, unchanged', body === upstream, 'copy umd/index.js under the header to update');

  const kw = vendor('kiwi.js'), kwv = installed('kiwi-schema');
  check('kiwi.js header names the installed kiwi-schema', headerVersion(kw, 'kiwi-schema') === kwv,
    `header ${headerVersion(kw, 'kiwi-schema')}, npm ${kwv}; to update, re-bundle as cutout/vendor/VERSIONS.txt says`);

  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  check('package-lock.json pins marked (website.yml installs that version)', !!lock.packages['node_modules/marked']?.version);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cutout-guide-'));
  try {
    fs.cpSync(path.join(root, 'site'), dir, { recursive: true }); // the whole site, so the build's link check runs here too, before a release
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/build-guide.mjs'), dir], { cwd: root, encoding: 'utf8' });
    check(`the website's pages build with marked ${installed('marked')}, with no broken links`, r.status === 0, (r.stderr || '').trim().slice(-300));
    const guide = r.status === 0 ? fs.readFileSync(path.join(dir, 'guide/index.html'), 'utf8') : '';
    check('the guide page has its headings with ids', /<h2 id="[a-z0-9-]+"/.test(guide) && /<h1[ >]/.test(guide));
    check('the guide page has its pictures', /<img [^>]*src="/.test(guide));
    check('the privacy and page-not-found pages are built', fs.existsSync(path.join(dir, 'privacy/index.html')) && fs.existsSync(path.join(dir, '404.html')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }

  const flow = name => fs.readFileSync(path.join(root, '.github/workflows', name), 'utf8').replace(/\r\n/g, '\n');
  const job = name => (flow('release.yml').match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z#]|$)`)) || [])[1] || '';
  check('the release job waits for the approval, and checks that it did', /^ {4}environment: release\b/m.test(job('release')) && job('release').includes('scripts/check-approval.sh'));
  check('the stores and the website come after the release job', ['channels', 'website'].every(n => /^ {4}needs: release$/m.test(job(n))));
  check('the website is not published by a version tag alone', !/^ {4}tags:/m.test(flow('website.yml')));
  return out;
}
