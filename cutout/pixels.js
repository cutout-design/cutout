'use strict';
/*
 * Cutout pixel core, shared by the app (app.js) and anything else that edits pixels the Cutout way
 * (a Figma plugin, tests). No document, no view, no UI: canvases, rectangles, selection masks,
 * the magic wand, edge cleanup, and the pixel edits behind Delete, Copy/Cut to layer and Fill.
 *
 * An "image" here is anything with { x, y, canvas } (a Cutout layer is one). Selections are
 * { x, y, w, h, mask: Uint8Array (0/1), matte? } in the same coordinates as the image's x/y.
 * Functions never change an image object; they return new canvases (the app keeps its layer
 * canvases immutable, see app.js).
 */
(function () {
  /* ======================================================================
   * Canvas helpers
   * ==================================================================== */
  /* Working color space for new canvases: 'srgb' (the default, what the app uses) or 'display-p3'
   * for images with colors outside sRGB (phone photos), so editing doesn't clip them and saving
   * keeps their profile. Set it before making the image's canvases (setColorSpace). */
  let workingSpace = 'srgb';
  /* Whether this browser makes Display P3 canvases. Firefox accepts the option but makes sRGB ones
   * (reading sRGB numbers as P3 then calls plain red wide); WebKit (Playwright's) reports no color
   * space at all. Without it everything stays sRGB, as before wide color. */
  const canP3 = (() => {
    try {
      const g = document.createElement('canvas').getContext('2d', { colorSpace: 'display-p3' });
      return !!(g && g.getContextAttributes && g.getContextAttributes().colorSpace === 'display-p3');
    } catch (_) { return false; }
  })();
  function setColorSpace(cs) { workingSpace = cs === 'display-p3' && canP3 ? 'display-p3' : 'srgb'; }
  const colorSpace = () => workingSpace;
  /** True when a w × h canvas is past what browsers can draw on: Chromium's limits are 65,535 px a
   *  side and 268,435,456 px in all (16,384²). Past them a canvas is still made, but stays blank. */
  const MAX_SIDE = 65535, MAX_AREA = 268435456; // (measured in Electron 45: 65,535 × 2,000 draws, 65,536 × 2,000 not)
  const tooLarge = (w, h) => Math.round(w) > MAX_SIDE || Math.round(h) > MAX_SIDE || Math.round(w) * Math.round(h) > MAX_AREA;
  /** The error thrown for an image too large to open (`e.tooLarge` is true). */
  const tooLargeError = () => Object.assign(new Error('Image too large'), { tooLarge: true });
  function makeCanvas(w, h, cs = workingSpace) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    // A canvas's color space is fixed by its first getContext call; sRGB canvases keep the default.
    if (cs !== 'srgb') c.getContext('2d', { colorSpace: cs, willReadFrequently: true });
    return c;
  }
  /** The color space a canvas was made in ('srgb' or 'display-p3'). */
  const spaceOf = c => { const g = c.getContext('2d', { willReadFrequently: true }); return (g.getContextAttributes && g.getContextAttributes().colorSpace) || 'srgb'; };
  /** ImageData in the working color space (new ImageData() is always sRGB). */
  const imageData = (data, w, h) => new ImageData(data, w, h, { colorSpace: workingSpace });
  /* Whether an image has colors outside sRGB: read it in Display P3 and check whether any pixel,
   * converted to sRGB, falls outside 0–255 by more than 6 levels (8-bit P3 rounding alone puts
   * ordinary colors 2–3 levels out; real P3 colors are 20+ out). Mostly transparent pixels don't count:
   * the soft edge of an sRGB shape reads far outside sRGB there. Stops at the first one. */
  const WIDE_LEVELS = 6;
  const P3_TO_SRGB = [1.2249, -0.2247, 0, -0.0420, 1.0419, 0, -0.0197, -0.0786, 1.0979];
  let toLinear = null;
  function hasWideColors(source) {
    if (!canP3) return false; // can't tell (or keep) wide colors here
    const w = source.width, h = source.height, c = makeCanvas(w, h, 'display-p3'), g = ctx2d(c);
    g.drawImage(source, 0, 0);
    const d = g.getImageData(0, 0, w, h, { colorSpace: 'display-p3' }).data;
    if (!toLinear) {
      toLinear = new Float32Array(256);
      for (let i = 0; i < 256; i++) { const v = i / 255; toLinear[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    }
    // WIDE_LEVELS outside 0..255 in sRGB, as linear limits (the encoding is steep near 0)
    const lo = -(WIDE_LEVELS / 255) / 12.92, hi = Math.pow((1 + WIDE_LEVELS / 255 + 0.055) / 1.055, 2.4);
    const m = P3_TO_SRGB;
    for (let o = 0; o < d.length; o += 4) {
      if (d[o + 3] < 128) continue; // mostly transparent: its color is too coarse to judge (soft edges)
      const r = toLinear[d[o]], gg = toLinear[d[o + 1]], b = toLinear[d[o + 2]];
      const R = m[0] * r + m[1] * gg + m[2] * b, G = m[3] * r + m[4] * gg + m[5] * b, B = m[6] * r + m[7] * gg + m[8] * b;
      if (R < lo || G < lo || B < lo || R > hi || G > hi || B > hi) return true;
    }
    return false;
  }
  /** Whether any pixel of the canvas is less than fully opaque. */
  function hasTransparency(c) {
    const d = getData(c).data;
    for (let o = 3; o < d.length; o += 4) if (d[o] !== 255) return true;
    return false;
  }
  function ctx2d(c) { return c.getContext('2d', { willReadFrequently: true }); }
  function cloneCanvas(src) { const c = makeCanvas(src.width, src.height); ctx2d(c).drawImage(src, 0, 0); return c; }
  function getData(c) { return ctx2d(c).getImageData(0, 0, c.width, c.height); }
  /** Pixels of a canvas for reading only, kept for the last canvas asked about: repeat wand
   *  clicks on a big image don't read it again. (Only for canvases that are never changed once
   *  made, as the app's layer canvases are.) */
  let pixelsCache = null;
  function pixelsOf(c) {
    if (!pixelsCache || pixelsCache.canvas !== c) pixelsCache = { canvas: c, data: getData(c).data };
    return pixelsCache.data;
  }
  /** Lets the kept pixels go unless their canvas is in `live` (a Set of canvases still in use). */
  function releasePixels(live) {
    if (pixelsCache && !live.has(pixelsCache.canvas)) pixelsCache = null;
  }
  function canvasToBlob(c, type = 'image/png', q) {
    return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Could not encode image'))), type, q));
  }
  function opaqueBounds(c) {
    const w = c.width, h = c.height, d = getData(c).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      let row = y * w * 4 + 3;
      for (let x = 0; x < w; x++, row += 4) {
        if (d[row] !== 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }
  /** Crops a canvas to its non-transparent pixels. Returns null if fully transparent. */
  function trimmed(c) {
    const b = opaqueBounds(c);
    if (!b) return null;
    if (b.x === 0 && b.y === 0 && b.w === c.width && b.h === c.height) return { canvas: c, dx: 0, dy: 0 };
    const n = makeCanvas(b.w, b.h);
    ctx2d(n).drawImage(c, -b.x, -b.y);
    return { canvas: n, dx: b.x, dy: b.y };
  }
  /** Decodes an image file into a canvas in the working space, or in `space`: a color space, or a
   *  function that gets the decoded image and returns one (the app picks P3 for a wide-color photo).
   *  An image too large for a canvas (tooLarge) throws an error with `tooLarge: true`. */
  async function blobToCanvas(blob, space) {
    const pick = src => (typeof space === 'function' ? space(src) : space || workingSpace);
    try {
      const bmp = await createImageBitmap(blob);
      if (tooLarge(bmp.width, bmp.height)) { if (bmp.close) bmp.close(); throw tooLargeError(); }
      const c = makeCanvas(bmp.width, bmp.height, pick(bmp));
      ctx2d(c).drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      return c;
    } catch (e) {
      if (e && e.tooLarge) throw e;
      // SVG and the like: through an <img>
      const url = URL.createObjectURL(blob);
      try {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
        if (tooLarge(img.naturalWidth || 300, img.naturalHeight || 150)) throw tooLargeError();
        const c = makeCanvas(img.naturalWidth || 300, img.naturalHeight || 150, pick(img));
        ctx2d(c).drawImage(img, 0, 0, c.width, c.height);
        return c;
      } finally { URL.revokeObjectURL(url); }
    }
  }
  /** A resized copy of `src`, sharp when shrinking a lot. */
  function resample(src, w, h) {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    let cur = src, cw = src.width, ch = src.height;
    // Halve in steps when shrinking a lot — avoids jagged, aliased results.
    while (cw / 2 >= w && ch / 2 >= h) {
      cw = Math.max(w, Math.round(cw / 2));
      ch = Math.max(h, Math.round(ch / 2));
      const n = makeCanvas(cw, ch), g = ctx2d(n);
      g.imageSmoothingQuality = 'high';
      g.drawImage(cur, 0, 0, cw, ch);
      cur = n;
    }
    const out = makeCanvas(w, h), g = ctx2d(out);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, w, h);
    return out;
  }
  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  /** The pixel values that show an sRGB color (hex) in the working space: the same numbers in sRGB,
   *  converted in Display P3 (#ff0000 is 234,51,35 there; P3's own 255,0,0 is a more vivid red). */
  function paintRgb(hex) {
    if (workingSpace === 'srgb') return hexToRgb(hex);
    const g = ctx2d(makeCanvas(1, 1));
    g.fillStyle = hex; g.fillRect(0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }
  const toHex = (r, g, b) => '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');

  /* ======================================================================
   * Rect helpers
   * ==================================================================== */
  function rectIntersect(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const r = Math.min(a.x + a.w, b.x + b.w), bt = Math.min(a.y + a.h, b.y + b.h);
    return r > x && bt > y ? { x, y, w: r - x, h: bt - y } : null;
  }
  function rectUnion(a, b) {
    if (!a) return b; if (!b) return a;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }
  const imageRect = l => ({ x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height });
  const containsPt = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
  const expandRect = (r, n) => ({ x: r.x - n, y: r.y - n, w: r.w + n * 2, h: r.h + n * 2 });

  /* ======================================================================
   * Selection masks
   * ==================================================================== */
  function selFromRect(r) { return { x: r.x, y: r.y, w: r.w, h: r.h, mask: new Uint8Array(r.w * r.h).fill(1) }; }
  /** Shrinks the mask's box to its content; null if empty. */
  function selNormalize(s) {
    if (!s) return null;
    const { w, h, mask } = s;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (mask[row + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    if (minX === 0 && minY === 0 && maxX === w - 1 && maxY === h - 1) return s;
    const nw = maxX - minX + 1, nh = maxY - minY + 1, m = new Uint8Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      const src = (y + minY) * w + minX;
      m.set(mask.subarray(src, src + nw), y * nw);
    }
    return { x: s.x + minX, y: s.y + minY, w: nw, h: nh, mask: m, matte: s.matte };
  }
  function selAt(s, x, y) {
    if (!s) return false;
    const lx = x - s.x, ly = y - s.y;
    return lx >= 0 && ly >= 0 && lx < s.w && ly < s.h && s.mask[ly * s.w + lx] === 1;
  }
  function blitMask(s, u, m) {
    for (let y = 0; y < s.h; y++) {
      const dst = (y + s.y - u.y) * u.w + (s.x - u.x), src = y * s.w;
      for (let x = 0; x < s.w; x++) if (s.mask[src + x]) m[dst + x] = 1;
    }
  }
  /** The selection limited to `bounds` (the artboard in the app); null if nothing is left. */
  function selClipTo(s, bounds) {
    if (!s) return null;
    const r = rectIntersect(s, bounds);
    if (!r) return null;
    if (r.x === s.x && r.y === s.y && r.w === s.w && r.h === s.h) return s;
    const mask = new Uint8Array(r.w * r.h);
    for (let y = 0; y < r.h; y++) { const o = (r.y - s.y + y) * s.w + (r.x - s.x); mask.set(s.mask.subarray(o, o + r.w), y * r.w); }
    return selNormalize({ ...s, ...r, mask });
  }
  /** mode: 'replace' | 'add' | 'sub' */
  function selCombine(a, b, mode) {
    if (mode === 'replace') return selNormalize(b);
    if (!b) return a;
    if (!a) return mode === 'add' ? selNormalize(b) : null;
    if (mode === 'add') {
      const u = rectUnion(a, b), m = new Uint8Array(u.w * u.h);
      blitMask(a, u, m);
      blitMask(b, u, m);
      return selNormalize({ ...u, mask: m, matte: a.matte || b.matte });
    }
    const r = rectIntersect(a, b);
    if (!r) return a;
    const m = a.mask.slice();
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (b.mask[(y - b.y) * b.w + (x - b.x)]) m[(y - a.y) * a.w + (x - a.x)] = 0;
      }
    }
    return selNormalize({ x: a.x, y: a.y, w: a.w, h: a.h, mask: m, matte: a.matte });
  }
  /** Grow (or shrink) a selection by 1 px on one side only, for any shape.
   *  (dx, dy) is the direction: grow pushes edges facing that way out; shrink pulls them in. */
  function selNudgeEdge(s, dx, dy, grow) {
    const box = grow
      ? { x: s.x + Math.min(0, dx), y: s.y + Math.min(0, dy), w: s.w + Math.abs(dx), h: s.h + Math.abs(dy) }
      : { x: s.x, y: s.y, w: s.w, h: s.h };
    const m = new Uint8Array(box.w * box.h);
    for (let y = 0; y < box.h; y++) {
      for (let x = 0; x < box.w; x++) {
        const X = box.x + x, Y = box.y + y;
        const on = grow
          ? selAt(s, X, Y) || selAt(s, X - dx, Y - dy) // a selected neighbour behind me pulls me in
          : selAt(s, X, Y) && selAt(s, X + dx, Y + dy); // drop pixels whose neighbour on that side isn't selected
        if (on) m[y * box.w + x] = 1;
      }
    }
    return selNormalize({ ...box, mask: m, matte: s.matte });
  }
  function selInvert(s, bounds) {
    const m = new Uint8Array(bounds.w * bounds.h).fill(1);
    if (s) {
      const r = rectIntersect(s, bounds);
      if (r) {
        for (let y = r.y; y < r.y + r.h; y++) {
          for (let x = r.x; x < r.x + r.w; x++) {
            if (s.mask[(y - s.y) * s.w + (x - s.x)]) m[(y - bounds.y) * bounds.w + (x - bounds.x)] = 0;
          }
        }
      }
    }
    // Inverting a "background" selection gives a "subject" selection with the same matte color.
    const matte = s && s.matte ? { color: s.matte.color, inside: !s.matte.inside } : undefined;
    return selNormalize({ ...bounds, mask: m, matte });
  }
  /** Selection mask as a fillable path, offset so (ox, oy) is the path's origin (one rect per horizontal run). */
  function selectionPath(sel, ox, oy) {
    const p = new Path2D(), dx = sel.x - ox, dy = sel.y - oy;
    for (let y = 0; y < sel.h; y++) {
      let run = -1;
      for (let x = 0; x <= sel.w; x++) {
        const on = x < sel.w && sel.mask[y * sel.w + x];
        if (on && run < 0) run = x;
        else if (!on && run >= 0) { p.rect(dx + run, dy + y, x - run, 1); run = -1; }
      }
    }
    return p;
  }

  /** The selection's outline (its pixel edges) as a Path2D in its own coordinates, for marching ants. */
  function selOutline(s) {
    const p = new Path2D(), { x, y, w, h, mask } = s;
    // horizontal edges
    for (let yy = 0; yy <= h; yy++) {
      let run = -1;
      for (let xx = 0; xx <= w; xx++) {
        let edge = false;
        if (xx < w) {
          const a = yy > 0 ? mask[(yy - 1) * w + xx] : 0, b = yy < h ? mask[yy * w + xx] : 0;
          edge = a !== b;
        }
        if (edge && run < 0) run = xx;
        else if (!edge && run >= 0) { p.moveTo(x + run, y + yy); p.lineTo(x + xx, y + yy); run = -1; }
      }
    }
    // vertical edges
    for (let xx = 0; xx <= w; xx++) {
      let run = -1;
      for (let yy = 0; yy <= h; yy++) {
        let edge = false;
        if (yy < h) {
          const a = xx > 0 ? mask[yy * w + xx - 1] : 0, b = xx < w ? mask[yy * w + xx] : 0;
          edge = a !== b;
        }
        if (edge && run < 0) run = yy;
        else if (!edge && run >= 0) { p.moveTo(x + xx, y + run); p.lineTo(x + xx, y + yy); run = -1; }
      }
    }
    return p;
  }

  /* ======================================================================
   * Edge cleanup (defringe)
   *
   * Anti-aliased edges contain pixels that are a blend of the subject and the
   * background. After the background is removed they show up as a light/dark
   * halo. For pixels within R px of the removed background, we take the color
   * of the nearest "solid" subject pixel (F) and work out how much of the pixel
   * is subject vs background (B):  C ≈ a·F + (1−a)·B.  The pixel becomes F at
   * alpha a. Pixels that aren't on the B–F line (real edge detail) are left alone.
   * ==================================================================== */
  const DEFRINGE_RESIDUAL = 32; // max color distance from the B–F blend line
  /** d: RGBA for a rw×rh rect. matte: 1 where the removed background is. B: [r,g,b]. */
  function defringe(d, rw, rh, matte, B, R) {
    if (R <= 0) return;
    const n = rw * rh, dist = new Uint8Array(n).fill(255), q = new Int32Array(n);
    let qh = 0, qt = 0;
    for (let i = 0; i < n; i++) if (matte[i]) { dist[i] = 0; q[qt++] = i; }
    if (!qt) return;
    // 1) distance (in px, 8-connected) from the matte, up to R
    while (qh < qt) {
      const i = q[qh++], di = dist[i];
      if (di >= R) continue;
      const x = i % rw, y = (i / rw) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= rh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= rw || (!dx && !dy)) continue;
          const j = yy * rw + xx;
          if (dist[j] > di + 1) { dist[j] = di + 1; q[qt++] = j; }
        }
      }
    }
    // 2) for each edge pixel, find the nearest solid subject pixel (beyond R)
    const src = new Int32Array(n).fill(-1);
    qh = qt = 0;
    for (let i = 0; i < n; i++) if (dist[i] === 255 && d[i * 4 + 3] > 0) { src[i] = i; q[qt++] = i; }
    while (qh < qt) {
      const i = q[qh++], x = i % rw, y = (i / rw) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= rh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= rw || (!dx && !dy)) continue;
          const j = yy * rw + xx;
          if (src[j] < 0 && !matte[j] && dist[j] >= 1 && dist[j] <= R) { src[j] = src[i]; q[qt++] = j; }
        }
      }
    }
    // 3) un-mix the background out of each edge pixel
    const [Br, Bg, Bb] = B;
    for (let i = 0; i < n; i++) {
      const di = dist[i];
      if (di < 1 || di > R || matte[i]) continue;
      const o = i * 4;
      if (d[o + 3] === 0) continue;
      const cr = d[o] - Br, cg = d[o + 1] - Bg, cb = d[o + 2] - Bb;
      const s = src[i];
      if (s < 0) {
        // No solid subject nearby (very thin detail): only drop near-background pixels.
        if (cr * cr + cg * cg + cb * cb < 24 * 24) d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0;
        continue;
      }
      const so = s * 4;
      const fr = d[so] - Br, fg = d[so + 1] - Bg, fb = d[so + 2] - Bb, ff = fr * fr + fg * fg + fb * fb;
      if (ff < 30 * 30) continue; // subject color too close to the background to separate
      let a = (cr * fr + cg * fg + cb * fb) / ff;
      if (a >= 0.97) continue; // already solid subject
      if (a < 0) a = 0;
      const rr = cr - a * fr, rg = cg - a * fg, rb = cb - a * fb;
      if (rr * rr + rg * rg + rb * rb > DEFRINGE_RESIDUAL * DEFRINGE_RESIDUAL) continue; // real detail, not a blend
      if (a < 0.03) { d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0; continue; }
      d[o] = d[so]; d[o + 1] = d[so + 1]; d[o + 2] = d[so + 2];
      d[o + 3] = Math.round(d[o + 3] * a);
    }
  }

  /* ======================================================================
   * Magic wand
   * ==================================================================== */
  /** Pixels (RGBA `d`, w×h) matching the color at (lx, ly). Returns a w×h Uint8Array (0/1). */
  function matchMaskData(d, w, h, lx, ly, tol, contig) {
    const s = (ly * w + lx) * 4;
    const r = d[s], g = d[s + 1], b = d[s + 2], a = d[s + 3];
    const match = i => {
      const o = i * 4, a2 = d[o + 3];
      if (a === 0 || a2 === 0) return Math.abs(a2 - a) <= tol; // transparent: compare alpha only
      return Math.abs(d[o] - r) <= tol && Math.abs(d[o + 1] - g) <= tol && Math.abs(d[o + 2] - b) <= tol && Math.abs(a2 - a) <= tol;
    };
    const n = w * h, out = new Uint8Array(n);
    if (!contig) {
      for (let i = 0; i < n; i++) if (match(i)) out[i] = 1;
      return out;
    }
    const stack = new Int32Array(n);
    let sp = 0;
    const s0 = ly * w + lx;
    out[s0] = 1;
    stack[sp++] = s0;
    while (sp > 0) {
      const i = stack[--sp], x = i % w;
      if (x > 0 && !out[i - 1] && match(i - 1)) { out[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < w - 1 && !out[i + 1] && match(i + 1)) { out[i + 1] = 1; stack[sp++] = i + 1; }
      if (i >= w && !out[i - w] && match(i - w)) { out[i - w] = 1; stack[sp++] = i - w; }
      if (i + w < n && !out[i + w] && match(i + w)) { out[i + w] = 1; stack[sp++] = i + w; }
    }
    return out;
  }

  /* ======================================================================
   * Pixel edits
   * ==================================================================== */
  /** Zeroes pixels of `canvas` (covering `rect`) that are outside the selection. */
  function applyMask(canvas, rect, sel) {
    const g = ctx2d(canvas), id = g.getImageData(0, 0, rect.w, rect.h), d = id.data;
    for (let y = 0; y < rect.h; y++) {
      const sy = rect.y + y - sel.y;
      for (let x = 0; x < rect.w; x++) {
        const sx = rect.x + x - sel.x;
        const inside = sy >= 0 && sy < sel.h && sx >= 0 && sx < sel.w && sel.mask[sy * sel.w + sx] === 1;
        if (!inside) { const o = (y * rect.w + x) * 4; d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0; }
      }
    }
    g.putImageData(id, 0, 0);
  }
  /** Selected pixels of an image as a trimmed { canvas, x, y }, or null (Copy / Cut to layer).
   *  `defringeR`: edge cleanup width, used when the selection is the subject and its matte is outside. */
  function extractPixels(img, sel, defringeR) {
    const r = rectIntersect(imageRect(img), sel);
    if (!r) return null;
    // Selection is the subject and the matte is outside it → clean the cut-out's edges.
    const R = sel.matte && !sel.matte.inside ? defringeR : 0;
    const e = R ? rectIntersect(imageRect(img), expandRect(r, R)) : r;
    const c = makeCanvas(e.w, e.h), g = ctx2d(c);
    g.drawImage(img.canvas, img.x - e.x, img.y - e.y);
    if (R) {
      const id = g.getImageData(0, 0, e.w, e.h), matte = new Uint8Array(e.w * e.h);
      for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) if (!selAt(sel, e.x + x, e.y + y)) matte[y * e.w + x] = 1;
      defringe(id.data, e.w, e.h, matte, sel.matte.color, R);
      g.putImageData(id, 0, 0);
    }
    applyMask(c, e, sel);
    const t = trimmed(c);
    return t && { canvas: t.canvas, x: e.x + t.dx, y: e.y + t.dy };
  }
  /** An image with its selected pixels cleared (Delete). Returns 'none' when the selection misses
   *  the image, null when nothing is left, else a trimmed { canvas, x, y } (a new canvas).
   *  `defringeR`: edge cleanup width, used when the selection is the background (matte inside). */
  function clearPixels(img, sel, defringeR) {
    const r = rectIntersect(imageRect(img), sel);
    if (!r) return 'none';
    // Selection is the background color → clean the edges of what's left.
    const R = sel.matte && sel.matte.inside ? defringeR : 0;
    const e = R ? rectIntersect(imageRect(img), expandRect(r, R)) : r;
    const c = cloneCanvas(img.canvas), g = ctx2d(c);
    const id = g.getImageData(e.x - img.x, e.y - img.y, e.w, e.h), d = id.data;
    const matte = R ? new Uint8Array(e.w * e.h) : null;
    for (let y = 0; y < e.h; y++) {
      const sy = e.y + y - sel.y;
      if (sy < 0 || sy >= sel.h) continue;
      for (let x = 0; x < e.w; x++) {
        const sx = e.x + x - sel.x;
        if (sx < 0 || sx >= sel.w || !sel.mask[sy * sel.w + sx]) continue;
        const i = y * e.w + x, o = i * 4;
        d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0;
        if (matte) matte[i] = 1;
      }
    }
    if (R) defringe(d, e.w, e.h, matte, sel.matte.color, R);
    g.putImageData(id, e.x - img.x, e.y - img.y);
    const t = trimmed(c);
    return t && { canvas: t.canvas, x: img.x + t.dx, y: img.y + t.dy };
  }
  /** Paints the selected pixels of `canvas` (whose top left is at ox, oy) with rgb, opaque.
   *  The canvas must already cover the selection. Changes `canvas` in place. */
  function paintMask(canvas, ox, oy, sel, rgb) {
    const g = ctx2d(canvas);
    const id = g.getImageData(sel.x - ox, sel.y - oy, sel.w, sel.h), d = id.data;
    for (let i = 0; i < sel.mask.length; i++) {
      if (sel.mask[i]) { const o = i * 4; d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255; }
    }
    g.putImageData(id, sel.x - ox, sel.y - oy);
  }
  /** Sets the pixels of RGBA `d` where `m` is 1 to rgb, opaque (Paint bucket). */
  function paintWhere(d, m, rgb) {
    for (let i = 0; i < m.length; i++) {
      if (m[i]) { const o = i * 4; d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255; }
    }
  }

  /* ======================================================================
   * Smart fill (fill from the surroundings, cutout/fill.js)
   * ==================================================================== */
  /** What a Smart fill of `sel` in `img` works on: the selection's part `r` inside the image plus a
   *  margin of surroundings to copy from. Returns { rect, data (ImageData), mask, n (selected px) }. */
  function smartFillRegion(img, sel, r) {
    const m = Math.min(400, Math.max(48, Math.round(Math.max(r.w, r.h) * 0.75)));
    const c = rectIntersect(imageRect(img), expandRect(r, m));
    const data = ctx2d(img.canvas).getImageData(c.x - img.x, c.y - img.y, c.w, c.h);
    const mask = new Uint8Array(c.w * c.h);
    let n = 0;
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (selAt(sel, c.x + x, c.y + y)) { mask[y * c.w + x] = 1; n++; }
    return { rect: c, data, mask, n };
  }
  /* Runs cutoutPatchFill (fill.js, loaded before this file) in a background worker built from its
   * source text (a Blob URL works from file:// pages too), so the window stays responsive; falls
   * back to running it here. Each fill gets an id, so a reply always reaches its own caller (warm-up
   * fills can still be running when the first real fill starts). Resolves to { ok, data }. */
  let fillWorker = null, fillJob = 0;
  const fillWaiting = new Map(); // id → { resolve, onMain }
  function runPatchFill(data, w, h, mask) {
    const onMain = () => ({ ok: cutoutPatchFill(data, w, h, mask), data });
    return new Promise(resolve => {
      try {
        if (!fillWorker) {
          const src = cutoutPatchFill.toString() +
            '\nonmessage = e => { const { id, data, w, h, mask } = e.data; const ok = cutoutPatchFill(data, w, h, mask); postMessage({ id, ok, data }, [data.buffer]); };';
          fillWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
          fillWorker.onmessage = e => { const job = fillWaiting.get(e.data.id); if (job) { fillWaiting.delete(e.data.id); job.resolve(e.data); } };
          // The worker failed: do the waiting fills here. Their `data` was copied to the worker, so it's intact.
          fillWorker.onerror = () => {
            fillWorker = null;
            const jobs = [...fillWaiting.values()]; fillWaiting.clear();
            for (const job of jobs) setTimeout(() => job.resolve(job.onMain()), 30);
          };
        }
      } catch (_) { fillWorker = null; setTimeout(() => resolve(onMain()), 30); return; } // no workers here
      const id = ++fillJob;
      fillWaiting.set(id, { resolve, onMain });
      fillWorker.postMessage({ id, data, w, h, mask });
    });
  }
  /** Stops the fills running in the worker: each resolves to { ok: false, cancelled: true }, and the
   *  next fill starts a fresh worker. Returns whether there was one to stop (a fill running on the
   *  main thread, where there are no workers, can't be stopped). */
  function cancelPatchFill() {
    if (!fillWorker || !fillWaiting.size) return false;
    fillWorker.terminate();
    fillWorker = null;
    const jobs = [...fillWaiting.values()]; fillWaiting.clear();
    for (const job of jobs) job.resolve({ ok: false, cancelled: true });
    return true;
  }

  window.CutoutPixels = Object.freeze({
    canP3, setColorSpace, colorSpace, spaceOf, imageData, hasWideColors, hasTransparency, paintRgb,
    makeCanvas, ctx2d, cloneCanvas, getData, pixelsOf, releasePixels, canvasToBlob, opaqueBounds, trimmed,
    blobToCanvas, tooLarge, resample, hexToRgb, toHex,
    rectIntersect, rectUnion, imageRect, containsPt, expandRect,
    selFromRect, selNormalize, selAt, selClipTo, selCombine, selNudgeEdge, selInvert, selectionPath, selOutline,
    defringe, matchMaskData,
    applyMask, extractPixels, clearPixels, paintMask, paintWhere,
    smartFillRegion, runPatchFill, cancelPatchFill,
  });
})();
