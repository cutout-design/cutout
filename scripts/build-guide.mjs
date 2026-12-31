// Builds the user guide page of the website (cutout.design/guide/) from docs/user-guide.md, the
// privacy page (cutout.design/privacy/) from docs/privacy.md, the support page (cutout.design/support/)
// from docs/support.md, and the page-not-found page (/404.html). The pages reuse site/index.html's
// styles, header, footer and theme switch, so they always match the site. Run by .github/workflows/website.yml:
//   MARKED=<folder of the marked package> GUIDE_DOCS=<docs folder> node scripts/build-guide.mjs <site output folder>
// GUIDE_DOCS is the latest release's docs/ folder, so the guide's text matches the downloads (default: this
// checkout's docs/). Its images come from this checkout's docs/images when they exist (see imgSrc).
// The privacy and support pages always come from this checkout's docs/ (main), so a change to
// it goes live without waiting for a release. marked (MIT) is installed only for this step, outside the app.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/build-guide.mjs <site output folder>'); process.exit(1); }
const markedDir = process.env.MARKED || 'node_modules/marked';
const { Marked, TextRenderer } = await import(pathToFileURL(path.join(markedDir, 'lib/marked.esm.js')).href);
// A heading's plain text for its id: inline HTML tags and images left out, as GitHub does (<kbd>Ctrl</kbd> gives "Ctrl")
class PlainText extends TextRenderer { html() { return ''; } image() { return ''; } }
const plainText = new PlainText();

const root = path.resolve(import.meta.dirname, '..');
const site = fs.readFileSync(path.join(root, 'site/index.html'), 'utf8');
const docs = process.env.GUIDE_DOCS || path.join(root, 'docs');
const md = fs.readFileSync(path.join(docs, 'user-guide.md'), 'utf8');
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error(`site/index.html: no ${a}…${b}`); return s.slice(i, j + b.length); };

