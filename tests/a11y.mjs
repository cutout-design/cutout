// Keyboard and screen reader checks, with real key and mouse input sent through the DevTools
// protocol (synthetic DOM events miss how Chromium really behaves, e.g. the Menu key). Run by
// tests/run.mjs (npm test).
export default async function a11yTests({ send, ev, wait }) {
  const KEYS = { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Home: 36, End: 35, F10: 121, Delete: 46, ContextMenu: 93, s: 83 };
  const key = async (k, mods = 0) => {
    const code = k === ' ' ? 'Space' : k, vk = KEYS[k];
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods });
    if (k === ' ' || k === 'Enter') { const t = k === ' ' ? ' ' : String.fromCharCode(13); await send('Input.dispatchKeyEvent', { type: 'char', key: k, text: t, unmodifiedText: t, modifiers: mods }); }
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods });
    await wait(60);
  };
  const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await wait(80); };
  const results = [];
  const MAC_APP = process.platform === 'darwin'; // the real Mac app (not a Mac pretended on Windows or Linux)
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const focused = () => ev(`(() => { const a = document.activeElement; if (!a || a === document.body) return 'body'; return (a.id ? '#' + a.id : a.className ? a.tagName.toLowerCase() + '.' + String(a.className).split(' ')[0] : a.tagName.toLowerCase()) + (a.matches(':focus-visible') ? ' fv' : '') + ' ring=' + getComputedStyle(a).outlineStyle; })()`);

  await ev(`(() => { const C = window.Cutout, S = C.state; S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer');
    const mk = (w, h, c) => { const k = C.makeCanvas(w, h), g = C.ctx2d(k); g.fillStyle = c; g.fillRect(0, 0, w, h); return k; };
    C.addImageLayer(mk(300, 200, '#ffffff'), 'Paper'); C.addImageLayer(mk(60, 60, '#ff0000'), 'Red', { x: 20, y: 20 }); S.selected.clear(); S.active = null; C.changed(); document.activeElement.blur && document.activeElement.blur();
    // Tab starts from the top of the page, wherever an earlier suite left focus (Chromium goes on from the last focused spot)
    document.body.tabIndex = -1; document.body.focus(); document.body.blur(); document.body.removeAttribute('tabindex'); })()`);
  await wait(100);

  // 1. Tab reaches the top bar's buttons with a visible ring
  await key('Tab'); const f1 = await focused();
  check('Tab reaches the Cutout menu button, with a focus ring', /^#appMenu fv ring=solid/.test(f1), f1);
  // 2. Enter opens the menu with the first item focused; arrows move; Esc closes and returns focus
  await key('Enter');
  let st = await ev(`JSON.stringify({ open: !document.querySelector('#menu').hidden, role: document.querySelector('#menu').getAttribute('role'), exp: document.querySelector('#appMenu').getAttribute('aria-expanded'), item: document.activeElement.textContent.trim(), itemRole: document.activeElement.getAttribute('role') })`);
  let o = JSON.parse(st);
  check('Enter opens the menu, focus on its first item', o.open && o.role === 'menu' && o.exp === 'true' && /System/.test(o.item) && o.itemRole === 'menuitemradio', st);
  await key('ArrowDown'); const a2 = await ev(`document.activeElement.textContent.trim()`);
  check('ArrowDown moves to the next item', /Light/.test(a2), a2);
  await key('ArrowUp'); await key('ArrowUp'); const a3 = await ev(`document.activeElement.textContent.trim()`);
  // The last item: About Cutout, or on the Mac app (About is in the menu bar there) the color profile
  const last = await ev(`[...document.querySelectorAll('#menu [role^=menuitem]')].at(-1).textContent.trim()`);
  check('ArrowUp wraps around to the last item', a3 === last && (MAC_APP || /About/.test(a3)), a3);
  await key('Escape'); const f2 = await focused();
  st = await ev(`JSON.stringify({ open: !document.querySelector('#menu').hidden, exp: document.querySelector('#appMenu').getAttribute('aria-expanded') })`); o = JSON.parse(st);
  check('Esc closes it and focus returns to the button', !o.open && o.exp === 'false' && /^#appMenu/.test(f2), f2 + ' ' + st);
  // 3. Enter on a menu item runs it (Dark theme), then back to System
  await key('Enter'); await key('ArrowDown'); await key('ArrowDown'); await key('Enter');
  const theme = await ev(`document.documentElement.dataset.theme`);
  check('Enter on a menu item runs it', theme === 'dark', theme);
  await key('Enter'); await key('Enter'); // System
  // 4. Tab on through the bar: Open, (Paste), Undo... each with a ring; Space presses a button
  const seen = [];
  for (let i = 0; i < 6; i++) { await key('Tab'); seen.push(await focused()); }
  check('Tab moves through the top bar, each with a ring', seen.every(s => /fv ring=solid/.test(s)), seen.join(' | '));
  // 5. Space on a focused button presses it (Undo button)
  await ev(`window.__undos = 0; const zb = document.querySelector('[data-cmd=zoomFit]'); zb.addEventListener('click', () => window.__undos++, { once: true }); zb.focus()`);
  await key(' ');
  check('Space presses a focused button', await ev(`window.__undos === 1`));
  await key('Escape');
  // 6. Layer rows: reachable, Enter selects, Shift+Enter adds
  await ev(`document.querySelector('#layers .layer').focus()`);
  await key('Tab', 0); await key('Tab', 8); // nudge focus-visible on via the keyboard, back to the row
  const rowF = await focused();
  await key('Enter');
  st = await ev(`JSON.stringify({ sel: [...window.Cutout.state.selected].length, active: window.Cutout.state.active, f: document.activeElement.className, label: document.activeElement.getAttribute('aria-selected') })`); o = JSON.parse(st);
  check('Enter on a focused layer row selects it, focus stays on the row', o.sel === 1 && /layer/.test(o.f) && o.label === 'true', rowF + ' ' + st);
  await key('Tab'); await key('Tab'); await key('Enter', 8);
  st = await ev(`JSON.stringify({ sel: [...window.Cutout.state.selected].length })`);
  check('Shift+Enter on another row adds it', JSON.parse(st).sel === 2, st);
  // 7. Keyboard context menu on the canvas
  await ev(`window.Cutout.state.selected = new Set([window.Cutout.state.layers[1].id]); window.Cutout.state.active = window.Cutout.state.layers[1].id; window.Cutout.changed(); document.querySelector('#view').focus()`);
  await key('ContextMenu'); // the real Menu key (Chromium: button -1, positioned at the canvas center)
  await wait(80);
  st = await ev(`JSON.stringify({ open: !document.querySelector('#menu').hidden, first: document.activeElement.textContent.trim(), items: [...document.querySelectorAll('#menu .menu-item')].map(b => b.firstChild.textContent).slice(0, 3) })`);
  o = JSON.parse(st);
  check('Menu key on the canvas opens the layer menu, first item focused', o.open && /Copy/.test(o.first) && o.items.includes('Duplicate'), st);
  await key('Escape');
  // 7b. Shift+F10 does the same; with nothing selected it's the artboard's menu. Macs have no Shift+F10
  // (Chromium sends no contextmenu for it there): Control+Return is Cutout's key for it on a Mac.
  await ev(`window.Cutout.state.selected.clear(); window.Cutout.state.active = null; window.Cutout.changed(); document.querySelector('#view').focus()`);
  if (MAC_APP) await key('Enter', 2); else await key('F10', 8);
  st = await ev(`JSON.stringify({ open: !document.querySelector('#menu').hidden, first: document.activeElement.textContent.trim().slice(0, 20), inMenu: document.querySelector('#menu').contains(document.activeElement) })`);
  check((MAC_APP ? 'Control+Return' : 'Shift+F10') + ' opens the artboard menu with its first item focused', JSON.parse(st).open && JSON.parse(st).inMenu && /Copy artboard/.test(JSON.parse(st).first), st);
  await key('Escape');
  // 7c. Tab to a button, then use the mouse on another button: Space pans again (doesn't press the first)
  await ev(`document.activeElement.blur()`); await key('Tab');
  const tb = JSON.parse(await ev(`JSON.stringify(document.querySelector('#tools [data-tool=marquee]').getBoundingClientRect())`));
  await click(tb.left + tb.width / 2, tb.top + tb.height / 2);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'char', key: ' ', text: ' ', unmodifiedText: ' ' });
  st = await ev(`JSON.stringify({ tool: window.Cutout.state.tool, cursor: document.querySelector('#view').style.cursor, menu: !document.querySelector('#menu').hidden })`);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }); await wait(60);
  check('after Tab then a mouse click on a tool, Space pans (no stale keyboard focus)', JSON.parse(st).tool === 'marquee' && JSON.parse(st).cursor === 'grab' && !JSON.parse(st).menu && !(await ev(`!document.querySelector('#menu').hidden`)), st);
  await ev(`window.Cutout.setTool('pointer')`);
  // 7d. A letter on a keyboard-focused list is type-ahead, not a tool shortcut
  await ev(`window.Cutout.setTool('bucket'); document.activeElement.blur && document.activeElement.blur()`);
  await ev(`(() => { const s = document.querySelector('#bucketFill'); s.value = 'color'; s.focus(); s.classList.remove('pointer-focus'); })()`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 }); await wait(60);
  check('a letter typed on a focused list does not switch tools', (await ev(`window.Cutout.state.tool`)) === 'bucket', await ev(`window.Cutout.state.tool`));
  await ev(`document.activeElement.blur(); window.Cutout.setTool('pointer'); const S = window.Cutout.state; S.selected = new Set([S.layers[1].id]); S.active = S.layers[1].id; window.Cutout.changed()`);
  // 7e. Control+Return (also the Mac's way): with a pixel selection, the selection menu, from anywhere
  await ev(`window.Cutout.state.sel = { x: 30, y: 30, w: 20, h: 20, mask: new Uint8Array(400).fill(1) }; window.Cutout.changed(); document.activeElement.blur && document.activeElement.blur()`);
  await key('Enter', 2);
  st = await ev(`JSON.stringify({ open: !document.querySelector('#menu').hidden, inMenu: document.querySelector('#menu').contains(document.activeElement), items: [...document.querySelectorAll('#menu .menu-item')].map(b => b.getAttribute('aria-label')).slice(0, 4) })`);
  check('Control+Return opens the selection menu, first item focused', JSON.parse(st).open && JSON.parse(st).inMenu && JSON.parse(st).items.includes('Copy to new layer'), st);
  await key('Escape'); await ev(`window.Cutout.state.sel = null; window.Cutout.changed()`);
  // 8. Mouse users: a clicked layer row keeps today's keys (Space pans, Esc deselects, arrows nudge)
  const r = JSON.parse(await ev(`JSON.stringify(document.querySelector('#layers .layer').getBoundingClientRect())`));
  await click(r.left + 60, r.top + r.height / 2);
  const clicked = await focused();
  const sel0 = await ev(`[...window.Cutout.state.selected].join(',')`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  const panning = await ev(`document.querySelector('#view').style.cursor`);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }); await wait(50);
  check('after clicking a row, Space still pans (not select)', panning === 'grab' && (await ev(`[...window.Cutout.state.selected].join(',')`)) === sel0, clicked + ' cursor ' + panning);
  const x0 = await ev(`window.Cutout.state.layers.find(l => l.id === window.Cutout.state.active).x`);
  await key('ArrowRight'); const x1 = await ev(`window.Cutout.state.layers.find(l => l.id === window.Cutout.state.active).x`);
  check('...arrows still nudge the layer', x1 === x0 + 1, x0 + ' → ' + x1);
  await key('Escape');
  check('...Esc still deselects', (await ev(`window.Cutout.state.selected.size`)) === 0);
  // 9. Screen reader announcements repeat, pressed states, labels
  await ev(`window.Cutout.setTool('marquee')`);
  st = await ev(`JSON.stringify([...document.querySelectorAll('#tools [data-tool]')].map(b => b.dataset.tool + '=' + b.getAttribute('aria-pressed')))`);
  check('tool buttons say which is pressed', /marquee=true/.test(st) && /pointer=false/.test(st), st);
  await ev(`window.Cutout.setTool('pointer')`);
  // Every change of the live region is recorded (Copy is async, slower on some machines, so sampling at a
  // fixed time read the previous message): each copy must empty it and then say the message.
  const ann = await ev(`(async () => { const a = document.querySelector('#announce'), r = [a.textContent];
    const mo = new MutationObserver(() => r.push(a.textContent)); mo.observe(a, { childList: true, characterData: true, subtree: true });
    const said = () => r.filter((t, i) => i > 0 && t && !r[i - 1]).length;
    for (let i = 0; i < 2; i++) { const n = said(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', ctrlKey: true, bubbles: true }));
      for (let t = 0; t < 3000 && said() === n; t += 50) await new Promise(z => setTimeout(z, 50)); await new Promise(z => setTimeout(z, 100)); }
    mo.disconnect(); return r; })()`);
  const said = ann.filter((t, i) => i > 0 && t && !ann[i - 1]).length;
  check('messages reach the screen reader each time (emptied, then said)', said === 2 && ann.at(-1), ann.join(' / '));
  const unnamed = await ev(`JSON.stringify([...document.querySelectorAll('button, input:not([type=hidden]):not(#fileInput), select')].filter(el => el.offsetParent !== null || el.closest('.opt')).filter(el => { const n = el.getAttribute('aria-label') || el.title || (el.labels && [...el.labels].map(l => l.textContent.trim()).join('')) || el.textContent.trim() || el.placeholder; return !n; }).map(el => el.outerHTML.slice(0, 80)))`);
  check('every visible control has a name', unnamed === '[]', unnamed);
  // A tooltip (title) alone is not a proper label for a form field; dialogs included
  const titleOnly = await ev(`JSON.stringify([...document.querySelectorAll('input:not([type=hidden]):not(#fileInput), select, textarea')].filter(el => !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !(el.labels && [...el.labels].some(l => l.textContent.trim()))).map(el => el.outerHTML.slice(0, 80)))`);
  check('every form field has a label or aria-label, not just a tooltip', titleOnly === '[]', titleOnly);
  st = await ev(`JSON.stringify({ main: document.querySelectorAll('main').length, canvasInMain: !!document.querySelector('main #view'), h1: [...document.querySelectorAll('h1')].map(h => h.textContent.trim() + ':' + getComputedStyle(h).clipPath) })`); o = JSON.parse(st);
  check('one main region holding the canvas, and a hidden h1 "Cutout"', o.main === 1 && o.canvasInMain && o.h1.length === 1 && /^Cutout:inset\(50%\)/.test(o.h1[0]), st);
  const outside = await ev(`JSON.stringify([...document.querySelectorAll('#app > *, #app > .main > *')].filter(el => !el.matches('.main, header, footer, nav, main, aside, [role=region][aria-label]')).map(el => el.tagName.toLowerCase() + '.' + el.className))`);
  check('every part of the window is in a landmark (header, options, tools, canvas, layers, status bar)', outside === '[]', outside);
  // Small targets (the 15 px Transparent checkbox) pass WCAG 2.5.8 by spacing: a 24 px circle around
  // center touches no other control. A wrapping label counts as part of the target (clicking it toggles the box)
  const tight = await ev(`(() => { window.Cutout.state.selected.clear(); window.Cutout.changed(); const ctl = 'button, input:not([type=hidden]), select, label, [tabindex]';
    const all = [...document.querySelectorAll(ctl)].filter(el => el.offsetParent && !el.closest('dialog') && !el.closest('#menu'));
    const bad = [];
    for (const el of all.filter(e => e.matches('input'))) { const r = (el.closest('label') || el).getBoundingClientRect(); // a wrapping label is part of the target if (r.width >= 24 && r.height >= 24) continue;
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      for (const o of all) { if (o === el || o.contains(el) || el.contains(o) || (el.labels && [...el.labels].includes(o))) continue; const q = o.getBoundingClientRect(); if (!q.width) continue;
        const dx = Math.max(q.x - cx, 0, cx - q.right), dy = Math.max(q.y - cy, 0, cy - q.bottom); if (Math.hypot(dx, dy) < 12) bad.push((el.id || el.className) + ' near ' + (o.id || o.className || o.tagName)); } }
    return JSON.stringify({ checked: all.filter(e => e.matches('input')).length, bad }); })()`);
  check('small controls (Transparent checkbox) have room around them: WCAG 2.5.8 spacing', JSON.parse(tight).bad.length === 0 && /abTransparent/.test(await ev(`document.querySelector('#abTransparent').offsetParent ? 'abTransparent' : ''`)), tight);
  // Contrast of the accent colors (WCAG 2.2 AA) in both themes: white text on blue fills 4.5:1, blue lines,
  // rings and checkmarks 3:1 against the panels and the canvas stage
  const contrast = await ev(`(() => { const root = document.documentElement, was = root.dataset.theme, out = {};
    const L = c => { const m = c.match(/[\\d.]+/g).slice(0, 3).map(v => +v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * m[0] + .7152 * m[1] + .0722 * m[2]; };
    const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const probe = document.createElement('div'); document.body.appendChild(probe);
    const col = v => { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color; };
    for (const t of ['light', 'dark']) { root.dataset.theme = t;
      const save = getComputedStyle(document.querySelector('button.primary'));
      out[t] = { save: +cr(save.color, save.backgroundColor).toFixed(2), menu: +cr(col('--accent-text'), col('--accent')).toFixed(2),
        linePanel: +cr(col('--accent-line'), col('--panel')).toFixed(2), lineStage: +cr(col('--accent-line'), col('--stage')).toFixed(2), lineBg: +cr(col('--accent-line'), col('--bg')).toFixed(2) }; }
    probe.remove(); if (was) root.dataset.theme = was; else delete root.dataset.theme; return JSON.stringify(out); })()`);
  const cc = JSON.parse(contrast);
  check('white text on the accent (Save, menu highlight) is 4.5:1 or more in both themes', ['light', 'dark'].every(t => cc[t].save >= 4.5 && cc[t].menu >= 4.5), contrast);
  check('accent lines (focus rings, outlines, handles) are 3:1 or more on panels, stage and background', ['light', 'dark'].every(t => cc[t].linePanel >= 3 && cc[t].lineStage >= 3 && cc[t].lineBg >= 3), contrast);
  // 9b. The Layers panel's resize handle: Tab from the canvas reaches it; arrows, Home, End and Enter
  // change the width (and don't nudge the selected layer); Esc leaves it
  await ev(`(() => { const S = window.Cutout.state; S.selected = new Set([S.layers[1].id]); S.active = S.layers[1].id; window.Cutout.changed(); document.querySelector('#view').focus(); })()`);
  await key('Tab'); await wait(150);
  const hf = await focused();
  const lineOn = await ev(`getComputedStyle(document.querySelector('#panelResize'), '::after').opacity`);
  check('Tab from the canvas reaches the Layers panel handle, which shows its line', /^#panelResize fv/.test(hf) && lineOn === '1', hf + ' line ' + lineOn);
  const pw = async () => JSON.parse(await ev(`JSON.stringify({ w: Math.round(document.querySelector('#layersPanel').getBoundingClientRect().width), now: +document.querySelector('#panelResize').getAttribute('aria-valuenow'), max: +document.querySelector('#panelResize').getAttribute('aria-valuemax'), saved: JSON.parse(localStorage.getItem('cutout.prefs.v1')).layersWidth })`));
  const redX = await ev(`window.Cutout.state.layers[1].x`);
  const steps = [];
  for (const [k, mods] of [['Enter', 0], ['ArrowLeft', 0], ['ArrowLeft', 8], ['ArrowRight', 0], ['Home', 0], ['End', 0]]) { await key(k, mods); steps.push(await pw()); }
  const room = steps[5].max;
  check('Enter resets the handle to 232 px', steps[0].w === 232 && steps[0].now === 232 && steps[0].saved === 232, JSON.stringify(steps[0]));
  check('ArrowLeft widens by 8, Shift+ArrowLeft by 40, ArrowRight narrows by 8, and each is saved', steps[1].w === 240 && steps[2].w === 280 && steps[3].w === 272 && steps[3].now === 272 && steps[3].saved === 272, steps.slice(1, 4).map(s => s.w).join(' → '));
  check('Home goes to the minimum (200), End to the maximum', steps[4].w === 200 && steps[5].w === room && room > 220 && room <= 480, `${steps[4].w}, ${steps[5].w} of ${room}`);
  check('...and the arrows did not nudge the selected layer', (await ev(`window.Cutout.state.layers[1].x`)) === redX);
  const redY = await ev(`window.Cutout.state.layers[1].y`);
  await key('ArrowUp'); await key('ArrowDown', 8);
  check('Up and Down on the handle do nothing (no nudge either)', (await ev(`window.Cutout.state.layers[1].y`)) === redY && (await pw()).w === room);
  // In a squeezed panel, End and ArrowLeft (it can't get wider) keep the larger remembered width
  await key('Enter'); for (let i = 0; i < 4; i++) await key('ArrowLeft', 8); await key('ArrowLeft'); // 232 + 160 + 8 = 400
  const vp0 = JSON.parse(await ev(`JSON.stringify({ w: innerWidth, h: innerHeight })`));
  await send('Emulation.setDeviceMetricsOverride', { width: 640, height: vp0.h, deviceScaleFactor: 0, mobile: false }); await wait(250);
  const sq = await pw(); await key('End'); await key('ArrowLeft'); const sq2 = await pw();
  await send('Emulation.clearDeviceMetricsOverride'); await wait(250);
  const back = await pw();
  check('in a squeezed panel, End and ArrowLeft keep the remembered width', sq.w === 228 && sq.saved === 400 && sq2.w === 228 && sq2.saved === 400 && back.w === 400, [sq, sq2, back].map(o => `${o.w}/${o.saved}`).join(' → '));
  // ...while making it narrower there is a choice the user can see, so it is kept
  await send('Emulation.setDeviceMetricsOverride', { width: 640, height: vp0.h, deviceScaleFactor: 0, mobile: false }); await wait(250);
  await key('ArrowRight'); const nar = await pw();
  await send('Emulation.clearDeviceMetricsOverride'); await wait(250);
  check('...and ArrowRight there narrows it from what you see (228 → 220) and keeps that', nar.w === 220 && nar.saved === 220 && (await pw()).w === 220, `${nar.w}/${nar.saved}`);
  await key('End'); // back to the widest, as the narrow-window check below expects
  // A narrow window shrinks the panel for now (the canvas keeps 360 px); the chosen width comes back
  const vp = JSON.parse(await ev(`JSON.stringify({ w: innerWidth, h: innerHeight })`));
  await send('Emulation.setDeviceMetricsOverride', { width: 52 + 360 + 220, height: vp.h, deviceScaleFactor: 0, mobile: false }); await wait(250);
  const narrow = await pw();
  const stageW = await ev(`Math.round(document.querySelector('#stage').getBoundingClientRect().width)`);
  check('in a narrow window the panel shrinks so the canvas keeps 360 px', narrow.w === 220 && narrow.now === 220 && narrow.max === 220 && stageW === 360 && narrow.saved === room, JSON.stringify(narrow) + ' stage ' + stageW);
  await send('Emulation.clearDeviceMetricsOverride'); await wait(250);
  const wide = await pw();
  check('...and gets its chosen width back when the window widens', wide.w === room, JSON.stringify(wide));
  await key('Enter'); await key('Escape');
  check('Esc leaves the handle', (await focused()) === 'body', await focused());
  // 9c. A real double-click on a layer row's name opens the name field (the first click redraws the list)
  const nr = JSON.parse(await ev(`(() => { const S = window.Cutout.state; S.selected.clear(); S.active = null; window.Cutout.changed(); return JSON.stringify(document.querySelector('#layers .layer .name').getBoundingClientRect()); })()`));
  const nx = nr.left + 20, ny = nr.top + nr.height / 2;
  for (const [type, clickCount] of [['mousePressed', 1], ['mouseReleased', 1], ['mousePressed', 2], ['mouseReleased', 2]]) await send('Input.dispatchMouseEvent', { type, x: nx, y: ny, button: 'left', clickCount });
  await wait(120);
  st = await ev(`JSON.stringify({ input: !!document.querySelector('#layers .layer .name input'), focused: document.activeElement.tagName, value: document.activeElement.value })`);
  check('double-clicking a layer name starts renaming it', JSON.parse(st).input && JSON.parse(st).focused === 'INPUT', st);
  await key('Escape'); await wait(60);
  // A real click on an unselected row selects it and leaves it marked as clicked (pointer-focus), so
  // Space, the arrows and Esc keep panning, nudging and deselecting
  await ev(`(() => { const S = window.Cutout.state; S.selected.clear(); S.active = null; window.Cutout.changed(); document.activeElement.blur(); })()`); await wait(60);
  const ur = JSON.parse(await ev(`JSON.stringify((() => { const r = document.querySelectorAll('#layers .layer')[1].getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; })())`));
  await click(ur.x, ur.y);
  st = await ev(`JSON.stringify({ cls: document.activeElement.className, sel: window.Cutout.state.selected.size })`);
  check('a clicked row is selected and stays marked as clicked', JSON.parse(st).sel === 1 && /\bselected\b/.test(JSON.parse(st).cls) && /\bpointer-focus\b/.test(JSON.parse(st).cls), st);
  await ev(`document.activeElement.blur()`);
  // 9d. The options bar at the window's minimum width (main.js minWidth 720): with one layer, align,
  // distribute and Flatten fold into a More menu so every control stays on screen; three layers in a row
  // (spacing field on) fit unfolded; a normal width is unchanged. Keyboard focus follows what folds.
  const vpo = JSON.parse(await ev(`JSON.stringify({ w: innerWidth, h: innerHeight })`));
  // Every control that can fold has a menu item to become: a command button, a labeled list, a checkbox,
  // a labeled color swatch, a toggle in a labeled group (a plain button would fold to nothing)
  st = await ev(`JSON.stringify([...document.querySelectorAll('.optionsbar [data-fold]')].flatMap(u => (u.matches('button, select') ? [u] : [...u.querySelectorAll('button, select, input')]).filter(el => !(
    el.matches('[data-cmd], [data-align], [data-distribute]') && (!el.dataset.cmd || el.dataset.cmd in window.Cutout.commands) ||
    el.matches('.seg[aria-label] button[title]') || el.matches('select[aria-label], input[type="checkbox"], input[type="color"][aria-label]') ||
    el.closest('[data-fold="if-disabled"]'))).map(el => el.outerHTML.slice(0, 80))))`);
  check('every foldable control becomes a menu item in More', st === '[]', st);
  await ev(`(async () => { const C = window.Cutout, S = C.state;
    window.__optsSaved = { layers: S.layers.slice(), theme: S.opts.theme };
    const mk = (w, h, c) => { const k = C.makeCanvas(w, h), g = C.ctx2d(k); g.fillStyle = c; g.fillRect(0, 0, w, h); return k; };
    await C.addImageLayer(mk(40, 40, '#00aa00'), 'Row 2', { x: 120, y: 120 }); await C.addImageLayer(mk(40, 40, '#0000ff'), 'Row 3', { x: 200, y: 120 });
    const red = S.layers.find(l => l.name === 'Red'); red.x = 40; red.y = 120;
    C.setTool('pointer'); S.sel = null; S.selected.clear(); S.selected.add(red.id); S.active = red.id; C.changed(); document.activeElement.blur(); })()`);
  const pick = n => ev(`(() => { const S = window.Cutout.state, ls = S.layers.slice(-${n}); S.selected.clear(); ls.forEach(l => S.selected.add(l.id)); S.active = ls[ls.length - 1].id; window.Cutout.changed(); })()`);
  const bar = () => ev(`JSON.stringify((() => { const b = document.querySelector('.optionsbar'), br = b.getBoundingClientRect();
    const shown = [...b.querySelectorAll('button, input, select, label.field')].filter(e => e.getClientRects().length);
    const cut = shown.filter(e => { const r = e.getBoundingClientRect(); return r.left < br.left - 0.5 || r.right > br.right + 0.5 || r.top < br.top || r.bottom > br.bottom; });
    return { fold: !!b.querySelector('[data-fold].folded'), over: b.scrollWidth - b.clientWidth, cut: cut.map(e => e.id || e.dataset.align || e.dataset.cmd || e.tagName), shown: shown.length,
      more: !!document.querySelector('#barMore').getClientRects().length, aligns: [...b.querySelectorAll('[data-align]')].filter(e => e.getClientRects().length).length,
      spacing: !!document.querySelector('#gapNum').getClientRects().length && !document.querySelector('#gapNum').disabled };
  })())`).then(JSON.parse);
  const narrowBar = async () => { await send('Emulation.setDeviceMetricsOverride', { width: 720, height: vpo.h, deviceScaleFactor: 0, mobile: false }); await wait(250); };
  // (a normal width, set explicitly: a test machine's window can be narrower than the bar)
  const wideWin = async () => { await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: vpo.h, deviceScaleFactor: 0, mobile: false }); await wait(250); };
  for (const theme of ['light', 'dark']) {
    await ev(`(() => { const C = window.Cutout; C.state.opts.theme = '${theme}'; C.applyTheme(); })()`);
    await pick(1); await narrowBar();
    const one = await bar();
    check(`720 px, one layer (${theme}): every control fits, align / distribute / Flatten fold into More`, one.fold && one.over <= 0 && !one.cut.length && one.more && one.aligns === 0, JSON.stringify(one));
    await pick(3); await wait(60);
    const three = await bar();
    // (several layers show X, Y, W, H for their box too, so align and distribute fold into More, as for one layer)
    check(`720 px, three layers in a row (${theme}): every control fits, the box's fields and the spacing field shown, the rest in More`, three.over <= 0 && !three.cut.length && three.fold && three.more && three.spacing, JSON.stringify(three));
    await wideWin();
  }
  await pick(1);
  const wideBar = await bar();
  check('a normal width with one layer is unchanged (six align buttons, no More)', !wideBar.fold && !wideBar.more && wideBar.aligns === 6 && wideBar.over <= 0, JSON.stringify(wideBar));
  // The menu, by keyboard: Enter opens it on the first item, every command is there, Esc goes back to More
  await narrowBar();
  await ev(`document.querySelector('#barMore').focus()`); await key('Enter'); await wait(60);
  st = await ev(`JSON.stringify({ items: [...document.querySelectorAll('#menu .menu-item')].map(b => b.getAttribute('aria-label') + (b.disabled ? ' (off)' : '')), focused: document.activeElement.getAttribute('aria-label'), expanded: document.querySelector('#barMore').getAttribute('aria-expanded'), name: document.querySelector('#barMore').title })`);
  const menu = JSON.parse(st);
  check('Enter on More opens its menu on Align left, with align, distribute (off for one layer) and Flatten',
    menu.focused === 'Align left' && menu.expanded === 'true' && menu.name === 'More options' && menu.items.length === 9 && menu.items.filter(s => /^Align /.test(s) && !/off/.test(s)).length === 6 && menu.items.filter(s => /^Distribute .*\(off\)$/.test(s)).length === 2 && menu.items[8].startsWith('Flatten'), st);
  await key('ArrowDown'); await key('Enter'); await wait(60);
  st = await ev(`JSON.stringify({ x: window.Cutout.state.layers.find(l => l.name === 'Red').x, aw: window.Cutout.state.artboard.w, focused: document.activeElement.id })`);
  check('...ArrowDown + Enter runs Align horizontal centers and returns to More', JSON.parse(st).x === (JSON.parse(st).aw - 60) / 2 && JSON.parse(st).focused === 'barMore', st);
  await key('Enter'); await key('Escape'); await wait(60);
  check('...Esc closes it and keeps focus on More', (await ev(`document.querySelector('#menu').hidden && document.activeElement.id`)) === 'barMore');
  // Focus on a button that folds away moves to More, and back to the first align button when it unfolds
  await wideWin();
  check('...and when the window widens, focus goes from More to Align left', (await ev(`document.activeElement.dataset.align || document.activeElement.id`)) === 'left');
  await narrowBar();
  check('narrowing again moves focus from Align left to More', (await ev(`document.activeElement.id`)) === 'barMore');
  // Any tool: the Wand with a pixel selection folds Edge cleanup and the selection's actions into the
  // selection's own More (no second More), above its usual commands; picking a folded choice works
  await ev(`document.activeElement.blur()`);
  await ev(`(() => { const C = window.Cutout, S = C.state; C.setTool('wand'); S.sel = { x: 40, y: 120, w: 20, h: 20, mask: new Uint8Array(400).fill(255) }; C.changed(); })()`); await wait(60);
  const wandBar = await bar();
  const wandMore = await ev(`!!document.querySelector('#selMore').getClientRects().length && !document.querySelector('#barMore').getClientRects().length`);
  check('720 px, Wand with a selection: every control fits, with one More', wandBar.fold && wandBar.over <= 0 && !wandBar.cut.length && wandMore, JSON.stringify(wandBar));
  await ev(`document.querySelector('#selMore').focus()`); await key('Enter'); await wait(60);
  st = await ev(`JSON.stringify([...document.querySelectorAll('#menu :is(.menu-sep, .menu-heading, .menu-item)')].map(e => e.classList.contains('menu-sep') ? '-' : e.classList.contains('menu-heading') ? '[' + e.textContent + ']' : e.getAttribute('role') + ':' + e.getAttribute('aria-label') + (e.getAttribute('aria-checked') === 'true' ? ' ✓' : '')))`);
  const wm = JSON.parse(st), d0 = await ev(`window.Cutout.state.opts.defringe`);
  check('...its More starts with Edge cleanup as choices, then the selection actions, then its usual commands',
    wm[0] === '[Edge cleanup]' && wm.filter(s => s.startsWith('menuitemradio:')).length >= 5 && wm.some(s => /Copy to new layer/.test(s)) && wm.indexOf('-') > 0 && wm.some(s => /Invert selection/.test(s)) && wm[wm.length - 1].includes('Deselect'), st);
  const pickIdx = wm.filter(s => s !== '-' && !s.startsWith('[')).findIndex(s => /:(Off|\d px)$/.test(s) && !s.endsWith('✓'));
  for (let i = 0; i < pickIdx; i++) await key('ArrowDown');
  await key('Enter'); await wait(60);
  check('...and Enter on another Edge cleanup choice sets it', (await ev(`window.Cutout.state.opts.defringe`)) !== d0 && (await ev(`document.querySelector('#menu').hidden`)));
  await ev(`(() => { const C = window.Cutout, S = C.state; S.opts.defringe = ${d0}; document.querySelector('#defringe').value = String(${d0}); S.sel = null; C.setTool('pointer'); C.changed(); })()`);
  await send('Emulation.clearDeviceMetricsOverride'); await wait(250);
  await ev(`(() => { const C = window.Cutout, S = C.state, o = window.__optsSaved; S.layers.length = 0; S.layers.push(...o.layers); S.opts.theme = o.theme; C.applyTheme();
    S.selected.clear(); S.active = null; C.changed(); document.activeElement.blur(); delete window.__optsSaved; })()`);
  // 9e. Settings reached with Tab keep focus, so a second arrow press changes them again and never moves the layer
  await ev(`(() => { const C = window.Cutout, S = C.state; window.__optsSaved = JSON.stringify(S.opts); window.__layersSaved = [...S.layers]; S.layers.length = 0;
    const k = C.makeCanvas(60, 60), g = C.ctx2d(k); g.fillStyle = '#c00'; g.fillRect(0, 0, 60, 60);
    C.addImageLayer(k, 'One', { x: 10, y: 10 }); C.addImageLayer(k, 'Two', { x: 90, y: 10 }); C.addImageLayer(k, 'Three', { x: 170, y: 10 }); })()`);
  const spoken = () => ev(`document.querySelector('#announce').textContent`);
  const hear = async re => { for (let i = 0; i < 40 && !re.test(await spoken()); i++) await wait(50); return re.test(await spoken()); }; // (a slow machine says it later)
  for (const [tool, id] of [['wand', 'wandTol'], ['wand', 'defringe'], ['wand', 'wandContig'], ['bucket', 'bucketFill'], ['bucket', 'fillTol'], ['bucket', 'fillContig'], ['eraser', 'eraserSize'], ['marquee', 'mqStyle'], ['marquee', 'selFill']]) {
    await ev(`(() => { const C = window.Cutout, S = C.state; S.sel = '${id}' === 'selFill' ? { x: 0, y: 0, w: 20, h: 20, mask: new Uint8Array(400).fill(1) } : null; C.setTool('${tool}'); C.changed(); const el = document.querySelector('#${id}'); if (el.tagName === 'SELECT') { el.selectedIndex = 0; el.dispatchEvent(new Event('change', { bubbles: true })); } el.focus(); el.classList.remove('pointer-focus'); })()`);
    const look = () => ev(`(() => { const el = document.querySelector('#${id}'), l = window.Cutout.state.layers; return JSON.stringify({ v: el.type === 'checkbox' ? el.checked : el.value, x: l.map(q => q.x + ',' + q.y).join(' '), f: document.activeElement === el }); })()`).then(JSON.parse);
    const k = /Contig/.test(id) ? ' ' : id === 'defringe' || id === 'mqStyle' || /Fill$/.test(id) ? 'ArrowDown' : 'ArrowRight';
    // On a Mac an arrow key opens a list instead of changing it: pick there as its menu does, after a real key press
    const list = await ev(`document.querySelector('#${id}').tagName === 'SELECT'`);
    const press = async up => {
      if (!(MAC_APP && list)) return key(up ? 'ArrowUp' : k);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
      await ev(`(() => { const el = document.querySelector('#${id}'); el.selectedIndex += ${up ? -1 : 1}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(60);
    };
    const was = await look(); await press(false); const one = await look(); await press(id === 'bucketFill' || id === 'selFill'); const two = await look();
    check(`${id}: two key presses change it twice, focus stays, the layers don't move`, one.v !== was.v && two.v !== one.v && two.f && two.x === was.x, JSON.stringify([was, one, two]));
  }
  // ...and one changed with the mouse gives the arrows back to the layer
  await ev(`(() => { const C = window.Cutout; C.state.sel = null; C.setTool('wand'); C.changed(); document.activeElement.blur(); })()`);
  o = JSON.parse(await ev(`JSON.stringify((r => ({ x: r.left + r.width * 0.7, y: r.top + r.height / 2 }))(document.querySelector('#wandTol').getBoundingClientRect()))`));
  await click(o.x, o.y);
  check('a slider moved with the mouse gives focus back to the canvas', (await focused()) === 'body', await focused());
  // 9f. Results you can see are also said: nudge, delete, undo, a command without a message of its own
  await ev(`(() => { const C = window.Cutout; C.setTool('pointer'); C.state.selected = new Set([C.state.layers[2].id]); C.state.active = C.state.layers[2].id; C.changed(); })()`);
  await key('ArrowRight');
  check('the arrow keys say where the layer is', await hear(/^X \d+, Y \d+$/), await spoken());
  await ev(`document.querySelector('[data-align=left]').click()`);
  check('Align left is said', await hear(/^Align left$/), await spoken());
  // Delete from a row: said, and focus goes to the row that took its place
  await ev(`(() => { const li = document.querySelector('#layers .layer'); li.focus(); li.classList.remove('pointer-focus'); })()`);
  await key('Delete');
  st = await ev(`document.activeElement.getAttribute('aria-label')`);
  check('deleting a layer from its row says so and keeps focus in the list', await hear(/^Deleted Three$/) && st === 'Two', (await spoken()) + ' / focus ' + st);
  // Arrows on a row reached with the keyboard move between rows and eye buttons, never the layer
  const spots = () => ev(`window.Cutout.state.layers.map(l => l.x + ',' + l.y).join(' ')`), at = () => ev(`document.activeElement.getAttribute('aria-label')`);
  const s0 = await spots(), went = [];
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'End', 'Home']) { await key(k); went.push(await at()); }
  check('arrows on a row go to other rows and eye buttons, and move no layer', went.join() === 'One,One,Hide One,Hide Two,Two,One,Two' && (await spots()) === s0, went.join() + ' ' + await spots());
  await ev(`(() => { const S = window.Cutout.state; S.selected = new Set([S.layers[0].id]); S.active = S.layers[0].id; window.Cutout.changed(); })()`);
  await key('Escape'); await key('ArrowRight');
  check('...and after Esc they nudge the selected layer again', (await spots()) !== s0 && (await focused()) === 'body', await spots());
  // Hide with the active layer first of several: all of them hide
  st = await ev(`(() => { const C = window.Cutout, S = C.state; S.selected = new Set(S.layers.map(l => l.id)); S.active = S.layers[0].id; C.changed();
    document.querySelector('#view').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: -1 })); [...document.querySelectorAll('#menu .menu-item')].find(b => b.getAttribute('aria-label') === 'Hide').click();
    const v = S.layers.map(l => l.visible).join(); document.querySelector('#btnUndo').click(); return v; })()`);
  check('Hide hides every selected layer', st === 'false,false', st);
  // Undo until it switches itself off: the canvas gets focus
  // (earlier suites leave a long history: undo it all, then bring three steps back)
  await ev(`(() => { const u = document.querySelector('#btnUndo'), r = document.querySelector('#btnRedo'); for (let i = 0; i < 2000 && !u.disabled; i++) u.click(); for (let i = 0; i < 3; i++) r.click(); u.focus(); })()`);
  let undos = 0; while (undos < 60 && !(await ev(`document.querySelector('#btnUndo').disabled`))) { await key('Enter'); undos++; }
  check('Undo says so, and hands focus to the canvas when it runs out (not to Redo)', await hear(/^Undone$/) && /^#view/.test(await focused()), undos + ' undos, ' + (await spoken()) + ', ' + await focused());
  // Smart fill and Delete on a selection
  await ev(`(() => { const C = window.Cutout, S = C.state; S.layers.length = 0; const k = C.makeCanvas(100, 100), g = C.ctx2d(k); g.fillStyle = '#0a0'; g.fillRect(0, 0, 100, 100); C.addImageLayer(k, 'Green'); S.artboard.w = S.artboard.h = 100; S.sel = { x: 40, y: 40, w: 20, h: 20, mask: new Uint8Array(400).fill(1) }; C.changed(); document.activeElement.blur(); C.fillSelection ? C.fillSelection('smart') : document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', shiftKey: true, bubbles: true })); })()`);
  for (let i = 0; i < 50 && (await spoken()) !== 'Smart fill done'; i++) await wait(100);
  check('Smart fill says when it is done', (await spoken()) === 'Smart fill done', await spoken());
  await key('Delete');
  check('deleting pixels is said', await hear(/^Pixels deleted$/), await spoken());
  // Cut's own message comes once the clipboard has it: its name isn't said first as well
  st = await ev(`(async () => { const C = window.Cutout, S = C.state, a = document.querySelector('#announce'), seen = []; S.sel = null; S.selected = new Set([S.layers[0].id]); S.active = S.layers[0].id; C.changed();
    const mo = new MutationObserver(() => { if (a.textContent) seen.push(a.textContent); }); mo.observe(a, { childList: true, characterData: true, subtree: true });
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', ctrlKey: true, bubbles: true, cancelable: true }));
    for (let i = 0; i < 60 && !seen.length; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 200)); mo.disconnect(); document.querySelector('#btnUndo').click(); return JSON.stringify(seen); })()`);
  check('Cut is said once, by its own message', JSON.parse(st).length === 1 && /^Cut ./.test(JSON.parse(st)[0]), st);
  // 9g. Names: menu headings group their choices, dialogs, the rename field, rows
  await ev(`document.querySelector('#appMenu').click()`);
  st = await ev(`JSON.stringify([...document.querySelectorAll('#menu [role=group]')].map(q => q.getAttribute('aria-label') + ':' + [...q.querySelectorAll('.menu-item')].map(b => b.getAttribute('aria-label'))))`);
  check('menu choices sit in a group named by their heading, commands outside it', /"Theme:System,Light,Dark"/.test(st) && !/About/.test(st), st);
  await ev(`document.querySelector('#appMenu').click()`);
  st = await ev(`JSON.stringify([...document.querySelectorAll('dialog')].filter(d => !document.getElementById(d.getAttribute('aria-labelledby'))?.textContent.trim()).map(d => d.id))`);
  check('every dialog has a name', st === '[]', st);
  for (const id of ['dlgUpdate', 'dlgUpdateReady']) {
    await ev(`document.querySelector('#${id}').showModal()`); await key(' '); await key('Enter');
    st = await ev(`document.querySelector('#${id}').open + ' ' + document.activeElement.tagName`);
    await key('Tab'); const first = await ev(`document.activeElement.className`);
    await ev(`document.querySelector('#${id}').close()`);
    check(`${id}: a stray Space or Enter presses nothing, Tab reaches the main button`, st === 'true H2' && first === 'primary', st + ', ' + first);
  }
  await ev(`(() => { const C = window.Cutout; C.state.sel = null; C.state.selected = new Set([C.state.layers[0].id]); C.state.active = C.state.layers[0].id; C.changed(); document.activeElement.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', code: 'F2', bubbles: true })); })()`);
  st = await ev(`document.activeElement.getAttribute('aria-label')`); await key('Escape');
  check('the rename field has a name', st === 'Layer name', st);
  st = await ev(`(() => { const u = document.querySelector('#layers'), li = u.querySelector('.layer'); return [u.getAttribute('role'), li.getAttribute('role'), li.getAttribute('aria-selected'), [...li.querySelectorAll('[role=gridcell]')].length].join(); })()`);
  check('layers are a grid of rows that say selected', st === 'grid,row,true,2', st);
  // 9g2. Contrast of the quieter parts: labels, hidden layers, the artboard's name, field and checkbox edges, blue on hover
  st = await ev(`(() => { const C = window.Cutout, root = document.documentElement, was = root.dataset.theme, out = {};
    const lum = c => { const [r, g, b] = c.match(/[\\d.]+/g).map(Number).map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const p = document.body.appendChild(document.createElement('i')), rgb = v => { p.style.color = v; return getComputedStyle(p).color; };
    const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2); };
    for (const t of ['light', 'dark']) { root.dataset.theme = t; const stage = t === 'light' ? '#d2dcea' : '#181818', bar = t === 'light' ? '#f0f3f5' : '#2b2b2b'; // (light: as measured on Mica)
      out[t] = { label: ratio('var(--muted)', bar), artboard: Math.min(ratio('var(--stage-label)', stage), t === 'light' ? ratio('var(--stage-label)', '#e6e6e6') : 21), edge: ratio('var(--control-border)', t === 'light' ? '#ffffff' : bar) }; }
    root.dataset.theme = was; p.remove(); return JSON.stringify(out); })()`); o = JSON.parse(st);
  check('labels and the artboard name are 4.5:1, field and checkbox edges 3:1, in both themes', ['light', 'dark'].every(t => o[t].label >= 4.5 && o[t].artboard >= 4.5 && o[t].edge >= 3), st);
  // A tooltip that repeats the name is not read as well: only its shortcut is (what the accessibility tree says)
  const nodes = (await send('Accessibility.getFullAXTree')).result.nodes.filter(n => !n.ignored).map(n => ({ role: n.role?.value, name: String(n.name?.value || ''), desc: String(n.description?.value || '') }));
  const twice = nodes.filter(n => n.desc && n.name && n.name.toLowerCase().startsWith(n.desc.replace(/ \(.+\)$/, '').toLowerCase())).map(n => n.name + ' / ' + n.desc);
  const copyDesc = (nodes.find(n => n.role === 'button' && n.name === 'Copy') || {}).desc;
  check('no name is read twice, and Copy keeps its shortcut', twice.length === 0 && /^(Ctrl\+|⌘)C$/.test(copyDesc), JSON.stringify(twice) + ' ' + copyDesc);
  check('the size fields are called Width and Height', nodes.some(n => n.role === 'textbox' && n.name === 'Width') && nodes.some(n => n.role === 'textbox' && n.name === 'Height') && !nodes.some(n => n.role === 'textbox' && /^[WH]$/.test(n.name)), nodes.filter(n => n.role === 'textbox').map(n => n.name).join());
  // 9h. Contrast themes: what is on has another background than what isn't
  for (const scheme of ['light', 'dark']) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-color-scheme', value: scheme }] }); await wait(100);
    st = await ev(`(() => { const C = window.Cutout, bg = s => getComputedStyle(document.querySelector(s)).backgroundColor, out = {}; C.setTool('wand');
      out.tool = bg('#tools .active') !== bg('#tools button:not(.active)'); out.mode = bg('#selModeSeg .on') !== bg('#selModeSeg button:not(.on)');
      C.setTool('pointer'); C.changed(); out.row = bg('.layer.selected') !== bg('.panel'); out.check = getComputedStyle(document.querySelector('#wandContig')).appearance; return JSON.stringify(out); })()`); o = JSON.parse(st);
    // ...and nothing is see-through, on Windows and the Mac, in either look (the canvas is read where it is empty)
    st = await ev(`(async () => { const d = document.documentElement.dataset, was = { ...d }, out = [];
      for (const [bar, mat] of [['windows', 'mica'], ['inline', 'under-window'], ['windows', 'flat']]) for (const theme of ['light', 'dark']) {
        d.titlebar = bar; d.material = mat; d.theme = theme; await new Promise(r => setTimeout(r, 30));
        for (const s of ['body', '.stage', '.topbar', '.optionsbar', '.toolbar', '.panel', '.statusbar']) { const c = getComputedStyle(document.querySelector(s)).backgroundColor; if (/^rgba/.test(c)) out.push([bar, mat, theme, s, c].join(' ')); }
      }
      for (const k of ['titlebar', 'material', 'theme']) if (was[k] === undefined) delete d[k]; else d[k] = was[k];
      window.Cutout.changed(); await new Promise(r => setTimeout(r, 150));
      const v = document.querySelector('#view'), px = [...v.getContext('2d').getImageData(3, 3, 1, 1).data], stage = getComputedStyle(document.querySelector('.stage')).backgroundColor;
      if ('rgb(' + px.slice(0, 3).join(', ') + ')' !== stage || px[3] !== 255) out.push('canvas ' + px + ' stage ' + stage);
      return JSON.stringify(out); })()`);
    check(`contrast theme (${scheme}): nothing is see-through`, st === '[]', st);
    check(`contrast theme (${scheme}): the tool, the mode and the layer that are on stand out`, o.tool && o.mode && o.row && o.check === 'auto', JSON.stringify(o));
  }
  await send('Emulation.setEmulatedMedia', { features: [] });
  // 9i. 400% zoom (320 × 256): nothing is cut off. Only the browser version gets this narrow (the app's window
  // stops at 720 px), so without the app's Paste button and the Mac's window buttons
  const barWas = await ev(`(() => { const p = document.querySelector('#btnPaste'), d = document.documentElement.dataset, was = JSON.stringify({ paste: p.hidden, title: d.titlebar ?? null }); p.hidden = true; delete d.titlebar; return was; })()`);
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 256, deviceScaleFactor: 1, mobile: false }); await wait(300);
  st = await ev(`JSON.stringify([...document.querySelectorAll('.topbar button, .layer .eye, .statusbar button, #menu')].filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5); }).map(b => b.id || b.title || b.textContent.trim()))`);
  const eraser = await ev(`(() => { const b = document.querySelector('[data-tool=eraser]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), t = document.querySelector('.toolbar').getBoundingClientRect(); return r.bottom <= t.bottom + 0.5 && r.top >= t.top - 0.5 && innerWidth === 320; })()`);
  check('320 × 256: the top bar, the eye buttons and the zoom fit; Eraser can be reached', st === '[]' && eraser, st + ' eraser ' + eraser);
  await ev(`(() => { const o = ${barWas}; document.querySelector('#btnPaste').hidden = o.paste; if (o.title !== null) document.documentElement.dataset.titlebar = o.title; })()`);
  await send('Emulation.clearDeviceMetricsOverride'); await wait(250);
  await ev(`(() => { const C = window.Cutout, S = C.state; Object.assign(S.opts, JSON.parse(window.__optsSaved)); S.layers.length = 0; S.layers.push(...window.__layersSaved); S.sel = null; S.selected.clear(); S.active = null; C.setTool('pointer'); C.changed(); document.activeElement.blur(); delete window.__optsSaved; delete window.__layersSaved; })()`);
  // 10. Reduced motion
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await wait(100);
  const td = await ev(`getComputedStyle(document.querySelector('#toast')).transitionDuration`);
  check('reduced motion: no transitions', /^0s/.test(td), td);
  await send('Emulation.setEmulatedMedia', { features: [] });
  return results;
}
