// The command table (app.js CMDS): menus, shortcuts and tooltips all read from it. Run: await commandTests()
// The menu lists below are what the menus showed before the table existed; a change here is a change users see.
window.commandTests = async () => {
  const C = window.Cutout, S = C.state, vc = document.querySelector('#view'), $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  window.dispatchEvent(new Event('resize')); await wait(50);
  const client = (x, y) => { const r = vc.getBoundingClientRect(), d = devicePixelRatio || 1; return { clientX: r.left + (Math.round(C.view.ox) + x * C.view.s) / d, clientY: r.top + (Math.round(C.view.oy) + y * C.view.s) / d }; };
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  const menuNow = () => [...$('#menu').children].map(el => el.classList.contains('menu-sep') ? '-' : `${el.getAttribute('aria-label')}${el.querySelector('kbd') ? '|' + el.querySelector('kbd').textContent : ''}${el.disabled ? ' (off)' : ''}`);
  const closeMenu = () => { if (!$('#menu').hidden) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); };
  const ctx = async (x, y) => { vc.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...client(x, y) })); await wait(20); const m = menuNow(); closeMenu(); await wait(10); return m; };
  /** A key press as the page sees it; returns whether Cutout took it (preventDefault). */
  const key = (k, o = {}) => {
    const code = o.code || (/^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : k);
    const e = new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true, ...o });
    document.body.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Shortcuts as the app shows them: on a Mac, the Mac way (⌘C, ⇧⌘S, ⌥⌫), by the same rule as app.js fmtKeys
  const IS_MAC = /mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
  const MAC_KEYS = { Backspace: '⌫', Delete: '⌦', Enter: '↩', Escape: '⎋' };
  const fmt = t => (!IS_MAC || !t ? t : t.replace(/\b(?:(?:Ctrl|Alt|Shift)\+)+[^\s),]+/g, m => { const parts = m.split('+'), k = parts.pop(), mods = new Set(parts); return (mods.has('Alt') ? '⌥' : '') + (mods.has('Shift') ? '⇧' : '') + (mods.has('Ctrl') ? '⌘' : '') + (MAC_KEYS[k] || k); }).replace(/\bAlt\b/g, 'Option'));
  /** A menu item as written below ('Copy|Ctrl+C', 'Flatten|Ctrl+E (off)'), with its key shown as the app shows it */
  const shown = x => { const m = /^(.*?)\|(.*?)( \(off\))?$/.exec(x); return m ? `${m[1]}|${fmt(m[2])}${m[3] || ''}` : x; };
  const setup = async () => {
    S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
    C.addImageLayer(image(400, 300, '#ffffff'), 'Paper'); await wait(20);
    C.addImageLayer(image(100, 100, '#ff0000'), 'Red', { x: 20, y: 20 }); await wait(20);
    C.addImageLayer(image(100, 100, '#0000ff'), 'Blue', { x: 250, y: 150 }); await wait(20);
    S.selected.clear(); S.active = null; S.sel = null; C.changed();
    return { paper: S.layers[0], red: S.layers[1], blue: S.layers[2] };
  };
  const pick = ids => { S.selected = new Set(ids); S.active = ids[ids.length - 1] || null; S.sel = null; C.changed(); };
  const rectSel = (x, y, w, h) => { S.sel = { x, y, w, h, mask: new Uint8Array(w * h).fill(1) }; C.changed(); };

  try {
    /* ---- the menus, item for item */
    let { red, blue } = await setup();
    const native = !!window.cutoutNative; // Paste is offered only where Cutout can read the clipboard
    const paste = native ? ['Paste|Ctrl+V'] : [];
    pick([red.id]);
    let got = await ctx(50, 50);
    let want = ['Copy|Ctrl+C', 'Cut|Ctrl+X', 'Duplicate', 'Rename|F2', 'Delete|Del', '-', 'Original size (off)', 'Flatten|Ctrl+E (off)', '-',
      'Flip horizontal|Shift+H', 'Flip vertical|Shift+V', 'Rotate 90° right', 'Rotate 90° left', 'Straighten', '-', 'Shrink to content', 'Clear corners', '-',
      'Save layer as…', 'Fit artboard to layer', '-', 'Bring to front|Ctrl+Shift+]', 'Bring forward|Ctrl+]', 'Send backward|Ctrl+[', 'Send to back|Ctrl+Shift+[', '-', 'Hide'];
    check('layer menu, one layer', same(got, want.map(shown)), got.join(' / '));
    pick([red.id, blue.id]);
    got = await ctx(50, 50);
    check('layer menu, two layers: Rename and the one-layer items are off, Flatten on',
      got.includes(shown('Rename|F2 (off)')) && got.includes(shown('Flatten|Ctrl+E')) && got.includes('Save layer as… (off)') && got.includes('Fit artboard to layer (off)'), got.join(' / '));
    red.visible = false; pick([red.id]);
    S.active = red.id; C.changed();
    vc.focus(); key('Enter', { ctrlKey: true }); await wait(20); got = menuNow(); closeMenu(); await wait(10);
    check('layer menu says Show for a hidden layer', got[got.length - 1] === 'Show', got[got.length - 1]);
    red.visible = true; C.changed();

    pick([red.id]); rectSel(30, 30, 40, 40);
    got = await ctx(300, 250);
    want = ['Copy|Ctrl+C', 'Cut|Ctrl+X', 'Copy to new layer|Ctrl+J', 'Cut to new layer|Ctrl+Shift+J', '-', 'Delete pixels|Del', 'Fill with color|Alt+Backspace', 'Smart fill|Shift+Backspace',
      'Invert selection|Ctrl+Shift+I', 'Shrink to content', 'Straighten', 'Clear corners', '-', 'Save selection as…', 'Trim to selection', '-', 'Deselect|Ctrl+D'];
    check('selection menu', same(got, want.map(shown)), got.join(' / '));
    // (at a width where nothing folds: a narrow test window would put the bar's folded controls on top)
    $('.optionsbar').style.minWidth = '4000px'; C.changed();
    $('#selMore').click(); await wait(20); got = menuNow(); closeMenu(); await wait(10);
    $('.optionsbar').style.minWidth = ''; C.changed();
    want = ['Invert selection|Ctrl+Shift+I', 'Shrink to content', 'Straighten', 'Clear corners', 'Save selection as…', 'Trim to selection', '-', 'Deselect|Ctrl+D'];
    check('More menu', same(got, want.map(shown)), got.join(' / '));

    pick([]);
    S.layers[0].x = 0; C.changed();
    // the artboard: a spot of the artboard no layer covers
    S.layers.length = 0; C.changed();
    C.addImageLayer(image(400, 300, '#ffffff'), 'Paper'); await wait(20);
    S.layers[0].x = 200; pick([]);
    got = await ctx(50, 50);
    want = ['Copy artboard|Ctrl+C', ...paste, '-', 'Save|Ctrl+S', 'Save as…|Ctrl+Shift+S', '-', 'Canvas size…|Ctrl+Alt+C', 'Image size…|Ctrl+Alt+I', 'Trim to content|Ctrl+Alt+T', 'Fit to layers|Ctrl+Alt+F'];
    check('artboard menu', same(got, want.map(shown)), got.join(' / '));
    got = await ctx(-200, -200);
    want = [...paste, 'Open…|Ctrl+O', '-', 'Zoom to fit|Ctrl+0', 'Canvas size…|Ctrl+Alt+C'];
    check('menu outside the artboard', same(got, want.map(shown)), got.join(' / '));

    /* ---- tooltips say the shortcut the table has */
    const cmds = C.commands || {};
    check('the command table is there', Object.keys(cmds).length > 40, String(Object.keys(cmds).length));
    const tipKey = el => { const m = /\(([^()]+)\)$/.exec(el.title); return m ? m[1].replace('−', '-').replace(/^Delete$/, 'Del') : null; };
    const off = [];
    for (const b of document.querySelectorAll('[data-cmd]')) {
      const c = cmds[b.dataset.cmd];
      if (!c) { off.push(`${b.dataset.cmd}: no such command`); continue; }
      if (b.id === 'btnFill') continue; // its tooltip follows the Color / Smart setting (checked below)
      const k = tipKey(b);
      if (k && k !== fmt(c.keyLabel || c.key)) off.push(`${b.dataset.cmd}: tooltip ${k}, table ${c.keyLabel || c.key}`);
    }
    for (const b of document.querySelectorAll('[data-tool]')) { const c = cmds['tool-' + b.dataset.tool]; if (!c || tipKey(b) !== fmt(c.key)) off.push(`tool ${b.dataset.tool}`); }
    for (const b of document.querySelectorAll('[data-align]')) { const c = cmds['align-' + b.dataset.align]; if (!c || tipKey(b) !== fmt(c.key)) off.push(`align ${b.dataset.align}`); }
    for (const b of document.querySelectorAll('[data-distribute]')) { const c = cmds['distribute-' + b.dataset.distribute]; if (!c || tipKey(b) !== fmt(c.key)) off.push(`distribute ${b.dataset.distribute}`); }
    check('every button runs a command, and its tooltip shows that command\'s shortcut', !off.length, off.join('; '));
    check('the Fill button shows Fill with color\'s or Smart fill\'s shortcut', [cmds.fillColor && fmt(cmds.fillColor.key), cmds.smartFill && fmt(cmds.smartFill.key)].includes(tipKey($('#btnFill'))), $('#btnFill').title);
    const twice = {};
    for (const [id, c] of Object.entries(cmds)) for (const k of [c.key, ...(c.more || [])].filter(Boolean)) (twice[k] = twice[k] || []).push(id);
    const clash = Object.entries(twice).filter(([k, ids]) => ids.length > 1 && !(k === 'Del' && same(ids.sort(), ['deleteLayers', 'selDelete'])));
    check('no two commands share a shortcut (Delete aside: pixels with a selection, else layers)', !clash.length, JSON.stringify(clash));

    /* ---- keys */
    ({ red, blue } = await setup());
    check('M picks the Marquee', key('m') && S.tool === 'marquee');
    check('Shift+W picks the wand too', key('W', { shiftKey: true }) && S.tool === 'wand');
    check('K is the bucket, like G', key('k') && S.tool === 'bucket');
    check('Alt+M is not a tool key', !key('m', { altKey: true }) && S.tool === 'bucket');
    key('v');
    pick([red.id]);
    const before = red.canvas;
    check('Shift+V flips the layer and keeps the tool', key('V', { shiftKey: true }) && S.tool === 'pointer' && S.layers.find(l => l.id === red.id).canvas !== before);
    C.undo(); await wait(10); red = S.layers.find(l => l.name === 'Red'); blue = S.layers.find(l => l.name === 'Blue');
    pick([red.id, blue.id]);
    check('Alt+A aligns left', key('a', { altKey: true }) && S.layers.find(l => l.name === 'Blue').x === 20);
    C.undo(); await wait(10); red = S.layers.find(l => l.name === 'Red'); blue = S.layers.find(l => l.name === 'Blue');
    pick([red.id, blue.id]);
    check('Alt+Shift+A does nothing', !key('A', { altKey: true, shiftKey: true }) && S.layers.find(l => l.name === 'Blue').x === 250);
    pick([]);
    check('Alt+A with nothing selected is left alone', !key('a', { altKey: true }));
    pick([red.id, blue.id]);
    check('Ctrl+Shift+E is not Flatten', !key('E', { ctrlKey: true, shiftKey: true }) && S.layers.length === 3);
    check('Ctrl+E flattens', key('e', { ctrlKey: true }) && S.layers.length === 2);
    check('Ctrl+Z undoes', key('z', { ctrlKey: true }) && S.layers.length === 3);
    check('Ctrl+Y redoes', key('y', { ctrlKey: true }) && S.layers.length === 2);
    check('Ctrl+Z again', key('z', { ctrlKey: true }) && S.layers.length === 3);
    check('Ctrl+Shift+Z redoes', key('Z', { ctrlKey: true, shiftKey: true }) && S.layers.length === 2);
    key('z', { metaKey: true });
    check('⌘Z counts as Ctrl+Z', S.layers.length === 3);
    red = S.layers.find(l => l.name === 'Red'); blue = S.layers.find(l => l.name === 'Blue');
    pick([red.id]);
    check('Ctrl+] brings forward (read from the key\'s position)', key(']', { ctrlKey: true, code: 'BracketRight' }) && S.layers[2].name === 'Red');
    check('Ctrl+Shift+[ sends to back', key('{', { ctrlKey: true, shiftKey: true, code: 'BracketLeft' }) && S.layers[0].name === 'Red');
    key('z', { ctrlKey: true }); key('z', { ctrlKey: true }); await wait(10);
    red = S.layers.find(l => l.name === 'Red'); pick([red.id]);
    check('Shift+Backspace with no selection never deletes the layer', key('Backspace', { shiftKey: true }) && S.layers.length === 3);
    rectSel(30, 30, 20, 20);
    const px = () => C.ctx2d(S.layers.find(l => l.name === 'Red').canvas).getImageData(20, 20, 1, 1).data[3];
    check('Delete with a selection deletes pixels, not the layer', key('Delete') && S.layers.length === 3 && px() === 0);
    key('z', { ctrlKey: true }); await wait(10);
    S.sel = null; red = S.layers.find(l => l.name === 'Red'); pick([red.id]);
    check('Backspace without a selection deletes the layer', key('Backspace') && S.layers.length === 2);
    key('z', { ctrlKey: true }); await wait(10);
    red = S.layers.find(l => l.name === 'Red'); pick([red.id]);
    check('Ctrl+Backspace is left alone', !key('Backspace', { ctrlKey: true }) && S.layers.length === 3);
    check('Ctrl+I alone is nothing (Invert is Ctrl+Shift+I)', !key('i', { ctrlKey: true }));
    rectSel(30, 30, 20, 20);
    check('Ctrl+Shift+I inverts', key('I', { ctrlKey: true, shiftKey: true }) && S.sel && S.sel.w === 400);
    check('Ctrl+D deselects', key('d', { ctrlKey: true }) && !S.sel);
    check('Ctrl+Alt+C opens Canvas size', key('c', { ctrlKey: true, altKey: true }) && $('#dlgCanvas').open);
    $('#dlgCanvas').close(); await wait(10);
    check('AltGr layouts: Ctrl+Alt+T read from the key\'s position', key('þ', { ctrlKey: true, altKey: true, code: 'KeyT' }));
    key('z', { ctrlKey: true }); await wait(10);
    red = S.layers.find(l => l.name === 'Red'); pick([red.id]);
    check('F2 renames', key('F2') && !!document.querySelector('#layers input'));
    const inp = document.querySelector('#layers input'); if (inp) inp.blur(); await wait(20);
    check('Ctrl+V is left to the paste event', !key('v', { ctrlKey: true }));
    check('an unknown Ctrl key is left alone', !key('q', { ctrlKey: true }));
  } catch (e) { check('the suite ran to the end', false, e.message); }
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // (F2 left focus on a layer row)
  S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
  return results;
};
