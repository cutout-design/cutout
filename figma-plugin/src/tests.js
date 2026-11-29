// Placement tests (development only; never in a published build). Built into dist/tests/ by
// build.mjs; run from Figma: Plugins → Development → Cutout placement tests → Run placement tests.
// Builds a "Plugin cases" page with a made-up card image (CARD_PNG: a light card, a red circle and a
// blue square) in different setups and runs putBack() (code.js) with made-up Done messages. A
// half-transparent magenta marker should land exactly on the card's blue square (image pixels
// 420..560, 120..260) in every case; the trim cases should shrink the layer to just that square.
const MARKER = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,8,0,0,0,8,8,6,0,0,0,196,15,190,139,0,0,0,19,73,68,65,84,120,156,99,248,207,112,98,1,62,204,48,50,20,0,0,87,73,153,193,127,57,128,51,0,0,0,0,73,69,78,68,174,66,96,130]);
const CARD_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAoAAAAGkCAYAAAChGJSeAAAKbklEQVR42u3WQQ3AIBBFQYxUCAawg2sEkOwZLJAeSNOdwxj4ycIrEbEAAMijGAEAQAACACAAAQAQgAAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAAhAAAAEIACAAAQAQAACACAAAQAQgAAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAAhAAAAEIACAAAQAQAACACAAAQAQgAAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAAhAAAABCACAAAQAQAACACAAAQAQgAAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAAhAAAABCACAAAQAQAACACAAAQAQgAAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAALQCAAAAhAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAEIAAAAhAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAEIAAAAhAAAAEIAIAABABAAMI3jNquszsAAhB+GnrCEAABCGJPFAIgAEHwCUIABCCIPjEIgAAE0ScGARCAiD7EIAACENGHGARAACL8EIIACECEnxAEAAGI8BOCACAAEX5CEAABCMJPCAIgAEH4CUEABCAIPyEIgABE+CEEARCAiD9EIAACEOGHEARAACL+EIEACECEH0KQjJ4+4ZibEYCIP0QgAhABiABE/CECEYAIQAQgwg8hiABEACIAEX+IQAQgAlAAIv5ABCIAEYACEOEHQhABiAAUgIg/EIEIQASgAET8IQJBACIABSDiDxEIAhABKAARf4hAEIAIQAGI+EMEggBEAApAxB8iEAEIAlAAIv4QgQhAEIACEPGHCEQAIgARgIg/RCACEAGIABR/IAIRgAhABKD4AxGIAEQACkAjiD8QgQhABKAARPyBCEQAIgAFIAIQBCACEAEoABF/IAIRgAhAAYj4AxGIAEQACkDEH4hABCACUAAiAEEAIgARgAIQ8YcIRACCABSAiD9EIAIQBKAARPwhAhGAIAAFoAAEAYgARAAiAMUfiEAEIAIQASj+QAQiABGACEABCAIQAYgAFICIPxCBCEAEoABE/IEIRAAiAAUgAhAEIAIQASgAEX8gAhGACEABiAAEAYgARAAKQMQfiEAEIAJQACIAQQAiABGAAhDxByJQAIIAFIACEASg90AAggAUgOIPRCACEAGIABSAIAARgAhABKD4AxGIAEQAIgAFIAhABCACEAEo/kAEIgARgAIQAQgCEAGIABSAiD8QgQhABKAARACCAEQAIgAFIOIPRCACEAEoABGAIAARgAhAAYgABAGIAEQACkDx5zMHEYioQQAKQAEICEABCAJQAApAQAAKQBCAAlD8gQj0jghABCACUACCAEQAIgARgAIQBCACEAGIABR/IAIRgAhAAYgABAGIAEQACkAEIAhABCACUAAi/kAEIgARgAIQAQgCEAGIABSACEAQgAhABKAARACCAEQAIgAFoPgDRCACEAEoAAUgIAAFIAhAASgAAQEoAEEACkABCAhAAYgAdDMCUAACAlAAIgARgOIPRCACEAGIABSAIAARgAhABKAABAGIAEQACkAEIAhABCACUAAiAEEAIgARgAIQAQgCEAGIABSAiD8QgQhABKAARACCAEQAIgAFoAAEBCACEAEoAAUgIAARgAhAASgAAQEoAEEACkABCAhAAQgCUAAKQEAACkAEIAJQAAICUAAiABGAAhAEIAIQAYgAFIAgABGACEABiAAEAYgARAAKQAQgCEAEIAJQACIAQQAiABGAAhABCAIQAYgAFIAIQBCACEAEoABEAIIARAAiAAWgAAQEIAIQASgABSAgAAUgCEABKAABASgAQQAKQAEICEABCG5GAApAQAAKQAQgAlAAggBEACIAEYACEAQgAhABiAAUgCAAEYAIQAGIAAQBiABEAApABCAIQAQgAlAAIgBBACIAEYACEAEIAhABiAAUgAhAEIAIQASgAEQEgvhDACIABaAABAQgAhABKAAFICAABSAIQAEoAAEBKABBAApAAQgIQAGIAEQACkBAAApABCACUASC+EMAIgARgAIQBCACEAEoAI0gAEEAIgARgAIQAQgCEAGIABSACEAQgAhABKAARASC+EMAIgAFIAIQBCACEAEoABGAIAARgAhAAYgABAGIAEQACkARCIg/AShqEIACUAACAlAAggAUgAIQEIACEASgABSBIP4QgAhABKAABAGIAEQAIgAFIAhABCACEAEoAkH8IQARgAIQAQgCEAGIABSACEAQgAhABKAARASC+EMAIgAFIAIQBCACEAEoABGAIAARgAhAAYgIBPGHAEQACkAEIAhABCACUADicwfxJwBBAApAAQgIQAEIAlAAikAQfwhABCACUACCAEQAIgARgCIQxB8CEAGIABSAIAARgAhABKAIBPEHIAARgCAAAQQgIhDEH4AARACCAAQQgIhAEH8AAhABCAIQQAAiAkH8AQhABCAIQAABiAhE/AEgABGBiD8ABKAABAEIgAAUgSD+ABCAIhDEHwACUACCAAQQgIhAEH8AAhARCOIPQAAiAkH8AQhABCAIQAABiAgE8QcgABGBIP4ABCAiEPEHgABEACIAARCAiEDEHwACEBGI+ANAACICEX8ACEBEIOIPAAEoAkH8ASAARSCIPwABiAgE8QcgABGBIP4ABCAiEMQfgABEBCL+ABCAiEDEHwACEBGI+ANAACICEX8ACECEIMIPAAGICET8ASAAEYGIPwAEIEIQ4QeAAEQEIv4AEICIQMQfgAA0BEIQ4QcgAEEEij8ABCAIQeEHgABEBCL+ABCACEGEHwACECGI8ANAACIEEX4ACECEIMIPAAGIEET4ASAAEYIIPwAEIEIQ4QeAAEQICj8AEICIQdEHAAIQMSj6ABCAIAZFHwACEMSg6ANAAIIgFHwACEAQhWIPAAEI6cPQ7gAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAQgAAACEAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAQgAAAAhAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAQgAAAAhAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAEIAAAAhAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACACAAAQAEIAAAAhAAAAEIAIAABABAAAIAIAABABCAAAAIQAAABCAAAAIQAAABCACAAAQAQAACAAhAIwAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAAhAAAAEIAAAAhAAAAEIAIAABAAQgAAACEAAAAQgAAACEAAAAQgAgAAEAEAAAgAgAAEAEIAAAAhAAADe21FR1L8Lzz64AAAAAElFTkSuQmCC';
const SIZE = { width: 640, height: 420 };
let CARD = null; // the card image's hash in the file (made at the start of the run)
const SQUARE = { x: 420, y: 120, w: 140, h: 140 };