// Pieces of the home page, with links made to work one folder down (/guide/, /privacy/, /support/)
const oneDown = (html, here) => html
  .replace(/href="#"/g, 'href="../"')
  .replace(/href="#([^"]+)"/g, 'href="../#$1"')
  .replace(/src="images\//g, 'src="../images/')
  .replace(/href="https:\/\/github\.com\/cutout-design\/cutout\/blob\/main\/docs\/user-guide\.md"/g, 'href="guide/"')
  .replace(/href="(guide|privacy|support)\/"/g, (m, p) => (p === here ? 'href="./" aria-current="page"' : `href="../${p}/"`));
const style = between(site, '<style>', '</style>');
const header = oneDown(between(site, '<header class="nav">', '</header>'), 'guide');
const footer = oneDown(between(site, '<footer>', '</footer>'), 'guide');
const theme = between(site, '  // Light / dark switch', '  })();');
// Text styles shared by the guide, the privacy page and the support page
const docStyle = `  .doc { max-width: 72ch; }
  .doc h1 { font-size: clamp(32px, 4vw, 44px); line-height: 1.1; letter-spacing: -.02em; margin: 0 0 20px; }
  .doc h2 { font-size: 26px; letter-spacing: -.01em; margin: 56px 0 14px; }
  .doc h3 { font-size: 19px; margin: 32px 0 10px; }
  .doc p, .doc li { color: var(--text); }
  .doc a { text-decoration: underline; text-decoration-thickness: 1px; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); }
  .doc a:hover { text-decoration-color: currentColor; }
  .doc ul, .doc ol { padding-left: 22px; }
  .doc li { margin: 4px 0; }`;
const preTheme = between(site, '<script>try {', '</script>');

// Headings get the same ids as on GitHub, so the guide's own links (#keyboard-shortcuts) work
const used = new Map();
const slug = text => {
  const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
  const n = used.get(base) || 0; used.set(base, n + 1);
  return n ? `${base}-${n}` : base;
};
// Images: copy the ones the guide uses next to the page; use the dark versions where there are some
const darkOf = { 'window-light.png': 'window-dark.png', 'appearance.png': 'appearance.png' }; // Appearance: light only
const darkVideo = { 'cut-out-background': 'cut-out-background-dark', 'remove-notification': 'remove-notification-dark' };
// Mac versions (light, dark): Mac visitors see the Mac app, everyone else the Windows app (the theme script picks)
const macOf = { 'window-light.png': ['window-mac-light.png', 'window-mac-dark.png'], 'appearance.png': ['appearance-mac.png', 'appearance-mac.png'] };
const macVideo = { 'cut-out-background': ['cut-out-background-mac', 'cut-out-background-mac-dark'], 'remove-notification': ['remove-notification-mac', 'remove-notification-mac-dark'] };
const has = name => fs.existsSync(imgSrc(name));
// Images come from this checkout's docs (main) first, so a re-recorded picture shows without waiting for a
// release, then the release's docs, then the site images. The text is the release's, but an image's alt text
// comes from main's guide when main uses the same file, so the description matches the picture shown.
const imgSrc = name => [path.join(root, 'docs/images', name), path.join(docs, 'images', name), path.join(root, 'site/images', name)].find(f => fs.existsSync(f)) || path.join(root, 'site/images', name);
const mainAlt = new Map();
for (const m of fs.readFileSync(path.join(root, 'docs/user-guide.md'), 'utf8').matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)) mainAlt.set(path.basename(m[2]), m[1]);
const copyImg = name => fs.copyFileSync(imgSrc(name), path.join(out, 'guide/images', name));
let animId = 0;
fs.mkdirSync(path.join(out, 'guide/images'), { recursive: true });
const toc = [];
const marked = new Marked({ gfm: true });
marked.use({
  renderer: {
    heading({ tokens, depth }) {
      const text = this.parser.parseInline(tokens), id = slug(this.parser.parseInline(tokens, plainText));
      if (depth === 2 && id !== 'contents') toc.push({ id, text });
      return `<h${depth} id="${id}">${text}</h${depth}>\n`;
    },
    image({ href, text }) {
      const name = path.basename(href);
      if (mainAlt.has(name)) text = mainAlt.get(name);
      // An animation (GIF on GitHub, or WebP in older releases) with a video version (name.mp4) becomes
      // the site's pausable video, as on the home page
      const vid = name.replace(/.(gif|webp)$/, ''), darkVid = darkVideo[vid] && has(darkVideo[vid] + '.mp4') ? darkVideo[vid] : null;
      const macVid = macVideo[vid] && macVideo[vid].every(b => has(b + '.mp4')) ? macVideo[vid] : null;
      if (/.(gif|webp)$/.test(name) && fs.existsSync(imgSrc(vid + '.mp4'))) {
        for (const b of [vid, darkVid, ...(macVid || [])].filter(Boolean)) for (const f of ['.mp4', '-start.webp', '-end.webp']) copyImg(b + f);
        const id = 'anim' + ++animId, alt = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
        return `<div class="doc-anim"><div class="anim">` +
          `<video aria-hidden="true" src="images/${vid}.mp4" poster="images/${vid}-start.webp" data-light="images/${vid}" data-dark="images/${darkVid || vid}"${macVid ? ` data-mac-light="images/${macVid[0]}" data-mac-dark="images/${macVid[1]}"` : ''} width="1280" height="800" muted loop playsinline preload="metadata"></video>` +
          `<button class="anim-ic" type="button" aria-label="Pause animation" aria-describedby="${id}"></button><span class="sr-only" id="${id}">${alt}</span></div></div>`;
      }
      fs.copyFileSync(imgSrc(name), path.join(out, 'guide/images', name));
      const dark = darkOf[name], mac = macOf[name] && macOf[name].every(has) ? macOf[name] : null;
      for (const f of [dark, ...(mac || [])].filter(Boolean)) fs.copyFileSync(imgSrc(f), path.join(out, 'guide/images', f));
      const alt = text.replace(/"/g, '&quot;');
      return dark ? `<img src="images/${name}" data-light="images/${name}" data-dark="images/${dark}"${mac ? ` data-mac-light="images/${mac[0]}" data-mac-dark="images/${mac[1]}"` : ''} alt="${alt}" loading="lazy">`
        : `<img src="images/${name}" alt="${alt}" loading="lazy">`;
    },
  },
});
let body = marked.parse(md);
// The guide's own Contents list is kept for phones; wide screens get the sidebar instead
body = body.replace(/<h2 id="contents">Contents<\/h2>\s*<ol>/, '<h2 id="contents" class="inline-toc">Contents</h2>\n<ol class="inline-toc">');

body = body.replace(/<table>[\s\S]*?<\/table>/g, t => `<div class="table">${t}</div>`);

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cutout User Guide</title>
<meta name="description" content="Every tool, command and shortcut in Cutout, the lightweight image editor for quick bitmap fixes.">
<link rel="icon" type="image/png" sizes="32x32" href="../images/icon-32.png">
<link rel="canonical" href="https://cutout.design/guide/">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Cutout">
<meta property="og:url" content="https://cutout.design/guide/">
<meta property="og:title" content="Cutout User Guide">
<meta property="og:description" content="Every tool, command and shortcut in Cutout, the lightweight image editor for quick bitmap fixes.">
<meta property="og:image" content="https://cutout.design/images/share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${preTheme}
${style.replace('</style>', `
  /* User guide page (scripts/build-guide.mjs) */
  .guide { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 56px; padding-top: 48px; padding-bottom: 96px; align-items: start; }
  .guide nav.toc { position: sticky; top: 88px; max-height: calc(100vh - 112px); overflow-y: auto; font-size: 14px; }
  .guide nav.toc p { margin: 0 0 10px; font-weight: 600; color: var(--text); }
  .guide nav.toc ol { list-style: none; margin: 0; padding: 0; }
  .guide nav.toc a { display: block; padding: 4px 0; color: var(--muted); text-decoration: none; }
  .guide nav.toc a:hover { color: var(--text); text-decoration: none; }
  .guide nav.toc a[aria-current] { color: var(--link); font-weight: 600; }
${docStyle}
  .doc img, .doc .doc-anim { border-radius: 12px; border: 1px solid var(--line); box-shadow: var(--shadow); margin: 8px 0; }
  .doc .doc-anim { overflow: hidden; }
  .doc code { font: 13.5px/1.4 ui-monospace, "Cascadia Mono", Consolas, monospace; background: var(--bg-soft); border: 1px solid var(--line); border-radius: 6px; padding: 1px 5px; }
  .doc .table { margin: 12px 0 20px; overflow-x: auto; } /* a table too wide for the screen scrolls by itself, not the page */
  .doc table { border-collapse: collapse; width: 100%; font-size: 15px; }
  .doc th, .doc td { text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
  .doc th { font-weight: 600; background: var(--bg-soft); }
  .doc td:first-child { white-space: nowrap; }
  .doc th:first-child { width: 34%; } /* the same column widths in every shortcut table */
  @media (min-width: 901px) { .doc .inline-toc { display: none; } }
  @media (max-width: 900px) { .guide { grid-template-columns: minmax(0, 1fr); gap: 0; padding-top: 32px; } .guide nav.toc { display: none; } .doc td:first-child { white-space: normal; } }
  @media (max-width: 360px) { .doc th, .doc td { padding: 8px; } }
</style>`)}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${header}
<main class="wrap guide" id="main">
  <nav class="toc" aria-label="Contents">
    <p>Contents</p>
    <ol>
${toc.map(t => `      <li><a href="#${t.id}">${t.text}</a></li>`).join('\n')}
    </ol>
  </nav>
  <article class="doc">
${body}
  </article>
</main>
${footer}
<script>
${theme}

  // Contents: mark the section being read
  (() => {
    const links = [...document.querySelectorAll('nav.toc a')], heads = links.map(a => document.getElementById(a.hash.slice(1)));
    const mark = () => { let i = 0; heads.forEach((h, k) => { if (h && h.getBoundingClientRect().top < 120) i = k; }); if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) { /* at the bottom the last sections can't reach the top: mark the one clicked if it shows, else the last */ const k = links.findIndex(a => a.hash === location.hash), r = heads[k]?.getBoundingClientRect(); i = r && r.top >= 0 && r.top < innerHeight ? k : links.length - 1; } links.forEach((a, k) => { if (k === i) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current'); }); };
    addEventListener('scroll', mark, { passive: true }); addEventListener('hashchange', mark); /* a click near the bottom may not scroll */ mark();
  })();
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(out, 'guide/index.html'), page);
console.log(`guide: ${toc.length} sections, ${used.size} headings -> ${path.join(out, 'guide/index.html')}`);

// The privacy page (/privacy/) and the support page (/support/): one column, no contents list, from main's docs/
function docPage(name, title, desc) {
  const md = fs.readFileSync(path.join(root, `docs/${name}.md`), 'utf8');
  const ids = new Map();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens);
        const base = this.parser.parseInline(tokens, plainText).toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
        const n = ids.get(base) || 0; ids.set(base, n + 1);
        return `<h${depth} id="${n ? `${base}-${n}` : base}">${text}</h${depth}>\n`;
      },
    },
  });
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="icon" type="image/png" sizes="32x32" href="../images/icon-32.png">
<link rel="canonical" href="https://cutout.design/${name}/">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Cutout">
<meta property="og:url" content="https://cutout.design/${name}/">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="https://cutout.design/images/share.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${preTheme}
${style.replace('</style>', `
  /* Privacy and support pages (scripts/build-guide.mjs) */
  .policy { padding-top: 48px; padding-bottom: 96px; }
${docStyle}
  .doc h1 + p { color: var(--muted); margin-top: -8px; }
  @media (max-width: 900px) { .policy { padding-top: 32px; } }
</style>`)}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${oneDown(between(site, '<header class="nav">', '</header>'), name)}
<main class="wrap policy" id="main">
  <article class="doc">
