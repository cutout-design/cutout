// The Figma plugin's window (figma-plugin/dist/ui.html, built by figma-plugin/build.mjs), without
// Figma: tests/run.mjs opens the built window in the test app, and this suite plays Figma's part. It
// sends the messages code.js would send (open / openLayers, with made-up images) and checks what the
// window sends back on Done or Cancel. Outside Figma, parent is the window itself, so those replies
// arrive here as message events. The placement in Figma itself is checked by the placement tests
// (figma-plugin/src/tests.js), which need Figma.
window.pluginTests = async () => {
  const C = window.Cutout, S = C.state, $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const sent = [];
  addEventListener('message', e => { const m = e.data && e.data.pluginMessage; if (m && m.type !== 'open' && m.type !== 'openLayers') sent.push(m); });
  const last = type => [...sent].reverse().find(m => m.type === type);
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: o.code || (k.length === 1 ? 'Key' + k.toUpperCase() : k), bubbles: true, cancelable: true, ...o }));
  const done = async () => { sent.length = 0; key('s', { ctrlKey: true }); for (let i = 0; i < 40 && !sent.some(m => m.type === 'done' || m.type === 'doneLayers' || m.type === 'cancel') && !$('dialog[open]'); i++) await wait(50); };
  const fromFigma = async msg => { postMessage({ pluginMessage: msg }, '*'); for (let i = 0; i < 40 && !(S.layers.length && S.layers[0].name === (msg.name || msg.layers?.[0].name)); i++) await wait(50); await wait(50); };
  const selectAll = () => { S.sel = null; S.selected = new Set(S.layers.map(l => l.id)); S.active = S.layers[S.layers.length - 1].id; C.changed(); };
  // A PNG with exactly these numbers (an sRGB canvas keeps them as they are)
  const png = async (w, h, paint) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d'));
    return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
  };
  // The numbers in a PNG as they are (no color conversion, the way Figma reads images)
  const numbers = async (bytes, x, y) => {
    const b = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
    const g = c.getContext('2d', { colorSpace: 'srgb' }); g.drawImage(b, 0, 0);
    return [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join(',');
  };
  // A PNG tagged Display P3 holding these numbers (a P3 canvas keeps them and embeds its profile):
  // decoding it with color conversion would change them, so it shows whether the plugin keeps them
  const p3png = async (w, h) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { colorSpace: 'display-p3' }), d = new ImageData(w, h, { colorSpace: 'display-p3' });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.data.set(x < w / 4 ? [20, 90, 220, 255] : [200, 30, 40, 255], (y * w + x) * 4);
    g.putImageData(d, 0, 0);
    return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
  };
  const converted = async (bytes, x, y) => { // (what a decoder that converts colors would make of it)
    const b = await createImageBitmap(new Blob([bytes]));
    const c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
    const g = c.getContext('2d', { colorSpace: 'srgb' }); g.drawImage(b, 0, 0);
    return [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join(',');
  };
  const P_at = (c, x, y) => [...c.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3).join(',');
  const picture = (w, h) => g => { g.fillStyle = 'rgb(200,30,40)'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgb(20,90,220)'; g.fillRect(0, 0, w / 4, h); };

  try {
    // The window is Cutout's, with what has no meaning in Figma left out
    const buttons = [...document.querySelectorAll('.topbar button')].map(b => b.textContent.trim());
    check('Cutout runs as the plugin: Done and Cancel, no Cutout menu, no Copy button', buttons.includes('Done') && buttons.includes('Cancel') && $('#appMenu').hidden && $('.topbar [data-cmd="copy"]').hidden, buttons.join(', '));

    // One image layer: opened as the document
    await fromFigma({ type: 'open', bytes: await png(120, 80, picture(120, 80)), width: 120, height: 80, name: 'Photo', nodeId: '1:1', profile: 'SRGB' });
    check('an image opens as the document, in sRGB for an sRGB file', S.layers.length === 1 && S.artboard.w === 120 && S.artboard.h === 80 && C.viewSpace() === 'srgb', `${S.layers.length} layers, ${S.artboard.w} × ${S.artboard.h}, ${C.viewSpace()}`);
    await done();
    check('Done without a change sends nothing back', !!last('cancel') && !last('done'), sent.map(m => m.type).join());
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50); // flip: the blue band moves to the right
    await done();
    let d = last('done');
    check('an edit sends the image back to its layer, as a PNG', !!d && d.nodeId === '1:1' && !!d.base && d.base.bytes[0] === 0x89 && d.layers.length === 0, d ? `${d.layers.length} new layers` : sent.map(m => m.type).join());
    check('...with the edit in it and every number kept', !!d && await numbers(d.base.bytes, 119, 40) === '20,90,220' && await numbers(d.base.bytes, 10, 40) === '200,30,40', d ? `${await numbers(d.base.bytes, 119, 40)} / ${await numbers(d.base.bytes, 10, 40)}` : '');

    // A Display P3 file: opened, shown and handed back in Display P3, with the image's numbers as they are
    await fromFigma({ type: 'open', bytes: await png(120, 80, picture(120, 80)), width: 120, height: 80, name: 'P3 photo', nodeId: '1:2', profile: 'DISPLAY_P3' });
    const p3 = [...C.ctx2d(S.layers[0].canvas).getImageData(100, 40, 1, 1, { colorSpace: 'display-p3' }).data].slice(0, 3).join(',');
    check('in a Display P3 file the document and the view are Display P3, numbers as they are', C.viewSpace() === 'display-p3' && p3 === '200,30,40', `${C.viewSpace()}, ${p3}`);
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    d = last('done');
    check('...and its numbers go back unchanged', !!d && await numbers(d.base.bytes, 10, 40) === '200,30,40' && await numbers(d.base.bytes, 119, 40) === '20,90,220', d ? await numbers(d.base.bytes, 10, 40) : sent.map(m => m.type).join());

    // A photo that carries a Display P3 profile: Figma uses its numbers as they are, in the file's space,
    // so in both kinds of file the plugin must read and return them unchanged, not color-converted
    const tagged = await p3png(120, 80);
    check('(the test image carries a Display P3 profile: converting changes its numbers)', await converted(tagged, 100, 40) !== '200,30,40' && await numbers(tagged, 100, 40) === '200,30,40', await converted(tagged, 100, 40));
    for (const profile of ['SRGB', 'DISPLAY_P3']) {
      await fromFigma({ type: 'open', bytes: tagged, width: 120, height: 80, name: 'Tagged ' + profile, nodeId: '1:5', profile });
      const space = profile === 'SRGB' ? 'srgb' : 'display-p3';
      const opened = [...C.ctx2d(S.layers[0].canvas).getImageData(100, 40, 1, 1, { colorSpace: space }).data].slice(0, 3).join(',');
      selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
      await done();
      d = last('done');
      const back = d ? await numbers(d.base.bytes, 10, 40) : 'no done';
      check(`a Display P3-tagged photo in ${profile === 'SRGB' ? 'an sRGB' : 'a Display P3'} file: numbers read and returned unchanged`, opened === '200,30,40' && back === '200,30,40', `opened ${opened}, back ${back}`);
    }

    // If the original layer was deleted (say, duplicated first), the bottom visible layer goes back
    await fromFigma({ type: 'open', bytes: await png(120, 80, picture(120, 80)), width: 120, height: 80, name: 'Card', nodeId: '1:3', profile: 'SRGB' });
    S.layers.push(Object.assign({}, S.layers[0], { id: 9999, name: 'Card copy' })); S.layers.shift(); C.changed(); // a copy stays, the original is gone
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    d = last('done');
    check('Done with the original layer deleted uses the bottom layer', !!d && d.nodeId === '1:3' && !!d.base, d ? 'done' : sent.map(m => m.type).join() || ($('dialog[open] .note') || {}).textContent);

    // Several layers, flattened (Ctrl+E): both opened layers go, one new layer comes
    const layer = async (nodeId, name, x, index) => ({ nodeId, name, kind: 'render', bytes: await png(80, 60, picture(80, 60)), rect: { x, y: 0, w: 40, h: 30 }, index, px: null, tagged: false, w: 40, h: 30 });
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 100, h: 30 }, parentId: '0:1', layers: [await layer('2:1', 'A', 0, 0), await layer('2:2', 'B', 60, 1)], profile: 'SRGB' });
    check('several layers open as one document, at 2×', S.layers.length === 2 && S.artboard.w === 200 && S.artboard.h === 60, `${S.layers.length} layers, ${S.artboard.w} × ${S.artboard.h}`);
    await done();
    check('Done without a change sends nothing back', !!last('cancel') && !last('doneLayers'));
    selectAll(); key('e', { ctrlKey: true }); await wait(50);
    await done();
    const dl = last('doneLayers');
    check('Flatten: both layers removed, one image added in their place', !!dl && dl.ops.length === 2 && dl.ops.every(o => o.action === 'remove') && dl.added.length === 1 && dl.added[0].bytes[0] === 0x89 && dl.order.length === 1 && dl.order[0].startsWith('new:') && (dl.added[0].from || []).sort().join() === '2:1,2:2',
      dl ? `${dl.ops.map(o => o.action).join()}; ${dl.added.length} added` : sent.map(m => m.type).join());

    // One rendered object (a sticky, a text…): Flatten alone makes it an image on Done, pixels unchanged
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 40, h: 30 }, parentId: '0:1', layers: [await layer('2:3', 'Sticky', 0, 0)], profile: 'SRGB' });
    selectAll(); await wait(20);
    const flatOn = !$('#btnFlatten').disabled;
    key('e', { ctrlKey: true }); await wait(50);
    const flatOff = $('#btnFlatten').disabled, flatSaid = $('#toast').textContent;
    key('e', { ctrlKey: true }); await wait(30);
    const againSaid = $('#toast').textContent;
    await done();
    let dl1 = last('doneLayers'), op1 = dl1 && dl1.ops[0];
    check('Flatten on one rendered object: Flattened, then Already an image; it goes back as an image, its pixels unchanged', flatOn && flatOff && flatSaid === 'Flattened' && againSaid === 'Already an image' && !!op1 && op1.action === 'replace' && op1.bytes && op1.bytes[0] === 0x89 && op1.w === 80 && await numbers(op1.bytes, 5, 30) === '20,90,220',
      op1 ? `${op1.action}, button on ${flatOn} then ${flatOff}, said ${flatSaid} / ${againSaid}` : sent.map(m => m.type).join());
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 40, h: 30 }, parentId: '0:1', layers: [await layer('2:4', 'Shape', 0, 0)], profile: 'SRGB' });
    selectAll(); key('e', { ctrlKey: true }); await wait(50);
    key('z', { ctrlKey: true }); await wait(50);
    await done();
    check('...undone, it stays what it is (Done changes nothing)', !!last('cancel') && !last('doneLayers') && !$('#btnFlatten').disabled, sent.map(m => m.type).join());
    // A FigJam object pictured with an empty margin around it (layers.js framedPicture): the margin is
    // trimmed off, and its place in Figma follows (what goes back on Done)
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 40, h: 30 }, parentId: '0:1', profile: 'SRGB',
      layers: [{ nodeId: '2:5', name: 'Circle', kind: 'render', framed: true, bytes: await png(80, 60, g => { g.fillStyle = 'rgb(200,30,40)'; g.fillRect(20, 15, 30, 20); g.fillStyle = 'rgb(20,90,220)'; g.fillRect(20, 15, 8, 20); }), rect: { x: 0, y: 0, w: 40, h: 30 }, index: 0, px: null, tagged: false, w: 40, h: 30 }] });
    const fl = S.layers[0], trimmedOk = fl.canvas.width === 30 && fl.canvas.height === 20 && fl.x === 0 && fl.y === 0 && S.artboard.w === 30 && S.artboard.h === 20;
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    const dlf = last('doneLayers'), opf = dlf && dlf.ops[0];
    check('a FigJam object opened with a margin: the margin is trimmed, layer and artboard, and its Figma place follows', trimmedOk && !!opf && opf.opened.rect.x === 10 && opf.opened.rect.y === 7.5 && opf.opened.rect.w === 15 && opf.opened.rect.h === 10 && opf.action === 'replace' && opf.w === 30 && dlf.union.x === 10 && dlf.union.w === 15,
      `layer ${fl.canvas.width} × ${fl.canvas.height} at ${fl.x}, ${fl.y}, artboard ${S.artboard.w} × ${S.artboard.h}; ${opf ? JSON.stringify(opf.opened.rect) + ' ' + opf.action + ', union ' + JSON.stringify(dlf.union) : sent.map(m => m.type).join()}`);

    // A FigJam object pictured twice (layers.js boxPictures): all of it (a sticky's shadow, 10 px left of
    // its box and 2 px above) and cropped to its box; the window finds the box picture in the whole one,
    // so the layer is the whole picture and its Figma place is 5, 1 board px before the box
    const sticky = g => { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 0, 60, 50); g.fillStyle = 'rgb(250,220,90)'; g.fillRect(10, 2, 40, 40); g.fillStyle = 'rgb(20,90,220)'; g.fillRect(10, 2, 6, 40); };
    const boxOnly = g => { g.fillStyle = 'rgb(250,220,90)'; g.fillRect(0, 0, 40, 40); g.fillStyle = 'rgb(20,90,220)'; g.fillRect(0, 0, 6, 40); };
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 10, y: 0, w: 40, h: 40 }, parentId: '0:1', profile: 'SRGB',
      layers: [{ nodeId: '2:6', name: 'Note', kind: 'render', framed: true, bytes: await png(60, 50, sticky), boxBytes: await png(40, 40, boxOnly), box: { x: 20, y: 10, width: 20, height: 20 }, rect: { x: 10, y: 0, w: 40, h: 40 }, index: 0, px: null, tagged: false, w: 20, h: 20 }] });
    const bl = S.layers[0], boxOk = bl.canvas.width === 60 && bl.canvas.height === 50 && S.artboard.w === 60 && S.artboard.h === 50 && P_at(bl.canvas, 12, 20) === '20,90,220';
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    const dlb = last('doneLayers'), opb = dlb && dlb.ops[0];
    check('a FigJam object pictured twice: placed where its box picture is found, nothing else around it', boxOk && !!opb && opb.opened.rect.x === 15 && opb.opened.rect.y === 9 && opb.opened.rect.w === 30 && opb.opened.rect.h === 25 && !opb.opened.boxBytes,
      `layer ${bl.canvas.width} × ${bl.canvas.height}, artboard ${S.artboard.w} × ${S.artboard.h}, ${P_at(bl.canvas, 12, 20)}; ${opb ? JSON.stringify(opb.opened.rect) : sent.map(m => m.type).join()}`);

    // ...quickly, even for big flat-colored objects (nearly every position looks right inside them): a
    // 1600 × 900 table at 2× with an 8 px outline, and a sticky whose shadow sits 20 px left and 4 px above
    const flatPair = (bw, bh, ox, oy, extraW, extraH, inner) => {
      const c = document.createElement('canvas'); c.width = bw + extraW; c.height = bh + extraH;
      const g = c.getContext('2d'); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = 'rgb(120,120,130)'; g.fillRect(ox - 4, oy - 4, bw + 8, bh + 8); g.fillStyle = inner; g.fillRect(ox, oy, bw, bh);
      const b = document.createElement('canvas'); b.width = bw; b.height = bh; b.getContext('2d').drawImage(c, -ox, -oy);
      return { c, b };
    };
    const timed = [];
    for (const [bw, bh, ox, oy, ew, eh] of [[3200, 1800, 8, 8, 16, 16], [480, 480, 20, 4, 40, 40], [1600, 1200, 30, 2, 60, 70]]) {
      const { c, b } = flatPair(bw, bh, ox, oy, ew, eh, 'rgb(255,255,255)');
      const t0 = performance.now(), got = window.CutoutHost.findInside(b, c), ms = Math.round(performance.now() - t0);
      timed.push({ ok: got.x === ox && got.y === oy, ms, s: `${bw}×${bh}: ${got.x},${got.y} in ${ms} ms` });
    }
    { // nothing tells positions apart (an outline the color of the fill): centered, not top left
      const c = document.createElement('canvas'); c.width = 520; c.height = 520; c.getContext('2d').fillStyle = 'rgb(255,220,90)'; c.getContext('2d').fillRect(0, 0, 520, 520);
      const b = document.createElement('canvas'); b.width = 480; b.height = 480; b.getContext('2d').drawImage(c, -20, -20);
      const got = window.CutoutHost.findInside(b, c);
      timed.push({ ok: got.x === 20 && got.y === 20, ms: 0, s: `solid: ${got.x},${got.y}` });
    }
    check('...found in big flat-colored objects too, each in well under a second', timed.every(t => t.ok && t.ms < 400), timed.map(t => t.s).join(' / '));

    // A photo is already pixels: Flatten stays off for it alone
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 120, h: 80 }, parentId: '0:1', layers: [{ nodeId: '3:9', name: 'Photo', kind: 'image', bytes: await png(240, 160, picture(240, 160)), rect: { x: 0, y: 0, w: 120, h: 80 }, index: 0, px: { width: 240, height: 160 }, tagged: false, density: 2, w: 120, h: 80 }], profile: 'SRGB' });
    selectAll(); await wait(20);
    const photoOff = $('#btnFlatten').disabled;
    key('e', { ctrlKey: true }); await wait(30);
    check('...and stays off for a photo on its own (Ctrl+E: Already an image)', photoOff && $('#toast').textContent === 'Already an image', $('#toast').textContent);

    // A screenshot Figma shows at half its size (240 × 160 pixels at 120 × 80), opened at its own pixels
    // (k = 2, as code.js asks for it). Original size marks it; Done resizes the Figma layer to 100% (one image
    // pixel per Figma pixel, Restore Image Dimensions in Figma), top left kept, nothing uploaded
    const shot = { nodeId: '3:1', name: 'Screenshot', kind: 'image', bytes: await png(240, 160, picture(240, 160)), rect: { x: 0, y: 0, w: 120, h: 80 }, index: 0, px: { width: 240, height: 160 }, tagged: false, density: 1, w: 120, h: 80 };
    const openShot = async (extra = {}) => fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 120, h: 80 }, parentId: '0:1', layers: [{ ...shot, ...extra }], profile: 'SRGB' });
    await openShot();
    selectAll(); await wait(20);
    const shown = `${S.layers[0].canvas.width} × ${S.layers[0].canvas.height}`, origOn = !$('#btnOrig').disabled;
    $('#btnOrig').click(); await wait(20);
    check('a screenshot shown smaller in Figma opens at its own pixels; Original size marks it', shown === '240 × 160' && origOn && S.layers[0].canvas.width === 240 && /240 × 160 on Done/.test($('#toast').textContent), `shown ${shown}, ${$('#toast').textContent}`);
    await done();
    let dl2 = last('doneLayers'), op = dl2 && dl2.ops[0];
    check('...and Done only resizes the Figma layer, to its pixels at 100%', !!op && op.action === 'resize' && op.w / dl2.k === 240 && op.h / dl2.k === 160 && op.x === 0 && op.y === 0 && !op.bytes, op ? `${op.action} ${op.w / dl2.k} × ${op.h / dl2.k} at ${op.x}, ${op.y}` : sent.map(m => m.type).join());

    // Edited without Original size: every pixel goes back, and the Figma layer keeps its size
    await openShot({ name: 'Edited only' });
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    dl2 = last('doneLayers'); op = dl2 && dl2.ops[0];
    check('a resized screenshot edited without Original size: all its pixels go back, size kept', !!op && op.action === 'image' && op.w / dl2.k === 120 && await numbers(op.bytes, 239, 80) === '20,90,220' && (await createImageBitmap(new Blob([op.bytes]))).width === 240, op ? `${op.action}, ${op.w / dl2.k} wide` : sent.map(m => m.type).join());

    // Original size and an edit: its pixels at 100%, one per Figma pixel
    await openShot({ name: 'Both' });
    selectAll(); $('#btnOrig').click(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    dl2 = last('doneLayers'); op = dl2 && dl2.ops[0];
    check('...Original size and an edit: its pixels, the layer at 100%', !!op && op.action === 'image' && op.density === 1 && op.w / dl2.k === 240 && (await createImageBitmap(new Blob([op.bytes]))).width === 240, op ? `${op.action}, density ${op.density}, ${op.w / dl2.k} wide` : sent.map(m => m.type).join());

    // Turned 90° and Original size: 100% turns with it (160 × 240), its pixels one per Figma pixel
    await openShot({ name: 'Turned' });
    selectAll();
    { const vc = $('#view'), r = vc.getBoundingClientRect(); vc.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); await wait(30);
      const item = [...document.querySelectorAll('#menu .menu-item')].find(b => b.getAttribute('aria-label') === 'Rotate 90° right'); if (item) item.click(); else key('Escape'); await wait(30); }
    selectAll(); $('#btnOrig').click(); await wait(20);
    await done();
    dl2 = last('doneLayers'); op = dl2 && dl2.ops[0];
    check('...turned 90° then Original size: the layer at its turned 100%, one pixel per Figma pixel', !!op && op.action === 'image' && op.w / dl2.k === 160 && op.h / dl2.k === 240 && op.density === 1, op ? `${op.action} ${op.w / dl2.k} × ${op.h / dl2.k}, density ${op.density}` : sent.map(m => m.type).join());

    // A bitmap the plugin made at 2 pixels per Figma pixel: its 100% is half its pixels
    await openShot({ name: 'Made by Cutout', tagged: true, density: 2, rect: { x: 0, y: 0, w: 60, h: 40 } });
    selectAll(); $('#btnOrig').click(); await wait(20);
    await done();
    dl2 = last('doneLayers'); op = dl2 && dl2.ops[0];
    check('...a bitmap Cutout made goes to its own 100% (its tagged density)', !!op && op.action === 'resize' && op.w / dl2.k === 120, op ? `${op.action} ${op.w / dl2.k}` : sent.map(m => m.type).join());

    // Only resized, a big image asks nothing: its pixels aren't uploaded
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 1200, h: 800 }, parentId: '0:1', layers: [{ ...shot, name: 'Big', bytes: await png(2400, 1600, picture(2400, 1600)), px: { width: 2400, height: 1600 }, rect: { x: 0, y: 0, w: 1200, h: 800 } }], profile: 'SRGB' });
    selectAll(); $('#btnOrig').click(); await wait(20);
    await done();
    dl2 = last('doneLayers'); op = dl2 && dl2.ops[0];
    check('Original size on a big image: Done resizes it without asking to scale down', !$('dialog[open]') && !!op && op.action === 'resize' && op.w / dl2.k === 2400, op ? `${op.action} ${op.w / dl2.k}` : (($('dialog[open] .note') || {}).textContent || sent.map(m => m.type).join()));
    if ($('dialog[open]')) { $('dialog[open]').close('no'); await wait(50); }

    // Figma takes at most 4096 px a side: Done asks first
    await fromFigma({ type: 'open', bytes: await png(4200, 8, picture(4200, 8)), width: 4200, height: 8, name: 'Wide', nodeId: '1:4', profile: 'SRGB' });
    selectAll(); key('H', { shiftKey: true, code: 'KeyH' }); await wait(50);
    await done();
    const q = $('dialog[open]');
    check('an image over 4096 px: Done asks before scaling it down', !!q && /This image is 4200 × 8 px\. Figma takes at most 4096 px on each side\./.test(q.textContent) && !last('done'), q ? q.querySelector('.note').textContent : 'no question');
    if (q) { q.close('no'); await wait(50); }

    // A flattened result wider than 4096 px (a whole board): no question, it goes as full-size tiles of at
    // most 4096 px; where a tile reaches 2 px into the next, only its fully opaque pixels are kept there
    const alphaAt = async (bytes, x, y) => {
      const b = await createImageBitmap(new Blob([bytes]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d'); g.drawImage(b, 0, 0);
      return g.getImageData(x, y, 1, 1).data[3];
    };
    const wide = async (nodeId, name, x, paint) => ({ nodeId, name, kind: 'render', bytes: await png(80, 60, paint), rect: { x, y: 0, w: 40, h: 30 }, index: 0, px: null, tagged: false, w: 40, h: 30 });
    const half = g => { g.fillStyle = 'rgb(200,30,40)'; g.fillRect(0, 0, 80, 30); g.fillStyle = 'rgba(200,30,40,0.5)'; g.fillRect(0, 30, 80, 30); }; // opaque on top, see-through below
    await fromFigma({ type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 2600, h: 30 }, parentId: '0:1', profile: 'SRGB',
      layers: [await wide('4:1', 'Left', 0, picture(80, 60)), await wide('4:2', 'Seam', 2030, half), await wide('4:3', 'Right', 2560, picture(80, 60))] });
    selectAll(); key('e', { ctrlKey: true }); await wait(50);
    await done();
    const dlt = last('doneLayers'), at = dlt && dlt.added[0], tl = (at && at.tiles) || [];
    check('a flattened result over 4096 px: no question, it goes as tiles of at most 4096 px at full size', !$('dialog[open]') && !!at && !at.bytes && tl.length === 2 && tl[0].x === 0 && tl[0].w === 4096 && tl[1].x === 4094 && tl[1].w === 5200 - 4094 && tl.every(t => t.h === 60 && t.bytes[0] === 0x89) && Math.abs(at.density - 2) < 1e-9,
      at ? tl.map(t => `${t.x} ${t.w}×${t.h}`).join(' / ') + ' density ' + at.density : (($('dialog[open] .note') || {}).textContent || sent.map(m => m.type).join()));
    if ($('dialog[open]')) { $('dialog[open]').close('no'); await wait(50); }
    if (tl.length === 2) {
      const a1 = await alphaAt(tl[0].bytes, 4095, 10), a2 = await alphaAt(tl[0].bytes, 4095, 45), a3 = await alphaAt(tl[0].bytes, 4093, 45), a4 = await alphaAt(tl[1].bytes, 1, 45);
      check('...the overlap keeps only opaque pixels; the next tile has them all', a1 === 255 && a2 === 0 && a3 > 100 && a3 < 160 && a4 > 100 && a4 < 160, `${a1} ${a2} ${a3} ${a4}`);
    }

    // Cancel after an edit asks first; Keep editing keeps the window open
    $('.topbar button[title="Close without changes"]').click(); await wait(50);
    const q2 = $('dialog[open]');
    check('Cancel after an edit asks first', !!q2 && /Discard your changes\?/.test(q2.textContent) && !last('cancel'));
    check('...and the question has a name', !!q2 && document.getElementById(q2.getAttribute('aria-labelledby')).textContent === 'Discard your changes?');
    if (q2) { q2.close('no'); await wait(50); }

    // The window's size from the keyboard: the corner takes focus, arrows and Enter
    const grip = $('.edge.se'), x0 = S.layers.map(l => l.x).join(), press = async k => { sent.length = 0; grip.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await wait(50); };
    await press('ArrowRight'); const wider = last('resize');
    await press('ArrowDown'); const taller = last('resize');
    await press('Enter');
    check('the corner resizes with the arrow keys, and Enter maximizes', grip.tabIndex === 0 && /Window size/.test(grip.getAttribute('aria-label')) && wider && wider.w === Math.max(640, innerWidth + 20) && wider.end
      && taller && taller.h === Math.max(420, innerHeight + 20) && !!last('maximize') && S.layers.map(l => l.x).join() === x0, JSON.stringify([wider, taller]));
  } catch (e) {
    check('the suite ran to the end', false, e.message);
  }
  S.layers.length = 0; C.changed(); // nothing unsaved, so the test app can go back to Cutout's page
  return results;
};
