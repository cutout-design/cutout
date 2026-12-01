// Esc stops a running Smart fill: nothing changes, no undo step, and the next fill works. Run: await cancelFillTests()
window.cancelFillTests = async () => {
  const C = window.Cutout, S = C.state, P = window.CutoutPixels, toastEl = document.querySelector('#toast');
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const key = (k, o = {}) => { const e = new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true, ...o }); document.body.dispatchEvent(e); return e.defaultPrevented; };
  /** A noisy texture: Smart fill takes the slow patch-based route on it. */
  const noisy = (w, h) => {
    const c = C.makeCanvas(w, h), g = C.ctx2d(c), id = g.createImageData(w, h);
    let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, v = 120 + 60 * Math.sin(x / 7) * Math.cos(y / 9) + rnd() * 70; id.data[o] = v; id.data[o + 1] = v * 0.8 + rnd() * 40; id.data[o + 2] = 90 + rnd() * 90; id.data[o + 3] = 255; }
    g.putImageData(id, 0, 0); return c;
  };
  const setup = async () => {
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
    C.addImageLayer(noisy(1400, 1000), 'Texture'); await wait(30);
    const l = S.layers[0]; S.selected = new Set([l.id]); S.active = l.id;
    S.sel = { x: 400, y: 300, w: 560, h: 380, mask: new Uint8Array(560 * 380).fill(1) }; C.changed();
    return l;
  };
  const filled = (l, before) => S.layers[0] !== l || S.layers[0].canvas !== before;
  try {
    // how long this fill takes when left alone (the cancel below must land before it ends)
    let l = await setup(), before = l.canvas, t0 = performance.now();
    key('Backspace', { shiftKey: true });
    for (let i = 0; i < 400 && !filled(l, before); i++) await wait(25);
    const full = performance.now() - t0;
    check('(the test fill runs long enough to stop: over 400 ms)', filled(l, before) && full > 400, Math.round(full) + ' ms');

    l = await setup(); before = l.canvas;
    key('Backspace', { shiftKey: true }); await wait(350); // (the message shows after 300 ms)
    const busyMsg = toastEl.textContent;
    check('while filling, the message says how to stop', busyMsg === 'Filling… Esc to cancel', busyMsg);
    key('Escape');
    await wait(60);
    check('...it says the fill was cancelled', toastEl.textContent === 'Smart fill cancelled', toastEl.textContent);
    check('...the selection stays (Esc stopped the fill, not the selection)', !!S.sel && S.sel.w === 560);
    await wait(Math.max(400, full * 1.5));
    check('...and the layer never changes, even after the time the fill would have taken', !filled(l, before));
    l = await setup(); before = l.canvas;
    key('Backspace', { shiftKey: true }); await wait(30);
    key('Backspace', { shiftKey: true });
    check('a second Smart fill while one runs says how to stop it', toastEl.textContent === 'Filling… Esc to cancel', toastEl.textContent);
    for (let i = 0; i < 400 && !filled(l, before); i++) await wait(25);
    check('after a cancel, the next fill runs to the end (a fresh worker)', filled(l, before));
    const after = S.layers[0].canvas;
    C.undo(); await wait(20);
    check('...as one undo step', S.layers[0].canvas === before);
    C.redo(); await wait(20);
    key('Escape'); await wait(10);
    check('Esc with no fill running still clears the selection', S.layers[0].canvas === after && !S.sel);
    // the cancel in the pixel core itself
    check('cancelPatchFill with nothing running stops nothing', P.cancelPatchFill() === false);
  } catch (e) { check('the suite ran to the end', false, e.message); }
  S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
  return results;
};
