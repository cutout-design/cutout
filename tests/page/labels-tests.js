// Information only where it's needed: no pointer readout in the status bar, no separate eyedropper
// (each color swatch has its own), and one badge under what's dragged (marquee size, moved layers).
// Run in Cutout's page, then: await labelsTests()
window.labelsTests = async () => {
  const C = window.Cutout, S = C.state, V = C.view, vc = document.querySelector('#view'), $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  window.dispatchEvent(new Event('resize')); await wait(50);
  const dpr = devicePixelRatio || 1, R = () => vc.getBoundingClientRect();
  const ptr = (type, clientX, clientY, buttons = 0) => vc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons, clientX, clientY }));
  const key = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, bubbles: true, cancelable: true }));
  const reset = () => { S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; S.artboard.bg = null; C.setTool('pointer'); C.changed(); };
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  // document pixel → client point (the center of that pixel)
  const at = (x, y) => { const r = R(); return { x: r.left + (Math.round(V.ox) + (x + 0.5) * V.s) / dpr, y: r.top + (Math.round(V.oy) + (y + 0.5) * V.s) / dpr }; };
  // the view canvas's pixel at a client point
  const shown = (cx, cy) => { C.render(); const r = R(), d = vc.getContext('2d').getImageData(Math.round((cx - r.left) * dpr), Math.round((cy - r.top) * dpr), 1, 1).data; return [d[0], d[1], d[2]]; };
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
  // A 400 × 300 artboard with a red block on its left half
  const setup = async () => {
    reset();
    S.artboard.w = 400; S.artboard.h = 300;
    C.addImageLayer(image(200, 300, '#e02020'), 'Red', { x: 0, y: 0 });
    S.selected.clear(); S.active = null; C.changed();
    V.s = dpr; V.ox = 60 * dpr; V.oy = 60 * dpr; C.render(); await wait(20);
  };

  try {
    check('no pointer position or color in the status bar', !$('#cursorPos') && !$('#cursorColor') && !$('#cursorChip'));
    check('I is no shortcut (each color swatch has its own eyedropper)', !Object.values(C.commands).some(c => c.key === 'I'));

    // Marquee: a badge with the size under the selection while dragging, gone after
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

    // Scaled with its proportions, a layer shows one percentage, not two that differ by rounding
    await setup(); C.setTool('pointer');
    S.layers[0].canvas = image(300, 200, '#e02020'); // 300 × 200: 199 × 133 rounds to 66% and 67%
    S.selected.add(S.layers[0].id); S.active = S.layers[0].id; S.opts.lockRatio = true; C.changed(); await wait(20);
    const lw = $('#lw'); lw.value = '199'; lw.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
    check('scaled with its proportions: one percentage', $('#lscale').textContent === '66%', `${$('#lw').value} × ${$('#lh').value}: ${$('#lscale').textContent}`);
    $('#lh').value = '60'; $('#lh').dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
    S.opts.lockRatio = false; C.changed();
    const lh = $('#lh'); lh.value = '150'; lh.dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
    check('stretched: both percentages', /^\d+% × \d+%$/.test($('#lscale').textContent), `${$('#lw').value} × ${$('#lh').value}: ${$('#lscale').textContent}`);
    S.opts.lockRatio = true;
    await setup(); S.layers[0].canvas = image(10, 10, '#e02020');
    S.selected.add(S.layers[0].id); S.active = S.layers[0].id; S.opts.lockRatio = false; C.changed(); await wait(20);
    $('#lw').value = '11'; $('#lw').dispatchEvent(new Event('change', { bubbles: true })); await wait(30);
    check('11 × 10 of 10 × 10: two percentages, not one', $('#lscale').textContent === '110% × 100%', `${$('#lw').value} × ${$('#lh').value}: ${$('#lscale').textContent}`);
    S.opts.lockRatio = true;

    // No room under the layer (its bottom near the canvas edge): the badge stays just inside the bottom,
    // never jumps above it, on every step of a drag across that line (it flickered before)
    await setup(); C.setTool('pointer');
    S.selected.add(S.layers[0].id); S.active = S.layers[0].id; C.changed();
    const vh = vc.height; V.oy = vh - 330 * V.s; C.render(); await wait(20); // the layer's bottom 30 px above the canvas edge
    const corner = at(199, 299), rowAt = y => shown(at(100, 0).x, y);
    const bottomRow = R().bottom - 4 - 3, topRow = R().top + 4 + 3; // the badge's lower / upper edge (no text there) when held at the bottom / flipped to the top
    const plainTop = rowAt(topRow);
    ptr('pointerdown', corner.x, corner.y, 1);
    let seq = '', jumped = 0;
    for (let i = 1; i <= 12; i++) {
      ptr('pointermove', corner.x + i * 3, corner.y + i * 2, 1);
      const sx = (at(0, 0).x + at(200 + i * 3, 0).x) / 2;
      seq += same(shown(sx, bottomRow), [0, 115, 231]) ? '#' : '.';
      if (!same(rowAt(topRow), plainTop)) jumped++;
    }
    ptr('pointerup', corner.x + 36, corner.y + 24); await wait(20);
    // (the first steps can stay within the handle's snap, so nothing has scaled yet)
    check('no room below: the resize badge stays at the canvas bottom once shown, every step', /^\.{0,3}#+$/.test(seq) && jumped === 0, `${seq}, at the top ${jumped}`);
    // Mac title bar: theme.js reads the look main.js passes as ?titlebar= (a stray character in its
    // pattern once left the window buttons over Cutout ▾). Its pattern, tried on the queries main.js sends.
    const src = await (await fetch('theme.js')).text();
    const m = /var bar = [^/]*\/(.+)\/\.exec\(location\.search\)/.exec(src);
    const re = m && new RegExp(m[1]);
    const got = q => { const r = re && re.exec(q); return r ? r[1] : null; };
    check('Title bar: theme.js reads ?titlebar=inline (Mac) and windows, nothing else',
      got('?titlebar=inline') === 'inline' && got('?titlebar=windows') === 'windows' && got('?titlebar=glass') === null && got('?titlebar=other') === null && got('') === null,
      m ? m[1] : 'pattern not found');
    // Windows 11: the material main.js passes as ?material=
    const mm = /var mat = [^/]*\/(.+)\/\.exec\(location\.search\)/.exec(src), mre = mm && new RegExp(mm[1]);
    const gotM = q => { const r = mre && mre.exec(q); return r ? r[1] : null; };
    check('theme.js reads ?material=mica, flat (Windows) and under-window (Mac), nothing else',
      gotM('?titlebar=windows&material=mica') === 'mica' && gotM('?material=acrylic') === null && gotM('?material=flat') === 'flat' && gotM('?material=under-window') === 'under-window' && gotM('?material=tabbed') === null && gotM('?material=sidebar') === null,
      mm ? mm[1] : 'pattern not found');

    // Off the artboard, layers are drawn faint and the empty canvas keeps its own color (on Windows it is
    // see-through: a wash over the whole outside made it look flat)
    await setup(); C.setTool('pointer');
    const aw = S.artboard.w, ah = S.artboard.h; // (the first image sets the artboard to its size)
    S.layers[0].x = aw - 100; C.changed(); await wait(20); // the red block's right part off the artboard
    const px = (x, y) => { C.render(); const p = at(x, y), r = R(); return [...vc.getContext('2d').getImageData(Math.round((p.x - r.left) * dpr), Math.round((p.y - r.top) * dpr), 1, 1).data]; };
    const inside = px(aw - 50, 150), off = px(aw + 50, 150), empty = px(aw + 50, ah + 40);
    S.layers[0].visible = false; C.changed();
    const offHidden = px(aw + 50, 150);
    S.layers[0].visible = true; C.changed();
    check('off the artboard: the layer shows faintly, not in full', off.join() !== inside.join() && off.join() !== offHidden.join(), `inside ${inside}, off ${off}, off without the layer ${offHidden}`);
    check('...and the empty canvas is just the canvas color', empty.join() === offHidden.join(), `${empty} vs ${offHidden}`);
    // Two opaque layers overlapping off the artboard: the top one hides the bottom one there too (fading each
    // layer on its own once let the lower one show through)
    C.addImageLayer(image(100, 100, '#2040e0'), 'Blue', { x: aw + 50, y: 100 }); C.changed(); await wait(20);
    const overlap = px(aw + 75, 150), blueAlone = px(aw + 130, 150);
    check('off the artboard, the top layer hides the one under it', overlap.join() === blueAlone.join(), `over red ${overlap}, alone ${blueAlone}`);
    S.layers.pop(); C.changed();

    // Windows 11: Cutout ▾ → Appearance, above Color profile
    if (document.documentElement.dataset.titlebar === 'windows') {
      const before = document.documentElement.dataset.material;
      $('#appMenu').click(); await wait(50);
      const heads = [...document.querySelectorAll('.menu .menu-heading')].map(e => e.textContent.trim());
      const solid = [...document.querySelectorAll('.menu .menu-item')].find(e => e.textContent.trim() === 'Solid');
      // opened from the keyboard, the first item has focus: it must be clearly marked
      $('#appMenu').click(); await wait(30);
      $('#appMenu').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })); await wait(50);
      const fi = document.activeElement, fs = fi && fi.classList.contains('menu-item') ? getComputedStyle(fi) : null;
      check('Windows: keyboard focus in a menu shows an accent ring', !!fs && fs.outlineStyle === 'solid' && parseFloat(fs.outlineWidth) >= 2, fs ? fs.outlineStyle + ' ' + fs.outlineWidth : 'no focused item');
      key('Escape'); await wait(30);
      $('#appMenu').click(); await wait(50);
      check('Windows: an Appearance group above Color profile', heads.indexOf('Appearance') >= 0 && heads.indexOf('Appearance') < heads.indexOf('Color profile'), heads.join(' / '));
      if (solid) solid.click();
      await wait(50);
      check('...picking Solid switches the material', document.documentElement.dataset.material === 'flat');
      $('#appMenu').click(); await wait(50);
      const back = [...document.querySelectorAll('.menu .menu-item')].find(e => e.textContent.trim() === (before === 'flat' ? 'Solid' : 'Translucent'));
      if (back) back.click(); else key('Escape');
      await wait(50);
    }
  } catch (e) {
    check('labels tests ran without an error', false, e && e.message);
  } finally {
    ptr('pointerup', 0, 0);
    key('Escape');
    reset();
  }
  return results;
};
