// Figma paste: builds normal Figma copies from scratch (tests/figma-copy.mjs), pastes them into Cutout
// with a real paste event, and checks the pixels and messages. Run by tests/run.mjs.
import zlib from 'node:zlib';
import { figmaCopy, figmaCopyRaw, arrayHeader, solid, canZstd } from './figma-copy.mjs';

const RED = solid(1, 0, 0), BLUE = solid(0, 0, 1), WHITE = solid(1, 1, 1);

export default async function figmaTests({ ev, wait }) {
  const out = [];
  const check = (name, ok, info = '') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);

  // In the page: paste the HTML, wait for a new layer or a message, report what happened.
  await ev(`window.__figmaPaste = async (html, points = []) => {
    const C = window.Cutout, S = C.state, toast = document.querySelector('#toast');
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.changed();
    toast.textContent = '';
    const dt = new DataTransfer(); dt.setData('text/html', html);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    for (let i = 0; i < 100 && !S.layers.length && !/Copy as PNG|images|Couldn/.test(toast.textContent); i++) await new Promise(r => setTimeout(r, 50));
    const l = S.layers[0];
    const px = (x, y) => l ? Array.from(C.ctx2d(l.canvas).getImageData(x, y, 1, 1).data) : null;
    return { layers: S.layers.length, w: l && l.canvas.width, h: l && l.canvas.height, name: l && l.name, toast: toast.textContent, px: points.map(([x, y]) => px(x, y)) };
  }; window.__cspViolations = 0; document.addEventListener('securitypolicyviolation', () => window.__cspViolations++); true`);
  const paste = (html, points) => ev(`window.__figmaPaste(${JSON.stringify(html)}, ${JSON.stringify(points || [])})`);
  const near = (a, b, tol = 3) => a && b.every((v, i) => Math.abs(a[i] - v) <= tol);
  const show = p => (p ? p.join(',') : 'none');

  // A frame with a child rectangle
  const card = [
    { type: 'FRAME', name: 'Card', w: 100, h: 60, fillPaints: [RED], frameMaskDisabled: false },
    { type: 'RECTANGLE', name: 'Box', parent: 0, x: 10, y: 10, w: 40, h: 20, fillPaints: [BLUE] },
  ];
  let r = await paste(figmaCopy(card), [[5, 5], [20, 15], [55, 35]]);
  check('a Figma frame pastes as one layer at its size', r.layers === 1 && r.w === 100 && r.h === 60, `${r.layers} layers, ${r.w}x${r.h}, ${r.toast}`);
  check('...named after the frame', r.name === 'Card', r.name);
  check('...with the frame fill', near(r.px[0], [255, 0, 0, 255]), show(r.px[0]));
  // "Pasting from Figma…" shows before the drawing starts (a busy window can't show it later), then makes way for the result
  const said = await ev(`(async () => { const t = document.querySelector('#toast'), seen = []; const mo = new MutationObserver(() => seen.push(t.textContent)); mo.observe(t, { childList: true, characterData: true, subtree: true });
    const F = window.CutoutFigma, render = F.render; let atStart = null; F.render = (...a) => { atStart = t.textContent; return render(...a); };
    try { await window.__figmaPaste(${JSON.stringify(JSON.stringify(figmaCopy(card)))}, []); } finally { F.render = render; mo.disconnect(); }
    return JSON.stringify({ atStart, last: t.textContent }); })()`);
  check('"Pasting from Figma…" is on screen when the drawing starts, then the result replaces it', JSON.parse(said).atStart === 'Pasting from Figma…' && /^Pasted /.test(JSON.parse(said).last), said);
  check('...and the child rectangle in place', near(r.px[1], [0, 0, 255, 255]) && near(r.px[2], [255, 0, 0, 255]), `${show(r.px[1])} / ${show(r.px[2])}`);
  check('...and says what it pasted', /Pasted 100 × 60/.test(r.toast), r.toast);

  if (canZstd) {
    r = await paste(figmaCopy(card, { zstd: true }), [[20, 15]]);
    check('a zstd-compressed copy (newer Figma) pastes the same', r.w === 100 && r.h === 60 && near(r.px[0], [0, 0, 255, 255]), `${r.w}x${r.h} ${show(r.px[0])}`);
  } else check('zstd copy skipped (this Node has no zstd)', true);

  // Rounded corners: the corner pixel is empty, the middle filled
  r = await paste(figmaCopy([{ type: 'ROUNDED_RECTANGLE', name: 'Pill', w: 80, h: 40, cornerRadius: 20, fillPaints: [BLUE] }]), [[1, 1], [40, 20], [40, 1]]);
  check('rounded corners: the corner is transparent', r.px[0] && r.px[0][3] < 20, show(r.px[0]));
  check('rounded corners: the middle and edges are filled', near(r.px[1], [0, 0, 255, 255]) && r.px[2][3] > 200, `${show(r.px[1])} / ${show(r.px[2])}`);

  // Layer opacity and hidden children
  r = await paste(figmaCopy([
    { type: 'FRAME', name: 'Half', w: 50, h: 50, fillPaints: [WHITE], opacity: 0.5, frameMaskDisabled: false },
    { type: 'RECTANGLE', name: 'Hidden', parent: 0, w: 50, h: 50, fillPaints: [RED], visible: false },
  ]), [[25, 25]]);
  check('layer opacity carries over', r.px[0] && Math.abs(r.px[0][3] - 128) <= 3, show(r.px[0]));
  check('a hidden layer is not drawn', r.px[0] && r.px[0][0] > 250 && r.px[0][1] > 250, show(r.px[0]));

  // A fill with its own opacity
  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'Faint', w: 20, h: 20, fillPaints: [solid(0, 0, 0, 1, { opacity: 0.25 })] }]), [[10, 10]]);
  check('fill opacity carries over', r.px[0] && Math.abs(r.px[0][3] - 64) <= 3, show(r.px[0]));

  // A drop shadow makes the image bigger, like Figma's Copy as PNG
  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'Lifted', w: 50, h: 50, fillPaints: [WHITE],
    effects: [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.5 }, offset: { x: 0, y: 4 }, radius: 8, visible: true, spread: 0 }] }]), [[33, 33]]);
  // 8 px blur on each side; the 4 px offset moves it: 4 px above, 12 px below
  check('a drop shadow adds room around the layer', r.w === 66 && r.h === 66, `${r.w}x${r.h}`);
  check('...and the layer itself stays opaque', near(r.px[0], [255, 255, 255, 255]), show(r.px[0]));

  // A layer blur: drawn soft where the browser's canvas can blur, refused where it can't (never pasted sharp)
  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'Soft', w: 40, h: 40, fillPaints: [BLUE],
    effects: [{ type: 'FOREGROUND_BLUR', radius: 8, visible: true }] }]), [[24, 24], [8, 24]]);
  const canBlur = await ev(`'filter' in document.createElement('canvas').getContext('2d')`);
  if (canBlur) check('a layer blur pastes soft', r.layers === 1 && r.w === 56 && r.px[0][3] > 240 && r.px[1][3] > 20 && r.px[1][3] < 235, `${r.w}x${r.h} ${show(r.px[0])} / ${show(r.px[1])}`);
  else check('a layer blur is refused where the browser can\'t blur', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}`);

  // An outside stroke counts toward the size
  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'Outlined', w: 40, h: 40, fillPaints: [WHITE], strokePaints: [RED], strokeWeight: 4, strokeAlign: 'OUTSIDE' }]), [[1, 24], [24, 24]]);
  check('an outside stroke adds its width', r.w === 48 && r.h === 48, `${r.w}x${r.h}`);
  check('...drawn outside the fill', near(r.px[0], [255, 0, 0, 255]) && near(r.px[1], [255, 255, 255, 255]), `${show(r.px[0])} / ${show(r.px[1])}`);

  // Two layers copied together: one image covering both
  r = await paste(figmaCopy([
    { type: 'RECTANGLE', name: 'A', w: 20, h: 20, fillPaints: [RED] },
    { type: 'RECTANGLE', name: 'B', x: 50, y: 30, w: 20, h: 20, fillPaints: [BLUE] },
  ]), [[10, 10], [60, 40], [35, 25]]);
  check('two layers paste as one image covering both', r.layers === 1 && r.w === 70 && r.h === 50, `${r.layers} layers, ${r.w}x${r.h}`);
  check('...each in its place, the gap empty', near(r.px[0], [255, 0, 0, 255]) && near(r.px[1], [0, 0, 255, 255]) && r.px[2][3] === 0, r.px.map(show).join(' / '));

  // Refusals: anything Cutout can't draw exactly pastes nothing and asks for Copy as PNG
  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'New', w: 20, h: 20, fillPaints: [RED], futureFeature: 'on' }]));
  check('a field Cutout doesn\'t know refuses the paste', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}`);

  r = await paste(figmaCopy([{ type: 'TEXT', name: 'Label', w: 60, h: 20, fillPaints: [RED], textData: { characters: 'Hello' } }]));
  check('text without its outlines is refused', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}`);

  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'Photo', w: 40, h: 40, fillPaints: [{ type: 'IMAGE', opacity: 1, visible: true, image: { hash: Array(20).fill(7) } }] }]));
  check('an image it can\'t download is refused', r.layers === 0 && /Couldn’t load the images/.test(r.toast), `${r.layers} layers, ${r.toast}`);

  // Image links: downloaded only from Figma's servers. fetch is stubbed (no network in tests): it
  // records each address and answers with a small green PNG.
  await ev(`(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 4, height: 4 }), g = c.getContext('2d');
    g.fillStyle = '#00ff00'; g.fillRect(0, 0, 4, 4);
    const png = await new Promise(r => c.toBlob(r, 'image/png'));
    window.__realFetch = window.fetch; window.__fetched = [];
    window.fetch = async url => { window.__fetched.push(String(url)); return new Response(png, { status: 200 }); };
    return true;
  })()`);
  const photo = url => figmaCopy([{ type: 'RECTANGLE', name: 'Photo', w: 40, h: 40, fillPaints: [{ type: 'IMAGE', opacity: 1, visible: true, image: { hash: Array(20).fill(9) } }] }],
    { imageHashes: { [Array(20).fill(9).map(b => b.toString(16).padStart(2, '0')).join('')]: url } });
  for (const url of ['https://evil.example/x.png', 'http://s3-alpha-sig.figma.com/img/x', 'https://figma.com.evil.example/x', 'https://s3-alpha-sig.figma.com:8443/img/x']) {
    await ev('window.__fetched.length = 0, true');
    r = await paste(photo(url));
    const fetched = await ev('window.__fetched.length');
    check(`an image link outside Figma is never fetched (${url})`, fetched === 0 && r.layers === 0 && /Couldn’t load the images/.test(r.toast), `${fetched} fetched, ${r.layers} layers, ${r.toast}`);
  }
  await ev('window.__fetched.length = 0, true');
  r = await paste(photo('https://s3-alpha-sig.figma.com/img/ab12/cd34?Expires=1&Signature=x'), [[20, 20]]);
  const fetchedFigma = await ev('window.__fetched.length');
  check('an image link on Figma\'s server is fetched and drawn', fetchedFigma === 1 && r.layers === 1 && near(r.px[0], [0, 255, 0, 255]), `${fetchedFigma} fetched, ${r.layers} layers, ${show(r.px[0])}`);
  // A download that never ends: reading stops past 64 MB and the image counts as missing
  await ev(`(() => { window.__pulled = 0; window.__cancelled = false;
    window.fetch = async () => new Response(new ReadableStream({
      pull(c) { window.__pulled += 1 << 20; c.enqueue(new Uint8Array(1 << 20)); },
      cancel() { window.__cancelled = true; },
    }), { status: 200 });
    return true; })()`);
  r = await paste(photo('https://s3-alpha-sig.figma.com/img/endless'));
  const pulled = await ev('({ mb: window.__pulled >> 20, cancelled: window.__cancelled })');
  check('a download past 64 MB stops and counts as a missing image', r.layers === 0 && /Couldn’t load the images/.test(r.toast) && pulled.mb <= 66 && pulled.cancelled, `${pulled.mb} MB read, cancelled ${pulled.cancelled}, ${r.toast}`);
  await ev(`(() => { window.__read = false; window.fetch = async () => new Response(new ReadableStream({ pull(c) { window.__read = true; c.close(); } }, { highWaterMark: 0 }), { status: 200, headers: { 'Content-Length': String(200 * 1024 * 1024) } }); return true; })()`);
  r = await paste(photo('https://s3-alpha-sig.figma.com/img/declared'));
  check('...and one that says it is larger is refused without reading it', r.layers === 0 && /Couldn’t load the images/.test(r.toast) && !(await ev('window.__read')), r.toast);
  await ev('window.fetch = window.__realFetch, true');
  const connect = await ev(`/connect-src ([^;]*)/.exec(document.querySelector('meta[http-equiv="Content-Security-Policy"]').content)[1]`);
  check('the security policy allows downloads only from Figma', !/(^|\s)https:(\s|$)/.test(connect) && /https:\/\/\*\.figma\.com/.test(connect), connect);

  r = await paste('<span data-buffer="<!--(figma)ZmlnLWtpd2kAAAAAAAAA(/figma)-->"></span>');
  check('damaged Figma data is refused without an error', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}`);

  // A boolean group (union of two squares) with a stroke: drawn from the shape's pixels, through the
  // pool of scratch canvases. Counts the canvases the paste makes.
  await ev(`(() => { window.__canvases = 0; const ce = document.createElement.bind(document); window.__ce = ce;
    document.createElement = (t, ...a) => { if (String(t).toLowerCase() === 'canvas') window.__canvases++; return ce(t, ...a); }; return true; })()`);
  // (The union fills the whole picture for an inside stroke: the stroke must still show along its edges.)
  for (const [align, inside, edge] of [['OUTSIDE', [12, 12], [2, 12]], ['INSIDE', [12, 12], [2, 20]], ['CENTER', [12, 12], [3, 20]]]) {
    await ev('window.__canvases = 0, true');
    r = await paste(figmaCopy([
      { type: 'BOOLEAN_OPERATION', name: 'Union', w: 60, h: 40, booleanOperation: 'UNION', fillPaints: [BLUE], strokePaints: [RED], strokeWeight: 4, strokeAlign: align },
      { type: 'RECTANGLE', name: 'A', parent: 0, w: 40, h: 40, fillPaints: [BLUE] },
      { type: 'RECTANGLE', name: 'B', parent: 0, x: 20, y: 0, w: 40, h: 40, fillPaints: [BLUE] },
    ]), edge ? [inside, edge] : [inside]);
    const made = await ev('window.__canvases');
    check(`a boolean group with an ${align.toLowerCase()} stroke: fill inside${edge ? ', stroke at the edge' : ''}`, r.layers === 1 && near(r.px[0], [0, 0, 255, 255]) && (!edge || near(r.px[1], [255, 0, 0, 255], 40)), `${r.w}x${r.h} ${r.px.map(show).join(' / ')}`);
    // (counts the app's own canvases too: 9 for the outside stroke either way; the inside and center
    // strokes made 13 and 12 before they used the pool, 10 now)
    check(`...reusing scratch canvases (${made} made)`, made <= 10, `${made} canvases`);
  }
  await ev('document.createElement = window.__ce, true');
  // An inside stroke where the shape meets the picture's edge, on all four sides, 4 px wide
  r = await paste(figmaCopy([
    { type: 'BOOLEAN_OPERATION', name: 'Union', w: 60, h: 40, booleanOperation: 'UNION', fillPaints: [BLUE], strokePaints: [RED], strokeWeight: 4, strokeAlign: 'INSIDE' },
    { type: 'RECTANGLE', name: 'A', parent: 0, w: 40, h: 40, fillPaints: [BLUE] },
    { type: 'RECTANGLE', name: 'B', parent: 0, x: 20, y: 0, w: 40, h: 40, fillPaints: [BLUE] },
  ]), [[1, 20], [30, 1], [58, 20], [30, 38], [6, 20], [30, 6], [53, 20], [30, 33]]);
  check('an inside stroke shows where the shape meets the picture\'s edge, on every side',
    r.px.slice(0, 4).every(p => near(p, [255, 0, 0, 255], 40)), r.px.slice(0, 4).map(show).join(' / '));
  check('...and is 4 px wide, the fill inside it', r.px.slice(4).every(p => near(p, [0, 0, 255, 255], 40)), r.px.slice(4).map(show).join(' / '));
  // Clipped by a frame: the shape runs past the picture's right edge, so no stroke there
  r = await paste(figmaCopy([
    { type: 'FRAME', name: 'Clip', w: 40, h: 40, frameMaskDisabled: false },
    { type: 'BOOLEAN_OPERATION', name: 'Union', parent: 0, w: 60, h: 40, booleanOperation: 'UNION', fillPaints: [BLUE], strokePaints: [RED], strokeWeight: 4, strokeAlign: 'INSIDE' },
    { type: 'RECTANGLE', name: 'A', parent: 1, w: 40, h: 40, fillPaints: [BLUE] },
    { type: 'RECTANGLE', name: 'B', parent: 1, x: 20, y: 0, w: 40, h: 40, fillPaints: [BLUE] },
  ]), [[38, 20], [1, 20]]);
  check('clipped by a frame, the shape going on past the edge gets no stroke there', r.layers === 1 && r.w === 40 && near(r.px[0], [0, 0, 255, 255], 40) && near(r.px[1], [255, 0, 0, 255], 40), `${r.w}x${r.h} ${r.px.map(show).join(' / ')}`);

  // Hostile copies: limits on what the data unpacks to, array lengths and the picture size. Each ends
  // in the usual refusal, quickly (the paste helper gives up after 5 s).
  const timed = async html => { const t = Date.now(); const res = await paste(html); return { ...res, ms: Date.now() - t }; };
  const zeros = Buffer.alloc(200 * 1024 * 1024); // 200 MB of zeros packs into a few hundred KB
  r = await timed(figmaCopyRaw(zlib.deflateRawSync(zeros), { packed: true }));
  check('a copy that unpacks to 200 MB (deflate) is refused', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}, ${r.ms} ms`);
  if (canZstd) {
    r = await timed(figmaCopyRaw(zlib.zstdCompressSync(zeros), { packed: true }));
    check('...and with zstd (size refused from the frame header)', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}, ${r.ms} ms`);
  }
  r = await timed(figmaCopyRaw(arrayHeader(3, 4000000000))); // 4 billion elements that take no bytes
  check('an array of 4 billion empty items is refused', r.layers === 0 && /Copy as PNG/.test(r.toast) && r.ms < 4000, `${r.layers} layers, ${r.toast}, ${r.ms} ms`);
  r = await timed(figmaCopyRaw(arrayHeader(1, 1000000000))); // a billion layers in a few bytes
  check('an array longer than the data is refused', r.layers === 0 && /Copy as PNG/.test(r.toast) && r.ms < 4000, `${r.layers} layers, ${r.toast}, ${r.ms} ms`);
  r = await timed(figmaCopy([{ type: 'RECTANGLE', name: 'Huge', w: 12000, h: 12000, fillPaints: [RED] }]));
  check('a picture over 134 million pixels is refused', r.layers === 0 && /Copy as PNG/.test(r.toast), `${r.layers} layers, ${r.toast}`);

  r = await paste(figmaCopy([{ type: 'RECTANGLE', name: 'Hidden', w: 20, h: 20, fillPaints: [RED], visible: false }]));
  check('a copy with nothing visible pastes nothing', r.layers === 0 && r.toast !== '', `${r.layers} layers, ${r.toast}`);

  // Still works after the refusals, and nothing broke the security policy
  r = await paste(figmaCopy(card), [[20, 15]]);
  check('pasting works again after a refusal', r.layers === 1 && near(r.px[0], [0, 0, 255, 255]), show(r.px[0]));
  // Into a wide-color (Display P3) document: the copy is drawn in sRGB, then converted, so its colors
  // look the same as in an sRGB document
  const p3 = await ev(`(async () => {
    const C = window.Cutout, S = C.state, P = window.CutoutPixels, wait = ms => new Promise(r => setTimeout(r, ms));
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.changed();
    const o = Object.assign(document.createElement('canvas'), { width: 200, height: 100 }), g = o.getContext('2d', { colorSpace: 'display-p3' });
    g.fillStyle = 'color(display-p3 0 1 0)'; g.fillRect(0, 0, 200, 100);
    const dt = new DataTransfer(); dt.items.add(new File([await new Promise(r => o.toBlob(r, 'image/png'))], 'photo.png', { type: 'image/png' }));
    document.querySelector('#stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
    for (let i = 0; i < 100 && !S.layers.length; i++) await wait(20);
    const space = P.colorSpace();
    const h = new DataTransfer(); h.setData('text/html', ${JSON.stringify(figmaCopy(card))});
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: h, bubbles: true, cancelable: true }));
    for (let i = 0; i < 100 && S.layers.length < 2; i++) await wait(50);
    const l = S.layers[S.layers.length - 1], px = (x, y) => Array.from(C.ctx2d(l.canvas).getImageData(x, y, 1, 1, { colorSpace: 'srgb' }).data);
    return { canP3: P.canP3, space, layers: S.layers.length, layerSpace: P.spaceOf(l.canvas), red: px(5, 5), blue: px(20, 15) };
  })()`);
  const want = p3.canP3 ? 'display-p3' : 'srgb'; // (no P3 canvases: everything stays sRGB)
  check('in a P3 document, a Figma paste becomes a P3 layer', p3.space === want && p3.layers === 2 && p3.layerSpace === want, `${p3.space}, ${p3.layers} layers, ${p3.layerSpace}`);
  check('...with the same colors as in sRGB', near(p3.red, [255, 0, 0, 255], 1) && near(p3.blue, [0, 0, 255, 255], 1), `${show(p3.red)} / ${show(p3.blue)}`);
  await ev(`(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', ctrlKey: true, bubbles: true, cancelable: true })); return true; })()`);
  const csp = await ev('window.__cspViolations');
  check('Figma paste runs within the content security policy', csp === 0, `${csp} violations`);
  await ev(`(() => { const S = window.Cutout.state; S.layers.length = 0; S.selected.clear(); S.active = null; window.Cutout.changed(); return true; })()`);
  return out;
}