async function runTests() {
  try { return figma.editorType === 'figjam' ? await runFigjamTests() : await runTestsInner(); } // (FigJam: tests-figjam.js)
  catch (e) { figma.closePlugin('Tests stopped: ' + (e && e.message || e)); }
}
async function runTestsInner() {
  CARD = figma.createImage(figma.base64Decode(CARD_PNG)).hash;
  const old = figma.root.children.find(p => p.name === 'Plugin cases');
  if (old && figma.root.children.length > 1) {
    if (figma.currentPage === old) await figma.setCurrentPageAsync(figma.root.children.find(p => p !== old));
    old.remove();
  }
  const page = figma.createPage(); page.name = 'Plugin cases';
  await figma.setCurrentPageAsync(page);
  const img = (mode, extra = {}) => [Object.assign({ type: 'IMAGE', scaleMode: mode, imageHash: CARD }, extra)];
  const rect = (name, w, h, x, y, fills) => { const r = figma.createRectangle(); r.name = name; r.resize(w, h); r.x = x; r.y = y; r.fills = fills; return r; };
  const label = (text, x, y) => { const t = figma.createText(); t.characters = text; t.fontSize = 20; t.x = x; t.y = y; page.appendChild(t); return t; };
  await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
  const autoLayout = name => { const f = figma.createFrame(); f.name = name; f.layoutMode = 'VERTICAL'; f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'AUTO'; f.itemSpacing = 10; return f; };

  // The cases: [label, the image layer, where to put the label]
  const cases = [];
  const add = (name, node, x, y) => { cases.push({ name, node, label: label(name, x, y - 60) }); };
  const plain = rect('Plain', 640, 420, 100, 100, img('FILL')); page.appendChild(plain); add('Plain (piece)', plain, 100, 100);
  const rot = rect('Rotated', 640, 420, 900, 100, img('FILL')); page.appendChild(rot); rot.rotation = 15; add('Rotated 15° (piece)', rot, 900, 100);
  const crop = rect('Crop', 400, 300, 1700, 100, img('CROP', { imageTransform: [[0.5, 0, 0.4], [0, 0.7, 0.1]] })); page.appendChild(crop); add('Crop (piece)', crop, 1700, 100);
  const fit = rect('Fit', 500, 500, 2300, 100, img('FIT')); page.appendChild(fit); add('Fit (piece)', fit, 2300, 100);
  const fr = figma.createFrame(); fr.name = 'Frame with child'; fr.resize(640, 420); fr.x = 100; fr.y = 800; fr.fills = img('FILL'); page.appendChild(fr);
  fr.appendChild(rect('Child', 60, 60, 20, 20, [{ type: 'SOLID', color: { r: 0, g: 0.6, b: 0.3 } }])); add('Frame with child (piece)', fr, 100, 800);
  const comp = figma.createComponent(); comp.name = 'Card comp'; comp.resize(320, 210); comp.x = 900; comp.y = 800; comp.fills = [];
  comp.appendChild(rect('Comp image', 320, 210, 0, 0, img('FILL'))); page.appendChild(comp);
  const inst = comp.createInstance(); inst.x = 1300; inst.y = 800; page.appendChild(inst); add('Instance (piece)', inst.children[0], 1300, 800);
  const al = autoLayout('Auto layout'); al.x = 1700; al.y = 800; page.appendChild(al);
  const ai = rect('AL image', 320, 210, 0, 0, img('FILL')); al.appendChild(ai);
  al.appendChild(rect('AL below', 320, 40, 0, 0, [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8 } }])); add('Auto layout (piece)', ai, 1700, 800);
  const holder = figma.createFrame(); holder.name = 'Holder'; holder.resize(500, 400); holder.x = 2300; holder.y = 800; page.appendChild(holder);
  const gi = rect('Group image', 320, 210, 60, 80, img('FILL')); holder.appendChild(gi);
  const go = rect('Group other', 40, 40, 400, 300, [{ type: 'SOLID', color: { r: 1, g: 0.7, b: 0 } }]); holder.appendChild(go);
  figma.group([gi, go], holder).name = 'Group'; add('Group in a frame (piece)', gi, 2300, 800);
  // trims: the layer shrinks to the square, content stays put
  const tPlain = rect('Trim plain', 640, 420, 100, 1500, img('FILL')); page.appendChild(tPlain); add('Trim plain', tPlain, 100, 1500);
  const tRot = rect('Trim rotated', 640, 420, 900, 1500, img('FILL')); page.appendChild(tRot); tRot.rotation = 15; add('Trim rotated', tRot, 900, 1500);
  const tCrop = rect('Trim crop', 400, 300, 1700, 1500, img('CROP', { imageTransform: [[0.5, 0, 0.4], [0, 0.7, 0.1]] })); page.appendChild(tCrop); add('Trim crop', tCrop, 1700, 1500);
  const tFr = figma.createFrame(); tFr.name = 'Trim frame'; tFr.resize(640, 420); tFr.x = 2300; tFr.y = 1500; tFr.fills = img('FILL'); page.appendChild(tFr);
  tFr.appendChild(rect('Child', 60, 60, 20, 20, [{ type: 'SOLID', color: { r: 0, g: 0.6, b: 0.3 } }])); add('Trim frame with child', tFr, 2300, 1500);
  const tTrimPiece = rect('Trim + piece', 640, 420, 100, 2200, img('FILL')); page.appendChild(tTrimPiece); add('Trim to circle + square piece', tTrimPiece, 100, 2200);
  const tAl = autoLayout('Trim auto layout'); tAl.x = 900; tAl.y = 2200; page.appendChild(tAl);
  const tai = rect('Trim AL image', 320, 210, 0, 0, img('FILL')); tAl.appendChild(tai); add('Trim in auto layout', tai, 900, 2200);
  const tAl2 = autoLayout('Trim auto layout + piece'); tAl2.x = 2300; tAl2.y = 2200; page.appendChild(tAl2);
  const tai2 = rect('Trim AL2 image', 320, 210, 0, 0, img('FILL')); tAl2.appendChild(tai2);
  tAl2.appendChild(rect('AL2 below', 320, 40, 0, 0, [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8 } }])); add('Trim to circle + square piece in auto layout', tai2, 2300, 2200);
  const tInst = comp.createInstance(); tInst.x = 1700; tInst.y = 2200; page.appendChild(tInst); add('Trim in instance', tInst.children[0], 1700, 2200);

  // Done messages
  const piece = { name: 'Marker', x: SQUARE.x, y: SQUARE.y, w: SQUARE.w, h: SQUARE.h, bytes: MARKER };
  const pieceMsg = id => ({ nodeId: id, artboard: { w: 640, h: 420 }, origin: { x: 0, y: 0, sx: 1, sy: 1 }, resized: false, base: null, layers: [piece] });
  const trimMsg = id => ({ nodeId: id, artboard: { w: SQUARE.w, h: SQUARE.h }, origin: { x: -SQUARE.x, y: -SQUARE.y, sx: 1, sy: 1 }, resized: true, base: { bytes: MARKER, fullBytes: MARKER }, layers: [] });
  // trim to the circle (90..350, 80..340) plus the square cut out as a piece, in one Done
  const circle = { x: 90, y: 80, w: 260, h: 260 };
  const trimPieceMsg = id => ({ nodeId: id, artboard: { w: circle.w, h: circle.h }, origin: { x: -circle.x, y: -circle.y, sx: 1, sy: 1 }, resized: true, base: { bytes: MARKER, fullBytes: MARKER },
    layers: [{ name: 'Marker', x: SQUARE.x - circle.x, y: SQUARE.y - circle.y, w: SQUARE.w, h: SQUARE.h, bytes: MARKER }] });
  const out = [];
  for (const c of cases) {
    const msg = c.name.startsWith('Trim to circle') ? trimPieceMsg(c.node.id) : c.name.startsWith('Trim') ? trimMsg(c.node.id) : pieceMsg(c.node.id);
    let res;
    try { res = await putBack(msg, CARD, SIZE); } catch (e) { res = 'ERROR ' + (e && e.message || e); }
    out.push(`${c.name}: ${res}`);
    c.label.characters = `${c.name}
→ ${res}`;
  }
  // ---- Layers: a selection opened as layers, then each kind of Done result (layers.js)
  const layerCase = async (name, y, build, makeOps) => {
    const holder = figma.createFrame(); holder.name = name; holder.resize(760, 300); holder.x = 3200; holder.y = y;
    holder.fills = [{ type: 'SOLID', color: { r: 0.97, g: 0.97, b: 0.97 } }]; page.appendChild(holder);
    const nodes = await build(holder);
    const lab = label(name, 3200, y - 60);
    let res;
    try {
      const m = await openLayers(nodes);
      if (!m) throw new Error('openLayers closed the plugin');
      const msg = { k: m.k, union: m.union, parentId: nodes[0].parent.id, topIndex: Math.max(...m.opened.map(o => o.index)), ...makeOps(m) };
      res = await putBackLayers(msg);
    } catch (e) { res = 'ERROR ' + (e && e.message || e); }
    lab.characters = name + '\n→ ' + res;
    out.push(name + ': ' + res);
  };
  const text = async (parent, s, x, y) => { const t = figma.createText(); t.characters = s; t.fontSize = 40; parent.appendChild(t); t.x = x; t.y = y; return t; };
  const star = (parent, x, y) => { const s = figma.createStar(); s.resize(120, 120); s.fills = [{ type: 'SOLID', color: { r: 0.1, g: 0.5, b: 0.9 } }];
    s.effects = [{ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.4 }, offset: { x: 6, y: 6 }, radius: 10, spread: 0, visible: true, blendMode: 'NORMAL' }]; parent.appendChild(s); s.x = x; s.y = y; return s; };
  const photo = (parent, x, y) => { const r = rect('Photo layer', 160, 105, x, y, img('FILL')); parent.appendChild(r); return r; };
  const docRect = (o, m) => ({ x: (o.rect.x - m.union.x) * m.k, y: (o.rect.y - m.union.y) * m.k, w: o.rect.w * m.k, h: o.rect.h * m.k });
  const opsFor = (m, pick) => ({ ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, visible: true, ...pick(o, m) })), added: [], order: m.opened.map(o => o.nodeId) });
  // keep: nothing changes (the text stays text)
  await layerCase('Layers: keep', 3000, async h => [await text(h, 'Keep me', 20, 20), star(h, 300, 60), photo(h, 520, 60)],
    m => opsFor(m, o => ({ action: 'keep', ...docRect(o, m) })));
  // move: everything 50 px right (doc units × k); text and star stay vectors
  await layerCase('Layers: move', 3450, async h => [await text(h, 'Move me', 20, 20), star(h, 300, 60), photo(h, 520, 60)],
    m => opsFor(m, o => { const r = docRect(o, m); return { action: 'move', ...r, x: r.x + 50 * m.k, dx: 50, dy: 0 }; }));
  // replace: each rendered layer becomes the marker image in its own place; the photo gets new pixels
  await layerCase('Layers: replace', 3900, async h => [await text(h, 'Replace me', 20, 20), star(h, 300, 60), photo(h, 520, 60)],
    m => opsFor(m, o => ({ action: o.kind === 'image' ? 'image' : 'replace', bytes: MARKER, density: m.k, place: false, ...docRect(o, m) })));
  // remove the middle one, hide the text, add a new marker layer, reverse the order
  await layerCase('Layers: remove, hide, add, reorder', 4350, async h => [await text(h, 'Hidden', 20, 20), star(h, 300, 60), photo(h, 520, 60)],
    m => { const o = m.opened; return {
      ops: [{ nodeId: o[0].nodeId, opened: o[0], visible: false, action: 'move', dx: 0, dy: 0, ...docRect(o[0], m) },
            { nodeId: o[1].nodeId, opened: o[1], action: 'remove' },
            { nodeId: o[2].nodeId, opened: o[2], visible: true, action: 'keep', ...docRect(o[2], m) }],
      added: [{ id: 99, name: 'New marker', x: 0, y: 0, w: 60 * m.k, h: 60 * m.k, visible: true, bytes: MARKER, density: m.k }],
      order: [o[2].nodeId, 'new:99', o[0].nodeId] }; });
  // auto layout: a replaced text keeps its slot (frame of its own size), the next item doesn't move
  await layerCase('Layers: auto layout replace', 4800, async h => {
    h.layoutMode = 'HORIZONTAL'; h.itemSpacing = 20; h.primaryAxisSizingMode = 'AUTO'; h.counterAxisSizingMode = 'AUTO';
    const t1 = await text(h, 'Slot', 0, 0); star(h, 0, 0); return [t1];
  }, m => opsFor(m, o => ({ action: 'replace', bytes: MARKER, density: m.k, ...docRect(o, m) })));
  // group: replacing a child keeps the group
  await layerCase('Layers: in a group', 5250, async h => {
    const a = await text(h, 'In group', 20, 20), b = star(h, 300, 60), g = figma.group([a, b], h); g.name = 'Group'; return [a];
  }, m => opsFor(m, o => ({ action: 'replace', bytes: MARKER, density: m.k, ...docRect(o, m) })));
  // reorder with an unselected layer in between: [A, X, B] with A and B selected, B moved below A → B, X, A
  await layerCase('Layers: reorder around another', 6150, async h => {
    const A = await text(h, 'A', 20, 20); star(h, 200, 60).name = 'X (not selected)'; const B = photo(h, 400, 60); return [A, B];
  }, m => ({ ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, visible: true, action: 'keep', ...docRect(o, m) })), added: [],
    order: [m.opened[1].nodeId, m.opened[0].nodeId] }));
  {
    const h = page.children.find(n => n.name === 'Layers: reorder around another');
    const names = h ? h.children.map(n => n.name).join(', ') : 'none';
    const lab = label('Reorder result (bottom → top)', 4100, 6150); lab.characters = 'Reorder result (bottom → top)\n→ ' + names; out.push('Reorder: ' + names);
  }
  // three reordered with strangers between: [A, x, B, y, z, C], Cutout order C, B, A → [C, x, B, y, z, A]
  await layerCase('Layers: reorder three', 6600, async h => {
    const A = await text(h, 'A', 10, 10); A.name = 'A';
    const x = star(h, 100, 60); x.name = 'x';
    const B = await text(h, 'B', 250, 10); B.name = 'B';
    const y = star(h, 350, 60); y.name = 'y';
    const z = star(h, 480, 60); z.name = 'z';
    const C = await text(h, 'C', 620, 10); C.name = 'C';
    return [A, B, C];
  }, m => ({ ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, visible: true, action: 'keep', ...docRect(o, m) })), added: [],
    order: [m.opened[2].nodeId, m.opened[1].nodeId, m.opened[0].nodeId] }));
  {
    const h = page.children.find(n => n.name === 'Layers: reorder three');
    const names = h ? h.children.map(n => n.name).join(', ') : 'none';
    const ok = names === 'C, x, B, y, z, A';
    const lab = label('Reorder three (bottom → top)', 4100, 6600); lab.characters = `Reorder three (bottom → top)\n→ ${names} ${ok ? '(right)' : '(WRONG, expected C, x, B, y, z, A)'}`;
    out.push('Reorder three: ' + names + (ok ? '' : ' ERROR'));
  }
  // flattened in Cutout: both opened layers removed, one new in their place (not on top): [C, y, z, A] → [C, Flat, A]
  await layerCase('Layers: flattened', 7050, async h => {
    const C = await text(h, 'C', 10, 10); C.name = 'C';
    const y = star(h, 150, 60); y.name = 'y';
    const z = star(h, 300, 60); z.name = 'z';
    const A = await text(h, 'A', 500, 10); A.name = 'A';
    return [y, z];
  }, m => ({ ops: m.opened.map(o => ({ nodeId: o.nodeId, opened: o, action: 'remove' })),
    added: [{ id: 99, name: 'Flat', x: 0, y: 0, w: 60 * m.k, h: 60 * m.k, visible: true, bytes: MARKER, density: m.k }],
    order: ['new:99'] }));
  {
    const h = page.children.find(n => n.name === 'Layers: flattened');
    const names = h ? h.children.map(n => n.name).join(', ') : 'none';
    const ok = names === 'C, Flat, A';
    const lab = label('Flattened (bottom → top)', 4100, 7050); lab.characters = `Flattened (bottom → top)\n→ ${names} ${ok ? '(right)' : '(WRONG, expected C, Flat, A)'}`;
    out.push('Flattened: ' + names + (ok ? '' : ' ERROR'));
  }
  // a user's photo Figma shows at half size, edited at its own pixels (density 2 as opened): no size tag,
  // so its 100% stays one image pixel per Figma pixel and Original size still offers it next time
  let halfPhoto = null;
  await layerCase('Layers: half-size photo edited', 7500, async h => { halfPhoto = rect('Half photo', 320, 210, 20, 20, img('FILL')); h.appendChild(halfPhoto); return [halfPhoto]; },
    m => ({ ops: [{ nodeId: m.opened[0].nodeId, opened: m.opened[0], visible: true, action: 'image', bytes: MARKER, density: 2, dx: 0, dy: 0, place: false, ...docRect(m.opened[0], m) }], added: [], order: [m.opened[0].nodeId] }));
  {
    const tagged = halfPhoto && !halfPhoto.removed && halfPhoto.getPluginData('cutoutHash') !== '';
    const lab = label('Half-size photo edited: size tag', 4100, 7500); lab.characters = `Half-size photo edited: size tag
→ ${tagged ? 'tagged (WRONG, expected none)' : 'none (right)'}`;
    out.push('Half-size photo tag: ' + (tagged ? 'tagged ERROR' : 'none'));
  }
  figma.viewport.scrollAndZoomIntoView(page.children);
  console.log(out.join('\n'));
  figma.closePlugin(out.filter(l => /ERROR|can’t|need/.test(l)).length ? 'Some cases refused or failed (see console)' : 'Placement tests ran: check the markers');
  return out;
}
