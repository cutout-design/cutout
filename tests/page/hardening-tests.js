// Checks for the small hardening fixes from the 2026-11-30 code audit: images too large for a canvas,
// and the others added with their fixes. Made-up images only. Run: await hardeningTests()
window.hardeningTests = async () => {
  const C = window.Cutout, S = C.state, vc = document.querySelector('#view');
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  window.dispatchEvent(new Event('resize')); await wait(50);
  const client = (x, y) => { const r = vc.getBoundingClientRect(), d = devicePixelRatio || 1; return { clientX: r.left + (Math.round(C.view.ox) + x * C.view.s) / d, clientY: r.top + (Math.round(C.view.oy) + y * C.view.s) / d }; };
  const ptr = (type, x, y, o = {}) => vc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, ...client(x, y), ...o }));
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  const toastText = () => document.querySelector('#toast').textContent;
  const clearToast = () => { document.querySelector('#toast').textContent = ''; };
  const until = async (fn, ms = 3000) => { for (let t = 0; t < ms && !fn(); t += 20) await wait(20); return fn(); };
  const setup = async () => {
    // An empty document with no undo history (earlier suites can fill it to its 150-step limit, and
    // these checks count steps)
    C.openLayersDocument(400, 300, []); S.sel = null; C.setTool('pointer'); C.changed();
    C.addImageLayer(image(400, 300, '#ffffff'), 'Paper'); await wait(20);
    C.addImageLayer(image(60, 60, '#ff0000'), 'Red', { x: 20, y: 20 }); await wait(20);
    return () => S.layers.find(l => l.name === 'Red');
  };
  const svg = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 10 10"><rect width="10" height="10" fill="#00f"/></svg>`;
  const svgFile = (w, h, name = 'huge.svg') => new File([svg(w, h)], name, { type: 'image/svg+xml' });

  try {
    /* ---------- 2. Images too large for a canvas are refused with a message */
    let red = await setup();
    const steps = () => C.undoDepth();
    let before = { layers: S.layers.length, steps: steps(), w: S.artboard.w };
    // Drop: an SVG file declaring 20,000 × 20,000 (past 268 million pixels; decodes cheaply)
    clearToast();
    let dt = new DataTransfer(); dt.items.add(svgFile(20000, 20000));
    document.querySelector('#stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
    await until(() => toastText());
    check('a dropped image past the canvas limit is refused with a message', toastText() === 'Too large to open', toastText());
    check('...and the document is unchanged', S.layers.length === before.layers && steps() === before.steps && S.artboard.w === before.w, `${S.layers.length} layers, ${steps()} steps`);
    // One side past 65,535 px, small area
    clearToast();
    dt = new DataTransfer(); dt.items.add(svgFile(70000, 10, 'long.svg'));
    document.querySelector('#stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
    await until(() => toastText());
    check('an image wider than 65,535 px is refused too', toastText() === 'Too large to open' && S.layers.length === before.layers, toastText());
    // A long full-page screenshot (1,200 × 40,000 PNG) still opens, its pixels drawn
    {
      clearToast();
      const tall = C.makeCanvas(1200, 40000), tg = C.ctx2d(tall);
      tg.fillStyle = '#ff0000'; tg.fillRect(0, 39990, 1200, 10);
      const png = await new Promise(r => tall.toBlob(r, 'image/png'));
      const n0 = S.layers.length;
      dt = new DataTransfer(); dt.items.add(new File([png], 'page.png', { type: 'image/png' }));
      document.querySelector('#stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
      await until(() => S.layers.length > n0 || toastText(), 10000);
      const t = S.layers.length > n0 ? S.layers[S.layers.length - 1] : null;
      const px = t && Array.from(C.ctx2d(t.canvas).getImageData(600, 39995, 1, 1).data);
      check('a 1,200 × 40,000 screenshot opens, drawn to its bottom', !!t && t.canvas.width === 1200 && t.canvas.height === 40000 && px[0] === 255 && px[3] === 255, t ? `${t.canvas.width} × ${t.canvas.height}, bottom ${px}` : toastText());
      if (t) { C.undo(); await wait(20); }
    }
    // Paste: an image file on the clipboard
    clearToast();
    dt = new DataTransfer(); dt.items.add(svgFile(20000, 20000));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await until(() => toastText());
    check('a pasted image past the limit is refused', toastText() === 'Too large to open' && S.layers.length === before.layers && steps() === before.steps, `${toastText()}, ${S.layers.length} layers`);
    // Paste: SVG markup (Copy as SVG)
    clearToast();
    dt = new DataTransfer(); dt.setData('text/plain', svg(20000, 20000));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await until(() => toastText());
    check('pasted SVG markup past the limit is refused', toastText() === 'Too large to open' && S.layers.length === before.layers, toastText());
    // Still opens a normal image
    clearToast();
    dt = new DataTransfer(); dt.items.add(svgFile(50, 40, 'small.svg'));
    document.querySelector('#stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
    await until(() => S.layers.length > before.layers);
    check('a normal image still opens after a refusal', S.layers.length === before.layers + 1, `${S.layers.length} layers`);

    // The layer's W field
    red = await setup();
    S.selected = new Set([red().id]); S.active = red().id; C.changed(); await wait(20);
    before = { steps: steps(), canvas: red().canvas };
    clearToast();
    const lw = document.querySelector('#lw');
    lw.value = '30000'; lw.dispatchEvent(new Event('change', { bubbles: true }));
    check('a W past the limit is refused with a message', toastText() === 'Too large to scale', toastText());
    check('...the layer and undo are unchanged', red().canvas === before.canvas && red().canvas.width === 60 && steps() === before.steps && lw.value === '60', `${red().canvas.width}, ${steps()} steps, field ${lw.value}`);
    lw.value = '120'; lw.dispatchEvent(new Event('change', { bubbles: true }));
    check('a normal W still scales', red().canvas.width === 120 && red().canvas.height === 120, `${red().canvas.width} × ${red().canvas.height}`);

    // A scale drag on the bottom right handle, far past the limit
    red = await setup();
    S.selected = new Set([red().id]); S.active = red().id; C.changed(); await wait(20);
    before = { steps: steps(), canvas: red().canvas, x: red().x, y: red().y };
    clearToast();
    ptr('pointerdown', 80, 80); ptr('pointermove', 2000, 2000); ptr('pointermove', 40000, 40000); ptr('pointerup', 40000, 40000); await wait(20);
    check('a scale drag past the limit is refused with a message', toastText() === 'Too large to scale', toastText());
    check('...and the layer goes back as it was', red().canvas === before.canvas && red().x === before.x && red().y === before.y && !red().dw && steps() === before.steps, `${red().canvas.width} at ${red().x},${red().y}, ${steps()} steps`);
    ptr('pointerdown', 80, 80); ptr('pointermove', 100, 100); ptr('pointerup', 100, 100); await wait(20);
    check('a normal scale drag still works', red().canvas.width === 80 && steps() === before.steps + 1, `${red().canvas.width}, ${steps()} steps`);

    // Two small layers 70,000 px apart: Copy and Flatten would draw their combined box
    {
      C.openLayersDocument(400, 300, [{ canvas: image(20, 20, '#f00'), name: 'Left', x: 0, y: 0 }, { canvas: image(20, 20, '#00f'), name: 'Far', x: 70000, y: 0 }]);
      S.selected = new Set(S.layers.map(l => l.id)); S.active = S.layers[1].id; C.changed();
      const n = steps();
      clearToast();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true, cancelable: true })); await wait(50);
      check('copying layers whose combined box is too large is refused', toastText() === 'Too large to copy', toastText());
      clearToast();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE', ctrlKey: true, bubbles: true, cancelable: true })); await wait(50);
      check('...and so is flattening them, leaving both', toastText() === 'Too large to flatten' && S.layers.length === 2 && steps() === n, `${toastText()}, ${S.layers.length} layers`);
      // Image size: a layer far wider than the artboard, scaled with it past the limit
      C.openLayersDocument(100, 100, [{ canvas: image(10000, 10, '#0f0'), name: 'Wide', x: 0, y: 0 }]); await wait(20);
      clearToast();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', ctrlKey: true, altKey: true, bubbles: true, cancelable: true })); await wait(50);
      const iw = document.querySelector('#iw'); iw.value = '1000'; iw.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#dlgImage button[value="ok"]').click(); await wait(50);
      check('Image size that would scale a layer past the limit is refused', toastText() === 'Too large to scale' && S.artboard.w === 100 && S.layers[0].canvas.width === 10000, `${toastText()}, artboard ${S.artboard.w}, layer ${S.layers[0].canvas.width}`);
      if (document.querySelector('#dlgImage').open) document.querySelector('#dlgImage').close();
    }

    /* ---------- 3. An edit made while Save writes the file still counts as unsaved */
    {
      const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true, cancelable: true, ...o }));
      const saved = () => /^Saved /.test(toastText());
      await setup();
      clearToast();
      key('s', { ctrlKey: true }); // first save: the format dialog, then the (answered) Save dialog
      await until(() => document.querySelector('#dlgExport').open);
      document.querySelector('#dlgExport button[value="ok"]').click();
      await until(saved, 5000);
      check('a first save clears unsaved changes', saved() && !C.isDirty(), `${toastText()}, dirty ${C.isDirty()}`);
      C.addImageLayer(image(10, 10, '#0f0'), 'Edit'); await wait(20);
      clearToast();
      key('s', { ctrlKey: true }); // saves silently to the same file
      await until(saved, 5000);
      check('saving again with no edit meanwhile clears unsaved changes', saved() && !C.isDirty(), `${toastText()}, dirty ${C.isDirty()}`);
      clearToast();
      key('s', { ctrlKey: true });
      C.addImageLayer(image(10, 10, '#00f'), 'During'); // while the file is being written
      await until(saved, 5000);
      check('an edit made while saving still counts as unsaved', saved() && C.isDirty(), `${toastText()}, dirty ${C.isDirty()}`);
      // Rapid nudges share one undo step: one made right after a save still counts as a change
      // (found trying it by hand: nudge, Ctrl+S, nudge again)
      const nudgeKey = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
      const r = red(); S.sel = null; S.selected = new Set([r.id]); S.active = r.id; C.changed();
      nudgeKey(); await wait(20);
      clearToast(); key('s', { ctrlKey: true }); await until(saved, 5000);
      const clean = !C.isDirty();
      nudgeKey(); await wait(20);
      check('a nudge grouped with one made before saving still counts as unsaved', clean && C.isDirty(), `clean after save ${clean}, dirty ${C.isDirty()}`);
    }

    /* ---------- 4. The undo budget counts the selections undo keeps */
    {
      const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k, bubbles: true, cancelable: true, ...o }));
      red = await setup();
      const paper = S.layers.find(l => l.name === 'Paper');
      const sel = { x: 10, y: 10, w: 200, h: 100, mask: new Uint8Array(200 * 100).fill(1) };
      S.sel = sel;
      S.selected = new Set([paper.id]); S.active = paper.id; C.changed(); key('Delete'); await wait(20);
      S.sel = sel; // the same selection, on the other layer: two undo steps keep the same mask
      S.selected = new Set([red().id]); S.active = red().id; C.changed(); key('Delete'); await wait(20);
      C.compactHistory();
      const withLive = C.historyBytes();
      S.sel = null; C.changed(); // the selection is gone: only undo keeps it now
      const without = C.historyBytes();
      check('undo memory counts a kept selection, once', without - withLive === sel.mask.byteLength, `${without - withLive} bytes, mask ${sel.mask.byteLength}`);
    }

    /* ---------- 5. Arrange adds an undo step only when the order changes */
    {
      const bracket = (shift, right = true) => document.dispatchEvent(new KeyboardEvent('keydown', { key: right ? (shift ? '}' : ']') : (shift ? '{' : '['), code: right ? 'BracketRight' : 'BracketLeft', ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true }));
      red = await setup(); // Red is the top layer
      S.selected = new Set([red().id]); S.active = red().id; C.changed();
      let n = steps();
      bracket(true); await wait(20); bracket(false); await wait(20);
      check('Bring to front / forward on the top layer adds no undo step', steps() === n && S.layers[S.layers.length - 1] === red(), `${steps() - n} steps`);
      bracket(true, false); await wait(20);
      check('Send to back does, and moves it', steps() === n + 1 && S.layers[0] === red(), `${steps() - n} steps`);
      n = steps();
      bracket(true, false); await wait(20); bracket(false, false); await wait(20);
      check('...and again on the bottom layer adds none', steps() === n && S.layers[0] === red(), `${steps() - n} steps`);
      C.undo(); await wait(20);
      check('one undo puts it back on top', S.layers[S.layers.length - 1] === red(), S.layers.map(l => l.name).join(','));
    }

    /* ---------- 7. An uncaught error ends a drag and says so once */
    {
      red = await setup();
      const n = steps();
      clearToast();
      ptr('pointerdown', 40, 40); ptr('pointermove', 60, 40, { ctrlKey: true }); ptr('pointermove', 90, 40, { ctrlKey: true });
      const mid = red().x;
      setTimeout(() => { throw new Error('test: a bug mid-drag'); }); // a real uncaught error
      await wait(30);
      check('an uncaught error shows one message', toastText() === 'Something went wrong', toastText());
      check('...and takes the drag back, as Esc does', mid === 70 && red().x === 20 && steps() === n, `mid ${mid}, now ${red().x}, ${steps() - n} steps`);
      ptr('pointermove', 140, 40, { ctrlKey: true }); ptr('pointerup', 140, 40); await wait(20);
      check('...so the mouse no longer moves the layer', red().x === 20, 'x ' + red().x);
      clearToast();
      Promise.reject(new Error('test: a failed promise')); await wait(30);
      check('a second error right after shows no new message', toastText() === '', toastText());
      ptr('pointerdown', 40, 40); ptr('pointermove', 60, 40, { ctrlKey: true }); ptr('pointerup', 60, 40); await wait(20);
      check('dragging works again afterwards', red().x === 40 && steps() === n + 1, 'x ' + red().x);
      await wait(3100); clearToast();
      window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }));
      await wait(20);
      check('Chromium\'s harmless ResizeObserver notice shows nothing', toastText() === '', toastText());
      Promise.reject(new Error('test: later')); await wait(30);
      check('an error a few seconds later shows the message again', toastText() === 'Something went wrong', toastText());
    }

    /* ---------- Undo data is packed in a quiet moment, not at the start of the next edit */
    {
      await setup();
      const c = C.makeCanvas(1000, 800), g = C.ctx2d(c), d = g.createImageData(1000, 800);
      for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (i * 2654435761 >>> 24);
      g.putImageData(d, 0, 0);
      C.openLayersDocument(1000, 800, [{ canvas: c, name: 'Noise', x: 0, y: 0 }]); await wait(20);
      const l = () => S.layers[0], full = 1000 * 800 * 4;
      const hash = cv => { const p = C.ctx2d(cv).getImageData(0, 0, cv.width, cv.height).data; let h = 2166136261; for (let i = 0; i < p.length; i += 3) h = Math.imul(h ^ p[i], 16777619) >>> 0; return h + ':' + cv.width; };
      const original = hash(l().canvas);
      const del = x => { S.selected = new Set([l().id]); S.active = l().id; S.sel = { x, y: 100, w: 100, h: 100, mask: new Uint8Array(10000).fill(1) }; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true, cancelable: true })); };
      del(100); del(300); // right after each other
      const before = C.historyBytes();
      await wait(600);
      const after = C.historyBytes();
      check('two quick edits leave packing for a quiet moment', before >= full && after < full / 4, `${(before / 1e6).toFixed(1)} MB then ${(after / 1e6).toFixed(2)} MB`);
      C.undo(); C.undo(); await wait(20);
      check('...and undo still gives back the exact pixels', hash(l().canvas) === original);
      for (let k = 0; k < 10; k++) del(50 + k * 90); // edits that never pause
      const burst = C.historyBytes();
      check('edits without a pause keep at most a few images unpacked', burst <= 5 * full, `${(burst / 1e6).toFixed(1)} MB, one image ${(full / 1e6).toFixed(1)} MB`);
      await wait(600);
      for (let k = 0; k < 10; k++) C.undo();
      await wait(20);
      check('...and undo goes all the way back exactly', hash(l().canvas) === original);
    }

    /* ---------- Layer rows: the PNG for dragging out is made only once a pressed row moves.
     * (No dragstart here: in the desktop app it would start a real system drag.) */
    {
      red = await setup();
      const row = () => document.querySelector(`.layer[data-id="${red().id}"]`);
      const at = el => { const r = el.getBoundingClientRect(); return { clientX: r.left + 20, clientY: r.top + r.height / 2 }; };
      const p = (type, el, o = {}) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, ...at(el), ...o }));
      const before = C.dragOutPrepared();
      p('pointerdown', row()); p('pointerup', row()); await wait(20);
      check('pressing a layer row doesn\'t prepare a PNG', C.dragOutPrepared() === before && before !== red().canvas);
      const r0 = at(row());
      p('pointerdown', row()); p('pointermove', row(), { clientX: r0.clientX + 6, clientY: r0.clientY + 1 }); await wait(20);
      check('...moving it with the button down does', C.dragOutPrepared() === red().canvas);
      p('pointerup', row()); await wait(20);
    }

    /* ---------- Dragging a row that isn't selected selects it (found trying it by hand).
     * The layer is fresh, so its PNG isn't prepared and no system drag starts. */
    {
      red = await setup();
      const paper = S.layers.find(l => l.name === 'Paper');
      S.selected = new Set([paper.id]); S.active = paper.id; C.changed(); await wait(20);
      const row = document.querySelector(`.layer[data-id="${red().id}"]`);
      row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
      check('dragging an unselected row selects it right away', S.selected.size === 1 && S.selected.has(red().id) && row.classList.contains('selected') && row.isConnected, [...S.selected].join(','));
      row.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
      await wait(20);
      const after = document.querySelector(`.layer[data-id="${red().id}"]`);
      check('...and stays selected after the drag', S.active === red().id && after.classList.contains('selected'));
    }

    /* ---------- The eyedropper (I) picks into the color control the options bar shows
     * (a stand-in for the system eyedropper, which needs a real click) */
    {
      const real = window.EyeDropper;
      window.EyeDropper = class { open() { return Promise.resolve({ sRGBHex: '#123456' }); } };
      const pressI = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', code: 'KeyI', bubbles: true, cancelable: true }));
      try {
        await setup();
        S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed(); await wait(20);
        const n = steps(), bg0 = S.artboard.bg;
        clearToast(); pressI(); pressI(); await wait(30); // I again: the system eyedropper
        check('with the artboard options showing, I I (system eyedropper) sets the background', S.artboard.bg === '#123456' && steps() === n + 1 && toastText() === 'Background #123456', `${bg0} → ${S.artboard.bg}, ${toastText()}`);
        C.undo(); await wait(20);
        check('...in one undo step', S.artboard.bg === bg0, String(S.artboard.bg));
        C.setTool('bucket'); C.changed(); await wait(20);
        clearToast(); pressI(); pressI(); await wait(30); // I again: the system eyedropper
        check('with the Paint bucket, I I (system eyedropper) sets the fill color, not the background', S.artboard.bg === bg0 && toastText() === 'Fill color #123456', `${S.artboard.bg}, ${toastText()}`);
        C.setTool('pointer');
      } finally { window.EyeDropper = real; }
    }
  } catch (e) {
    check('the suite ran without an error', false, e && e.stack || String(e));
  }
  S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.changed();
  return results;
};

