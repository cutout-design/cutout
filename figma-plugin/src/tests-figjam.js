// Placement tests on a FigJam board (development only; appended after tests.js by build.mjs). Run
// from FigJam: Plugins → Development → Cutout placement tests → Run placement tests. Builds a
// "Plugin cases" section with each kind of board object FigJam lets a plugin make, opens each through
// openLayers() (layers.js) and runs one Done result on it with putBackLayers(): replace (its pixels
// edited: it becomes an image in its place), move, hide, remove. Each case is labeled with its result;
// WRONG or ERROR means a failure. Kinds a plugin can't make (stamps, washi tape, widgets) need a hand check.
async function runFigjamTests() {
  const page = figma.currentPage, out = [];
  const old = page.children.find(n => n.name === 'Plugin cases');
  if (old) old.remove();
  await figma.loadFontAsync({ family: 'Inter', style: 'Medium' });
  try { await figma.loadFontAsync({ family: 'Inter', style: 'Regular' }); } catch (_) { /* Medium is enough */ }
  const right = Math.max(0, ...page.children.map(n => ('x' in n ? n.x + n.width : 0)));
  const holder = figma.createSection(); holder.name = 'Plugin cases';
  holder.x = right + 400; holder.y = 0; holder.resizeWithoutConstraints(2200, 5600);
  const label = (s, x, y) => {
    const t = figma.createText(); t.fontName = { family: 'Inter', style: 'Medium' }; t.characters = s; t.fontSize = 16;
    holder.appendChild(t); t.x = x; t.y = y; return t;
  };
  const at = (n, x, y) => { holder.appendChild(n); n.x = x; n.y = y; return n; };
  // The kinds: each builds a fresh object (and anything it needs) at x, y inside the holder
  const kinds = [
    ['Sticky', (x, y) => { const s = figma.createSticky(); s.text.characters = 'Sticky'; return [at(s, x, y)]; }],
    ['Shape with text', (x, y) => { const s = figma.createShapeWithText(); s.shapeType = 'ROUNDED_RECTANGLE'; s.resize(180, 120); s.text.characters = 'Shape'; return [at(s, x, y)]; }],
    ['Code block', (x, y) => [at(figma.createCodeBlock(), x, y)]], // (its text needs a code font loaded: left empty)
    ['Table', (x, y) => { const t = figma.createTable(2, 2); return [at(t, x, y)]; }],
    ['Text', (x, y) => { const t = figma.createText(); t.fontName = { family: 'Inter', style: 'Medium' }; t.characters = 'Text'; t.fontSize = 40; return [at(t, x, y)]; }],
    ['Section with a sticky', (x, y) => {
      const s = figma.createSection(); s.name = 'Inner section'; s.resizeWithoutConstraints(300, 260); at(s, x, y);
      const k = figma.createSticky(); s.appendChild(k); k.x = 20; k.y = 20; return [s];
    }],
    ['Connector', (x, y) => {
      const a = at(figma.createShapeWithText(), x, y), b = at(figma.createShapeWithText(), x + 260, y);
      a.resize(100, 100); b.resize(100, 100);
      const c = figma.createConnector(); holder.appendChild(c);
      c.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }; c.connectorEnd = { endpointNodeId: b.id, magnet: 'AUTO' };
      return [c];
    }],
    ['Shape with a connector', (x, y) => {
      const a = at(figma.createShapeWithText(), x, y), b = at(figma.createShapeWithText(), x + 260, y);
      a.resize(100, 100); b.resize(100, 100); a.name = 'Connected shape';
      const c = figma.createConnector(); holder.appendChild(c); c.name = 'Its connector';
      c.connectorStart = { endpointNodeId: a.id, magnet: 'AUTO' }; c.connectorEnd = { endpointNodeId: b.id, magnet: 'AUTO' };
      return [a];
    }],
    ['Drawing (vector)', (x, y) => {
      const v = figma.createVector(); v.vectorPaths = [{ windingRule: 'NONZERO', data: 'M 0 0 L 160 60 L 40 120' }];
      v.strokes = [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1 } }]; v.strokeWeight = 6; return [at(v, x, y)];
    }],
    ['Image', (x, y) => {
      const r = figma.createRectangle(); r.name = 'image'; r.resize(320, 210);
      r.fills = [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }, { type: 'IMAGE', scaleMode: 'CROP', imageTransform: [[1, 0, 0], [0, 1, 0]], imageHash: CARD }];
      r.strokes = [{ type: 'SOLID', color: { r: 0.85, g: 0.85, b: 0.85 } }]; r.cornerRadius = 4;
      r.effects = [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.15 }, offset: { x: 0, y: 2 }, radius: 4, spread: 0, visible: true, blendMode: 'NORMAL' }];
      return [at(r, x, y)];
    }],
  ];
  CARD = figma.createImage(figma.base64Decode(CARD_PNG)).hash;
  const actions = ['replace', 'move', 'hide', 'remove'];
  let refused = null; // (openLayers' refusal message: kept, so the run goes on)
  const docRect = (o, m) => ({ x: (o.rect.x - m.union.x) * m.k, y: (o.rect.y - m.union.y) * m.k, w: o.rect.w * m.k, h: o.rect.h * m.k });
  for (let i = 0; i < kinds.length; i++) {
    const [kind, build] = kinds[i];
    for (let j = 0; j < actions.length; j++) {
      const act = actions[j], x = 40 + j * 540, y = 80 + i * 400, name = `${kind}: ${act}`;
      const lab = label(name, x, y - 50);
      let res;
      try {
        // (a selected section opens what's in it: the checks look at its sticky, and the section stays)
        const nodes = build(x, y), sec = nodes[0].type === 'SECTION' ? nodes[0] : null, n = sec ? sec.children[0] : nodes[0];
        const type = n.type, before = { x: n.absoluteTransform[0][2], y: n.absoluteTransform[1][2] };
        refused = null;
        const m = await openLayers(nodes, null, msg => { refused = msg; });
        // sections and connectors are refused (Figma gives no exact place for their picture)
        const refuse = null;
        if (refuse) { res = refused === refuse && !m ? `refused: ${refused}` : `${m ? 'opened' : refused} (WRONG, expected the refusal)`; lab.characters = `${name}
→ ${res}`; out.push(`${name}: ${res}`); continue; }
        if (!m) throw new Error('refused: ' + refused);
        const o = m.opened[0], r = docRect(o, m);
        // a rendered object's picture is exactly its place in Cutout (PNG size = its box × k)
        const png = m.layers[0].bytes, pw = (png[16] << 24 | png[17] << 16 | png[18] << 8 | png[19]), ph = (png[20] << 24 | png[21] << 16 | png[22] << 8 | png[23]);
        const fits = o.kind === 'image' || (Math.abs(pw - r.w) <= 1 && Math.abs(ph - r.h) <= 1);
        const op = act === 'replace' ? { action: o.kind === 'image' ? 'image' : 'replace', bytes: MARKER, density: m.k, place: false, visible: true, ...r }
          : act === 'move' ? { action: 'move', visible: true, ...r, x: r.x + 40 * m.k, dx: 40, dy: 0 }
          : act === 'hide' ? { action: 'move', visible: false, dx: 0, dy: 0, ...r }
          : { action: 'remove' };
        const said = await putBackLayers({ k: m.k, union: m.union, parentId: n.parent.id, topIndex: o.index, ops: [{ nodeId: o.nodeId, opened: o, ...op }], added: [], order: act === 'remove' ? [] : [o.nodeId] });
        // What should be true now
        let ok, saw;
        if (act === 'replace') {
          const img = o.kind === 'image' ? n : holder.findOne(c => c.type === 'RECTANGLE' && c.name === o.name && !c.removed && c.fills.some(f => f.type === 'IMAGE'));
          ok = !!img && (o.kind === 'image' || n.removed) && /1 updated/.test(said);
          saw = img ? `image at ${Math.round(img.x)}, ${Math.round(img.y)}` : 'no image';
          if (kind === 'Shape with a connector') { // (its connector now joins the image)
            const c = holder.children.find(c => c.name === 'Its connector');
            const joined = !!c && !c.removed && !!img && c.connectorStart.endpointNodeId === img.id;
            saw += joined ? '; connector joins the image' : c && !c.removed ? '; connector not joined' : '; connector gone';
            ok = ok && joined;
          }
        } else if (act === 'move' && type === 'CONNECTOR') { // (a connector goes where its ends are)
          ok = !n.removed && n.type === type && Math.abs(n.absoluteTransform[0][2] - before.x) < 0.5;
          saw = `connector stays with its ends (+${Math.round(n.absoluteTransform[0][2] - before.x)})`;
        } else if (act === 'move') {
          ok = !n.removed && n.type === type && Math.abs(n.absoluteTransform[0][2] - before.x - 40) < 0.5 && /1 moved/.test(said);
          saw = `${n.type} at +${Math.round(n.absoluteTransform[0][2] - before.x)}`;
        } else if (act === 'hide') {
          ok = !n.removed && n.visible === false && /1 hidden/.test(said); saw = n.visible === false ? 'hidden' : 'visible';
          n.visible = true; // (so the board shows it)
        } else {
          ok = n.removed && /1 removed/.test(said); saw = n.removed ? 'removed' : 'still there';
        }
        if (sec && sec.removed) { ok = false; saw += '; the section is gone'; }
        if (!fits) { ok = false; saw += `; picture ${pw} × ${ph}, place ${Math.round(r.w)} × ${Math.round(r.h)}`; }
        res = `${said} → ${saw}${ok ? '' : ' (WRONG)'}`;
      } catch (e) { res = 'ERROR ' + (e && e.message || e); }
      lab.characters = `${name}\n→ ${res}`;
      out.push(`${name}: ${res}`);
    }
  }
  // Connectors are never deleted along with an object: a group edited (connector joined to a shape in
  // it), two shapes flattened into one, a shape deleted (connector left loose)
  const pair = (x, y) => { const a = at(figma.createShapeWithText(), x, y), b = at(figma.createShapeWithText(), x + 140, y); a.resize(100, 100); b.resize(100, 100); return [a, b]; };
  const join = (from, x, y) => { const t = at(figma.createShapeWithText(), x, y); t.resize(80, 80); t.name = 'Far end'; const c = figma.createConnector(); holder.appendChild(c); c.connectorStart = { endpointNodeId: from.id, magnet: 'AUTO' }; c.connectorEnd = { endpointNodeId: t.id, magnet: 'AUTO' }; return c; };
  const y0 = 80 + kinds.length * 400;
  const cases2 = [
    ['Group edited', async () => { const [a, b] = pair(40, y0); const c = join(b, 40, y0 + 200); const g = figma.group([a, b], holder); g.name = 'Pair';
      refused = null; const m = await openLayers([g], null, msg => { refused = msg; }); if (!m) throw new Error('refused: ' + refused);
      const o = m.opened[0], said = await putBackLayers({ k: m.k, union: m.union, parentId: holder.id, topIndex: o.index, ops: [{ nodeId: o.nodeId, opened: o, action: 'replace', bytes: MARKER, density: m.k, visible: true, ...docRect(o, m) }], added: [], order: [o.nodeId] });
      const img = holder.children.find(n => n.name === 'Pair' && n.type === 'RECTANGLE'); return { said, ok: !c.removed && !!img && c.connectorStart.endpointNodeId === img.id, saw: c.removed ? 'connector gone' : c.connectorStart.endpointNodeId === (img && img.id) ? 'connector joins the image' : 'connector not joined' }; }],
    ['Two flattened into one', async () => { const [a, b] = pair(620, y0); const c = join(a, 620, y0 + 200);
      const ab = figma.createConnector(); holder.appendChild(ab); ab.name = 'Between'; ab.connectorStart = { endpointNodeId: a.id, magnet: 'RIGHT' }; ab.connectorEnd = { endpointNodeId: b.id, magnet: 'LEFT' };
      refused = null; const m = await openLayers([a, b], null, msg => { refused = msg; }); if (!m) throw new Error('refused: ' + refused);
      const said = await putBackLayers({ k: m.k, union: m.union, parentId: holder.id, topIndex: Math.max(...m.opened.map(o => o.index)), ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, action: 'remove' })),
        added: [{ id: 77, name: 'Flat pair', x: 0, y: 0, w: m.union.w * m.k, h: m.union.h * m.k, visible: true, bytes: MARKER, density: m.k, from: m.opened.map(o => o.nodeId) }], order: ['new:77'] });
      const img = holder.children.find(n => n.name === 'Flat pair'), page = figma.currentPage.id;
      const free = e => !e.endpointNodeId || e.endpointNodeId === page, between = !ab.removed && free(ab.connectorStart) && free(ab.connectorEnd);
      return { said, ok: !c.removed && !!img && c.connectorStart.endpointNodeId === img.id && img.strokes.length === 0 && between, // (no white frame, as Copy as PNG)
        saw: (c.removed ? 'connector gone' : c.connectorStart.endpointNodeId === (img && img.id) ? 'connector joins the image' : 'connector not joined') + (img ? `; frame ${img.strokes.length ? 'on' : 'off'}` : '') + (between ? '; the one between stays loose' : ab.removed ? '; the one between is gone' : '; the one between is joined') }; }],
    ['Flattened with their connector', async () => { const [a, b] = pair(1780, y0); const ab = figma.createConnector(); holder.appendChild(ab); ab.name = 'Their arrow'; ab.connectorStart = { endpointNodeId: a.id, magnet: 'RIGHT' }; ab.connectorEnd = { endpointNodeId: b.id, magnet: 'LEFT' };
      refused = null; const m = await openLayers([a, b, ab], null, msg => { refused = msg; }); if (!m) throw new Error('refused: ' + refused);
      const said = await putBackLayers({ k: m.k, union: m.union, parentId: holder.id, topIndex: Math.max(...m.opened.map(o => o.index)), ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, action: 'remove' })),
        added: [{ id: 78, name: 'Pair with arrow', x: 0, y: 0, w: m.union.w * m.k, h: m.union.h * m.k, visible: true, bytes: MARKER, density: m.k, from: m.opened.map(o => o.nodeId) }], order: ['new:78'] });
      const img = holder.children.find(n => n.name === 'Pair with arrow'), stray = holder.children.filter(n => n.type === 'FRAME').length;
      return { said, ok: a.removed && b.removed && ab.removed && !!img && !stray, saw: (ab.removed ? 'the arrow is in the picture' : 'the arrow is still there') + (stray ? `; ${stray} frames left over` : '') }; }],
    ['In and out of a section', async () => { // (one shape in the section, one on the board itself: opened together)
      const [a] = pair(2360, y0), b = figma.createShapeWithText(); b.resize(100, 100); figma.currentPage.appendChild(b); b.x = holder.x - 400; b.y = holder.y + y0; b.name = 'Outside';
      refused = null; const m = await openLayers([a, b], null, msg => { refused = msg; }); if (!m) throw new Error('refused: ' + refused);
      const ax = a.absoluteTransform[0][2], bx = b.absoluteTransform[0][2];
      const said = await putBackLayers({ k: m.k, union: m.union, parentId: holder.id, topIndex: 0, added: [], order: m.opened.map(o => o.nodeId),
        ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, action: 'move', visible: true, ...docRect(o, m), dx: 40, dy: 0 })) });
      const ok = /2 moved/.test(said) && Math.abs(a.absoluteTransform[0][2] - ax - 40) < 0.5 && Math.abs(b.absoluteTransform[0][2] - bx - 40) < 0.5;
      b.remove(); // (tidy: the board keeps only the section)
      return { said, ok, saw: ok ? 'both moved' : 'not both moved' }; }],
    ['Turned', async () => { // (two shapes turned 15° and -15°: pictured whole, their images cover them)
      const k = at(figma.createShapeWithText(), 2940, y0); k.resize(140, 140); k.rotation = 15; k.name = 'Turned A'; // (stickies can't be turned in FigJam)
      const sh = at(figma.createShapeWithText(), 3240, y0); sh.resize(160, 100); sh.rotation = -15; sh.name = 'Turned B';
      const boxes = [k, sh].map(n => n.absoluteBoundingBox);
      refused = null; const m = await openLayers([k, sh], null, msg => { refused = msg; }); if (!m) throw new Error('refused: ' + refused);
      const said = await putBackLayers({ k: m.k, union: m.union, parentId: holder.id, topIndex: Math.max(...m.opened.map(o => o.index)), added: [], order: m.opened.map(o => o.nodeId),
        ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, action: 'replace', bytes: MARKER, density: m.k, visible: true, ...docRect(o, m) })) });
      const imgs = m.opened.map(o => holder.findOne(c => c.type === 'RECTANGLE' && c.name === o.name && c.fills.some(f => f.type === 'IMAGE')));
      const ib = imgs.map(img => img && img.absoluteBoundingBox), r0 = b => b ? [b.x, b.y, b.width, b.height].map(Math.round).join(',') : 'none';
      const covers = ib.every((q, i) => q && q.x <= boxes[i].x + 0.5 && q.y <= boxes[i].y + 0.5 && q.x + q.width >= boxes[i].x + boxes[i].width - 0.5 && q.y + q.height >= boxes[i].y + boxes[i].height - 0.5);
      return { said, ok: /2 updated/.test(said) && covers, saw: (covers ? 'both images cover their turned objects' : 'an image misses its object') + `; objects ${boxes.map(r0).join(' / ')}; images ${ib.map(r0).join(' / ')}` }; }],
    ['Deleted', async () => { const [a] = pair(1200, y0); const c = join(a, 1200, y0 + 200); const bb = a.absoluteBoundingBox, mid = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
      refused = null; const m = await openLayers([a], null, msg => { refused = msg; }); if (!m) throw new Error('refused: ' + refused);
      const o = m.opened[0], said = await putBackLayers({ k: m.k, union: m.union, parentId: holder.id, topIndex: o.index, ops: [{ nodeId: o.nodeId, opened: o, action: 'remove' }], added: [], order: [] });
      // (a loose end reports the page as its node)
      const e = !c.removed && c.connectorStart, free = !!e && (!e.endpointNodeId || e.endpointNodeId === figma.currentPage.id);
      // where the loose end is: FigJam's position is the canvas point (checked against the shape's old center)
      const at = free && e.position && Math.abs(e.position.x - mid.x) < 2 && Math.abs(e.position.y - mid.y) < 2;
      return { said, ok: free && at, saw: (c.parent ? `connector now in ${c.parent.type}; ` : '') + (c.removed ? 'connector gone' : !free ? 'still joined ' + JSON.stringify(e) : (at ? 'at the old center; ' : `not at the old center ${Math.round(mid.x)}, ${Math.round(mid.y)}; `)) + `loose at ${Math.round(e.position.x)}, ${Math.round(e.position.y)}` }; }],
  ];
  for (let i = 0; i < cases2.length; i++) {
    const [name, runCase] = cases2[i], lab = label(name, 40 + i * 580, y0 - 50);
    let res;
    try { const r = await runCase(); res = `${r.said} → ${r.saw}${r.ok ? '' : ' (WRONG)'}`; } catch (e) { res = 'ERROR ' + (e && e.message || e); }
    lab.characters = `Connectors, ${name}
→ ${res}`;
    out.push(`Connectors, ${name}: ${res}`);
  }
  figma.viewport.scrollAndZoomIntoView([holder]);
  console.log(out.join('\n'));
  const bad = out.filter(l => /WRONG|ERROR/.test(l));
  // the results in a window, to read or copy (closes with its ×)
  const text = (bad.length ? `${bad.length} FigJam cases failed` : `FigJam cases ran: ${out.length} right`) + '\n\n' + out.join('\n');
  figma.showUI(`<textarea style="width:100%;height:96vh;font:11px monospace">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</textarea>`, { width: 640, height: 520, title: 'FigJam cases' });
  return out;
}