${marked.parse(md)}
  </article>
</main>
${oneDown(between(site, '<footer>', '</footer>'), name)}
<script>
${theme}
</script>
</body>
</html>
`;
  fs.mkdirSync(path.join(out, name), { recursive: true });
  fs.writeFileSync(path.join(out, name, 'index.html'), page);
  console.log(`${name}: ${ids.size} headings -> ${path.join(out, name, 'index.html')}`);
}

docPage('privacy', 'Cutout Privacy Policy', 'Cutout collects nothing about you: no account, no analytics, no tracking, and no uploads.');
docPage('support', 'Cutout Support', 'How to get help with Cutout: the user guide, questions and problem reports on GitHub, and private security reports.');

// The page-not-found page (/404.html): GitHub Pages serves it for any missing address, at any depth,
// so every link and image is root-absolute. A real page, never a redirect home (that counts as a soft 404).
{
  const fromRoot = html => html
    .replace(/href="#"/g, 'href="/"')
    .replace(/href="#([^"]+)"/g, 'href="/#$1"')
    .replace(/src="images\//g, 'src="/images/')
    .replace(/href="(guide|privacy|support)\/"/g, 'href="/$1/"');
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found · Cutout</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/png" sizes="32x32" href="/images/icon-32.png">
${preTheme}
${style.replace('</style>', `
  /* Page not found (scripts/build-guide.mjs) */
  .missing { padding-top: 96px; padding-bottom: 128px; }
