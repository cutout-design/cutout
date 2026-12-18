// The website (cutout.design) in real Safari on a Mac, for .github/workflows/safari.yml ("site"): what a
// Mac visitor gets. Checks the live site through safaridriver (WebDriver, port 4444): Mac videos and
// pictures, the hero's Download for Mac menu and its .dmg link, the videos playing and pausing, the
// theme switch, the guide, privacy and page-not-found pages, and that every picture loads. Saves
// screenshots in safari-site/ (the workflow keeps them for a day). The videos are checked for whichever
// motion setting the Mac has (Safari follows the system's Reduce Motion, which WebDriver can't change):
// playing, or paused on the finished picture. Not covered: page errors (they show only in Safari's own
// console).
// usage: node tests/safari/site.mjs [base URL]   (default https://cutout.design; exit 1 if a check failed)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const BASE = (process.argv[2] || 'https://cutout.design').replace(/\/$/, '');
const DRIVER = process.env.SAFARIDRIVER || 'http://127.0.0.1:4444';
const SHOTS = 'safari-site';
const wait = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });

let session;
const wd = async (method, p, body) => {
  const r = await fetch(`${DRIVER}/session${session ? '/' + session : ''}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json();
  if (j.value && j.value.error) throw new Error(`${j.value.error}: ${String(j.value.message).slice(0, 300)}`);
  return j.value;
};
// Reads the page (WebDriver scripts see the page's DOM, which is all these checks need)
const js = (code, ...args) => wd('POST', '/execute/sync', { script: code, args });
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const click = async selector => wd('POST', `/element/${(await wd('POST', '/element', { using: 'css selector', value: selector }))[ELEMENT]}/click`, {});
const open = async url => {
  await wd('POST', '/url', { url });
  for (let i = 0; i < 50 && await js('return document.readyState') !== 'complete'; i++) await wait(200);
  await wait(1500);
};
let shot = 0;
// The screen as macOS shows it (screencapture): on GitHub's virtual Mac, Safari's own WebDriver
// screenshot shows only the video layer, without the page's text and pictures (no graphics chip)
const screenshot = async name => {
  const file = `${SHOTS}/${String(++shot).padStart(2, '0')}-${name}.png`;
  try { execFileSync('screencapture', ['-x', '-o', file]); } catch (_) { fs.writeFileSync(file, Buffer.from(await wd('GET', '/screenshot'), 'base64')); }
};
// Scrolls through the page (so lazy pictures load), a screenshot per screen
const scrollShots = async (name, max = 12) => {
  const h = await js('return document.documentElement.scrollHeight'), vh = await js('return innerHeight');
  for (let y = 0, n = 1; y < h; y += vh - 80, n++) {
    await js('scrollTo(0, arguments[0])', y); await wait(n <= max ? 700 : 300);
    if (n <= max) await screenshot(`${name}-${n}`);
  }
  await wait(1000); // (lazy pictures near the end)
  await js('scrollTo(0, 0)'); await wait(300);
};
const pictures = () => js(`return [...document.images].filter(i => !i.complete || !i.naturalWidth).map(i => i.getAttribute('src'))`);

const out = [];
const check = (name, ok, info = '') => { out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`); console.log(out[out.length - 1]); };
try {
  const s = await wd('POST', '', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  session = s.sessionId;
  console.log(`Safari ${s.capabilities.browserVersion}, ${BASE}`);
  await wd('POST', '/window/rect', { x: 0, y: 0, width: 1440, height: 900 });

  // Home, light (Safari follows the system: light on GitHub's Mac)
  await open(BASE + '/');
  await js(`try { localStorage.removeItem('cutout-site-theme'); } catch (_) {} return true`);
  await open(BASE + '/');
  const hero = await js(`const v = document.querySelector('.hero video'); return { src: v.getAttribute('src'), t: v.currentTime, paused: v.paused, ready: v.readyState, theme: document.documentElement.dataset.theme || '' }`);
  check('a Mac visitor gets the Mac hero video', /hero-mac-light\.mp4$/.test(hero.src || ''), hero.src);
  const reduce = await js(`return matchMedia('(prefers-reduced-motion: reduce)').matches`);
  console.log(`(this Mac has Reduce Motion ${reduce ? 'on' : 'off'})`);
  await wait(2500);
  const later = await js(`const v = document.querySelector('.hero video'); return { t: v.currentTime, paused: v.paused, ready: v.readyState, poster: v.getAttribute('poster') }`);
  if (reduce) check('with Reduce Motion on, the hero video waits, paused on its finished picture', later.paused && later.t === 0 && /hero-mac-light-end\.webp$/.test(later.poster), JSON.stringify(later));
  else check('the hero video plays', !later.paused && later.t > 0.5, JSON.stringify(later));
  await screenshot('home-top-light');
  const mac = await js(`return [...document.querySelectorAll('[data-mac-light]')].map(e => ({ tag: e.tagName, src: e.getAttribute('src') || '', mac: e.dataset.macLight }))`);
  const notMac = mac.filter(e => e.src && !e.src.includes(e.mac.replace(/^images\//, '')));
  check('every video and picture with a Mac version shows it', mac.length > 0 && !notMac.length, notMac.map(e => e.src).join(', ') || `${mac.length} of them`);
  const dl = await js(`const b = document.querySelector('#heroGet'); return { shown: !!b && !b.hidden, text: b && b.textContent.trim(), link: !document.querySelector('#heroDl').hidden }`);
  check('the hero button says Download for Mac', dl.shown && /Download for Mac/.test(dl.text) && !dl.link, JSON.stringify(dl));
  await click('#heroGet'); await wait(400);
  const items = await js(`return [...document.querySelectorAll('#menuHero [role="menuitem"]')].filter(i => !i.hidden && i.offsetParent).map(i => ({ text: i.textContent.trim(), href: i.getAttribute('href') }))`);
  await screenshot('home-download-menu');
  const dmg = items.find(i => /\.dmg$/.test(i.href || ''));
  check('its menu offers the Mac .dmg first', !!dmg && items[0] === dmg && !/__VERSION__/.test(dmg.href), items.map(i => i.text.split('\n')[0]).join(' / '));
  if (dmg) {
    const r = await fetch(dmg.href, { method: 'HEAD', redirect: 'follow' }).catch(e => ({ status: e.message }));
    check('the .dmg link downloads', r.status === 200, `${r.status} ${dmg.href}`);
  }
  await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('#menuHero').hidden = true; return true`);
  // Pause and play on click (with Reduce Motion on, the first click plays)
  const state = () => js(`const v = document.querySelector('.hero video'), b = document.querySelector('.hero .anim'); return { paused: v.paused, t: v.currentTime, label: b.getAttribute('aria-label') }`);
  if (reduce) {
    await click('.hero .anim'); await wait(1500);
    const p1 = await state();
    check('a click plays the hero video', !p1.paused && p1.t > 0.3 && p1.label === 'Pause animation', JSON.stringify(p1));
  }
  await click('.hero .anim'); await wait(400);
  const p2 = await state(); await wait(800);
  const p3 = await state();
  check('a click pauses the hero video on the current frame', p2.paused && p3.paused && p2.t === p3.t && p2.t > 0 && p3.label === 'Play animation', `${JSON.stringify(p2)} ${JSON.stringify(p3)}`);
  await click('.hero .anim'); await wait(800);
  const p4 = await state();
  check('...and another plays on from there', !p4.paused && p4.t > p3.t, JSON.stringify(p4));
  await scrollShots('home-light');
  const vids = await js(`return [...document.querySelectorAll('video')].map(v => ({ src: v.getAttribute('src'), ready: v.readyState, err: v.error && v.error.code }))`);
  const badVids = vids.filter(v => v.err || v.ready < 1);
  check('every video loads (its size and length at least)', !badVids.length, badVids.map(v => `${v.src} ready ${v.ready} error ${v.err}`).join(', ') || `${vids.length} videos`);
  const missing = await pictures();
  check('every picture loads', !missing.length, missing.join(', '));

  // Home, dark
  await click('#themeBtn'); await wait(1500);
  const dark = await js(`const v = document.querySelector('.hero video'); return { theme: document.documentElement.dataset.theme, src: v.getAttribute('src'), paused: v.paused }`);
  check('the theme switch turns the page dark, with the Mac dark video', dark.theme === 'dark' && /hero-mac-dark\.mp4$/.test(dark.src || ''), JSON.stringify(dark));
  await scrollShots('home-dark', 3);
  await click('#themeBtn'); await wait(500);
  await js(`try { localStorage.removeItem('cutout-site-theme'); } catch (_) {} return true`);

  // Guide
  await open(BASE + '/guide/');
  const guide = await js(`return { h1: (document.querySelector('h1') || {}).textContent, h2: document.querySelectorAll('h2').length, mac: [...document.querySelectorAll('[data-mac-light]')].filter(e => (e.getAttribute('src') || '').includes('-mac')).length, withMac: document.querySelectorAll('[data-mac-light]').length }`);
  check('the guide opens, with its sections', !!guide.h1 && guide.h2 > 3, JSON.stringify(guide));
  check('...and shows the Mac pictures', guide.withMac > 0 && guide.mac === guide.withMac, `${guide.mac} of ${guide.withMac}`);
  await scrollShots('guide', 4);
  const gm = await pictures();
  check('...and every picture in it loads', !gm.length, gm.join(', '));

  // Privacy and page not found
  await open(BASE + '/privacy/');
  const priv = await js(`return (document.querySelector('h1') || {}).textContent`);
  check('the privacy page opens', !!priv, priv);
  await screenshot('privacy');
  await open(BASE + '/no-such-page-' + Date.now());
  const nf = await js(`return { h1: (document.querySelector('h1') || {}).textContent, links: document.querySelectorAll('a[href="/"]').length }`);
  check('a missing page shows the page-not-found page', !!nf.h1 && nf.links > 0, JSON.stringify(nf));
  await screenshot('not-found');
} catch (e) {
  check('the check ran to the end', false, e.message);
} finally {
  if (session) await wd('DELETE', '').catch(() => {});
}
const failed = out.filter(l => l.startsWith('FAIL')).length;
console.log(`\n${out.length - failed} passed, ${failed} failed; ${shot} screenshots in ${SHOTS}/`);
process.exit(failed ? 1 : 0);
