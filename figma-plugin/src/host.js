'use strict';
// Runs after Cutout's app.js: connects Cutout's window to Figma. Opens Figma's image as the
// document, follows Figma's theme, turns Save into Done (Cancel next to it), and on Done sends the
// result to code.js. Uses Cutout's handle (window.Cutout) and the shared pixel code (CutoutPixels).
(function () {
  const C = window.Cutout, P = window.CutoutPixels;
  const $ = s => document.querySelector(s);
  const send = (msg, transfer) => parent.postMessage({ pluginMessage: msg }, '*', transfer);
  let from = null; // the opened image: { nodeId, jpeg, w, h, canvas, baseId }

  // Figma's light/dark is Cutout's theme (themeColors puts figma-dark / figma-light on <html>)
  new MutationObserver(() => C.applyTheme()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  C.applyTheme();

  // Top bar: Save becomes Done, with Cancel before it
  const save = $('.topbar [data-cmd="save"]');
  save.textContent = 'Done';
  save.title = 'Put the result back in Figma (Ctrl+S)';
  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  cancel.title = 'Close without changes';
  cancel.addEventListener('click', async () => {
    if (C.isDirty() && !(await ask('Discard your changes?', 'Nothing goes back to Figma.', 'Discard', 'Keep editing', true))) return;
    send({ type: 'cancel' });
  });
  save.before(cancel);

  /** A question in Cutout's dialog style (plugin windows can't show the browser's confirm()). */
  function ask(title, note, yes, no, safeDefault = false) {
    const d = document.createElement('dialog');
    d.innerHTML = '<form method="dialog" class="dlg"><h2 id="askTitle"></h2><p class="note" id="askNote"></p><div class="actions"><button value="yes" class="primary"></button><button value="no"></button></div></form>';
    d.setAttribute('aria-labelledby', 'askTitle');
    d.setAttribute('aria-describedby', 'askNote');
    d.querySelector('h2').textContent = title;
    d.querySelector('.note').textContent = note;
    d.querySelector('[value=yes]').textContent = yes;
    d.querySelector('[value=no]').textContent = no;
    document.body.appendChild(d);
    return new Promise(resolve => {
      d.addEventListener('close', () => { resolve(d.returnValue === 'yes'); d.remove(); });
      d.showModal();
      // For a question that throws work away, Enter keeps it (focus starts on the safe button)
      if (safeDefault) d.querySelector('[value=no]').focus();
    });
  }

  // Double-clicking Cutout's top bar fills the Figma window, and again puts the window back
  // (Figma's own title bar above it isn't the plugin's, so it can't take the double-click)
  $('.topbar').addEventListener('dblclick', e => {
    if (!e.target.closest('button, input, select')) maximize();
  });
  // (outerWidth/outerHeight: the whole Figma window, which the plugin window may cover)
  function maximize() { send({ type: 'maximize', w: innerWidth, h: innerHeight, ow: outerWidth, oh: outerHeight }); }

  /* Colors follow the Figma file's color profile (File → Color profile): Figma uses an image's
   * pixel numbers as they are, in the file's space, and never its embedded profile. So images are read
   * without color conversion, edited in that space (the window shows it too), and their numbers go
   * back unchanged. sRGB and older ("legacy") files are sRGB. */
  let space = 'srgb';
  function useFileProfile(profile) {
    space = profile === 'DISPLAY_P3' && P.canP3 !== false ? 'display-p3' : 'srgb';
    if (C.useSpace) C.useSpace(space); else P.setColorSpace(space);
  }
  const decodeRaw = bytes => createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  /** A canvas in the file's space holding exactly the numbers of a bitmap decoded with decodeRaw. */
  function rawCanvas(bmp) {
    const c = P.makeCanvas(bmp.width, bmp.height);
    if (space === 'srgb') { P.ctx2d(c).drawImage(bmp, 0, 0); return c; }
    // (drawing into a Display P3 canvas would convert the numbers: copy them over as P3 instead)
    const t = document.createElement('canvas'); t.width = bmp.width; t.height = bmp.height;
    const g = t.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, t.width, t.height);
    P.ctx2d(c).putImageData(new ImageData(d.data, t.width, t.height, { colorSpace: 'display-p3' }), 0, 0);
    return c;
  }

  window.addEventListener('message', async e => {
    const msg = e.data && e.data.pluginMessage;
    if (!msg || msg.type !== 'open') return;
    let bmp;
    try { bmp = await decodeRaw(msg.bytes); }
    catch (_) { send({ type: 'close', message: 'Couldn’t read this image' }); return; }
    useFileProfile(msg.profile);
    const canvas = rawCanvas(bmp);
    multi = null; // (one window opens one document; a new one replaces whatever was open)
    if (bmp.close) bmp.close(); // (its width and height read 0 from here on)
    // A photo turned by its orientation tag decodes at another size than Figma uses: not supported yet
    if (msg.width && (canvas.width !== msg.width || canvas.height !== msg.height)) { send({ type: 'close', message: 'This photo’s rotation isn’t supported yet' }); return; }
    const base = C.openImageDocument(canvas, msg.name || 'Image'); // no undo step: Undo can't empty it
    C.state.artboard.origin = { x: 0, y: 0, sx: 1, sy: 1 }; // the image's top left, kept current by Cutout
    from = { nodeId: msg.nodeId, jpeg: msg.bytes[0] === 0xff && msg.bytes[1] === 0xd8, w: canvas.width, h: canvas.height, canvas, baseId: base.id };
  });

  /** Encodes a canvas for Figma: no bigger than 4096 px a side (scaled down if needed; its place
   *  and size in Figma don't change), JPEG when the original was a JPEG and nothing is transparent. */
  async function encode(c) {
    const big = Math.max(c.width, c.height);
    if (big > 4096) { const k = 4096 / big; c = P.resample(c, c.width * k, c.height * k); } // done() asked first
    const type = from.jpeg && !P.hasTransparency(c) ? 'image/jpeg' : 'image/png';
    return new Uint8Array(await (await P.canvasToBlob(c, type, 0.92)).arrayBuffer());
  }

  /** Cutout's Save (Done, Ctrl+S): the document → code.js. The original image's layer goes back
   *  into the Figma layer (only if it changed); every other visible layer becomes a new layer. */
  let busy = false; // a second Done while the first is still encoding does nothing
  async function done(doc) {
    if (busy) return;
    busy = true;
    try { await doneInner(doc); }
    catch (_) { C.toast('Couldn’t send the result to Figma'); }
    finally { busy = false; }
  }
  async function doneInner(doc) {
    if (multi) return doneLayers(doc);
    if (!from) return;
    const A = doc.artboard, o = A.origin || { x: 0, y: 0, sx: 1, sy: 1 };
    // The original image's layer is what goes back into the Figma layer. If it was deleted (say,
    // duplicated and the original deleted), the bottom visible layer takes its place.
    const base0 = doc.layers.find(l => l.id === from.baseId) || doc.layers.find(l => l.visible);
    if (!base0) { C.toast('Nothing to put back. Undo to bring the image back'); return; }
    from.baseId = base0.id;
    if (!base0.visible) { C.toast('The image layer is hidden. Show it first'); return; }
    const base = base0;
    // Figma takes images up to 4096 px a side: ask before scaling anything down
    const sizes = [{ image: true, w: A.w, h: A.h }, ...doc.layers.filter(l => l.id !== from.baseId && l.visible).map(l => ({ name: l.name, w: l.canvas.width, h: l.canvas.height }))];
    if (!(await scaleDownOk(sizes))) return;
    const resized = A.w !== from.w || A.h !== from.h || o.x || o.y || o.sx !== 1 || o.sy !== 1;
    const baseChanged = resized || base.canvas !== from.canvas || base.x !== 0 || base.y !== 0 || !!A.bg;
    let baseBytes = null, fullBytes = null;
    if (baseChanged) {
      // What the original layer shows: the artboard (and its background) with that layer on it
      const c = P.makeCanvas(A.w, A.h), g = P.ctx2d(c);
      if (A.bg) { g.fillStyle = A.bg; g.fillRect(0, 0, A.w, A.h); }
      g.drawImage(base.canvas, base.x, base.y);
      baseBytes = await encode(c);
      if (resized) {
        // The same result at the original image's size and place (transparent where it was trimmed
        // away): for a layer that keeps its size, so its picture changes and nothing moves
        const f = P.makeCanvas(from.w, from.h), fg = P.ctx2d(f);
        fg.setTransform(1 / o.sx, 0, 0, 1 / o.sy, -o.x / o.sx, -o.y / o.sy);
        fg.drawImage(c, 0, 0);
        fullBytes = await encode(f);
      }
    }
    const layers = [];
    for (const l of doc.layers) {
      if (l.id === from.baseId || !l.visible) continue; // hidden layers stay behind
      layers.push({ name: l.name, x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height, bytes: await encode(l.canvas) });
    }
    if (!baseBytes && !layers.length) { send({ type: 'cancel' }); return; }
    send({ type: 'done', nodeId: from.nodeId, artboard: { w: A.w, h: A.h }, origin: o, resized: !!resized, base: baseBytes && { bytes: baseBytes, fullBytes }, layers });
  }
  /* ---------- a selection of Figma layers, each its own Cutout layer (code.js / layers.js)
   * "orig" coordinates: Cutout's document as it was opened; Cutout keeps artboard.origin current through
   * Trim, the W and H fields and artboard drags, so a layer's place maps back the same way. */
  let multi = null; // { k, union, parentId, topIndex, src: Map(layer id → { opened, canvas, x, y, w, h }) }
  window.addEventListener('message', async e => {
    const msg = e.data && e.data.pluginMessage;
    if (!msg || msg.type !== 'openLayers') return;
    const k = msg.k, decoded = [];
    let U = msg.union;
    from = null;
    const boxes = [];
    try { for (const l of msg.layers) { decoded.push(await decodeRaw(l.bytes)); boxes.push(l.boxBytes ? await decodeRaw(l.boxBytes) : null); } }
    catch (_) { send({ type: 'close', message: 'Couldn’t read a layer' }); return; }
    // A photo turned by its orientation tag decodes at another size than Figma uses: not supported yet
    if (msg.layers.some((l, i) => l.kind === 'image' && l.px && (decoded[i].width !== l.px.width || decoded[i].height !== l.px.height))) {
      send({ type: 'close', message: 'A photo’s rotation isn’t supported yet' }); return;
    }
    useFileProfile(msg.profile);
    const canvases = msg.layers.map((l, i) => {
      const b = decoded[i];
      let c = rawCanvas(b);
      if (b.close) b.close();
      // a FigJam object's picture with no known place: put where its box picture is found in it, inside
      // the margin the place was planned with (layers.js boxPictures; trimmed off just below)
      if (boxes[i]) { const bc = rawCanvas(boxes[i]); if (boxes[i].close) boxes[i].close(); c = placeInBox(c, bc, l, k); }
      // a FigJam object pictured with a margin around it (layers.js framedPicture): the empty margin is
      // trimmed off, so the layer is just what's drawn; its place in Figma follows (opened.rect)
      if (l.framed) { const t = trimEmpty(c); if (t) { c = t.canvas; l.rect = { x: l.rect.x + t.x / k, y: l.rect.y + t.y / k, w: c.width / k, h: c.height / k }; } }
      return c;
    });
    // ...and the artboard is what the layers cover, without those margins (Done maps back through it)
    if (msg.layers.some(l => l.framed)) {
      const rs = msg.layers.map(l => l.rect), x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y));
      U = { x: x0, y: y0, w: Math.max(...rs.map(r => r.x + r.w)) - x0, h: Math.max(...rs.map(r => r.y + r.h)) - y0 };
    }
    const items = msg.layers.map((l, i) => {
      const c = canvases[i];
      const x = Math.round((l.rect.x - U.x) * k), y = Math.round((l.rect.y - U.y) * k);
      // a photo keeps its pixels and is shown at its Figma size; a rendered layer is already at k×
      const w = l.kind === 'image' ? Math.round(l.rect.w * k) : c.width, h = l.kind === 'image' ? Math.round(l.rect.h * k) : c.height;
      // a photo Figma shows at another size than its 100% (one image pixel per Figma pixel, or its tag):
      // Original size can mark it, and Done resizes it there (hostFull: its 100% in Figma pixels)
      const d = l.density || 1, at100 = l.kind === 'image' && l.px && { w: l.px.width / d, h: l.px.height / d };
      const hostFull = at100 && (Math.abs(at100.w - l.rect.w) > 0.5 || Math.abs(at100.h - l.rect.h) > 0.5) ? at100 : null;
      return { canvas: c, name: l.name, x, y, w, h, hostFull, opened: l };
    });
    // (object: a rendered Figma object, not a photo; Flatten on it alone makes it an image on Done)
    const made = C.openLayersDocument(Math.ceil(U.w * k), Math.ceil(U.h * k), items.map(({ canvas, name, x, y, w, h, hostFull, opened }) => ({ canvas, name, x, y, w, h, hostFull, object: opened.kind !== 'image' })));
    C.state.artboard.origin = { x: 0, y: 0, sx: 1, sy: 1 };
    // (topIndex: where new layers go when none of the opened ones is left, counted in the main parent)
    const mine = msg.layers.filter(l => !l.parentId || l.parentId === msg.parentId);
    multi = { k, union: U, parentId: msg.parentId, topIndex: Math.max(...(mine.length ? mine : msg.layers).map(l => l.index)), src: new Map() };
    made.forEach((l, i) => {
      const { opened, canvas, x, y, w, h, hostFull } = items[i];
      const { bytes, boxBytes, ...info } = opened; // (keep what code.js checks at Done, not the bytes)
      multi.src.set(l.id, { opened: info, canvas, x, y, w, h, hostFull });
    });
    if (msg.shrunk) C.toast(msg.shrunk);
  });

  /** The canvas without its fully transparent edges, and where that starts: { canvas, x, y }; null
   *  when nothing is to trim (or nothing is drawn at all). */
  function trimEmpty(c) {
    const { width: w, height: h } = c, d = P.getData(c).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1)) return null;
    const t = P.makeCanvas(x1 - x0 + 1, y1 - y0 + 1); // (the same color space as c: the numbers stay)
    P.ctx2d(t).drawImage(c, -x0, -y0);
    return { canvas: t, x: x0, y: y0 };
  }
  /** A FigJam object's whole picture (c) placed by its picture cropped to its box (bc): on a canvas the
   *  size of the place planned for it (l.rect, the box plus a margin), with the box where it is. The box
   *  picture is searched for inside the whole one in two rounds: every position against a few hundred
   *  points, most of them along the box picture's edges (inside a flat-colored object nearly every
   *  position looks right; its edges, against the shadow or outline outside, tell them apart), then the
   *  best few against a grid of up to 20,000 points plus those edges (all four channels; on a tie, the
   *  position nearest the middle). If it doesn't fit inside, the whole picture is centered on the box. */
  function placeInBox(c, bc, l, k) {
    const W = Math.round(l.rect.w * k), H = Math.round(l.rect.h * k), bx = (l.box.x - l.rect.x) * k, by = (l.box.y - l.rect.y) * k;
    let off = { x: (c.width - bc.width) / 2, y: (c.height - bc.height) / 2 };
    if (bc.width <= c.width && bc.height <= c.height && (bc.width < c.width || bc.height < c.height)) off = findInside(bc, c);
    else if (bc.width === c.width && bc.height === c.height) off = { x: 0, y: 0 };
    const t = P.makeCanvas(W, H); // (the same color space as c: the numbers stay)
    P.ctx2d(t).drawImage(c, Math.round(bx - off.x), Math.round(by - off.y));
    return t;
  }
  /** Where picture bc sits inside picture c (bc no bigger): its top left in c. See placeInBox. */
  function findInside(bc, c) {
    const a = P.getData(bc).data, b = P.getData(c).data, aw = bc.width, ah = bc.height, bw = c.width;
    const diff = (pts, ox, oy, stop) => {
      let sum = 0;
      for (let n = 0; n < pts.length && sum < stop; n++) {
        const i = pts[n], x = (i >> 2) % aw, y = ((i >> 2) - x) / aw, j = ((y + oy) * bw + x + ox) * 4;
        sum += Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]) + Math.abs(a[i + 3] - b[j + 3]);
      }
      return sum;
    };
    const at = (x, y) => (y * aw + x) * 4;
    // round 1: the box picture's edges (3 px deep, about 400 points) and a 12 × 12 grid inside
    const quick = [], e = Math.max(1, Math.round((aw + ah) * 2 / 400));
    for (let d = 0; d < Math.min(3, aw, ah); d++) {
      for (let x = 0; x < aw; x += e) quick.push(at(x, d), at(x, ah - 1 - d));
      for (let y = 0; y < ah; y += e) quick.push(at(d, y), at(aw - 1 - d, y));
    }
    for (let gy = 0; gy < 12; gy++) for (let gx = 0; gx < 12; gx++) quick.push(at(Math.floor((gx + 0.5) * aw / 12), Math.floor((gy + 0.5) * ah / 12)));
    // (on a tie the position nearest the middle wins: an object with nothing around it that tells
    // positions apart, say an outline the color of its fill, is centered rather than put top left)
    const cx = (c.width - aw) / 2, cy = (c.height - ah) / 2, far = (x, y) => (x - cx) ** 2 + (y - cy) ** 2;
    const before = (p, q) => p.v < q.v || (p.v === q.v && far(p.x, p.y) < far(q.x, q.y));
    const KEEP = 12, best = []; // the best few positions so far, best first
    for (let oy = 0; oy <= c.height - ah; oy++) for (let ox = 0; ox <= c.width - aw; ox++) {
      const worst = best.length < KEEP ? Infinity : best[best.length - 1].v, v = diff(quick, ox, oy, worst + 1);
      const p = { x: ox, y: oy, v };
      if (best.length >= KEEP && !before(p, best[best.length - 1])) continue;
      let i = best.length; while (i > 0 && before(p, best[i - 1])) i--;
      best.splice(i, 0, p); if (best.length > KEEP) best.pop();
    }
    // round 2: those against a grid of up to 20,000 points, and the edge points again (a grid with gaps
    // can miss the last rows, where a position a pixel or two off shows)
    const step = Math.max(1, Math.floor(Math.sqrt(aw * ah / 20000))), full = quick.slice();
    for (let y = 0; y < ah; y += step) for (let x = 0; x < aw; x += step) full.push(at(x, y));
    let found = best[0] || { x: 0, y: 0 }, low = Infinity;
    for (const p of best) { const v = diff(full, p.x, p.y, low + 1); if (v < low || (v === low && far(p.x, p.y) < far(found.x, found.y))) { low = v; found = p; } }
    return { x: found.x, y: found.y };
  }
  /** True if two canvases hold the same pixels (an undo can rebuild an equal canvas). */
  function samePixels(a, b) {
    if (a === b) return true;
    if (!a || !b || a.width !== b.width || a.height !== b.height) return false;
    const da = P.getData(a).data, db = P.getData(b).data;
    for (let i = 0; i < da.length; i++) if (da[i] !== db[i]) return false;
    return true;
  }
  /** A canvas ready for Figma and how dense it is: image pixels per Figma pixel, so Original size later
   *  knows its 100%. Figma takes images up to 4096 px a side: past that, a photo's own fill is scaled
   *  down (after asking), and anything else goes as tiles (tiled: true), each its own image, all at
   *  full resolution: { tiles: [{ x, y, w, h, bytes }] } in the canvas's pixels. */
  async function encodeFor(c, figmaW, tiled = false) {
    const density = c.width / figmaW, m = Math.max(c.width, c.height);
    if (m > 4096 && tiled) return { tiles: await tile(c), density };
    if (m > 4096) c = P.resample(c, c.width * 4096 / m, c.height * 4096 / m);
    return { bytes: await png(c), density: c.width / figmaW };
  }
  const png = async c => new Uint8Array(await (await P.canvasToBlob(c, 'image/png')).arrayBuffer());
  /** Tiles of at most 4096 px a side. Each reaches OVERLAP px into the tiles right of and below it (which
   *  lie above it in Figma) with only its fully opaque pixels there: two images meeting at a fraction of
   *  a pixel leave a faint line where both are part-covered, and an opaque pixel under its own copy
   *  hides it without changing anything (a see-through one would be drawn twice, so it isn't kept). */
  const OVERLAP = 2;
  async function tile(c) {
    const step = 4096 - OVERLAP, out = [];
    for (let y = 0; y < c.height; y += step) for (let x = 0; x < c.width; x += step) {
      const w0 = Math.min(step, c.width - x), h0 = Math.min(step, c.height - y);
      const w = Math.min(w0 + OVERLAP, c.width - x), h = Math.min(h0 + OVERLAP, c.height - y);
      const t = P.makeCanvas(w, h), g = P.ctx2d(t);
      g.drawImage(c, -x, -y);
      if (w > w0 || h > h0) {
        const id = g.getImageData(0, 0, w, h), d = id.data;
        for (let py = 0; py < h; py++) for (let px = py < h0 ? w0 : 0; px < w; px++) { const i = (py * w + px) * 4; if (d[i + 3] < 255) d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; }
        g.putImageData(id, 0, 0);
      }
      out.push({ x, y, w, h, bytes: await png(t) });
    }
    return out;
  }

  /** Done for a layers document: what each Cutout layer means for its Figma layer. Untouched layers
   *  are left alone; moved or hidden only, they move (vectors stay vectors); a photo resized only is
   *  resized; changed pixels replace a layer with a bitmap (a photo gets them in its own fill);
   *  deleted ones are removed in Figma. Positions are in "orig" coordinates (see above). */
  /** Figma takes images up to 4096 px a side: asks before anything is scaled down (true: go ahead).
   *  One too big is named; several are "several layers". */
  async function scaleDownOk(sizes) {
    const big = sizes.filter(x => Math.max(x.w, x.h) > 4096);
    if (!big.length) return true;
    const what = big.length > 1 ? 'Several layers are wider or taller than 4096 px, the most Figma takes.'
      : `${big[0].image ? 'This image' : `The layer “${big[0].name}”`} is ${big[0].w} × ${big[0].h} px. Figma takes at most 4096 px on each side.`;
    return ask('Scale down for Figma?', what, 'Scale down', 'Cancel');
  }

  async function doneLayers(doc) {
    const M = multi, k = M.k, ops = [], added = [], order = [];
    // (only layers whose pixels go to Figma: one only resized, Original size say, uploads nothing)
    const uploads = doc.layers.filter(l => { if (!l.visible) return false; const s = M.src.get(l.id); return !s || l.flattened || !samePixels(s.opened.kind === 'image' ? l.src || l.canvas : l.canvas, s.canvas); }); // (a resized rendered layer is uploaded)
    // (only a photo going back into its own fill is scaled down; anything else bigger goes as tiles)
    if (!(await scaleDownOk(uploads.filter(l => { const s = M.src.get(l.id); return s && s.opened.kind === 'image'; }).map(l => ({ name: l.name, w: l.canvas.width, h: l.canvas.height }))))) return;
    const o = doc.artboard.origin || { x: 0, y: 0, sx: 1, sy: 1 };
    const toOrig = l => ({ x: (l.x - o.x) / o.sx, y: (l.y - o.y) / o.sy, w: l.canvas.width / o.sx, h: l.canvas.height / o.sy });
    const near = (a, b) => Math.abs(a - b) < 0.5;
    const inDoc = new Set(doc.layers.map(l => l.id));
    for (const [id, s] of M.src) if (!inDoc.has(id)) ops.push({ nodeId: s.opened.nodeId, opened: s.opened, action: 'remove' });
    for (const l of doc.layers) {
      const s = M.src.get(l.id), g = toOrig(l);
      if (!s) { // new in Cutout
        if (!l.visible) continue;
        // from: the Figma layers it was flattened from (code.js moves their FigJam connectors to it)
        const from = (l.mergedFrom || []).map(id => M.src.get(id)).filter(Boolean).map(s => s.opened.nodeId);
        added.push({ id: l.id, name: l.name, x: g.x, y: g.y, w: g.w, h: g.h, visible: true, from, ...(await encodeFor(l.canvas, g.w / k, true)) });
        order.push('new:' + l.id);
        continue;
      }
      order.push(s.opened.nodeId);
      // marked by Original size: its size becomes its 100% in Figma (top left kept)
      if (l.atFull && l.hostFull) { g.w = l.hostFull.w * k; g.h = l.hostFull.h * k; } // (Cutout's, turned with the layer)
      const moved = !near(g.x, s.x) || !near(g.y, s.y), sized = !near(g.w, s.w) || !near(g.h, s.h);
      // dx, dy: how far it moved, in Figma pixels (applied as is, so nothing is nudged by rounding)
      const base = { nodeId: s.opened.nodeId, opened: s.opened, visible: l.visible, x: g.x, y: g.y, w: g.w, h: g.h, dx: (g.x - s.x) / k, dy: (g.y - s.y) / k, place: moved || sized };
      if (s.opened.kind === 'image') {
        const pixels = samePixels(l.src || l.canvas, s.canvas); // still the original photo (maybe shown at another size)?
        if (pixels && !moved && !sized) ops.push({ ...base, action: l.visible ? 'keep' : 'move' });
        else if (pixels && !sized) ops.push({ ...base, action: 'move' });
        else if (pixels) ops.push({ ...base, action: 'resize' }); // its own pixels: no upload, no new tag
        else ops.push({ ...base, action: 'image', ...(await encodeFor(l.canvas, g.w / k)) });
        continue;
      }
      // (A scaled layer keeps its original in src; Flatten on it alone asks for an image with the same pixels)
      const same = !sized && !l.flattened && samePixels(l.src || l.canvas, s.canvas);
      if (same && !moved && l.visible) ops.push({ ...base, action: 'keep' });
      else if (same) ops.push({ ...base, action: 'move' });
      else ops.push({ ...base, action: 'replace', ...(await encodeFor(l.canvas, g.w / k, true)) });
    }
    // the layers from Figma in their opened order (bottom → top), to see whether Cutout reordered them
    // (as layers.js sorts them: the main parent's first, then the others, each by index)
    const rank = s => (!s.opened.parentId || s.opened.parentId === M.parentId ? 0 : 1);
    const opened = [...M.src.values()].sort((a, b) => rank(a) - rank(b) || a.opened.index - b.opened.index).map(s => s.opened.nodeId).filter(id => order.includes(id));
    const reordered = order.filter(id => !id.startsWith('new:')).join() !== opened.join();
    if (!added.length && !reordered && ops.every(op => op.action === 'keep')) { send({ type: 'cancel' }); return; }
    send({ type: 'doneLayers', k, union: M.union, parentId: M.parentId, topIndex: M.topIndex, ops, added, order });
  }

  window.CutoutHost = { done, findInside, get from() { return from; }, get multi() { return multi; } }; // (findInside: for the tests)

  /* ---------- resizing the window from any edge or corner (Figma's plugin windows have none);
   * moves the window too when the left or top edge is dragged (code.js). Same minimum there. */
  const MIN_W = 640, MIN_H = 420;
  /** The corner from the keyboard (Tab): arrows change the size, Shift in bigger steps, Enter fills the
   *  Figma window or goes back, as a double-click on the top bar does. */
  function keySize(el) {
    el.removeAttribute('aria-hidden');
    el.tabIndex = 0;
    el.setAttribute('role', 'slider'); // (the role whose arrow keys screen readers pass on)
    el.setAttribute('aria-label', 'Window size. Arrow keys resize, Enter maximizes');
    const tell = () => {
      el.setAttribute('aria-valuemin', String(MIN_W));
      el.setAttribute('aria-valuemax', String(Math.max(MIN_W, outerWidth, innerWidth)));
      el.setAttribute('aria-valuenow', String(innerWidth));
      el.setAttribute('aria-valuetext', `${innerWidth} × ${innerHeight}`);
    };
    tell();
    window.addEventListener('resize', tell);
    el.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const n = e.shiftKey ? 100 : 20;
      const by = { ArrowRight: [n, 0], ArrowLeft: [-n, 0], ArrowDown: [0, n], ArrowUp: [0, -n] }[e.key];
      if (!by && e.key !== 'Enter') return;
      e.preventDefault(); e.stopPropagation(); // (not a nudge for the layer)
      if (by) send({ type: 'resize', w: Math.max(MIN_W, innerWidth + by[0]), h: Math.max(MIN_H, innerHeight + by[1]), begin: true, end: true });
      else maximize();
    });
  }
  for (const edge of ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']) {
    const el = document.createElement('div');
    el.className = 'edge ' + edge;
    el.setAttribute('aria-hidden', 'true');
    if (edge === 'se') { el.title = 'Drag to resize'; keySize(el); }
    document.body.appendChild(el);
    let d = null, queued = null;
    const size = e => {
      const ex = e.screenX - d.x, ey = e.screenY - d.y;
      let w = d.w, h = d.h, dx = 0, dy = 0;
      if (edge.includes('e')) w = Math.max(MIN_W, d.w + ex);
      if (edge.includes('s')) h = Math.max(MIN_H, d.h + ey);
      if (edge.includes('w')) { w = Math.max(MIN_W, d.w - ex); dx = d.w - w; }
      if (edge.includes('n')) { h = Math.max(MIN_H, d.h - ey); dy = d.h - h; }
      return { w, h, dx, dy };
    };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      d = { x: e.screenX, y: e.screenY, w: innerWidth, h: innerHeight };
      try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic ids */ }
      send({ type: 'resize', w: d.w, h: d.h, begin: true });
      e.preventDefault();
    });
    el.addEventListener('pointermove', e => {
      if (!d) return;
      if (!e.buttons) { send({ type: 'resize', ...size(e), end: true }); d = null; return; }
      const first = !queued;
      queued = size(e);
      if (first) requestAnimationFrame(() => { if (queued && d) send({ type: 'resize', ...queued }); queued = null; });
    });
    el.addEventListener('pointerup', e => { if (!d) return; send({ type: 'resize', ...size(e), end: true }); d = null; queued = null; });
  }
})();
