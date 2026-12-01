// Snapping and spacing guides (cutout/snap.js) and number-field math (cutout/expr.js): the files on
// their own, then snapping while dragging layers in the app. Run: await snapTests()
window.snapTests = async () => {
  const Snap = window.CutoutSnap, Expr = window.CutoutExpr, C = window.Cutout, S = C.state, vc = document.querySelector('#view'), $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const R = (x, y, w, h) => ({ x, y, w, h });

  try {
    /* ---- snap.js on its own */
    check('snap.js and expr.js are loaded and frozen', !!Snap && !!Expr && Object.isFrozen(Snap) && Object.isFrozen(Expr));
    const a = R(20, 20, 100, 100), b = R(220, 20, 100, 100), far = R(300, 250, 100, 100);
    const t = Snap.snapTargets({ w: 600, h: 400 }, [a, b]);
    check('targets: edges and centers of the artboard and each rectangle', t.xs.length === 9 && t.ys.length === 9 && t.xs.map(o => o.v).join() === '0,300,600,20,70,120,220,270,320' && t.ys.map(o => o.v).join() === '0,200,400,20,70,120,20,70,120', t.xs.map(o => o.v).join());
    check('...each target says whose it is', t.xs[3].r === a && t.xs[8].r === b && t.xs[0].r.w === 600);
    let s = Snap.bestSnap([223, 273, 323], t.xs, 6);
    check('the closest target within reach wins', !!s && s.delta === -3 && s.v === 220 && s.r === b, JSON.stringify(s && { d: s.delta, v: s.v }));
    check('nothing within reach: no snap', Snap.bestSnap([230, 280, 330], t.xs, 6) === null);
    s = Snap.bestSnap([118, 304], t.xs, 6);
    check('of two candidates the nearer one is taken', !!s && s.delta === 2 && s.v === 120, JSON.stringify(s && { d: s.delta, v: s.v }));
    check('rectangles in the same row overlap across the axis; others do not', Snap.crossOverlap(a, b, 'x') && !Snap.crossOverlap(a, far, 'x') && Snap.crossMid(a, b, 'x') === 70);
    let gaps = Snap.existingGaps([a, b, far], 'x');
    check('existing gaps: the one between neighbours in a row', gaps.length === 1 && gaps[0].g === 100 && gaps[0].a === a && gaps[0].b === b, JSON.stringify(gaps.map(g => g.g)));
    const c = R(420, 20, 100, 100);
    gaps = Snap.existingGaps([a, b, c], 'x');
    check('...not the gap across a rectangle in between', gaps.length === 2 && gaps.every(g => g.g === 100), JSON.stringify(gaps.map(g => g.g)));
    check('...and none along the other axis for a row', Snap.existingGaps([a, b, c], 'y').length === 0);
    gaps = Snap.existingGaps([a, b], 'x');
    s = Snap.spacingSnap('x', R(423, 30, 100, 100), [a, b], gaps, 6);
    check('spacing: after the last one, the same gap as the pair before', !!s && s.kind === 'after' && s.delta === -3 && s.L === b && s.ref === gaps[0], JSON.stringify(s && { k: s.kind, d: s.delta }));
    let g = s ? Snap.gapGuides('x', s, R(420, 30, 100, 100)) : [];
    check('...its markers: the new gap and the one it matches, both 100', g.length === 2 && g.every(m => m.type === 'gap' && m.axis === 'x' && m.label === 100) && g[0].a === 320 && g[0].b === 420 && g[1].a === 120 && g[1].b === 220, JSON.stringify(g.map(m => [m.a, m.b, m.label])));
    const e = R(620, 20, 100, 100);
    s = Snap.spacingSnap('x', R(417, 20, 100, 100), [b, e], [], 6);
    check('spacing: centered between two neighbours', !!s && s.kind === 'between' && s.delta === 3 && s.L === b && s.R === e, JSON.stringify(s && { k: s.kind, d: s.delta }));
    g = s ? Snap.gapGuides('x', s, R(420, 20, 100, 100)) : [];
    check('...its markers: equal gaps on both sides', g.length === 2 && g[0].label === 100 && g[1].label === 100, JSON.stringify(g.map(m => m.label)));
    s = Snap.spacingSnap('x', R(18, 20, 100, 100), [b, c], Snap.existingGaps([b, c], 'x'), 6);
    check('spacing: before the first one', !!s && s.kind === 'before' && s.delta === 2 && s.R === b, JSON.stringify(s && { k: s.kind, d: s.delta }));
    check('spacing: nothing in the same row, no snap', Snap.spacingSnap('x', R(423, 300, 100, 100), [a, b], gaps, 6) === null);
    const col = [R(20, 20, 100, 50), R(20, 110, 100, 50)];
    s = Snap.spacingSnap('y', R(30, 203, 100, 50), col, Snap.existingGaps(col, 'y'), 6);
    check('spacing works down a column too', !!s && s.kind === 'after' && s.delta === -3, JSON.stringify(s && { k: s.kind, d: s.delta }));

    /* ---- expr.js on its own */
    const ev = Expr.evalExpr, same = (x, y) => Number.isNaN(y) ? Number.isNaN(x) : Math.abs(x - y) < 1e-9;
    const table = [['60/2', 0, 30], ['(100+20)*2', 0, 240], ['*2', 50, 100], ['/4', 50, 12.5], ['+10', 50, 60], ['-5', 50, -5], ['50%', 80, 40], ['12.5%', 200, 25], ['1,5', 0, 1.5], ['3×4', 0, 12], ['3x4', 0, 12], ['8÷2', 0, 4], [' 7 ', 0, 7], ['2*-3', 0, -6], ['--4', 0, 4], ['.5+.5', 0, 1], ['2+3*4', 0, 14], ['(2+3)*4', 0, 20], ['100-50%', 100, 50],
      ['', 5, NaN], ['abc', 5, NaN], ['1/0', 5, NaN], ['2+', 5, NaN], ['2 (3)', 5, NaN], ['(2', 5, NaN], ['alert(1)', 5, NaN], ['1e3', 5, NaN], ['2**3', 5, NaN]];
    const wrong = table.filter(([str, cur, want]) => !same(ev(str, cur), want)).map(([str, cur]) => `${str} → ${ev(str, cur)}`);
    check(`number-field math: ${table.length} expressions`, !wrong.length, wrong.join('; '));

    /* ---- in the app: dragging a layer snaps */
    window.dispatchEvent(new Event('resize')); await wait(50);
    const client = (x, y) => { const r = vc.getBoundingClientRect(), d = devicePixelRatio || 1; return { clientX: r.left + (Math.round(C.view.ox) + x * C.view.s) / d, clientY: r.top + (Math.round(C.view.oy) + y * C.view.s) / d }; };
    const ptr = (type, x, y, o = {}) => vc.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, ...client(x, y), ...o }));
    const dragBy = async (x0, y0, dx, dy, o = {}) => { ptr('pointerdown', x0, y0, o); for (let i = 1; i <= 6; i++) ptr('pointermove', x0 + dx * i / 6, y0 + dy * i / 6, o); await wait(10); ptr('pointerup', x0 + dx, y0 + dy, o); await wait(20); };
    const image = (w, h, color) => { const k = C.makeCanvas(w, h), gg = C.ctx2d(k); gg.fillStyle = color; gg.fillRect(0, 0, w, h); return k; };
    const setup = async (cx = 300, cy = 250) => {
      S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
      C.addImageLayer(image(600, 400, '#ffffff'), 'Paper'); await wait(20);
      C.addImageLayer(image(100, 100, '#ff0000'), 'A', { x: 20, y: 20 }); C.addImageLayer(image(100, 100, '#0000ff'), 'B', { x: 220, y: 20 }); C.addImageLayer(image(100, 100, '#00aa00'), 'C', { x: cx, y: cy }); await wait(20);
      S.selected.clear(); S.active = null; C.changed(); await wait(20);
    };
    const pos = () => { const l = S.layers.find(x => x.name === 'C'); return `${l.x},${l.y}`; };
    const thr = 6 * (devicePixelRatio || 1) / C.view.s; // the snap distance in document pixels at this zoom
    check('(the view is near 100%, so 3 px is within snapping reach and 12 px is not)', thr > 3.5 && thr < 11, thr.toFixed(2));
    await setup();
    await dragBy(350, 300, -77, 25);
    check('a layer dragged to 3 px from another one\'s left edge snaps to it', pos() === '220,275', pos());
    await setup();
    await dragBy(350, 300, -77, 25, { ctrlKey: true });
    check('...and with Ctrl held it does not', pos() === '223,275', pos());
    await setup();
    await dragBy(350, 300, -65, 25);
    check('12 px away is too far to snap', pos() === '235,275', pos());
    await setup();
    await dragBy(350, 300, -48, -228);
    check('both ways at once: its center to the artboard\'s center, its top to the row\'s top', pos() === '250,20', pos());
    await setup(440, 250);
    await dragBy(490, 300, -17, -227);
    check('into a row: the same gap as the two before it, and their top edge', pos() === '420,20', pos());
    await setup(440, 250);
    await dragBy(490, 300, -17, -227, { ctrlKey: true });
    check('...and with Ctrl held, exactly where it was dropped', pos() === '423,23', pos());
    C.undo(); await wait(20);
  } catch (e) { check('the suite ran to the end', false, e.message); }
  S.layers.length = 0; S.selected.clear(); S.active = null; S.sel = null; C.setTool('pointer'); C.changed();
  return results;
};
