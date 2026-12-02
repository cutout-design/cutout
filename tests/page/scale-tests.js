// Scale handles: one layer, or a box around several selected layers that scales them together (as in
// Figma; it took the place of Image size). Run in Cutout's page, then: await scaleTests()
window.scaleTests = async () => {
  const C = window.Cutout, S = C.state, V = C.view, vc = document.querySelector('#view');
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  window.dispatchEvent(new Event('resize')); await wait(50);
  const dpr = devicePixelRatio || 1, R = () => vc.getBoundingClientRect();
  const ptr = (type, clientX, clientY, buttons = 0, o = {}) => vc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons, clientX, clientY, ...o }));
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, bubbles: true, cancelable: true, ...o }));
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  // document point (a pixel edge, not a center) → client point
  const at = (x, y) => { const r = R(); return { x: r.left + (Math.round(V.ox) + x * V.s) / dpr, y: r.top + (Math.round(V.oy) + y * V.s) / dpr }; };
  const box = l => `${l.x},${l.y} ${l.canvas.width}x${l.canvas.height}`;
  // Drag from one document point to another in a few steps (Ctrl: no snapping; extra keys held throughout)
  const drag = async (from, to, keys = {}) => {
    const a = at(from[0], from[1]), b = at(to[0], to[1]), o = { ctrlKey: true, ...keys };
    ptr('pointerdown', a.x, a.y, 1, o);
    for (let i = 1; i <= 4; i++) ptr('pointermove', a.x + (b.x - a.x) * i / 4, a.y + (b.y - a.y) * i / 4, 1, o);
    ptr('pointerup', b.x, b.y, 0, o); await wait(20);
  };
  const setup = async () => {
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer');
    C.addImageLayer(image(400, 200, '#ffffff'), 'Page', { x: 0, y: 0 }); // sets the artboard to 400 × 200
    C.addImageLayer(image(100, 50, '#e02020'), 'Red', { x: 0, y: 0 });
    C.addImageLayer(image(100, 50, '#2050e0'), 'Blue', { x: 100, y: 0 });
    S.layers[1].x = 0; S.layers[1].y = 0; S.layers[2].x = 100; S.layers[2].y = 0;
    S.selected = new Set([S.layers[1].id, S.layers[2].id]); S.active = S.layers[2].id;
    V.s = dpr; V.ox = 60 * dpr; V.oy = 60 * dpr; C.changed(); C.render(); await wait(20);
  };

  try {
    // Two layers side by side (0..100 and 100..200, 50 tall): the box's corner handle doubles both
    await setup();
    const redPx = S.layers[1].canvas, bluePx = S.layers[2].canvas;
    await drag([200, 50], [400, 100]);
    let r = S.layers[1], b = S.layers[2];
    check('a corner of the box around two layers scales both', box(r) === '0,0 200x100' && box(b) === '200,0 200x100', `${box(r)} / ${box(b)}`);
    check('...from their original pixels (Original size is back to 100)', r.src === redPx && b.src === bluePx);
    check('...and the layer under them is left alone', box(S.layers[0]) === '0,0 400x200', box(S.layers[0]));
    key('z', { ctrlKey: true }); await wait(20);
    r = S.layers[1]; b = S.layers[2];
    check('one undo step puts both back', box(r) === '0,0 100x50' && box(b) === '100,0 100x50', `${box(r)} / ${box(b)}`);

    // A side handle stretches only that way; neighbors that touched still touch
    await setup();
    await drag([200, 25], [350, 25]);
    r = S.layers[1]; b = S.layers[2];
    check('a side of the box stretches both that way', box(r) === '0,0 175x50' && box(b) === '175,0 175x50', `${box(r)} / ${box(b)}`);

    // Esc mid-drag puts both back
    await setup();
    { const a = at(200, 50), z = at(300, 75);
      ptr('pointerdown', a.x, a.y, 1, { ctrlKey: true }); ptr('pointermove', (a.x + z.x) / 2, (a.y + z.y) / 2, 1, { ctrlKey: true }); ptr('pointermove', z.x, z.y, 1, { ctrlKey: true });
      key('Escape'); ptr('pointerup', z.x, z.y); await wait(20); }
    r = S.layers[1]; b = S.layers[2];
    check('Esc mid-drag puts both back', box(r) === '0,0 100x50' && box(b) === '100,0 100x50', `${box(r)} / ${box(b)}`);

    // Select all, scale to half, then Fit: what Image size did for a 2× Figma copy
    await setup();
    key('a', { ctrlKey: true }); await wait(20);
    await drag([400, 200], [200, 100]);
    key('f', { ctrlKey: true, altKey: true, code: 'KeyF' }); await wait(30);
    const [p, r2, b2] = S.layers;
    check('Ctrl+A, a corner to half, then Fit: everything at half size', box(p) === '0,0 200x100' && box(r2) === '0,0 50x25' && box(b2) === '50,0 50x25' && S.artboard.w === 200 && S.artboard.h === 100,
      `${box(p)} / ${box(r2)} / ${box(b2)}, artboard ${S.artboard.w}x${S.artboard.h}`);

    // W typed for several layers: exact, with the box's proportions (the keyboard way Image size had)
    await setup();
    key('a', { ctrlKey: true }); await wait(20);
    const lw = document.querySelector('#lw');
    check('several layers: W shows the box', document.querySelector('#layerProps').classList.contains('show') && lw.value === '400', lw.value);
    lw.value = '50%'; lw.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
    { const [p3, r3, b3] = S.layers;
      check('50% in W halves them all exactly', box(p3) === '0,0 200x100' && box(r3) === '0,0 50x25' && box(b3) === '50,0 50x25', `${box(p3)} / ${box(r3)} / ${box(b3)}`); }
    key('z', { ctrlKey: true }); await wait(20);
    check('...one undo step', box(S.layers[0]) === '0,0 400x200' && box(S.layers[2]) === '100,0 100x50', `${box(S.layers[0])} / ${box(S.layers[2])}`);

    // A hidden selected layer scales with the box (the box is around the visible ones)
    await setup();
    S.layers[2].visible = false; key('a', { ctrlKey: true }); await wait(20);
    await drag([400, 200], [200, 100]);
    check('a hidden selected layer scales with the others', box(S.layers[2]) === '50,0 50x25' && box(S.layers[0]) === '0,0 200x100', `${box(S.layers[2])} / ${box(S.layers[0])}`);

    // One visible layer plus a hidden one selected: a typed W takes both along, as the handles do
    await setup();
    S.layers[2].visible = false; C.changed(); await wait(20); // Red (0..100) visible, Blue (100..200) hidden, both selected
    { const w = document.querySelector('#lw'); w.value = '200'; w.dispatchEvent(new Event('change', { bubbles: true })); await wait(30); }
    check('one visible and one hidden layer: W scales both', box(S.layers[1]) === '0,0 200x100' && box(S.layers[2]) === '200,0 200x100', `${box(S.layers[1])} / ${box(S.layers[2])}`);

    // One layer still scales on its own, with its own handles
    await setup();
    S.selected = new Set([S.layers[2].id]); S.active = S.layers[2].id; C.changed(); await wait(20);
    await drag([200, 50], [300, 100]);
    check('one layer: its own corner handle', box(S.layers[2]) === '100,0 200x100' && box(S.layers[1]) === '0,0 100x50', `${box(S.layers[2])} / ${box(S.layers[1])}`);
  } catch (e) {
    check('scale tests ran without an error', false, e && e.message);
  } finally {
    ptr('pointerup', 0, 0);
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.changed();
  }
  return results;
};
