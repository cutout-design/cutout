'use strict';
/*
 * Cutout snapping: where a layer being moved or scaled should snap to (smart guides), and the
 * equal-spacing snaps with their distance markers (Figma's pink ones).
 *
 * Like pixels.js, nothing here knows about the document, the view or the UI. Rectangles are
 * { x, y, w, h } in document pixels; thresholds are given in document pixels too (app.js turns
 * its 6 screen pixels into that for the current zoom). The drags that use this, and the drawing
 * of the guides, are in app.js. tests/page/snap-tests.js calls this file directly.
 */
(function () {
  /** Snap targets: the edges and centers of the artboard ({ w, h }, at 0,0) and of each rectangle
   *  (the visible layers not being dragged). → { xs, ys }, each a list of { v, r (whose it is) }. */
  function snapTargets(artboard, rects) {
    const xs = [], ys = [];
    const add = r => {
      xs.push({ v: r.x, r }, { v: r.x + r.w / 2, r }, { v: r.x + r.w, r });
      ys.push({ v: r.y, r }, { v: r.y + r.h / 2, r }, { v: r.y + r.h, r });
    };
    add({ x: 0, y: 0, w: artboard.w, h: artboard.h });
    for (const r of rects) add(r);
    return { xs, ys };
  }
  /** Closest target to any of the moving values, within thr. → { delta, v, r } or null */
  function bestSnap(vals, targets, thr) {
    let best = null;
    for (const m of vals) {
      for (const t of targets) {
        const dd = t.v - m;
        if (Math.abs(dd) <= thr && (!best || Math.abs(dd) < Math.abs(best.delta))) best = { delta: dd, v: t.v, r: t.r };
      }
    }
    return best;
  }
  /* ---------- equal-spacing snapping
   * axis 'x' = spacing along a row (horizontal gaps), 'y' = along a column (vertical gaps). */
  const AX = { x: { p: 'x', s: 'w', cp: 'y', cs: 'h' }, y: { p: 'y', s: 'h', cp: 'x', cs: 'w' } };
  /** Do a and b overlap across the axis (i.e. sit in the same row / column)? */
  function crossOverlap(a, b, axis) {
    const { cp, cs } = AX[axis];
    return Math.min(a[cp] + a[cs], b[cp] + b[cs]) - Math.max(a[cp], b[cp]) > 0;
  }
  function crossMid(a, b, axis) {
    const { cp, cs } = AX[axis];
    return (Math.max(a[cp], b[cp]) + Math.min(a[cp] + a[cs], b[cp] + b[cs])) / 2;
  }
  /** Gaps between neighbouring layers in the same row/column (nothing in between). */
  function existingGaps(rects, axis) {
    const { p, s } = AX[axis], out = [];
    for (const a of rects) {
      for (const b of rects) {
        if (a === b || !crossOverlap(a, b, axis)) continue;
        const g = b[p] - (a[p] + a[s]);
        if (g <= 0) continue;
        const blocked = rects.some(c => c !== a && c !== b && c[p] >= a[p] + a[s] && c[p] + c[s] <= b[p] && crossOverlap(c, a, axis) && crossOverlap(c, b, axis));
        if (!blocked) out.push({ g, a, b });
      }
    }
    return out;
  }
  /** Best equal-spacing position for the moving box on one axis. → { delta, kind, L, R, ref } or null */
  function spacingSnap(axis, box, rects, gaps, thr) {
    const { p, s } = AX[axis];
    let L = null, R = null; // nearest neighbours before / after the box, in the same row/column
    for (const r of rects) {
      if (!crossOverlap(r, box, axis)) continue;
      if (r[p] + r[s] <= box[p] + thr && (!L || r[p] + r[s] > L[p] + L[s])) L = r;
      if (r[p] >= box[p] + box[s] - thr && (!R || r[p] < R[p])) R = r;
    }
    const cands = [];
    if (L && R) { // centered between two: equal gaps on both sides
      const g = (R[p] - (L[p] + L[s]) - box[s]) / 2;
      if (g > 0) cands.push({ v: L[p] + L[s] + g, kind: 'between', L, R });
    }
    for (const G of gaps) { // same gap as an existing pair
      if (L && G.a !== L) cands.push({ v: L[p] + L[s] + G.g, kind: 'after', L, ref: G });
      if (R && G.b !== R) cands.push({ v: R[p] - G.g - box[s], kind: 'before', R, ref: G });
    }
    let best = null;
    for (const c of cands) {
      const dd = c.v - box[p];
      if (Math.abs(dd) <= thr && (!best || Math.abs(dd) < Math.abs(best.delta))) best = { ...c, delta: dd };
    }
    return best;
  }
  /** Pink markers for a spacing snap, measured against the final (rounded) box. */
  function gapGuides(axis, sp, box) {
    const { p, s } = AX[axis], out = [];
    const seg = (a, b, at) => ({ type: 'gap', axis, a, b, at, label: Math.round(b - a) });
    // The new gap(s) next to the moving box…
    if (sp.kind === 'between' || sp.kind === 'after') out.push(seg(sp.L[p] + sp.L[s], box[p], crossMid(sp.L, box, axis)));
    if (sp.kind === 'between' || sp.kind === 'before') out.push(seg(box[p] + box[s], sp.R[p], crossMid(box, sp.R, axis)));
    // …and the existing gap it matches.
    if (sp.ref) out.push(seg(sp.ref.a[p] + sp.ref.a[s], sp.ref.b[p], crossMid(sp.ref.a, sp.ref.b, axis)));
    return out;
  }


  window.CutoutSnap = Object.freeze({ snapTargets, bestSnap, crossOverlap, crossMid, existingGaps, spacingSnap, gapGuides });
})();
