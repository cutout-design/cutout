// Information only where it's needed: no pointer readout in the status bar, Cutout's own eyedropper
// (I) with the color at the pointer, and one badge under what's dragged (marquee, moved layers).
// Run in Cutout's page, then: await labelsTests()
window.labelsTests = async () => {
  const C = window.Cutout, S = C.state, V = C.view, vc = document.querySelector('#view'), $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  window.dispatchEvent(new Event('resize')); await wait(50);
  const dpr = devicePixelRatio || 1, R = () => vc.getBoundingClientRect();
  const ptr = (type, clientX, clientY, buttons = 0) => vc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons, clientX, clientY }));
  const click = p => { ptr('pointerdown', p.x, p.y, 1); ptr('pointerup', p.x, p.y, 0); };
  const key = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, bubbles: true, cancelable: true }));
  const reset = () => { S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; S.artboard.bg = null; C.setTool('pointer'); C.changed(); };
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  // document pixel → client point (the center of that pixel)
  const at = (x, y) => { const r = R(); return { x: r.left + (Math.round(V.ox) + (x + 0.5) * V.s) / dpr, y: r.top + (Math.round(V.oy) + (y + 0.5) * V.s) / dpr }; };
  // the view canvas's pixel at a client point
  const shown = (cx, cy) => { C.render(); const r = R(), d = vc.getContext('2d').getImageData(Math.round((cx - r.left) * dpr), Math.round((cy - r.top) * dpr), 1, 1).data; return [d[0], d[1], d[2]]; };
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
  const docColor = (x, y) => { const c = C.sampleColor(x, y); return c ? c.hex : null; };
  // A 400 × 300 artboard: a red block on the left half, a transparent right half; fill color green
  const setup = async () => {
    reset();
    S.artboard.w = 400; S.artboard.h = 300;
    C.addImageLayer(image(200, 300, '#e02020'), 'Red', { x: 0, y: 0 });
    S.selected.clear(); S.active = null; S.opts.color = '#00c000'; C.changed();
    V.s = dpr; V.ox = 60 * dpr; V.oy = 60 * dpr; C.render(); await wait(20);
  };

  try {
    check('no pointer position or color in the status bar', !$('#cursorPos') && !$('#cursorColor') && !$('#cursorChip'));

    // I with the Paint bucket: the color at the pointer, a click picks it into the fill color
    await setup(); C.setTool('bucket');
    key('i');
    check('I turns the eyedropper on (crosshair)', vc.style.cursor === 'crosshair');
    const p = at(50, 50), swatch = () => shown(p.x + 14 + 4 + 6, p.y + 14 + 10); // 14 px right and below, 4 px into the label
    ptr('pointermove', p.x, p.y); await wait(20);
    const sw = swatch(), corner = () => shown(p.x + 15, p.y + 15); // the label's own color there, else the red image
    check('the label next to the pointer shows the color under it', same(sw, [224, 32, 32]) && !same(corner(), [224, 32, 32]), sw.join(','));
    click(p); await wait(20);
    check('a click picks it into the fill color', S.opts.color === '#e02020', S.opts.color);
    check('...and the label is gone', same(corner(), [224, 32, 32]), corner().join(','));

    // Over nothing a click picks nothing; Esc cancels and keeps the tool, so the next click fills
    await setup(); C.setTool('bucket');
    key('i');
    const q = at(300, 50);
    ptr('pointermove', q.x, q.y); await wait(20);
    click(q); await wait(20);
    check('a click on a transparent spot picks nothing', S.opts.color === '#00c000', S.opts.color);
    key('Escape'); await wait(20);
    check('Esc ends the eyedropper and keeps the tool', S.tool === 'bucket');
    click(at(50, 50)); await wait(50);
    check('...so the next click fills, not picks', docColor(50, 50) === '#00c000' && S.opts.color === '#00c000', `${docColor(50, 50)} ${S.opts.color}`);

    // Another tool ends it
    await setup(); key('i'); C.setTool('bucket');
    click(at(50, 50)); await wait(50);
    check('another tool ends the eyedropper', docColor(50, 50) === '#00c000', docColor(50, 50));

    // Artboard options showing (Pointer, nothing selected): the pick is the artboard's background, one undo step
    await setup(); C.setTool('pointer'); C.changed(); await wait(20);
    const depth = C.undoDepth();
    key('i');
    const b = at(20, 20);
    ptr('pointermove', b.x, b.y);
    click(b); await wait(20);
    check('with the artboard options it sets the background', S.artboard.bg === '#e02020', String(S.artboard.bg));
    C.undo(); await wait(20);
    check('...as one undo step', S.artboard.bg == null && C.undoDepth() === depth, `${S.artboard.bg} ${C.undoDepth()}/${depth}`);

    // Marquee: a badge under the selection while dragging, gone after
    await setup(); C.setTool('marquee');
    const m0 = at(20, 20), m1 = at(120, 100), under = { x: (m0.x + m1.x) / 2, y: m1.y + 10 + 10 };
    const plain = shown(under.x, under.y);
    ptr('pointerdown', m0.x, m0.y, 1);
    ptr('pointermove', (m0.x + m1.x) / 2, (m0.y + m1.y) / 2, 1);
    ptr('pointermove', m1.x, m1.y, 1);
    const during = shown(under.x, under.y);
    check('dragging a marquee shows a badge under it', !same(during, plain), `${plain} → ${during}`);
    ptr('pointerup', m1.x, m1.y); await wait(20);
    check('...gone after the drag', same(shown(under.x, under.y), plain));

    // Moving a layer: a badge under it while dragging (the layer, 0..200 × 0..300, moved 50 px down and right)
    await setup(); C.setTool('pointer');
    S.selected.add(S.layers[0].id); S.active = S.layers[0].id; C.changed(); await wait(20);
    const l0 = at(100, 150), spot = () => shown(at(150, 0).x, at(0, 350).y + 10 + 10);
    const plain2 = spot();
    ptr('pointerdown', l0.x, l0.y, 1);
    ptr('pointermove', l0.x + 20, l0.y + 20, 1);
    ptr('pointermove', l0.x + 50, l0.y + 50, 1);
    const moving = spot();
    ptr('pointerup', l0.x + 50, l0.y + 50); await wait(20);
    check('moving a layer shows a badge under it', !same(moving, plain2), `${plain2} → ${moving}`);
    check('...gone after the drag', !same(moving, spot()));
  } catch (e) {
    check('labels tests ran without an error', false, e && e.message);
  } finally {
    ptr('pointerup', 0, 0);
    key('Escape');
    reset();
  }
  return results;
};