/* ---------- 6. Shrink to content doesn't keep replaced images alive. Two halves around a garbage
 * collection that run.mjs asks the browser for (HeapProfiler.collectGarbage). */
window.hardeningGcPrepare = async () => {
  const C = window.Cutout, S = C.state, wait = ms => new Promise(r => setTimeout(r, ms));
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, bubbles: true, cancelable: true, ...o }));
  S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
  C.addImageLayer(image(400, 300, '#ffffff'), 'Paper'); await wait(20);
  C.addImageLayer(image(60, 60, '#ff0000'), 'Red', { x: 20, y: 20 }); await wait(20);
  const paper = S.layers.find(l => l.name === 'Paper');
  window.__oldPaper = new WeakRef(paper.canvas);
  C.shrinkToContent(); await wait(20); // remembers the layers' canvases for "already fits"
  const fitted = !!S.sel;
  C.shrinkToContent(); await wait(20);
  const fits = /already fits/.test(document.querySelector('#toast').textContent);
  // Replace the paper's canvas (flip), then let undo shrink the old one to a patch
  S.sel = null; S.selected = new Set([paper.id]); S.active = paper.id; C.changed();
  key('H', { shiftKey: true }); await wait(20);
  C.compactHistory();
  return { fitted, fits, replaced: S.layers.find(l => l.name === 'Paper').canvas !== window.__oldPaper.deref() };
};
window.hardeningGcCheck = () => {
  const r = window.__oldPaper.deref() === undefined;
  delete window.__oldPaper;
  const S = window.Cutout.state; S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; window.Cutout.changed();
  return r;
};
