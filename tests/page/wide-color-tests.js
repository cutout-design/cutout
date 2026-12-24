// Wide color (Display P3) in the app: a phone photo with colors outside sRGB is edited in P3, so they
// aren't clipped and Save keeps the color profile; everything else stays sRGB. Made-up images only
// (an OffscreenCanvas in display-p3). Run by tests/run.mjs (npm test).
window.wideColorTests = async () => {
  const C = window.Cutout, S = C.state, P = window.CutoutPixels, $ = s => document.querySelector(s);
  // OffscreenCanvas, or a plain canvas where there is none (Playwright's WebKit)
  const OC = window.OffscreenCanvas || function (w, h) { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); c.convertToBlob = (o = {}) => new Promise(r => c.toBlob(r, o.type || 'image/png', o.quality)); return c; };
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const note = s => results.push(`      ${s}`);
  const until = async (cond, ms = 5000) => { for (const end = Date.now() + ms; !cond() && Date.now() < end;) await wait(20); return cond(); };
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: o.code || (k.length === 1 ? 'Key' + k.toUpperCase() : k), bubbles: true, cancelable: true, ...o }));
  window.dispatchEvent(new Event('resize')); await wait(50);
  const spaceOf = c => P.ctx2d(c).getContextAttributes().colorSpace;
  const viewSpace = () => C.viewSpace();
  // a pixel of a canvas, read in the given space
  const px = (c, x, y, cs) => [...P.ctx2d(c).getImageData(x, y, 1, 1, { colorSpace: cs }).data.slice(0, 3)].join(',');
  // a pixel of an encoded image, read in the given space
  const blobPx = async (blob, x, y, cs) => {
    const b = await createImageBitmap(blob), k = new OC(b.width, b.height), g = k.getContext('2d', { colorSpace: cs });
    g.drawImage(b, 0, 0);
    return [...g.getImageData(x, y, 1, 1, { colorSpace: cs }).data.slice(0, 3)].join(',');
  };
  const near = (a, b, tol = 2) => { const x = a.split(',').map(Number), y = b.split(',').map(Number); return x.every((v, i) => Math.abs(v - y[i]) <= tol); };
  const pngProfile = b => { // the PNG's color chunk before the pixels, if any
    for (let i = 8; i < b.length - 8;) {
      const len = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0, t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (t === 'iCCP' || t === 'cICP' || t === 'sRGB') return t;
      if (t === 'IDAT') return '';
      i += 12 + len;
    }
    return '';
  };
  const jpegProfile = b => { // an APP2 ICC_PROFILE segment
    for (let i = 2; i < b.length - 4 && b[i] === 0xff;) {
      const m = b[i + 1], len = b[i + 2] << 8 | b[i + 3];
      if (m === 0xe2 && String.fromCharCode(...b.slice(i + 4, i + 15)) === 'ICC_PROFILE') return true;
      if (m === 0xda) return false;
      i += 2 + len;
    }
    return false;
  };
  const bytes = async blob => new Uint8Array(await blob.arrayBuffer());
  const reset = () => { S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed(); };
  const drop = async (blob, name) => {
    const dt = new DataTransfer(); dt.items.add(new File([blob], name, { type: blob.type }));
    const n = S.layers.length;
    $('#stage').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 300, clientY: 300 }));
    await until(() => S.layers.length > n);
  };
  const paste = async blob => {
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'p.png', { type: blob.type }));
    const n = S.layers.length;
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await until(() => S.layers.length > n);
  };
  const top = () => S.layers[S.layers.length - 1];

  // Made-up images: a wide-color photo (P3 red, P3 green, a gray, a white margin) and an sRGB one
  const W = 80, H = 40;
  const p3 = new OC(W, H), pg = p3.getContext('2d', { colorSpace: 'display-p3' });
  pg.fillStyle = '#ffffff'; pg.fillRect(0, 0, W, H);
  pg.fillStyle = 'color(display-p3 1 0 0)'; pg.fillRect(0, 0, 30, 30);
  pg.fillStyle = 'color(display-p3 0 1 0)'; pg.fillRect(30, 0, 20, 30);
  pg.fillStyle = 'color(display-p3 0.5 0.5 0.5)'; pg.fillRect(50, 0, 20, 30);
  const p3Png = await p3.convertToBlob({ type: 'image/png' });
  const s = new OC(W, H), sg = s.getContext('2d');
  for (let x = 0; x < 64; x++) { sg.fillStyle = `rgb(${x * 4},${255 - x * 4},${(x * 37) % 256})`; sg.fillRect(x, 0, 1, H); }
  sg.fillStyle = '#ff0000'; sg.fillRect(64, 0, 16, H);
  const srgbPng = await s.convertToBlob({ type: 'image/png' });
  const srgbRef = [...sg.getImageData(0, 0, W, 1).data];

  // the Cutout menu's entries, opened by a click (close it with a window blur)
  const appMenuItems = () => { $('#appMenu').click(); const m = $('#menu'), out = [...m.querySelectorAll('.menu-sep, .menu-heading, .menu-item')].map(e => ({ text: e.getAttribute('aria-label') || e.textContent, checked: e.getAttribute('aria-checked'), el: e })); return out; };
  const P3RED = '255,0,0', P3GREEN = '0,255,0';
  if (!P.canP3) { // Firefox, WebKit: everything stays sRGB, and adding, undo, redo and New still work
    try {
      key('n', { ctrlKey: true }); await wait(20); reset();
      await drop(p3Png, 'photo.png'); await drop(srgbPng, 'plain.png'); // (drop: Firefox empties synthetic paste data)
      check('without P3 canvases, a vivid photo keeps the document sRGB', P.colorSpace() === 'srgb' && viewSpace() === 'srgb' && S.layers.length === 2, `${P.colorSpace()}, ${S.layers.length} layers`);
      const items = appMenuItems(); window.dispatchEvent(new Event('blur'));
      check('...and the Cutout menu has no Color profile', !items.some(i => i.text === 'Color profile'));
      key('z', { ctrlKey: true }); await wait(30); key('z', { ctrlKey: true, shiftKey: true }); await wait(30);
      key('n', { ctrlKey: true }); await wait(30); key('z', { ctrlKey: true }); await wait(30);
      check('...and undo, redo and New work', S.layers.length === 2 && P.colorSpace() === 'srgb', `${S.layers.length} layers`);
    } catch (e) { check('the suite ran to the end', false, e.message); }
    reset(); key('n', { ctrlKey: true }); await wait(20);
    return results;
  }
  // The status bar's color profile for what goes out (Copy, Save, drag-out)
  const outBefore = S.opts.outSpace, setOut = v => C.setOutSpace(v);
  const outPng = async c => bytes(await new Promise(r => C.forOutput(c).toBlob(r, 'image/png')));
  try {
    // In the Cutout menu: a Color profile group (sRGB, Display P3) with the current one checked; picking sets it
    setOut('srgb');
    let items = appMenuItems();
    const at = items.findIndex(i => i.text === 'Color profile'), group = items.slice(at + 1, at + 3);
    check('the Cutout menu has Color profile: sRGB and Display P3', at > 0 && group.map(i => i.text).join('/') === 'sRGB/Display P3', items.map(i => i.text).join(' | '));
    check('...sRGB checked', group[0] && group[0].checked === 'true' && group[1].checked === 'false');
    group[1].el.click(); await wait(20);
    check('...picking Display P3 sets it and remembers it', S.opts.outSpace === 'display-p3' && JSON.parse(localStorage.getItem('cutout.prefs.v1')).outSpace === 'display-p3');
    items = appMenuItems(); window.dispatchEvent(new Event('blur'));
    check('...and shows it checked next time', items.find(i => i.text === 'Display P3').checked === 'true');
    check('the status bar has no picker', !document.querySelector('.statusbar select'));
    setOut('srgb');
    // ---- an ordinary sRGB image: nothing changes
    reset(); key('n', { ctrlKey: true }); await wait(20);
    await drop(srgbPng, 'plain.png');
    check('an sRGB image keeps the document in sRGB', P.colorSpace() === 'srgb' && spaceOf(top().canvas) === 'srgb', P.colorSpace());
    const got = [...P.ctx2d(top().canvas).getImageData(0, 0, W, 1).data];
    check('...with every pixel exact', got.every((v, i) => v === srgbRef[i]));
    check('...and the view in sRGB', viewSpace() === 'srgb', viewSpace());
    const plainOut = await C.artboardBlob('image/png');
    check('...and saves exactly, without a P3 profile', pngProfile(await bytes(plainOut)) !== 'iCCP' && (await blobPx(plainOut, 70, 5, 'srgb')) === '255,0,0');
    // sRGB document, Display P3 out (for a Figma file set to Display P3): same colors, P3 numbers
    setOut('display-p3');
    const p3Out = await C.artboardBlob('image/png'), sr = srgbRef.slice(40, 43).join(',');
    check('Display P3 out: an sRGB document saves with a P3 profile', pngProfile(await bytes(p3Out)) === 'iCCP');
    check('...showing the same colors', near(await blobPx(p3Out, 70, 5, 'srgb'), '255,0,0', 1) && near(await blobPx(p3Out, 10, 5, 'srgb'), sr, 1), await blobPx(p3Out, 10, 5, 'srgb'));
    check('...as P3 numbers (sRGB red is 234,51,35 in P3)', near(await blobPx(p3Out, 70, 5, 'display-p3'), '234,51,35', 1), await blobPx(p3Out, 70, 5, 'display-p3'));
    check('...and the view stays sRGB (nothing wider to show)', viewSpace() === 'srgb', viewSpace());

    // ---- a wide-color image into an empty document, sRGB out (the default)
    setOut('srgb');
    key('n', { ctrlKey: true }); await wait(20);
    await drop(p3Png, 'photo.png');
    const L = top();
    check('a P3 image puts the document in Display P3', P.colorSpace() === 'display-p3', P.colorSpace());
    check('...its layer is a P3 canvas', spaceOf(L.canvas) === 'display-p3', spaceOf(L.canvas));
    check('...P3 red is kept', px(L.canvas, 5, 5, 'display-p3') === P3RED, px(L.canvas, 5, 5, 'display-p3'));
    check('...P3 green is kept', px(L.canvas, 35, 5, 'display-p3') === P3GREEN, px(L.canvas, 35, 5, 'display-p3'));
    check('sRGB out: the view shows what goes out (sRGB)', viewSpace() === 'srgb', viewSpace());
    const sOut = await C.artboardBlob('image/png'), sb = await bytes(sOut);
    check('...Save gives sRGB, no P3 profile', pngProfile(sb) !== 'iCCP', pngProfile(sb) || 'none');
    check('...with P3 red clipped to sRGB red', (await blobPx(sOut, 5, 5, 'srgb')) === '255,0,0' && near(await blobPx(sOut, 35, 5, 'srgb'), '0,255,0', 2), await blobPx(sOut, 35, 5, 'srgb'));
    check('...and the "before" colors exact in sRGB', near(await blobPx(sOut, 55, 5, 'srgb'), '128,128,128', 2), await blobPx(sOut, 55, 5, 'srgb'));
    const dragS = await outPng(L.canvas);
    check('...drag-out PNG is sRGB too', pngProfile(dragS) !== 'iCCP');
    check('...while the document keeps P3 red', px(L.canvas, 5, 5, 'display-p3') === P3RED);
    setOut('display-p3');
    check('Display P3 out: the view follows (P3 canvas)', viewSpace() === 'display-p3', viewSpace());

    // ---- Save PNG and JPEG
    const png = await C.artboardBlob('image/png'), pb = await bytes(png);
    check('saved PNG has a color profile', pngProfile(pb) === 'iCCP', pngProfile(pb) || 'none');
    check('saved PNG keeps P3 red', (await blobPx(png, 5, 5, 'display-p3')) === P3RED, await blobPx(png, 5, 5, 'display-p3'));
    const jpg = await C.artboardBlob('image/jpeg'), jb = await bytes(jpg);
    check('saved JPEG has a color profile', jpegProfile(jb));
    const jr = await blobPx(jpg, 5, 5, 'display-p3');
    check('saved JPEG keeps P3 red (within JPEG loss)', near(jr, P3RED, 6), jr);

    // ---- Delete, undo patches
    S.sel = { x: 10, y: 10, w: 5, h: 5, mask: new Uint8Array(25).fill(1) }; C.changed();
    key('Delete'); await wait(30);
    check('Delete keeps the P3 red around it', px(top().canvas, 5, 5, 'display-p3') === P3RED && spaceOf(top().canvas) === 'display-p3');
    C.compactHistory(); key('z', { ctrlKey: true }); await wait(30);
    check('undo (rebuilt from a patch) is exact P3', px(top().canvas, 12, 12, 'display-p3') === P3RED && spaceOf(top().canvas) === 'display-p3', px(top().canvas, 12, 12, 'display-p3'));

    // ---- Fill with color: the color picked is sRGB, painted as that color (not P3's more vivid red)
    S.sel = { x: 60, y: 32, w: 6, h: 6, mask: new Uint8Array(36).fill(1) }; S.opts.color = '#ff0000'; C.changed();
    key('Backspace', { altKey: true }); await wait(30);
    const f = px(top().canvas, 62, 34, 'srgb');
    check('Fill with color #ff0000 is sRGB red', near(f, '255,0,0', 1), f);
    check('...not P3 red', !near(px(top().canvas, 62, 34, 'display-p3'), P3RED, 3), px(top().canvas, 62, 34, 'display-p3'));
    const sc = C.sampleColor(5, 5);
    check('eyedropper reads P3 red as the nearest sRGB color', sc && sc.hex.toLowerCase() === '#ff0000', sc && sc.hex);

    // ---- Smart fill (raw data to the worker and back)
    S.sel = { x: 8, y: 8, w: 6, h: 6, mask: new Uint8Array(36).fill(1) }; C.changed();
    key('Backspace', { shiftKey: true });
    const before = top().canvas;
    await until(() => top().canvas !== before, 8000);
    check('Smart fill inside P3 red stays P3 red', px(top().canvas, 10, 10, 'display-p3') === P3RED && spaceOf(top().canvas) === 'display-p3', px(top().canvas, 10, 10, 'display-p3'));

    // ---- a later sRGB image is converted into P3, looking the same
    await paste(srgbPng);
    check('a later sRGB paste becomes a P3 layer', spaceOf(top().canvas) === 'display-p3');
    const g0 = px(top().canvas, 70, 5, 'srgb');
    check('...that still reads as its sRGB colors', near(g0, '255,0,0', 1) && near(px(top().canvas, 10, 5, 'srgb'), srgbRef.slice(40, 43).join(','), 1), g0);
    check('...and the document stays P3', P.colorSpace() === 'display-p3');

    // ---- drag-out data (the photo layer)
    const photo = S.layers[0];
    const durl = C.forOutput(photo.canvas).toDataURL('image/png'), db = Uint8Array.from(atob(durl.split(',')[1]), c => c.charCodeAt(0));
    check('drag-out PNG (data URL) has a color profile', pngProfile(db) === 'iCCP', pngProfile(db) || 'none');
    const dblob = await P.canvasToBlob(C.forOutput(photo.canvas), 'image/png');
    check('drag-out PNG file keeps P3 red', (await blobPx(dblob, 5, 5, 'display-p3')) === P3RED, await blobPx(dblob, 5, 5, 'display-p3'));

    // ---- Copy (system clipboard): what the Electron clipboard does with a P3 PNG
    if (window.cutoutNative) {
      S.sel = null; S.selected = new Set([photo.id]); S.active = photo.id; C.changed();
      $('#toast').textContent = '';
      key('c', { ctrlKey: true });
      await until(() => /^Copied/.test($('#toast').textContent));
      await wait(300);
      const clip = await window.cutoutNative.readClipboard();
      if (clip.png) {
        const cb = new Uint8Array(clip.png), blob = new Blob([cb], { type: 'image/png' });
        const red = await blobPx(blob, 5, 5, 'display-p3'), redS = await blobPx(blob, 5, 5, 'srgb');
        note(`clipboard PNG after Copy: profile ${pngProfile(cb) || 'none'}, red P3 ${red}, red sRGB ${redS}`);
        check('Copy puts an image on the clipboard', true);
        // copied with Display P3 out, pasted after switching to sRGB: still Cutout's own copy, back in place
        setOut('srgb');
        const n = S.layers.length, had = new Set(S.layers.map(l => l.id)), added = () => S.layers.find(l => !had.has(l.id));
        await paste(blob);
        const back = added();
        check('a copy made with one setting pastes back in place after switching', S.layers.length === n + 1 && back.x === photo.x && back.y === photo.y && px(back.canvas, 5, 5, 'display-p3') === P3RED, `${back.x},${back.y} ${px(back.canvas, 5, 5, 'display-p3')}`);
        // and the other way: copied as sRGB (clipped), pasted with Display P3 out, keeps the full colors
        S.sel = null; S.selected = new Set([photo.id]); S.active = photo.id; C.changed();
        $('#toast').textContent = ''; key('c', { ctrlKey: true });
        await until(() => /^Copied/.test($('#toast').textContent)); await wait(300);
        const clipS = await window.cutoutNative.readClipboard();
        setOut('display-p3');
        const m = S.layers.length; had.clear(); S.layers.forEach(l => had.add(l.id));
        await paste(new Blob([new Uint8Array(clipS.png)], { type: 'image/png' }));
        const back2 = added();
        check('...and the other way, keeping the full colors', S.layers.length === m + 1 && back2.x === photo.x && px(back2.canvas, 5, 5, 'display-p3') === P3RED, `${back2.x},${back2.y} ${px(back2.canvas, 5, 5, 'display-p3')}`);
        // pasting it back into Cutout (as Figma would: a PNG off the clipboard)
        key('n', { ctrlKey: true }); await wait(20);
        await paste(blob);
        note(`pasted back into an empty document: ${P.colorSpace()}, red P3 ${px(top().canvas, 5, 5, 'display-p3')}`);
      } else note('clipboard after Copy: no PNG');
    }

    // ---- New goes back to sRGB; undo brings P3 back
    key('n', { ctrlKey: true }); await wait(20);
    await drop(p3Png, 'photo.png');
    key('n', { ctrlKey: true }); await wait(20);
    check('New goes back to sRGB', P.colorSpace() === 'srgb' && viewSpace() === 'srgb', `${P.colorSpace()}, view ${viewSpace()}`);
    key('z', { ctrlKey: true }); await wait(30);
    check('undoing New brings back the P3 document', P.colorSpace() === 'display-p3' && viewSpace() === 'display-p3' && px(top().canvas, 5, 5, 'display-p3') === P3RED, `${P.colorSpace()}, ${px(top().canvas, 5, 5, 'display-p3')}`);
    key('z', { ctrlKey: true }); await wait(30);
    check('undoing the first image leaves an empty sRGB document', !S.layers.length && P.colorSpace() === 'srgb', `${S.layers.length} layers, ${P.colorSpace()}`);
    key('z', { ctrlKey: true, shiftKey: true }); await wait(30);
    check('redo brings the P3 image back', P.colorSpace() === 'display-p3' && px(top().canvas, 5, 5, 'display-p3') === P3RED);
  } catch (e) {
    check('the suite ran to the end', false, e.message);
  } finally {
    reset(); key('n', { ctrlKey: true }); await wait(20);
    setOut(outBefore);
  }
  check('afterwards the app is back in sRGB', P.colorSpace() === 'srgb' && viewSpace() === 'srgb', `${P.colorSpace()}, view ${viewSpace()}`);
  return results;
};
