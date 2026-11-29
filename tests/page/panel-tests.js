// The Layers panel's width: drag its left edge, double-click resets, remembered, Esc cancels a drag,
// the canvas follows without moving the image. Run in Cutout's page, then: await panelTests()
// (Keyboard use and narrow windows are in tests/a11y.mjs: they need real keys and a resized viewport.)
window.panelTests = async () => {
  const C = window.Cutout, S = C.state, V = C.view, $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 20))));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const h = $('#panelResize'), panel = $('#layersPanel'), stage = $('#stage'), vc = $('#view');
  const dpr = devicePixelRatio || 1;
  const pw = () => Math.round(panel.getBoundingClientRect().width);
  const saved = () => JSON.parse(localStorage.getItem('cutout.prefs.v1') || '{}').layersWidth;
  const ptr = (type, clientX, o = {}) => h.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX, clientY: 300, ...o }));
  const hx = () => { const r = h.getBoundingClientRect(); return r.left + r.width / 2; };
  const room = () => Math.max(200, Math.min(480, innerWidth - 52 - 360));
  const reset = () => { S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed(); };
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };

  try {
    window.dispatchEvent(new Event('resize')); await frames();
    // Double-click resets to the default and saves it
    h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: hx(), clientY: 300 })); await frames();
    check('double-click on the handle resets the panel to 232 px', pw() === 232 && saved() === 232, `${pw()} px, saved ${saved()}`);
    check('the handle is a vertical separator with its width as value', h.getAttribute('role') === 'separator' && h.getAttribute('aria-orientation') === 'vertical' && h.getAttribute('aria-valuenow') === '232' && h.getAttribute('aria-valuemin') === '200' && +h.getAttribute('aria-valuemax') === room() && h.getAttribute('aria-label') === 'Resize Layers panel', h.outerHTML.slice(0, 220));
    const hr = h.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    check('the handle sits over the panel\'s left edge, 6 px wide', Math.round(hr.width) === 6 && hr.left < pr.left && hr.right > pr.left && getComputedStyle(h).cursor === 'ew-resize', `${hr.left}–${hr.right} vs ${pr.left}, ${getComputedStyle(h).cursor}`);

    // Dragging: the panel follows, the canvas re-sizes, the image stays where it is
    reset(); C.addImageLayer(image(400, 300, '#3366ff'), 'Blue'); await frames();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', ctrlKey: true, bubbles: true, cancelable: true })); await frames(); // 100%: no longer the automatic fit
    S.selected = new Set([S.layers[0].id]); S.active = S.layers[0].id; C.changed();
    const ox0 = V.ox, oy0 = V.oy, s0 = V.s, sw0 = stage.getBoundingClientRect().width;
    const x0 = hx();
    ptr('pointerdown', x0); ptr('pointermove', x0 - 60); ptr('pointermove', x0 - 100); await frames();
    const sw1 = stage.getBoundingClientRect().width;
    check('dragging the handle 100 px left widens the panel by 100', pw() === 332, `${pw()} px`);
    check('...while dragging, the resize cursor stays and no line shows (as in Figma)', h.classList.contains('dragging') && document.body.classList.contains('panel-resizing') && getComputedStyle(document.body).cursor === 'ew-resize' && getComputedStyle(h, '::after').opacity === '0');
    check('...the canvas re-sizes with it', Math.abs(sw1 - (sw0 - 100)) <= 1 && Math.abs(vc.width - Math.round(sw1 * dpr)) <= 1, `stage ${sw0} → ${sw1}, canvas ${vc.width}`);
    check('...and the image stays where it was (no jump, no re-fit)', V.ox === ox0 && V.oy === oy0 && V.s === s0, `${ox0},${oy0} → ${V.ox},${V.oy}`);
    check('...nothing is saved until the drag ends', saved() === 232, `saved ${saved()}`);
    ptr('pointerup', x0 - 100); await frames();
    check('letting go keeps the width and remembers it', pw() === 332 && saved() === 332 && !h.classList.contains('dragging') && !document.body.classList.contains('panel-resizing'), `${pw()} px, saved ${saved()}`);
    // The canvas is drawn in the same frame it changes size (a resize clears it; drawing only at the next
    // frame made the artboard blink out while the window was being resized)
    const drawnOnResize = await new Promise(done => {
      const ro = new ResizeObserver(() => { ro.disconnect(); // runs right after Cutout's own (observers run in order)
        const g = vc.getContext('2d'), L = S.layers[0], px = g.getImageData(Math.round(V.ox + (L.x + 200) * V.s), Math.round(V.oy + (L.y + 150) * V.s), 1, 1).data;
        done(Array.from(px)); });
      ro.observe(stage);
      requestAnimationFrame(() => { const x = hx(); ptr('pointerdown', x); ptr('pointermove', x - 30); ptr('pointerup', x - 30); });
    });
    check('the canvas is drawn as soon as it changes size, before the next frame (no blank flash)', drawnOnResize[3] === 255 && drawnOnResize[2] > 200 && drawnOnResize[0] < 80, drawnOnResize.join(','));
    await frames();

    // Limits
    let x = hx(); ptr('pointerdown', x); ptr('pointermove', x - 2000); await frames();
    check('the panel stops at its maximum (480 px, less if the window is narrow)', pw() === room(), `${pw()} px, room ${room()}`);
    ptr('pointermove', x + 2000); await frames();
    check('...and at its minimum, 200 px', pw() === 200, `${pw()} px`);
    ptr('pointerup', x + 2000); await frames();
    check('the minimum is remembered too', saved() === 200, `saved ${saved()}`);

    // Esc mid-drag puts the width back, and doesn't reach the canvas (the layer stays selected)
    h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await frames();
    x = hx(); ptr('pointerdown', x); ptr('pointermove', x - 80); await frames();
    const mid = pw();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })); await frames();
    check('Esc during a drag puts the old width back', mid === 312 && pw() === 232 && saved() === 232 && !h.classList.contains('dragging'), `${mid} → ${pw()}, saved ${saved()}`);
    check('...and the Esc is not also a Deselect', S.selected.size === 1);
    ptr('pointermove', x - 150); await frames();
    check('...moving on after Esc changes nothing', pw() === 232, `${pw()} px`);
    ptr('pointerup', x - 150);
    // A release outside the window: the next move with no button ends the drag where it was
    x = hx(); ptr('pointerdown', x); ptr('pointermove', x - 40); ptr('pointermove', x - 90, { buttons: 0 }); await frames();
    check('a move with no button down ends the drag (released outside the window)', pw() === 272 && saved() === 272 && !h.classList.contains('dragging'), `${pw()} px, saved ${saved()}`);
    // Losing the window mid-drag (Alt+Tab) or the pointer capture ends the drag where it is
    x = hx(); ptr('pointerdown', x); ptr('pointermove', x - 20); window.dispatchEvent(new Event('blur')); await frames();
    check('the window losing focus mid-drag ends the drag (cursor and text selection back to normal)', pw() === 292 && saved() === 292 && !h.classList.contains('dragging') && !document.body.classList.contains('panel-resizing'), `${pw()} px, saved ${saved()}`);
    x = hx(); ptr('pointerdown', x); ptr('pointermove', x + 20); h.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true })); ptr('pointermove', x + 60); await frames();
    check('...and so does losing the pointer capture without a release', pw() === 272 && saved() === 272 && !document.body.classList.contains('panel-resizing'), `${pw()} px`);
    // Only the left button drags
    x = hx(); ptr('pointerdown', x, { button: 2, buttons: 2 }); ptr('pointermove', x - 50, { buttons: 2 }); await frames();
    check('a right-button press does not drag', pw() === 272, `${pw()} px`);
    ptr('pointerup', x - 50, { button: 2 });

    // A fitted view (an image just opened) is fitted again as the canvas changes size
    reset(); C.addImageLayer(image(1600, 1000, '#ff9900'), 'Orange'); await frames();
    const fitted0 = C.fitted();
    x = hx(); ptr('pointerdown', x); ptr('pointermove', x - 150); await frames();
    const A = S.artboard, cx = Math.round((vc.width - A.w * V.s) / 2);
    check('a fitted view stays fitted and centered while the panel resizes', fitted0 && C.fitted() && Math.abs(V.ox - cx) <= 1 && A.w * V.s <= vc.width, `ox ${V.ox} vs ${cx}`);
    ptr('pointerup', x - 150); await frames();

    // Long layer names truncate with an ellipsis at the narrowest width; thumbnail and eye keep their size
    S.layers[0].name = 'A very long layer name that cannot possibly fit in the panel'; C.changed(); await frames();
    const thumbW = $('#layers .layer .thumb').getBoundingClientRect().width, eyeW = $('#layers .layer .eye').getBoundingClientRect().width;
    x = hx(); ptr('pointerdown', x); ptr('pointermove', x + 500); ptr('pointerup', x + 500); await frames();
    const row = $('#layers .layer'), nm = row.querySelector('.name'), th = row.querySelector('.thumb'), eye = row.querySelector('.eye');
    const nr = nm.getBoundingClientRect(), er = eye.getBoundingClientRect();
    check('at 200 px a long name is cut with an ellipsis', pw() === 200 && nm.scrollWidth > nm.clientWidth && getComputedStyle(nm).textOverflow === 'ellipsis', `${nm.clientWidth}/${nm.scrollWidth}`);
    check('...the thumbnail and eye keep their size and stay inside the row', th.getBoundingClientRect().width === thumbW && er.width === eyeW && eyeW >= 24 && er.right <= row.getBoundingClientRect().right + 0.5 && nr.right <= er.left + 0.5, `thumb ${th.getBoundingClientRect().width}, eye ${er.width}`);
  } catch (e) { check('the suite ran without errors', false, e.message); }
  finally {
    ptr('pointerup', 0);
    h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); // back to the default for the other suites
    reset();
  }
  return results;
};