${docStyle}
  @media (max-width: 900px) { .missing { padding-top: 56px; padding-bottom: 96px; } }
</style>`)}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${fromRoot(between(site, '<header class="nav">', '</header>'))}
<main class="wrap missing" id="main">
  <article class="doc">
    <h1>Page not found</h1>
    <p>There's no page at this address. It may have moved or the link may have a typo.</p>
    <p><a href="/">Go to the home page</a></p>
  </article>
</main>
${fromRoot(between(site, '<footer>', '</footer>'))}
<script>
${theme}
</script>
</body>
</html>
`;
  fs.writeFileSync(path.join(out, '404.html'), page);
  console.log(`404: -> ${path.join(out, '404.html')}`);
}

// Link check: every link, picture, video and section link between the site's own pages must lead somewhere, or
// the build (and so the deploy) fails. Links to other sites are not checked. Needs the whole site in the output
// folder (website.yml and tests/versions.mjs copy site/ there first).
if (fs.existsSync(path.join(out, 'index.html'))) {
  const own = 'https://cutout.design/', pages = new Map(), broken = new Set();
  for (const f of fs.readdirSync(out, { recursive: true })) if (f.endsWith('.html')) {
    // Tags only: the text inside scripts and styles is not page content
    const html = fs.readFileSync(path.join(out, f), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/(<(script|style)\b[^>]*>)[\s\S]*?<\/\2>/g, '$1');
    pages.set(path.resolve(out, f), { name: f.replaceAll('\\', '/'), html, ids: new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1])) });
  }
  let count = 0;
  for (const { name, html } of pages.values()) {
    const base = own + (name === '404.html' ? '' : name.replace(/index\.html$/, ''));
    const check = (ref, shown = ref) => {
      const url = new URL(ref.replaceAll('&amp;', '&'), base);
      if (!url.href.startsWith(own)) return;
      count++;
      let file = path.resolve(out, '.' + decodeURIComponent(url.pathname));
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      const id = decodeURIComponent(url.hash.slice(1));
      if (!fs.existsSync(file)) broken.add(`${name}: ${shown} (no such file)`);
      else if (id && pages.has(file) && !pages.get(file).ids.has(id)) broken.add(`${name}: ${shown} (no such section)`);
    };
    for (const [tag] of html.matchAll(/<[a-z][^>]*>/gi)) for (const [, attr, value] of tag.matchAll(/\s([a-z-]+)="([^"]*)"/g)) {
      if (['href', 'src', 'poster'].includes(attr) || (attr === 'content' && value.startsWith(own))) check(value);
      // The theme script's light, dark and Mac versions; a video's name stands for its film and two stills
      else if (/^data-(mac-)?(light|dark)$/.test(attr)) for (const end of /^<video/.test(tag) ? ['.mp4', '-start.webp', '-end.webp'] : ['']) check(value + end);
    }
  }
  if (broken.size) { console.error(`Broken links on the site:\n  ${[...broken].join('\n  ')}`); process.exit(1); }
  console.log(`links: ${count} checked on ${pages.size} pages`);
}
