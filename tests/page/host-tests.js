// Cutout inside a host (the Figma plugin): the hooks a host relies on, with a stand-in host
// (tests/host-stub.js) set before app.js. Run by tests/run.mjs (npm test), which loads the page
// with the stand-in, then reloads it without. Made-up images only. Each check is built so it would
// fail without the host behavior it names (see the notes next to them).
window.hostTests = async () => {
  const C = window.Cutout, S = C.state, H = window.__host, $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const vc = $('#view');
  window.dispatchEvent(new Event('resize')); await wait(50);
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: o.code || (k.length === 1 ? 'Key' + k.toUpperCase() : k), bubbles: true, cancelable: true, ...o }));
  const client = (x, y) => { const r = vc.getBoundingClientRect(), d = devicePixelRatio || 1; return { clientX: r.left + (Math.round(C.view.ox) + x * C.view.s) / d, clientY: r.top + (Math.round(C.view.oy) + y * C.view.s) / d }; };
  const ptr = (type, x, y, o = {}) => vc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, ...client(x, y), ...o }));
  const drag = async (x0, y0, x1, y1) => { ptr('pointerdown', x0, y0); for (let i = 1; i <= 5; i++) ptr('pointermove', x0 + (x1 - x0) * i / 5, y0 + (y1 - y0) * i / 5); ptr('pointerup', x1, y1); await wait(20); };
  const menu = async (x, y, label) => {
    vc.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...client(x, y) })); await wait(20);
    const all = [...document.querySelectorAll('#menu .menu-item')], items = all.map(b => b.getAttribute('aria-label'));
    const item = all.find(b => b.getAttribute('aria-label') === label);
    if (item) { item.click(); await wait(30); } else key('Escape');
    return items;
  };
  const toastText = () => $('#toast').textContent;
  const image = (w, h) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); g.fillStyle = '#1e66f5'; g.fillRect(40, 20, 30, 30); return c; };
  const paste = data => { const dt = new DataTransfer(); for (const [k, v] of Object.entries(data)) dt.setData(k, v); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); };
  const origin = () => { const o = S.artboard.origin; return o ? `${o.x},${o.y} ×${o.sx},${o.sy}` : 'none'; };

  // What the host switched off is gone; what's left works through the host
  check('the Cutout menu is hidden', $('#appMenu').hidden);
  check('the Copy button is hidden', $('.topbar [data-cmd="copy"]').hidden);
  // (without a host these tooltips name the keys, see index.html)
  check('tooltips leave out keys the host keeps', $('[data-cmd="open"]').title === 'Open image' && $('#zoomLabel').title === 'Click for 100%', `${$('[data-cmd="open"]').title} / ${$('#zoomLabel').title}`);
  check('settings come from the host', S.opts.wandTol === 77, String(S.opts.wandTol));
  // (flip the host's theme both ways, so the machine's own theme can't make this pass)
  const themeWas = document.documentElement.dataset.theme;
  H.theme = themeWas === 'dark' ? 'light' : 'dark'; C.applyTheme();
  const flipped = document.documentElement.dataset.theme;
  H.theme = themeWas; C.applyTheme();
  check('the theme comes from the host', flipped !== themeWas && document.documentElement.dataset.theme === themeWas, `${themeWas} → ${flipped}`);
  const lsBefore = localStorage.getItem('cutout.prefs.v1');
  const tol = $('#wandTol'); tol.value = '40'; tol.dispatchEvent(new Event('input', { bubbles: true })); tol.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
  check('settings are saved through the host, not localStorage', H.prefs && H.prefs.wandTol === 40 && localStorage.getItem('cutout.prefs.v1') === lsBefore, H.prefs ? String(H.prefs.wandTol) : 'none');

  // Several layers as the document (the plugin opening a selection): placed, shown at their size,
  // a scaled one keeping its original pixels, hidden ones hidden, nothing to undo
  const big = image(400, 200), small = image(60, 40);
  const opened = C.openLayersDocument(500, 300, [
    { canvas: big, name: 'Photo', x: 10, y: 20, w: 200, h: 100 },
    { canvas: small, name: 'Shape', x: 300, y: 50 },
    { canvas: image(30, 30), name: 'Hidden', x: 0, y: 0, visible: false },
  ]);
  await wait(20);
  const [lp, ls, lh] = opened;
  check('several layers open as the document', S.layers.length === 3 && S.artboard.w === 500 && S.artboard.h === 300 && lp.x === 10 && ls.x === 300, `${S.layers.length} layers`);
  check('a layer shown smaller keeps its original pixels', lp.canvas.width === 200 && lp.src === big && ls.canvas === small && !ls.src);
  check('hidden layers stay hidden, nothing to undo', !lh.visible && $('#btnUndo').disabled && !C.isDirty());
  const ex = C.exportDocument();
  check('exportDocument hands over the original pixels too', ex.layers[0].src === big && ex.layers[1].src === null);

  // A layer the host shows at another size than its 100% (the Figma plugin: a screenshot Figma shows
  // smaller): Original size marks it for the host (which resizes it on Done); its pixels don't change
  const shot = image(300, 200);
  const [lf] = C.openLayersDocument(800, 600, [{ canvas: shot, name: 'Shot', x: 10, y: 20, hostFull: { w: 300, h: 200 } }]);
  C.setTool('pointer'); S.selected = new Set([lf.id]); S.active = lf.id; C.changed(); await wait(20);
  const enabled = !$('#btnOrig').disabled;
  $('#btnOrig').click(); await wait(20);
  let lf2 = S.layers[0];
  check('a layer at another size in the host: Original size is on and marks it, pixels unchanged', enabled && lf2.atFull === true && lf2.canvas === shot && C.exportDocument().layers[0].atFull === true && /on Done/.test($('#toast').textContent), `${lf2.atFull}, ${$('#toast').textContent}`);
  check('...then it is off (already marked)', $('#btnOrig').disabled);
  C.undo(); await wait(20); lf2 = S.layers[0];
  check('...and undo takes the mark back', !lf2.atFull && !$('#btnOrig').disabled && C.exportDocument().layers[0].atFull === false);
  // turned 90°, its 100% turns with it; a size set by hand afterwards drops the mark
  await menu(150, 100, 'Rotate 90° right');
  $('#btnOrig').click(); await wait(20);
  let ex2 = C.exportDocument().layers[0];
  check('...turned 90°: its 100% in the host turns with it', ex2.atFull && ex2.hostFull && ex2.hostFull.w === 200 && ex2.hostFull.h === 300, ex2.hostFull ? `${ex2.hostFull.w} × ${ex2.hostFull.h}` : 'none');
  const lw = $('#lw'); lw.value = '100'; lw.dispatchEvent(new Event('change', { bubbles: true })); await wait(20);
  ex2 = C.exportDocument().layers[0];
  check('...a size set by hand after Original size drops the mark (the button is on again)', !ex2.atFull && !$('#btnOrig').disabled, `${ex2.atFull}, width ${S.layers[0].canvas.width}`);

  // A host picks the document's color space (the Figma plugin: the file's color profile); the view follows
  // (outside a host the view follows the Color profile setting instead)
  if (C.useSpace && C.viewSpace) {
    C.useSpace('display-p3'); const p3 = C.viewSpace();
    C.useSpace('srgb'); const s = C.viewSpace();
    check('a host sets the color space, and the view shows it', p3 === 'display-p3' && s === 'srgb', `${p3} / ${s}`);
  }

  // Opening the host's image: the document, no undo step, nothing unsaved; an earlier history is cleared
  C.addImageLayer(image(30, 30), 'Before'); await wait(10); // leaves an undo step behind
  const base = C.openImageDocument(image(200, 100), 'Card');
  S.artboard.origin = { x: 0, y: 0, sx: 1, sy: 1 };
  await wait(20);
  check('the image is the document', S.layers.length === 1 && S.artboard.w === 200 && S.artboard.h === 100 && S.layers[0] === base);
  check('opening clears undo and leaves nothing unsaved', $('#btnUndo').disabled && !C.isDirty());
  key('z', { ctrlKey: true }); await wait(20);
  check('Undo can’t empty it', S.layers.length === 1 && S.layers[0] === base);
  key('n', { ctrlKey: true }); await wait(20);
  check('New is off', S.layers.length === 1 && S.artboard.w === 200);

  // With a host, an image added to an EMPTY document is a layer, not a new document (without a host
  // the first image would take over the artboard's size)
  S.layers.length = 0; C.changed();
  C.addImageLayer(image(50, 50), 'Extra'); await wait(20);
  check('an image in an emptied document is a layer, artboard kept', S.layers.length === 1 && S.artboard.w === 200 && S.artboard.h === 100 && S.artboard.origin && S.artboard.origin.x === 0, `${S.artboard.w} × ${S.artboard.h}`);
  C.undo(); await wait(20);
  S.layers.splice(0, S.layers.length, base); S.selected = new Set([base.id]); S.active = base.id; C.changed();

  // Where the image's top left is, through artboard changes and undo/redo
  C.setTool('marquee'); await drag(20, 10, 70, 50);
  $('#selMore').click(); await wait(20);
  const moreItems = [...document.querySelectorAll('#menu .menu-item')].map(b => b.getAttribute('aria-label'));
  key('Escape'); await wait(10);
  check('no Save selection as… in the More menu either', !moreItems.includes('Save selection as…') && moreItems.includes('Trim to selection'), moreItems.join(', '));
  const selItems = await menu(40, 30, 'Trim to selection');
  check('no Save selection as… in the selection menu', !selItems.includes('Save selection as…') && selItems.includes('Trim to selection'), `${selItems.length} items`);
  check('Trim to selection moves the origin', S.artboard.w === 50 && S.artboard.origin.x === -20 && S.artboard.origin.y === -10, origin());
  C.undo(); await wait(20);
  check('undo puts the origin back', S.artboard.w === 200 && S.artboard.origin.x === 0 && S.artboard.origin.y === 0, origin());
  C.redo(); await wait(20);
  check('redo moves it again', S.artboard.origin.x === -20 && S.artboard.origin.y === -10, origin());
  C.undo(); await wait(20);
  key('i', { ctrlKey: true, altKey: true, code: 'KeyI' }); await wait(30); // Image size…
  const dlg = $('#dlgImage');
  if (dlg.open) {
    $('#iw').value = '400'; $('#iw').dispatchEvent(new Event('change', { bubbles: true })); await wait(10);
    dlg.querySelector('form').requestSubmit(dlg.querySelector('button[value="ok"]')); await wait(30);
  }
  check('Image size scales the origin', S.artboard.w === 400 && S.artboard.origin.sx === 2 && S.artboard.origin.sy === 2 && S.artboard.origin.x === 0, origin());
  C.undo(); await wait(20);
  check('undo puts its scale back', S.artboard.w === 200 && S.artboard.origin.sx === 1, origin());

  // Layer menu and dragging a layer row: no Save layer as…, and only a private drag type
  C.setTool('pointer'); S.sel = null; S.selected = new Set([base.id]); S.active = base.id; C.changed(); await wait(20);
  // Artboard menu: no Save (the host's Done button ends the session), and no label for a key the
  // host keeps (Ctrl+Alt+I, Ctrl+O). The artboard's own menu needs a click on the artboard with no
  // layer under it (the layers are moved aside for that); outside the artboard there is another menu.
  const ctx = (x, y) => { vc.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...client(x, y) })); return [...document.querySelectorAll('#menu .menu-item')]; };
  const noKey = b => !!b && !b.querySelector('kbd') && !b.hasAttribute('aria-keyshortcuts');
  S.selected = new Set(); S.active = null; S.layers.forEach(l => { l.x += 1000; }); C.changed(); await wait(20);
  const abButtons = ctx(100, 50), abItems = abButtons.map(b => b.getAttribute('aria-label'));
  const imgItem = abButtons.find(b => b.getAttribute('aria-label') === 'Canvas size…');
  key('Escape'); await wait(10);
  const outButtons = ctx(260, 50), openItem = outButtons.find(b => b.getAttribute('aria-label') === 'Open…');
  key('Escape'); S.layers.forEach(l => { l.x -= 1000; }); C.changed(); await wait(20);
  check('no Save in the artboard menu', abItems.includes('Image size…') && !abItems.includes('Save'), abItems.join(' | '));
  check('menus show no key the host keeps (Canvas size, Open)', noKey(imgItem) && noKey(openItem), `${imgItem ? imgItem.textContent : 'no Canvas size'} / ${openItem ? openItem.textContent : 'no Open'}`);
  S.selected = new Set([base.id]); S.active = base.id; C.changed(); await wait(20);
  const layerItems = await menu(100, 50, '');
  check('no Save layer as… in the layer menu', layerItems.length > 0 && !layerItems.includes('Save layer as…'), `${layerItems.length} items`);
  const row = document.querySelector(`.layer[data-id="${base.id}"]`), dt = new DataTransfer();
  if (row) row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
  check('a layer drag carries only a private type', !!row && dt.types.includes('application/x-cutout-layer') && !dt.types.includes('text/uri-list'), row ? dt.types.join(', ') : 'no row');
  if (row) row.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));

  // Copy and paste stay inside Cutout (the next check proves the copy is Cutout's own: the paste
  // event below carries only text, so a layer can only come from Cutout's copy)
  key('c', { ctrlKey: true }); await wait(30);
  check('Copy says it pastes in Cutout only', /^Copied .*Pastes in Cutout only$/.test(toastText()), toastText());
  key('c', { ctrlKey: true, altKey: true, code: 'KeyC' }); await wait(30);
  check('a key the host also acts on does nothing in Cutout (Ctrl+Alt+C)', !$('#dlgCanvas').open);
  if ($('#dlgCanvas').open) $('#dlgCanvas').close('cancel');
  paste({ 'text/plain': 'something else' }); await wait(30);
  check('Ctrl+V pastes Cutout’s own copy, in place', S.layers.length === 2 && S.layers[1].x === 0 && S.layers[1].y === 0, `${S.layers.length} layers`);
  window.dispatchEvent(new Event('blur')); await wait(10);
  paste({ 'text/html': '<meta charset="utf-8"><span data-buffer="(figmeta)abc"></span>' }); await wait(30);
  check('after leaving the window, a Figma copy says how to edit Figma layers (not Cutout’s copy)', /select them in Figma, then open Cutout/.test(toastText()) && S.layers.length === 2, `${toastText()}; ${S.layers.length} layers`);

  // Save hands the document to the host; Save as does nothing
  H.done = null;
  key('s', { ctrlKey: true, shiftKey: true }); await wait(30);
  check('Save as is off', H.done === null && !document.querySelector('dialog[open]'));
  key('s', { ctrlKey: true }); await wait(30);
  const d = H.done;
  check('Save hands the document to the host', !!d && d.artboard.w === 200 && d.layers.length === 2 && d.layers[0].id === base.id && d.layers[0].canvas.width === 200 && !!d.artboard.origin, d ? `${d.layers.length} layers` : 'no call');

  S.layers.length = 0; C.changed(); // nothing unsaved, so the page can reload
  return results;
};
