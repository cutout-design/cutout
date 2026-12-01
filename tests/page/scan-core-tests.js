// The scan tools (cutout/scan.js) on their own: plain pixels in, numbers and masks out, no document.
// shrink-tests.js and scan-tests.js test the same code through the app's commands. Run: await scanCoreTests()
window.scanCoreTests = async () => {
  const Scan = window.CutoutScan, P = window.CutoutPixels, C = window.Cutout, S = C.state;
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const PAPER = '#f4f1ea', CARD = '#2f5fd0';
  /** A made-up scan: paper with whatever draw() adds. */
  const scan = (w, h, draw, paper = PAPER) => { const c = P.makeCanvas(w, h), g = P.ctx2d(c); if (paper) { g.fillStyle = paper; g.fillRect(0, 0, w, h); } draw(g); return c; };
  /** What app.js hands to findObject for a selection of the whole image. */
  const input = (c, more = {}) => {
    const w = c.width, h = c.height, M = Scan.MARGIN, o = P.makeCanvas(w + 2 * M, h + 2 * M);
    P.ctx2d(o).drawImage(c, M, M);
    return { x: 0, y: 0, w, h, mask: new Uint8Array(w * h).fill(1), data: P.ctx2d(c).getImageData(0, 0, w, h).data, outer: P.ctx2d(o).getImageData(0, 0, o.width, o.height).data, artboard: { w, h }, xs: [0, w], ys: [0, h], ...more };
  };
  const box = o => typeof o === 'string' ? o : `${o.x0},${o.y0} to ${o.x1},${o.y1}`;
  const rounded = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };

  try {
    check('scan.js is loaded, frozen, and knows nothing of the app', !!Scan && Object.isFrozen(Scan) && ['findObject', 'tiltOf', 'cornerPaper', 'cornerMask'].every(f => typeof Scan[f] === 'function') && Scan.MARGIN === 3);

    /* ---- findObject */
    let c = scan(200, 150, g => { g.fillStyle = CARD; g.fillRect(40, 30, 100, 80); });
    let o = Scan.findObject(input(c));
    check('a card on paper: its box', box(o) === '40,30 to 139,109', box(o));
    check('...the background is the paper, and pixels are told apart', typeof o !== 'string' && o.bg.slice(0, 3).map(Math.round).join() === '244,241,234' && o.isObject(60 * 200 + 80) && !o.isObject(5 * 200 + 5), typeof o !== 'string' ? o.bg.join() : '');
    check('...the tolerance stays within its limits', o.tol >= 12 && o.tol <= 40, String(o.tol));
    o = Scan.findObject(input(scan(200, 150, () => {})));
    check('plain paper: nothing stands out', o === 'Nothing stands out from the background', box(o));
    const tiny = input(c); tiny.mask.fill(0); tiny.mask[0] = tiny.mask[1] = tiny.mask[200] = tiny.mask[201] = 1;
    check('a selection of four pixels is too small', Scan.findObject(tiny) === 'Selection is too small');
    c = scan(200, 150, g => { g.fillStyle = CARD; g.fillRect(40, 30, 100, 80); g.fillStyle = '#333333'; g.fillRect(180, 130, 2, 2); g.fillRect(12, 140, 3, 1); });
    o = Scan.findObject(input(c));
    check('specks of dust are left out', box(o) === '40,30 to 139,109', box(o));
    // only part of the image selected: the mask decides
    const part = input(c); part.mask.fill(0);
    for (let y = 20; y < 120; y++) for (let x = 20; x < 90; x++) part.mask[y * 200 + x] = 1;
    o = Scan.findObject(part);
    check('only the selected part counts', box(o) === '40,30 to 89,109', box(o));
    // a scanner's dark line along the top edge of the image
    c = scan(300, 200, g => { g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 300, 6); g.fillStyle = CARD; g.fillRect(60, 50, 150, 100); });
    o = Scan.findObject(input(c));
    check('a scanner line on the image edge is not the object', box(o) === '60,50 to 209,149', box(o));
    o = Scan.findObject(input(c), { edgeLines: false });
    check('...unless the caller says the area is already cropped (no edge lines)', typeof o !== 'string' && o.y0 === 0, box(o));
    o = Scan.findObject(input(c, { ys: [-500, 700], artboard: { w: 300, h: 2000 }, y: 400 }));
    check('...or the line is nowhere near an edge of the image', typeof o !== 'string' && o.y0 === 0, box(o));
    // a transparent background
    c = scan(120, 90, g => { g.fillStyle = CARD; g.fillRect(30, 20, 50, 40); }, null);
    o = Scan.findObject(input(c));
    check('on a transparent background, what is visible is the object', box(o) === '30,20 to 79,59', box(o));
    // the caller's paper color wins over the edge's
    c = scan(100, 80, g => { g.fillStyle = PAPER; g.fillRect(0, 0, 6, 6); }, CARD);
    o = Scan.findObject(input(c), { edgeLines: false, paper: [244, 241, 234, 255] });
    check('a paper color given by the caller is used', typeof o !== 'string' && Math.round(o.bg[0]) === 244 && o.isObject(40 * 100 + 50) && !o.isObject(2 * 100 + 2), box(o));

    /* ---- tiltOf */
    const tilted = deg => scan(400, 300, g => { g.translate(200, 150); g.rotate(deg * Math.PI / 180); g.fillStyle = CARD; g.fillRect(-120, -80, 240, 160); });
    const tilt = deg => { const f = Scan.findObject(input(tilted(deg))); return typeof f === 'string' ? NaN : Scan.tiltOf(f) * 180 / Math.PI; };
    let t = tilt(0);
    check('a level card has no tilt', Math.abs(t) < 0.05, t.toFixed(3));
    t = tilt(3);
    check('a card turned 3° reads 3°', Math.abs(t - 3) < 0.3, t.toFixed(2));
    t = tilt(-7);
    check('...and -7° reads -7°', Math.abs(t + 7) < 0.3, t.toFixed(2));
    t = tilt(88);
    check('the tilt is the nearest way to level (88° reads -2°)', Math.abs(t + 2) < 0.3, t.toFixed(2));

    /* ---- cornerPaper, cornerMask */
    const card = (r, paper = PAPER) => scan(160, 100, g => { g.fillStyle = CARD; rounded(g, 0, 0, 160, 100, r); }, paper);
    c = card(14);
    let d = P.ctx2d(c).getImageData(0, 0, 160, 100).data;
    let paper = Scan.cornerPaper(d, 160, 100);
    check('the paper color is read from the corners of a cropped card', !!paper && paper.join() === '244,241,234,255', String(paper));
    check('...and is null when the corners are transparent', Scan.cornerPaper(P.ctx2d(card(14, null)).getImageData(0, 0, 160, 100).data, 160, 100) === null);
    o = Scan.findObject(input(c), { edgeLines: false, paper });
    let m = Scan.cornerMask(o, true);
    const at = (x, y) => m.clear[y * 160 + x];
    check('rounded corners: the paper outside the curve is marked, in all four', typeof m !== 'string' && at(0, 0) && at(159, 0) && at(0, 99) && at(159, 99) && m.n > 100 && m.n < 400, typeof m === 'string' ? m : String(m.n));
    check('...and nothing inside the card', typeof m !== 'string' && !at(80, 50) && !at(14, 14) && !at(80, 0) && !at(0, 50));
    check('...the count matches the mask', typeof m !== 'string' && m.clear.reduce((a, b) => a + b, 0) === m.n);
    c = scan(160, 100, g => { g.fillStyle = CARD; g.fillRect(0, 0, 160, 100); });
    o = Scan.findObject(input(c), { edgeLines: false });
    m = typeof o === 'string' ? o : Scan.cornerMask(o, true);
    check('square corners: a message, no mask', typeof m === 'string', typeof m === 'string' ? m : 'a mask of ' + m.n);

    /* ---- the same answer as through the app */
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
    c = scan(300, 200, g => { g.fillStyle = '#3a3a3a'; g.fillRect(0, 0, 300, 3); g.fillStyle = CARD; g.fillRect(60, 50, 150, 100); g.fillStyle = '#333333'; g.fillRect(280, 180, 2, 2); });
    C.addImageLayer(c, 'Scan'); await wait(30);
    o = Scan.findObject(input(c));
    S.sel = { x: 0, y: 0, w: 300, h: 200, mask: new Uint8Array(300 * 200).fill(1) }; C.changed();
    C.commands ? C.commands.shrinkToContent.run() : (document.querySelector('#selMore').click(), await wait(20), [...document.querySelectorAll('#menu .menu-item')].find(b => /Shrink to content/.test(b.textContent)).click());
    await wait(30);
    const sel = S.sel;
    check('Shrink to content in the app selects the box scan.js finds', !!sel && typeof o !== 'string' && sel.x === o.x0 && sel.y === o.y0 && sel.w === o.x1 - o.x0 + 1 && sel.h === o.y1 - o.y0 + 1, sel ? `${sel.x},${sel.y} ${sel.w}×${sel.h} vs ${box(o)}` : 'no selection');
  } catch (e) { check('the suite ran to the end', false, e.message); }
  S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
  return results;
};
