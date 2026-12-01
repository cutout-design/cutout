'use strict';
/*
 * Cutout scan tools: finding an object on a plain background (a card on a scanner's paper, a
 * button in a screenshot), and what Straighten and Clear corners measure on it. The commands
 * themselves (Shrink to content, Straighten, Clear corners: what they select, rotate and clear)
 * are in app.js.
 *
 * Like pixels.js, nothing here knows about the document, the view or the UI: functions take
 * pixels (RGBA bytes, as getImageData gives them), a mask and a few sizes, and return numbers
 * and masks. So they can be tested on their own (tests/page/scan-core-tests.js).
 *
 * The thresholds were tuned on real scans, which hold personal data and are not in the repo;
 * tests/page/shrink-tests.js and scan-tests.js hold made-up ones. Change a number only with those
 * (and CLAUDE.md's notes on Shrink to content) at hand.
 */
(function () {
  /** findObject also looks at a ring this many pixels wide just outside the selection. */
  const MARGIN = 3;

  /** The object inside a selection on a plain background.
   *  s: { x, y, w, h, mask }  the selection (a 0/1 byte per pixel), in artboard coordinates
   *     data                  what you see inside its box: RGBA bytes, w × h
   *     outer                 the same for the box grown by MARGIN on every side, (w + 2 MARGIN) × (h + 2 MARGIN)
   *     artboard: { w, h }    the artboard's size
   *     xs, ys                the left/right and top/bottom edges of the visible layers (a scanner's
   *                           edge lines sit on the image's edges)
   *  edgeLines: false when the area is already cropped to the object (its outline is on the edge
   *  then, not a scanner line); paper: the background color, when the caller knows it.
   *  Returns { w, h, mask, d (the pixels), bg, tol, isObject(i), x0, y0, x1, y1 } in selection
   *  coordinates, or a message to show. */
  function findObject(s, { edgeLines = true, paper = null } = {}) {
    const { w, h, mask } = s, d = s.data;
    // Background samples (colors): the selection's edge, a ring 10 px in (past a scanner line right
    // on the edge), and a thin ring just outside (so a selection that already hugs the object still
    // sees the paper around it).
    const smp = [];
    const take = (a, o) => smp.push(a[o], a[o + 1], a[o + 2], a[o + 3]);
    let edgeN = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i] && (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w])) { take(d, i * 4); edgeN++; }
    }
    if (edgeN < 8) return 'Selection is too small';
    // rings 10 and 20 px in (when the selection is the whole scan, its edge is all scanner line)
    const whole = s.x <= 0 && s.y <= 0 && s.x + w >= s.artboard.w && s.y + h >= s.artboard.h;
    for (const k of whole ? [10, 20] : [10]) if (w > 4 * k && h > 4 * k) {
      for (let x = k; x < w - k; x++) for (const y of [k, h - 1 - k]) if (mask[y * w + x]) take(d, (y * w + x) * 4);
      for (let y = k + 1; y < h - 1 - k; y++) for (const x of [k, w - 1 - k]) if (mask[y * w + x]) take(d, (y * w + x) * 4);
    }
    const P = MARGIN, O = { w: w + 2 * P, h: h + 2 * P }, od = s.outer;
    for (let y = 0; y < O.h; y++) for (let x = 0; x < O.w; x++) {
      if (x >= P && y >= P && x < P + w && y < P + h) continue;
      const o = (y * O.w + x) * 4; if (od[o + 3]) take(od, o);
    }
    // background = the shade most samples are close to (not the average: an edge can run along a
    // scanner's dark line for a long way), and how much the samples near it vary
    const near = (col, a, o) => Math.max(Math.abs(a[o] - col[0]), Math.abs(a[o + 1] - col[1]), Math.abs(a[o + 2] - col[2]), Math.abs(a[o + 3] - col[3]));
    const bins = new Map();
    for (let o = 0; o < smp.length; o += 4) {
      const k = ((smp[o] >> 4) << 12) | ((smp[o + 1] >> 4) << 8) | ((smp[o + 2] >> 4) << 4) | (smp[o + 3] >> 4), b = bins.get(k) || { n: 0, c: [0, 0, 0, 0] };
      b.n++; for (let c = 0; c < 4; c++) b.c[c] += smp[o + c]; bins.set(k, b);
    }
    let bg = null, bestN = -1;
    for (const b of [...bins.values()].sort((a, b) => b.n - a.n).slice(0, 4)) {
      const col = b.c.map(v => v / b.n); let n = 0;
      for (let o = 0; o < smp.length; o += 4) if (near(col, smp, o) <= 8) n++; // tight: paper and a light gray line stay apart
      if (n > bestN) { bestN = n; bg = col; }
    }
    if (paper) { // the caller knows the paper's color (e.g. read from the corners of a cropped card)
      bg = paper;
    }
    const dev = i => near(bg, d, i * 4);
    const noise = []; for (let o = 0; o < smp.length; o += 4) { const v = near(bg, smp, o); if (v <= 16) noise.push(v); }
    noise.sort((a, b) => a - b);
    const tol = Math.min(40, Math.max(12, (noise[Math.floor(noise.length * 0.9)] || 0) * 1.5 + 6));
    const fg = new Uint8Array(w * h);
    // On opaque paper, mostly transparent pixels are never the object (the corners Straighten
    // leaves, and their soft edges), and the rest is judged by color. On a transparent background,
    // anything visible enough is.
    const devRGB = i => Math.max(Math.abs(d[i * 4] - bg[0]), Math.abs(d[i * 4 + 1] - bg[1]), Math.abs(d[i * 4 + 2] - bg[2]));
    if (bg[3] >= 128) { for (let i = 0; i < w * h; i++) if (mask[i] && d[i * 4 + 3] >= 128 && devRGB(i) > tol) fg[i] = 1; }
    else for (let i = 0; i < w * h; i++) if (mask[i] && d[i * 4 + 3] >= 16 && dev(i) > tol) fg[i] = 1;
    // Scanner edges sit on the image's edges and wobble, fade and have gaps. Where the selection
    // reaches an edge of the image, peel rows/columns off that side while they're mostly not
    // background; stop at the first one that isn't.
    const A = s.artboard, xs = new Set([0, A.w, ...s.xs]), ys = new Set([0, A.h, ...s.ys]);
    // Then a gentler pass for the line's faint, ragged tail: keep peeling while a little is left,
    // and stop as soon as it jumps up again (that's the object).
    const peelBits = new Uint8Array(w * h); // pixels peeled off as edge lines, per side (r0 1, r1 2, c0 4, c1 8)
    const peel = (rows, fromEnd) => {
      const len = rows ? h : w, span = rows ? w : h, bit = rows ? (fromEnd ? 2 : 1) : (fromEnd ? 8 : 4);
      let strong = true, prev = 1;
      const undo = [], covs = []; // what was peeled per row, in case part of it is the object
      for (let k = 0; k < Math.min(32, len >> 2); k++) {
        const a = fromEnd ? len - 1 - k : k; let n = 0, m = 0;
        for (let b = 0; b < span; b++) { const i = rows ? a * w + b : b * w + a; m += mask[i]; n += fg[i]; }
        if (!m) break;
        const cov = n / m;
        if (strong && cov < 0.5) { if (k === 0) break; strong = false; }
        // A line is at most ~12 px thick: still mostly "object" deeper than that means the object
        // starts right after the line (or touches the edge itself). Keep the leading rows that look
        // like the first one (the line), give back the rest.
        if (strong && k >= 12) {
          let j = 0; while (j < covs.length && covs[j] >= covs[0] - 0.15) j++;
          for (let t = j <= 12 && j < covs.length ? j : 0; t < undo.length; t++) for (const i of undo[t]) { fg[i] = 1; peelBits[i] &= ~bit; }
          return;
        }
        if (!strong && (cov < 0.02 || cov > prev * 1.5 + 0.05)) break;
        const row = [];
        for (let b = 0; b < span; b++) { const i = rows ? a * w + b : b * w + a; if (fg[i]) { row.push(i); fg[i] = 0; peelBits[i] |= bit; } }
        undo.push(row); covs.push(cov);
        prev = cov;
      }
    };
    const nearEdge = (set, v) => [...set].some(e => Math.abs(e - v) <= 16); // on or just inside it
    // An object in the scan's corner covers the edge lines there, so a line can run along only part
    // of a side. Along such a side, thin bands that hug it (at most 16 px deep) for a long stretch are
    // lines too; the object itself is deeper than that.
    const lineAt = {}; // per side: where along it a line was found
    const lineBits = new Uint8Array(w * h); // pixels taken as edge lines, per side (r0 1, r1 2, c0 4, c1 8)
    const hugging = (rows, fromEnd) => {
      const along = rows ? w : h, depth = rows ? h : w, mark = lineAt[(rows ? 'r' : 'c') + (fromEnd ? 1 : 0)] = new Uint8Array(along);
      const bit = rows ? (fromEnd ? 2 : 1) : (fromEnd ? 8 : 4);
      const at = (p, k) => { const a = fromEnd ? depth - 1 - k : k; return rows ? a * w + p : p * w + a; };
      const st = new Int32Array(along).fill(-1), ln = new Int32Array(along);
      for (let p = 0; p < along; p++) {
        let k = 0; while (k < 6 && k < depth && !fg[at(p, k)]) k++;
        if (k >= 6 || k >= depth) continue;
        const start = k; while (k < depth && fg[at(p, k)] && k - start <= 16) k++;
        if (k - start <= 16) { st[p] = start; ln[p] = k - start; }
      }
      // stretches of such bands (short gaps allowed); long ones are lines
      for (let p = 0; p < along;) {
        if (st[p] < 0) { p++; continue; }
        let q = p, gap = 0, n = 0;
        while (q < along && gap <= 4) { if (st[q] >= 0) { n++; gap = 0; } else gap++; q++; }
        // (a short stretch counts too when it runs off the end of the selection: the line goes on)
        if (n >= 40 || ((p === 0 || q >= along) && n >= 8)) for (let t = p; t < q; t++) if (st[t] >= 0) { mark[t] = 1; for (let k = st[t]; k < st[t] + ln[t]; k++) { const i = at(t, k); fg[i] = 0; lineBits[i] |= bit; } }
        p = q;
      }
    };
    // (not after cropping to the object: then its own outline is on the image edge)
    if (edgeLines && nearEdge(ys, s.y)) { peel(true, false); hugging(true, false); }
    if (edgeLines && nearEdge(ys, s.y + h)) { peel(true, true); hugging(true, true); }
    if (edgeLines && nearEdge(xs, s.x)) { peel(false, false); hugging(false, false); }
    if (edgeLines && nearEdge(xs, s.x + w)) { peel(false, true); hugging(false, true); }
    // pieces of the object; specks and thin slivers are dropped
    const pieceOf = new Int32Array(w * h).fill(-1), stack = new Int32Array(w * h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1; const pieces = [];
    for (let i0 = 0; i0 < w * h; i0++) {
      if (!fg[i0] || pieceOf[i0] >= 0) continue;
      let top = 0, area = 0, bx0 = w, by0 = h, bx1 = -1, by1 = -1; const id = pieces.length;
      stack[top++] = i0; pieceOf[i0] = id;
      while (top) {
        const i = stack[--top], x = i % w, y = (i / w) | 0; area++;
        if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy, j = yy * w + xx;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && fg[j] && pieceOf[j] < 0) { pieceOf[j] = id; stack[top++] = j; }
        }
      }
      pieces.push({ area, bx0, by0, bx1, by1, keep: area >= 12 && Math.min(bx1 - bx0, by1 - by0) + 1 >= 4 });
    }
    // Leftovers of an edge line: a piece hugging a side where a line was found, next to or along
    // that line, is part of it (e.g. the scan's corner, where the top and side lines meet and the
    // band is a little deeper than the line cleanup takes). Never the object's biggest piece.
    const maxArea = pieces.reduce((m, p) => Math.max(m, p.area), 0), D = 24;
    const alongLine = (mark, a0, a1) => { if (!mark) return false; for (let t = Math.max(0, a0 - 16); t <= Math.min(mark.length - 1, a1 + 16); t++) if (mark[t]) return true; return false; };
    for (const p of pieces) {
      if (!p.keep || p.area === maxArea) continue;
      if ((p.by1 < D && alongLine(lineAt.r0, p.bx0, p.bx1)) || (p.by0 >= h - D && alongLine(lineAt.r1, p.bx0, p.bx1)) ||
          (p.bx1 < D && alongLine(lineAt.c0, p.by0, p.by1)) || (p.bx0 >= w - D && alongLine(lineAt.c1, p.by0, p.by1))) { p.keep = false; p.line = true; }
    }
    // dust is judged against the object: pieces far smaller than the biggest one don't count
    // (on a big scan a speck can be dozens of pixels)
    const biggest = pieces.reduce((m, p) => Math.max(m, p.keep ? p.area : 0), 0);
    for (const p of pieces) if (p.keep) p.keep = p.area >= Math.max(12, biggest * 0.002);
    // ...but small pieces close together are content, not dust: the letters of a word and lines of
    // text (each letter is its own small piece, tiny next to a banner in a UI screenshot), and a faint
    // card border, which breaks into thin straight pieces at its rounded corners. Dropped pieces within
    // 14 px of each other form groups; a group of 3 or more counts when it sits next to what is already
    // kept (within 24 px, growing as groups join): text and borders belong to the content around them,
    // while lint or a broken hair out on a scan's paper doesn't (it stretched the box in a first try).
    // Scattered specks stay dust, and leftovers of an edge line are never brought back.
    const cand = pieces.filter(p => !p.keep && !p.line && p.area >= 3), G = 14;
    if (cand.length > 1 && cand.length <= 20000) {
      const up = cand.map((_, k) => k), find = k => { while (up[k] !== k) k = up[k] = up[up[k]]; return k; };
      const cell = 32, grid = new Map(), key = (cx, cy) => cx * 65536 + cy;
      cand.forEach((p, k) => {
        for (let cx = Math.floor((p.bx0 - G) / cell); cx <= Math.floor((p.bx1 + G) / cell); cx++)
          for (let cy = Math.floor((p.by0 - G) / cell); cy <= Math.floor((p.by1 + G) / cell); cy++) {
            const list = grid.get(key(cx, cy));
            if (list) for (const j of list) {
              const q = cand[j];
              if (p.bx0 - q.bx1 <= G && q.bx0 - p.bx1 <= G && p.by0 - q.by1 <= G && q.by0 - p.by1 <= G) up[find(j)] = find(k);
            }
          }
        for (let cx = Math.floor(p.bx0 / cell); cx <= Math.floor(p.bx1 / cell); cx++)
          for (let cy = Math.floor(p.by0 / cell); cy <= Math.floor(p.by1 / cell); cy++) {
            const kk = key(cx, cy); (grid.get(kk) || grid.set(kk, []).get(kk)).push(k);
          }
      });
      const groups = new Map();
      cand.forEach((p, k) => {
        const r = find(k), g = groups.get(r) || { n: 0, area: 0, bx0: w, by0: h, bx1: -1, by1: -1, list: [] };
        g.n++; g.area += p.area; g.list.push(p);
        g.bx0 = Math.min(g.bx0, p.bx0); g.by0 = Math.min(g.by0, p.by0); g.bx1 = Math.max(g.bx1, p.bx1); g.by1 = Math.max(g.by1, p.by1);
        groups.set(r, g);
      });
      const K = { x0: w, y0: h, x1: -1, y1: -1 }, grow = b => { K.x0 = Math.min(K.x0, b.bx0); K.y0 = Math.min(K.y0, b.by0); K.x1 = Math.max(K.x1, b.bx1); K.y1 = Math.max(K.y1, b.by1); };
      for (const p of pieces) if (p.keep) grow(p);
      const NEAR = 24, left = [...groups.values()].filter(g => g.n >= 3 && g.area >= 40);
      for (let added = K.x1 >= 0; added;) {
        added = false;
        for (let t = left.length - 1; t >= 0; t--) {
          const g = left[t];
          if (g.bx0 - K.x1 <= NEAR && K.x0 - g.bx1 <= NEAR && g.by0 - K.y1 <= NEAR && K.y0 - g.by1 <= NEAR) {
            for (const p of g.list) p.keep = true;
            grow(g); left.splice(t, 1); added = true;
          }
        }
      }
    }
    for (const p of pieces) if (p.keep) { x0 = Math.min(x0, p.bx0); y0 = Math.min(y0, p.by0); x1 = Math.max(x1, p.bx1); y1 = Math.max(y1, p.by1); }
    if (x1 < 0) return 'Nothing stands out from the background';
    // An edge line that runs along a side everywhere except where the object is: the object covers
    // it, so the object reaches that side (its strip there can be as white as the paper).
    const covers = (mark, a0, a1) => {
      if (!mark) return false; let inside = 0, outside = 0;
      for (let p = 0; p < mark.length; p++) if (mark[p]) { if (p >= a0 && p <= a1) inside++; else outside++; }
      return outside >= 8 && inside <= (a1 - a0 + 1) * 0.05;
    };
    if (y0 > 0 && y0 <= 64 && covers(lineAt.r0, x0, x1)) y0 = 0;
    if (y1 < h - 1 && y1 >= h - 65 && covers(lineAt.r1, x0, x1)) y1 = h - 1;
    if (x0 > 0 && x0 <= 64 && covers(lineAt.c0, y0, y1)) x0 = 0;
    if (x1 < w - 1 && x1 >= w - 65 && covers(lineAt.c1, y0, y1)) x1 = w - 1;
    const isObject = i => pieceOf[i] >= 0 && pieces[pieceOf[i]].keep;
    // A band taken as an edge line that touches the object (a card's corner pressed against the
    // scanner's dark edge, or the card's own outline close to the edge) took a bit of the object
    // with it: in the rows where it touches, the object reaches as far as the band does.
    let nx0 = x0, ny0 = y0, nx1 = x1, ny1 = y1;
    for (let i = 0; i < w * h; i++) {
      const bits = lineBits[i];
      if (!bits) continue;
      const x = i % w, y = (i / w) | 0;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= x0 && yy >= y0 && xx <= x1 && yy <= y1 && isObject(yy * w + xx)) { near = true; break; }
      }
      if (!near) continue;
      if (bits & 4) for (let k = 0; k < nx0; k++) if (lineBits[y * w + k] & 4) { nx0 = k; break; }
      if (bits & 8) for (let k = w - 1; k > nx1; k--) if (lineBits[y * w + k] & 8) { nx1 = k; break; }
      if (bits & 1) for (let k = 0; k < ny0; k++) if (lineBits[k * w + x] & 1) { ny0 = k; break; }
      if (bits & 2) for (let k = h - 1; k > ny1; k--) if (lineBits[k * w + x] & 2) { ny1 = k; break; }
    }
    // A peeled line beside the object for only a short stretch (at most 15% of the object's side,
    // e.g. a scanner edge that starts just at a card's corner) where they touch: there the corner
    // and the line can't be told apart, so keep both. A line along the object's whole side is
    // clearly separate from it and stays out.
    const touchAt = { 1: new Set(), 2: new Set(), 4: new Set(), 8: new Set() };
    for (let i = 0; i < w * h; i++) {
      const bits = peelBits[i];
      if (!bits) continue;
      const x = i % w, y = (i / w) | 0;
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= x0 && yy >= y0 && xx <= x1 && yy <= y1 && isObject(yy * w + xx)) { near = true; break; }
      }
      if (near) for (const b of [1, 2, 4, 8]) if (bits & b) touchAt[b].add(b <= 2 ? x : y);
    }
    for (const b of [1, 2, 4, 8]) {
      const t = touchAt[b];
      if (!t.size) continue;
      // how far the line runs alongside the object (rows or columns of the object's side with line in them)
      let len = 0, side = 0;
      if (b >= 4) { for (let y = y0; y <= y1; y++) { side++; for (let k = 0; k < w; k++) if (peelBits[y * w + k] & b) { len++; break; } } }
      else { for (let x = x0; x <= x1; x++) { side++; for (let k = 0; k < h; k++) if (peelBits[k * w + x] & b) { len++; break; } } }
      if (len > side * 0.15) continue;
      for (const p of t) {
        if (b === 4) { for (let k = 0; k < nx0; k++) if (peelBits[p * w + k] & 4) { nx0 = k; break; } }
        else if (b === 8) { for (let k = w - 1; k > nx1; k--) if (peelBits[p * w + k] & 8) { nx1 = k; break; } }
        else if (b === 1) { for (let k = 0; k < ny0; k++) if (peelBits[k * w + p] & 1) { ny0 = k; break; } }
        else { for (let k = h - 1; k > ny1; k--) if (peelBits[k * w + p] & 2) { ny1 = k; break; } }
      }
    }
    x0 = nx0; y0 = ny0; x1 = nx1; y1 = ny1;
    return { w, h, mask, d, bg, tol, isObject, x0, y0, x1, y1 };
  }

  /** Straighten's measuring: the tilt of the object findObject found, in radians, between -45°
   *  and 45° (the angle of the smallest rectangle around its outline). */
  function tiltOf(o) {
    // the outline: each row's outermost object pixels (their corners), then the convex hull
    const pts = [];
    for (let y = o.y0; y <= o.y1; y++) {
      let a = -1, b = -1;
      for (let x = o.x0; x <= o.x1; x++) if (o.isObject(y * o.w + x)) { if (a < 0) a = x; b = x; }
      if (a >= 0) pts.push([a, y], [a, y + 1], [b + 1, y], [b + 1, y + 1]);
    }
    pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cross = (O, A, B) => (A[0] - O[0]) * (B[1] - O[1]) - (A[1] - O[1]) * (B[0] - O[0]);
    const lower = [], upper = [];
    for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (let k = pts.length - 1; k >= 0; k--) { const p = pts[k]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
    // the smallest rectangle around it has one side along a hull edge: try each edge's angle
    let best = Infinity, angle = 0;
    for (let k = 0; k < hull.length; k++) {
      const p = hull[k], q = hull[(k + 1) % hull.length], t = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const c = Math.cos(t), sn = Math.sin(t); let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, y] of hull) { const u = x * c + y * sn, v = -x * sn + y * c; if (u < a0) a0 = u; if (u > a1) a1 = u; if (v < b0) b0 = v; if (v > b1) b1 = v; }
      const area = (a1 - a0) * (b1 - b0);
      if (area < best - 1e-6) { best = area; angle = t; }
    }
    while (angle > Math.PI / 4) angle -= Math.PI / 2;
    while (angle <= -Math.PI / 4) angle += Math.PI / 2;
    return angle;
  }

  /** The paper's color [r, g, b, 255] in an area already cropped to a card, read from the area's
   *  four corners (outside the card's rounded corners; the area's edge would read the card itself).
   *  data: RGBA bytes, w × h. Null when the corners don't agree on a color. */
  function cornerPaper(data, w, h) {
    const cols = [];
    for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) {
      const x = cx === 0 ? a : cx - a, y = cy === 0 ? b : cy - b, o = (y * w + x) * 4;
      if (data[o + 3] >= 128) cols.push([data[o], data[o + 1], data[o + 2], 255]);
    }
    if (cols.length < 12) return null;
    let best = null, bestN = -1; // the shade most of them are close to
    for (const c of cols) { const n = cols.filter(q => Math.max(Math.abs(q[0] - c[0]), Math.abs(q[1] - c[1]), Math.abs(q[2] - c[2])) <= 8).length; if (n > bestN) { bestN = n; best = c; } }
    return bestN >= 8 ? best : null;
  }

  /** Clear corners' measuring: which pixels are background in the rounded corners of the object
   *  findObject found (o). cropped: the area is the whole layer or artboard, already cut to the
   *  object. Returns { clear (a 0/1 byte per pixel of the area), n (how many) }, or a message to show. */
  function cornerMask(o, cropped) {
    // a gap of a few pixels between the object and the edge of the area is outside the object:
    // let the corners reach the edge (after a trim, the last row can be a sliver of paper)
    const { w, d, bg, tol, isObject } = o, H = o.h, near = 4;
    const x0 = o.x0 <= near ? 0 : o.x0, y0 = o.y0 <= near ? 0 : o.y0, x1 = o.x1 >= w - 1 - near ? w - 1 : o.x1, y1 = o.y1 >= H - 1 - near ? H - 1 : o.y1, zone = Math.max(4, Math.round(Math.min(x1 - x0 + 1, y1 - y0 + 1) * 0.12));
    // judged by color: a half-transparent pixel (the soft edge Straighten leaves) that is paper-
    // colored is paper too
    const devRGB = i => Math.max(Math.abs(d[i * 4] - bg[0]), Math.abs(d[i * 4 + 1] - bg[1]), Math.abs(d[i * 4 + 2] - bg[2]));
    const clearable = i => o.mask[i] && d[i * 4 + 3] >= 16 && devRGB(i) <= tol && !isObject(i);
    const clear = new Uint8Array(d.length >> 2);
    let n = 0;
    // Cropped to the card: a side the object doesn't reach (more than a few px of plain paper or
    // card between them) has no outline at the edge, e.g. a card whose top ran off the scan. Its
    // corners have no visible curve, so they're left alone.
    const atEdge = { l: x0 === 0, t: y0 === 0, r: x1 === w - 1, b: y1 === H - 1 };
    const median = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
    const corners = [[x0, y0, 'l', 't'], [x1, y0, 'r', 't'], [x0, y1, 'l', 'b'], [x1, y1, 'r', 'b']]
      .filter(([, , sx, sy]) => !cropped || (atEdge[sx] && atEdge[sy]))
      .map(([cx, cy]) => {
        const sx = cx === x0 ? 1 : -1, sy = cy === y0 ? 1 : -1;
        return { cx, cy, at: (a, b) => (cy + sy * b) * w + cx + sx * a };
      });
    if (!corners.length) return 'Can’t find the corners';
    // The radius, measured at each corner three ways: how far from the corner the outline meets
    // each straight side, and how far in it is along the diagonal (0.29 r for a round corner).
    // A scan's outline is faint in places, so one corner can read wrong; a card's corners are all
    // the same, so the middle of all the readings is used for all four.
    const readings = [];
    for (const c of corners) {
      const { at } = c; c.rd = [];
      const firstIn = (alongRows, k) => { for (let t = 0; t < zone; t++) if (isObject(alongRows ? at(t, k) : at(k, t))) return t; return Infinity; };
      let rRow = -1, rCol = -1, alongRows = 0, alongCols = 0;
      for (let k = 0; k < zone; k++) {
        const inRow = firstIn(true, k) <= 1, inCol = firstIn(false, k) <= 1;
        if (rRow < 0 && inRow) rRow = k;
        if (rCol < 0 && inCol) rCol = k;
        alongRows += inRow; alongCols += inCol;
      }
      // A square corner where the card ran off the scan: the outline runs straight along one edge
      // all the way into the corner, and there's (almost) none along the other edge. (A rounded
      // corner of a tightly cropped card has its outline along both edges, apart from the curve.)
      c.straight = Math.max(alongRows, alongCols) >= zone * 0.9 && Math.min(alongRows, alongCols) <= zone * 0.2;
      let tDiag = -1; for (let t = 0; t < zone; t++) if (isObject(at(t, t))) { tDiag = t; break; }
      for (const v of [rRow, rCol, tDiag >= 0 ? Math.round(tDiag / 0.2929) : -1]) if (v >= 0 && v < zone) { readings.push(v); c.rd.push(v); }
    }
    if (!readings.length) return 'Can’t find the corners';
    // A corner with no outline to measure, or a square one (the outline runs straight along the edge
    // into the corner, e.g. where the card ran off the scan), is left alone. Readings of 0 (a speck
    // or a bit of scanner edge right in the corner) don't count toward the radius, but that corner
    // is still cleared.
    const round = corners.filter(c => c.rd.length && !(c.straight && median(c.rd) < 2));
    const rr = round.flatMap(c => c.rd).filter(v => v >= 2);
    const r = rr.length ? median(rr) : 0;
    if (r < 2) return 'No background in the corners'; // square corners
    for (const { at } of round) {
      // clear paper outside the curve, inside the r × r corner square
      for (let b = 0; b < r; b++) for (let a = 0; a < r; a++) {
        if (Math.hypot(r - a - 0.5, r - b - 0.5) <= r - 0.5) continue; // inside the curve
        const i = at(a, b); if (!clear[i] && clearable(i)) { clear[i] = 1; n++; }
      }
      // the radius is an estimate: paper touching what was cleared, up to 4 px inside the curve,
      // goes too (it stops at the outline, and 4 px can't reach into the object)
      const R = r + 4;
      for (let grew = true, pass = 0; grew && pass < 6; pass++) {
        grew = false;
        for (let b = 0; b < R; b++) for (let a = 0; a < R; a++) {
          const dist = Math.hypot(r - a - 0.5, r - b - 0.5);
          if ((a < r && b < r && dist > r - 0.5) || dist < r - 4.5) continue; // done already, or too deep
          const i = at(a, b);
          if (clear[i] || !clearable(i)) continue;
          if ((a > 0 && clear[at(a - 1, b)]) || clear[at(a + 1, b)] || (b > 0 && clear[at(a, b - 1)]) || clear[at(a, b + 1)]) { clear[i] = 1; n++; grew = true; }
        }
      }
    }
    if (!n) return 'No background in the corners';
    return { clear, n };
  }

  window.CutoutScan = Object.freeze({ MARGIN, findObject, tiltOf, cornerPaper, cornerMask });
})();
