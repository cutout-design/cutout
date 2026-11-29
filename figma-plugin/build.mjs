// Builds the Figma plugin from Cutout's own window (../cutout: index.html, styles.css and scripts,
// inlined into one HTML string, as Figma needs) plus the plugin's host code (src/). Usage:
//   node figma-plugin/build.mjs
// Writes dist/ui.html and dist/code.js (the plugin, loaded through manifest.json) and dist/tests/
// (a separate development plugin with the placement tests). dist/ is not committed.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cutout = join(here, '..', 'cutout');
const app = f => readFileSync(join(cutout, f), 'utf8');
const own = f => readFileSync(join(here, 'src', f), 'utf8');
const script = (name, src) => { if (src.includes('</script')) throw new Error(name + ' contains </script'); return `<script>\n/* ${name} */\n${src}\n</script>`; };
const style = (name, css) => `<style>\n/* ${name} */\n${css}\n</style>`;

let html = app('index.html');
const swap = (re, to, what) => { if (!re.test(html)) throw new Error('not found in index.html: ' + what); html = html.replace(re, () => to); };
// Plugin windows are one HTML string, so the code is inline: a policy for that, still with no
// network at all (a second lock next to the manifest's networkAccess "none")
swap(/<meta http-equiv="Content-Security-Policy"[^>]*>/, `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; connect-src data: blob:; base-uri 'none'; form-action 'none'">`, 'content security policy');
swap(/<link rel="icon"[^>]*>\n?/g, '', 'icons');
// The About box is never shown in the plugin (no Cutout menu there): its icon file and website links
// would only make Figma try to load an image the policy blocks
swap(/\s*<img src="icons\/icon-256\.png"[^>]*>/, '', 'the About icon');
swap(/\s*<p class="note"><a id="aboutGuide"[^\n]*<\/p>/, '', 'the About links');
swap(/<script src="theme.js"><\/script>/, script('theme.js', app('theme.js')), 'theme.js');
swap(/<link rel="stylesheet" href="styles.css">/, style('styles.css', app('styles.css')) + '\n' + style('host.css', own('host.css')), 'styles.css');
for (const f of ['version.js', 'fill.js', 'pixels.js']) swap(new RegExp(`<script src="${f.replace('.', '\\.')}"></script>`), script(f, app(f)), f);
// the host object (host-pre.js) has to exist before app.js runs
swap(/<script src="app\.js"><\/script>/, script('host-pre.js', own('host-pre.js')) + '\n' + script('app.js', app('app.js')), 'app.js');
swap(/<\/body>/, script('host.js', own('host.js')) + '\n</body>', 'body end');

const dist = join(here, 'dist'), tests = join(dist, 'tests');
mkdirSync(tests, { recursive: true });
writeFileSync(join(dist, 'ui.html'), html);
// code.js: the plugin's main code (the placement tests go only into the tests plugin below)
writeFileSync(join(dist, 'code.js'), own('code.js') + '\n' + own('layers.js'));
// The placement tests as their own development plugin (the main one has a single command, no menu);
// Figma design files only: they build pages, components and text, which FigJam has none of
// (the FigJam cases run without Figma, in tests/figjam.mjs)
writeFileSync(join(tests, 'code.js'), own('code.js') + '\n' + own('layers.js') + '\n' + own('tests.js'));
copyFileSync(join(dist, 'ui.html'), join(tests, 'ui.html'));
const main = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
writeFileSync(join(tests, 'manifest.json'), JSON.stringify(Object.assign({}, main, { name: 'Cutout placement tests', id: main.id + '-tests', main: 'code.js', ui: 'ui.html', editorType: ['figma'], menu: [{ name: 'Run placement tests', command: 'tests' }], relaunchButtons: undefined }), null, 2) + '\n');
console.log(`Built figma-plugin/dist (${Math.round(html.length / 1024)} KB window) from cutout/`);
