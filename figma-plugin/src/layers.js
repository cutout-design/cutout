// Cutout for Figma, Figma side, part 2 (appended to code.js by build.mjs): opening a selection
// as layers and mapping Done back.
// Coordinates: Figma's canvas (absolute) → Cutout's document as opened: doc = (canvas − union.topLeft) × k,
// k = the document's scale (2 where it fits, more for denser photos, less when 4096 px won't fit).

const KEEP_BLEND = ['NORMAL', 'PASS_THROUGH'];
const MAX_DOC = 16384; // the largest document side (a dense photo beside a far-away layer)

/** Why a node can't be replaced or opened as a layer, or null. */
function refuseReason(n) {
  if (n.type === 'COMPONENT' || n.type === 'COMPONENT_SET') return 'Main components can’t be replaced. Open an instance or a copy';
  if (n.type === 'SLICE') return 'Slices can’t be opened';
  if ('isMask' in n && n.isMask) return 'Masks can’t be opened yet';
  if ('locked' in n && n.locked) return FIGJAM ? 'Unlock the objects first' : 'Unlock the layers first';
  if (n.parent && n.parent.type === 'BOOLEAN_OPERATION') return 'Parts of a boolean shape can’t be replaced. Select the whole shape';
  for (let p = n.parent; p && p.type !== 'PAGE'; p = p.parent) {
    if (p.type === 'INSTANCE') return 'Layers inside a component instance can’t be replaced';
    if (FIGJAM && p.type === 'SECTION' && p.locked) return 'Unlock the section first'; // (FigJam's "Lock all")
  }
  return null;
}
/** FigJam: a selected section counts as everything in it (sections inside included); the section itself
 *  isn't opened and stays on the board (Figma gives no exact place for a section's picture: its render
 *  adds the title and padding, and a section can't go into the temporary frame of framedPicture).
 *  Owner's rules: a section with its contents hidden opens nothing; a locked section ("Lock all")
 *  opens nothing (its objects can't be edited); a locked object a section brought in is left out (one
 *  selected by itself is refused). FigJam's "Lock background only" moves the section's objects out
 *  onto the board (checked in FigJam desktop), so they open like any others. locked: a locked section
 *  was why nothing is left. */
function expandSections(sel) {
  const out = [], seen = new Set();
  let locked = false, lockedObjects = false;
  const walk = (n, viaSection) => {
    if (n.type === 'SECTION') {
      if (n.locked) { locked = true; return; }
      if (n.sectionContentsHidden) return;
      for (const c of n.children) walk(c, true);
      return;
    }
    if (viaSection && 'locked' in n && n.locked) { lockedObjects = true; return; }
    if (!seen.has(n.id)) { seen.add(n.id); out.push(n); }
  };
  for (const n of sel) walk(n, false);
  return { nodes: out, locked, lockedObjects };
}
/** FigJam's own objects (stickies, shapes, code blocks, tables, connectors) have no render bounds, and
 *  their box leaves out what's drawn outside it (a shape's outline, half outside; a sticky's shadow; a
 *  connector's line width and arrowheads, a straight one's box has no height), so a picture of one has
 *  no known place. Two exports give it (boxPictures): the usual one, everything drawn, and one cropped
 *  to the box (useAbsoluteBounds), whose place is the box; the plugin window finds the second inside
 *  the first (host.js placeInBox). Checked in FigJam desktop (2026-11-30) on a sticky, a shape with a
 *  thick outline, an ellipse, a code block, a table and turned ones: the box picture sits exactly inside
 *  (no difference), and the first is exactly what the frame below gave. Nothing is added to the board,
 *  so there's no undo step. Connectors (and an object whose box picture fails) still go through
 *  framedPicture: a copy goes into a temporary see-through frame around the box plus a margin, and the
 *  frame's picture is taken (a frame's picture is exactly the frame). Frame and copy are removed again;
 *  either way the plugin window trims the empty margin off (host.js). */
async function boxPictures(n, k) {
  const all = await n.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: k } });
  const box = await n.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: k }, useAbsoluteBounds: true });
  return { all, box };
}
const MARGIN = n => Math.max(40, (typeof n.strokeWeight === 'number' ? n.strokeWeight : 2) * 8);
// The temporary frames still on the board: removed when the plugin closes, even if Figma stopped it
// while a picture was being taken (Cancel on the running notice skips `finally`)
const TEMPORARY = new Set();
try { figma.on('close', () => { for (const t of TEMPORARY) try { if (!t.removed) t.remove(); } catch (_) { /* gone */ } }); } catch (_) { /* (no events in tests) */ }
async function framedPicture(n, r, k) {
  const bb = n.absoluteBoundingBox, f = figma.createFrame();
  TEMPORARY.add(f);
  let copy = null;
  try {
    f.name = 'Cutout (temporary)'; f.fills = []; f.clipsContent = true; f.x = r.x; f.y = r.y; f.resizeWithoutConstraints(r.w, r.h);
    copy = n.clone(); f.appendChild(copy);
    // inside the frame, back where the object is: by its whole transform (a turned object's x is a
    // corner, not its box's left); a connector is placed by its box (its shape follows its ends)
    const T = n.absoluteTransform;
    if (n.type === 'CONNECTOR' || !T) { copy.x = bb.x - r.x; copy.y = bb.y - r.y; }
    else copy.relativeTransform = [[T[0][0], T[0][1], T[0][2] - r.x], [T[1][0], T[1][1], T[1][2] - r.y]];
    return await f.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: k } });
  } finally {
    try { if (copy && !copy.removed) copy.remove(); } catch (_) { /* goes with the frame */ }
    try { if (!f.removed) f.remove(); } catch (_) { /* already gone */ }
    TEMPORARY.delete(f);
  }
}
/* ---------- FigJam connectors: removing an object deletes the connectors joined to it (or to anything
 * inside it), so before an object is replaced or removed its connectors are moved: to its image when it
 * becomes one, to the image it was flattened into in Cutout (`from` of an added layer), or left loose where
 * they were (as FigJam's own delete leaves them). A connector whose two ends would land on the same image
 * (between two objects flattened together) stays loose instead of looping onto it. Found once per Done. */
function connectorsOf(nodes, removing = new Set()) {
  if (!FIGJAM) return [];
  const owner = new Map(); // node id → the opened node it is (or is inside)
  for (const n of nodes) {
    owner.set(n.id, n);
    if ('findAll' in n) for (const d of n.findAll(() => true)) owner.set(d.id, n);
  }
  let cs = [];
  try { cs = figma.currentPage.findAllWithCriteria({ types: ['CONNECTOR'] }); } catch (_) { return []; }
  const links = [];
  for (const c of cs) for (const end of ['connectorStart', 'connectorEnd']) {
    const e = c[end], n = e && e.endpointNodeId && owner.get(e.endpointNodeId);
    // (skipped: connectors being removed themselves, and ones inside an opened object, which go with it;
    // an opened connector that stays is kept joined like any other)
    const inside = owner.has(c.id) && owner.get(c.id) !== c;
    if (n && !removing.has(c.id) && !inside) links.push({ c, end, e, n, direct: e.endpointNodeId === n.id });
  }
  return links;
}
/** A point in a node's own (unturned) coordinates on the canvas: FigJam keeps a pinned connector end in
 *  the object's own coordinates (checked in FigJam: on an object turned 30°, the spot turns with it). */
const onCanvas = (node, p) => apply(node.absoluteTransform, p.x, p.y);
/** The node a connector end is joined to (n itself, or something inside it). */
function endNode(l) {
  if ('findOne' in l.n && l.e.endpointNodeId !== l.n.id) return l.n.findOne(d => d.id === l.e.endpointNodeId) || l.n;
  return l.n;
}
/** Where a connector end is on the canvas, for leaving it loose there: its pinned spot, the middle of
 *  the side it's joined to, or the object's center (all turned with the object). */
function endPoint(l) {
  const node = endNode(l);
  if (l.e.position) return onCanvas(node, l.e.position);
  const side = { TOP: [0.5, 0], BOTTOM: [0.5, 1], LEFT: [0, 0.5], RIGHT: [1, 0.5] }[l.e.magnet] || [0.5, 0.5];
  return onCanvas(node, { x: node.width * side[0], y: node.height * side[1] });
}
/** Moves the connector ends joined to n (or inside it) to `to`, or leaves them loose (`to` null).
 *  Called before n is removed (its place is still known). */
function moveEnds(links, n, to) {
  for (const l of links) {
    if (l.n !== n || l.done) continue;
    l.done = true;
    const set = v => { try { l.c[l.end] = v; return true; } catch (_) { return false; } };
    if (!to) { set({ position: endPoint(l) }); l.loose = true; continue; }
    // an end pinned to a spot keeps it when the image is the object itself: the same canvas point, in
    // the image's own coordinates (a turned object's spot is turned; the image isn't)
    if (l.direct && l.e.position) {
      const p = onCanvas(n, l.e.position), q = apply(inv(six(to.absoluteTransform)), p.x, p.y);
      if (set({ endpointNodeId: to.id, position: q })) continue;
    }
    if (!set({ endpointNodeId: to.id, magnet: l.direct && l.e.magnet ? l.e.magnet : 'AUTO' }) && !set({ endpointNodeId: to.id, magnet: 'AUTO' })) { set({ position: endPoint(l) }); l.loose = true; } // (can't join it: loose where it was)
  }
}
const hasBackgroundBlur = n => 'effects' in n && n.effects.some(e => e.visible !== false && e.type === 'BACKGROUND_BLUR');
const inFlowOf = n => n.parent && 'layoutMode' in n.parent && n.parent.layoutMode !== 'NONE' && n.layoutPositioning !== 'ABSOLUTE';

/** A layer whose pixels are simply its image: one visible image fill shown whole and unrotated,
 *  nothing drawn over or around it. It opens at full resolution; anything else is rendered. */
function plainImage(n) {
  if (!('fills' in n) || n.fills === figma.mixed || ('children' in n && n.children.length)) return null;
  let fills = n.fills.filter(f => f.visible !== false);
  // FigJam: solid fills under the image are FigJam's white card behind it, and its border, shadow and
  // corners are its look; they stay as they are, so the image fill alone is the layer's pixels
  const jam = FIGJAM && n.type === 'RECTANGLE';
  if (jam) fills = fills.filter((f, i) => !(f.type === 'SOLID' && i < fills.length - 1));
  // (image adjustments: Figma keeps a record of them with every image fill; only non-zero ones change the look)
  const adjusted = fills[0] && fills[0].filters && Object.values(fills[0].filters).some(v => v);
  const T0 = fills[0] && fills[0].imageTransform;
  const stretched = fills[0] && fills[0].scaleMode === 'CROP' && T0 && Math.abs(T0[0][0] - 1) < 1e-6 && Math.abs(T0[1][1] - 1) < 1e-6 && Math.abs(T0[0][1]) < 1e-6 && Math.abs(T0[1][0]) < 1e-6 && Math.abs(T0[0][2]) < 1e-6 && Math.abs(T0[1][2]) < 1e-6;
  if (fills.length !== 1 || fills[0].type !== 'IMAGE' || (fills[0].scaleMode !== 'FILL' && !stretched) || fills[0].rotation || adjusted) return null;
  if (!jam && 'strokes' in n && n.strokes.some(s => s.visible !== false)) return null;
  if (!jam && 'effects' in n && n.effects.some(e => e.visible !== false)) return null;
  if (!jam && 'cornerRadius' in n && n.cornerRadius !== 0) return null;
  if (n.opacity !== 1 || (fills[0].opacity !== undefined && fills[0].opacity !== 1) || !KEEP_BLEND.includes(n.blendMode)) return null;
  const T = n.absoluteTransform;
  if (Math.abs(T[0][1]) > 1e-6 || Math.abs(T[1][0]) > 1e-6 || T[0][0] < 0 || T[1][1] < 0) return null; // rotated or flipped
  return fills[0];
}

/** Copies what a rectangle (or a frame standing in) can hold from the layer it replaces. */
function copyLook(from, to) {
  to.name = from.name;
  to.visible = from.visible;
  if ('blendMode' in from) to.blendMode = from.blendMode === 'PASS_THROUGH' ? 'NORMAL' : from.blendMode;
  if ('constraints' in from) try { to.constraints = from.constraints; } catch (_) { /* not in a frame */ }
  if ('exportSettings' in from) try { to.exportSettings = from.exportSettings; } catch (_) { /* none */ }
}
/** Places a node at an axis-aligned canvas rectangle (absolute coordinates) inside `parent`. */
function placeAbs(node, parent, r) {
  const P = six(absOf(containerOf(parent)));
  node.relativeTransform = six(mul(inv(P), translate(r.x, r.y)));
}
/** Moves a node by (dx, dy) canvas pixels, whatever its rotation or its parent's. */
function moveBy(n, dx, dy) {
  n.relativeTransform = six(mul(inv(six(absOf(containerOf(n.parent)))), mul(translate(dx, dy), six(n.absoluteTransform))));
}
const tag = (n, hash, density) => { n.setPluginData('cutoutHash', hash); n.setPluginData('cutoutScale', String(density)); };
/** An image layer (rectangle, image stretched to it) at canvas rectangle r. */
function imageRect(bytes, r, name) {
  const rect = figma.createRectangle(), hash = figma.createImage(new Uint8Array(bytes)).hash;
  rect.name = name || 'Layer';
  rect.resizeWithoutConstraints(Math.max(0.01, r.w), Math.max(0.01, r.h));
  rect.fills = [{ type: 'IMAGE', scaleMode: 'CROP', imageTransform: STRETCH, imageHash: hash }];
  return { rect, hash };
}
/** The image for Cutout's pixels at canvas rectangle r: one image layer (tagged with its density), or,
 *  past Figma's 4096 px, a group of image tiles at full resolution (host.js tile(): each tile's place
 *  in the canvas's pixels; the tiles overlap a little, later ones on top). Built on the page, where
 *  nothing lays them out; the caller moves it into place. */
function imageOf(data, r, name) {
  if (!data.tiles) { const { rect, hash } = imageRect(data.bytes, r, name); tag(rect, hash, data.density); return rect; }
  const page = figma.currentPage, d = data.density, parts = [];
  for (const t of data.tiles) {
    const tr = { x: r.x + t.x / d, y: r.y + t.y / d, w: t.w / d, h: t.h / d }, { rect } = imageRect(t.bytes, tr, `${name || 'Layer'} ${parts.length + 1}`);
    page.appendChild(rect);
    placeAbs(rect, page, tr);
    parts.push(rect);
  }
  const g = figma.group(parts, page);
  g.name = name || 'Layer';
  return g;
}
/** In auto layout, a frame of the old layer's own size keeps its slot; the image floats in it at r. */
function slotFrame(n, child, r) {
  const f = figma.createFrame();
  f.fills = []; f.clipsContent = false;
  f.resizeWithoutConstraints(n.width, n.height);
  n.parent.insertChild(n.parent.children.indexOf(n), f);
  copyLook(n, f);
  for (const p of ['layoutAlign', 'layoutGrow', 'layoutSizingHorizontal', 'layoutSizingVertical']) try { if (p in n) f[p] = n[p]; } catch (_) { /* not applicable */ }
  f.appendChild(child);
  child.relativeTransform = six(mul(inv(six(f.absoluteTransform)), translate(r.x, r.y)));
  child.name = n.name;
  return f;
}

/* ---------- Open a selection: each layer one bitmap layer in Cutout */
/** at: for one image layer Figma shows at another size than 100%, its pixels per Figma pixel as shown:
 *  the document uses it, so the image opens at its own pixels (edits keep them all).
 *  close: what to do with a refusal's message (the placement tests keep it and go on). */
async function openLayers(sel, at = null, close = m => figma.closePlugin(m)) {
  const ex = FIGJAM ? expandSections(sel) : { nodes: sel }, picked = ex.nodes;
  if (!picked.length) { close(ex.locked ? 'Unlock the section first' : ex.lockedObjects ? 'Unlock the objects first' : 'Nothing visible to open'); return; } // (only empty, hidden or locked sections)
  const nodes = picked.filter(n => n.visible !== false);
  if (!nodes.length) { close(FIGJAM ? 'The selected objects are hidden' : 'The selected layers are hidden'); return; }
  // In Figma files, layers from one frame (one document maps back to one parent). On a FigJam board,
  // objects in and out of a section go together (a connector with a loose end sits on the board itself):
  // new images go where most of them are
  let parent = nodes[0].parent;
  if (FIGJAM) {
    const count = new Map();
    for (const n of nodes) count.set(n.parent, (count.get(n.parent) || 0) + 1);
    parent = [...count].sort((a, b) => b[1] - a[1])[0][0];
  } else if (nodes.some(n => n.parent !== parent)) { close('Select layers in the same frame'); return; }
  for (const n of nodes) { const why = refuseReason(n); if (why) { close(why); return; } }
  if (nodes.some(hasBackgroundBlur)) { close('A background blur can’t be kept as an image yet'); return; }
  // bottom → top (on a board, the others after those in the main parent, each in their own order)
  const rank = n => (n.parent === parent ? 0 : 1);
  nodes.sort((a, b) => rank(a) - rank(b) || a.parent.children.indexOf(a) - b.parent.children.indexOf(b));

  const items = [];
  for (const n of nodes) {
    // FigJam's own objects have no render bounds: pictured through a frame around their box (framedPicture)
    if (FIGJAM && !n.absoluteRenderBounds && n.absoluteBoundingBox) {
      const bb = n.absoluteBoundingBox, M = MARGIN(n);
      items.push({ node: n, kind: 'render', framed: true, rect: { x: bb.x - M, y: bb.y - M, w: bb.width + M * 2, h: bb.height + M * 2 } });
      continue;
    }
    const rb = n.absoluteRenderBounds;
    if (!rb || rb.width <= 0 || rb.height <= 0) continue; // nothing visible
    const img = plainImage(n), image = img && figma.getImageByHash(img.imageHash);
    if (image) {
      const size = await image.getSizeAsync(), bytes = await image.getBytesAsync(), T = n.absoluteTransform;
      // whole (not cropped by the layer's shape) and not a GIF (frames would be lost): its own pixels
      // (a stretched image, as this plugin makes them, is whole whatever its shape)
      if (!isGif(bytes) && (img.scaleMode === 'CROP' || Math.abs(size.width / size.height - n.width / n.height) < 0.01)) {
        // (tagged: a bitmap this plugin made, whose 100% is its tag, not 1 image px = 1 Figma px)
        items.push({ node: n, kind: 'image', hash: img.imageHash, bytes, px: size, tagged: n.getPluginData('cutoutHash') === img.imageHash,
          rect: { x: T[0][2], y: T[1][2], w: n.width * T[0][0], h: n.height * T[1][1] } });
        continue;
      }
    }
    items.push({ node: n, kind: 'render', rect: { x: rb.x, y: rb.y, w: rb.width, h: rb.height } });
  }
  if (!items.length) { close('Nothing visible to open'); return; }
  const x0 = Math.min(...items.map(it => it.rect.x)), y0 = Math.min(...items.map(it => it.rect.y));
  const x1 = Math.max(...items.map(it => it.rect.x + it.rect.w)), y1 = Math.max(...items.map(it => it.rect.y + it.rect.h));
  const union = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // The document's scale: 2 (seamless up to 200% zoom), or a photo's own density so it keeps its
  // pixels, as long as every layer fits Figma's 4096 px and the document stays a workable size
  const biggest = Math.max(...items.map(it => Math.max(it.rect.w, it.rect.h)));
  const densest = Math.max(2, ...items.filter(it => it.kind === 'image').map(it => it.px.width / it.rect.w));
  const k = Math.max(0.01, Math.min(at || densest, 4096 / biggest, MAX_DOC / Math.max(union.w, union.h)));
  const docCap = MAX_DOC / Math.max(union.w, union.h), limit = docCap < 4096 / biggest ? 'the document stays a workable size' : 'every layer fits Figma’s 4096 px';
  let shrunk = '';
  if (at) shrunk = `${FIGJAM ? 'FigJam' : 'Figma'} shows this image at another size. Original size puts it back to 100%`;
  else if (k < 2) shrunk = `Opened at ${Math.round(k * 100)}% so ${limit}`;
  else if (k < densest - 0.01) shrunk = `A photo is shown below its full resolution, so ${limit}. Edits to it keep this resolution`;
  for (const it of items) {
    if (it.kind === 'render') {
      try {
        if (it.framed && it.node.type !== 'CONNECTOR') {
          try { const p = await boxPictures(it.node, k); it.bytes = p.all; it.boxBytes = p.box; it.box = it.node.absoluteBoundingBox; }
          catch (_) { it.bytes = await framedPicture(it.node, it.rect, k); }
        } else it.bytes = it.framed ? await framedPicture(it.node, it.rect, k) : await it.node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: k } });
      } catch (_) { close(`Couldn’t open “${it.node.name}”`); return; }
    }
  }
  const opened = items.map(it => ({
    // density: image pixels per Figma pixel at the image's 100% (1, or what this plugin tagged on its own bitmaps)
    nodeId: it.node.id, name: it.node.name, kind: it.kind, framed: !!it.framed, hash: it.hash || null, px: it.px || null, tagged: !!it.tagged,
    density: it.tagged ? Number(it.node.getPluginData('cutoutScale')) || 1 : 1, parentId: it.node.parent.id,
    index: it.node.parent.children.indexOf(it.node), abs: it.node.absoluteTransform, w: it.node.width, h: it.node.height,
    rect: it.rect,
  }));
  // (box, boxBytes: a FigJam object's box and its picture cropped to it, for the window to place the picture)
  return { k, union, shrunk, parentId: parent.id, layers: items.map((it, i) => ({ ...opened[i], bytes: it.bytes, ...(it.boxBytes ? { box: it.box, boxBytes: it.boxBytes } : {}) })), opened };
}

/* ---------- Done for a layers document (see host.js doneLayers()) */
function sameAsOpened(n, o) {
  if (!n || n.removed || n.parent == null || n.parent.id !== o.parentId) return false;
  const T = n.absoluteTransform, A = o.abs;
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) if (Math.abs(T[r][c] - A[r][c]) > 0.01) return false;
  if (Math.abs(n.width - o.w) > 0.01 || Math.abs(n.height - o.h) > 0.01) return false;
  if (o.kind === 'image') { const f = plainImage(n); if (!f || f.imageHash !== o.hash) return false; }
  return true;
}

async function putBackLayers(msg) {
  const { k, union, ops, added, order } = msg;
  const toCanvas = (x, y, w, h) => ({ x: union.x + x / k, y: union.y + y / k, w: w / k, h: h / k });
  const skipped = [], counts = { updated: 0, moved: 0, removed: 0, added: 0, notMoved: 0, hidden: 0, shown: 0 };
  const parent = await figma.getNodeByIdAsync(msg.parentId);
  if (!parent) return FIGJAM ? 'The section is gone, so nothing changed' : 'The frame is gone, so nothing changed';
  // Where new layers go if none of the opened ones is left (all removed, e.g. flattened into one):
  // just below the first other layer above them, found now, before anything is removed
  const openedIds = new Set(ops.map(o => o.nodeId));
  let hi = -1, anchor = null;
  parent.children.forEach((c, i) => { if (openedIds.has(c.id)) hi = i; });
  if (hi >= 0) anchor = parent.children.slice(hi + 1).find(c => !openedIds.has(c.id)) || null;
  const byId = new Map();
  for (const op of ops) {
    const n = await figma.getNodeByIdAsync(op.nodeId);
    if (sameAsOpened(n, op.opened)) byId.set(op.nodeId, n); else skipped.push(op.opened.name);
  }
  const links = connectorsOf([...byId.values()], new Set(ops.filter(o => o.action === 'remove').map(o => o.nodeId))); // (FigJam: see connectorsOf)
  const result = new Map(); // nodeId → the node standing for it now (itself or its replacement)
  for (const op of ops) {
    const n = byId.get(op.nodeId);
    if (!n) continue;
    // (FigJam deletes a connector along with the object it joins, so an opened connector may be gone by
    // now; FigJam doesn't mark it removed, so ask for it again)
    if (n.removed || (FIGJAM && !(await figma.getNodeByIdAsync(op.nodeId)))) { if (op.action === 'remove') counts.removed++; continue; }
    if (op.action === 'remove') { moveEnds(links, n, null); n.remove(); counts.removed++; continue; }
    result.set(op.nodeId, n);
    if (op.action === 'keep') continue;
    const r = toCanvas(op.x, op.y, op.w, op.h), flow = inFlowOf(n);
    if (op.opened.rect && op.dx !== undefined) { r.x = op.opened.rect.x + op.dx; r.y = op.opened.rect.y + op.dy; } // exact, not rounded
    if (op.action === 'move') { // moved or hidden only: stays what it is (a vector stays a vector)
      // (a FigJam connector goes where its ends are: it follows the objects it joins, not a move of its own)
      if ((op.dx || op.dy) && !(FIGJAM && n.type === 'CONNECTOR')) { if (flow) counts.notMoved++; else { moveBy(n, op.dx, op.dy); counts.moved++; } }
      if (n.visible !== op.visible) counts[op.visible ? 'shown' : 'hidden']++;
      n.visible = op.visible;
      continue;
    }
    if (op.action === 'resize') { // a photo shown at another size: same pixels, new size and place
      if ('resizeWithoutConstraints' in n) n.resizeWithoutConstraints(Math.max(0.01, r.w), Math.max(0.01, r.h));
      if (flow) { if (op.dx || op.dy) counts.notMoved++; } else placeAbs(n, n.parent, r); // (auto layout places it)
      counts.moved++;
      n.visible = op.visible;
      continue;
    }
    if (op.action === 'image') { // a photo with edited pixels: into its own fill; size and place only if they changed
      const hash = figma.createImage(new Uint8Array(op.bytes)).hash, fills = n.fills.slice();
      const i = fills.findIndex(f => f.type === 'IMAGE' && f.visible !== false);
      fills[i] = Object.assign({}, fills[i], { imageHash: hash });
      if (op.place) { if ('resizeWithoutConstraints' in n) n.resizeWithoutConstraints(Math.max(0.01, r.w), Math.max(0.01, r.h)); if (!flow) placeAbs(n, n.parent, r); }
      // A user's own photo keeps its 100% (one image pixel per Figma pixel) as long as its pixels go back
      // at the density they had: no tag. A bitmap this plugin made, or pixels enlarged or shrunk in
      // Cutout, get the tag, so Original size later knows their 100%
      n.fills = fills; n.visible = op.visible;
      const had = op.opened.px && op.opened.rect && op.opened.rect.w ? op.opened.px.width / op.opened.rect.w : 1; // (its density as opened)
      if (op.opened.tagged || (Math.abs(op.density - had) > 0.01 && Math.abs(op.density - 1) > 0.01)) tag(n, hash, op.density);
      counts.updated++;
      continue;
    }
    // 'replace': a rendered layer whose pixels changed becomes an image layer in its place
    const rect = imageOf(op, r, n.name);
    let stand = rect;
    if (flow) {
      stand = slotFrame(n, rect, r);
    } else {
      n.parent.insertChild(n.parent.children.indexOf(n), rect); // before removing the original (a group would vanish if emptied)
      copyLook(n, rect);
      if ('layoutPositioning' in n && n.layoutPositioning === 'ABSOLUTE') rect.layoutPositioning = 'ABSOLUTE';
      placeAbs(rect, n.parent, r);
    }
    stand.visible = op.visible;
    moveEnds(links, n, rect);
    n.remove();
    result.set(op.nodeId, stand); counts.updated++;
  }
  // New Cutout layers: image layers above the topmost one that came from Figma
  let top = -1;
  for (const s of result.values()) if (s.parent === parent) top = Math.max(top, parent.children.indexOf(s));
  if (top < 0) top = hi < 0 ? Math.min(msg.topIndex, parent.children.length - 1) : (anchor && !anchor.removed && anchor.parent === parent ? parent.children.indexOf(anchor) : parent.children.length) - 1;
  const mergedInto = new Map(); // opened node id → the new image it was flattened into in Cutout
  for (const a of added) {
    const r = toCanvas(a.x, a.y, a.w, a.h), rect = imageOf(a, r, a.name);
    parent.insertChild(Math.min(++top, parent.children.length), rect);
    if ('layoutMode' in parent && parent.layoutMode !== 'NONE') rect.layoutPositioning = 'ABSOLUTE';
    placeAbs(rect, parent, r);
    result.set('new:' + a.id, rect); counts.added++;
    for (const id of a.from || []) if (!mergedInto.has(id)) mergedInto.set(id, rect);
  }
  // Connectors of objects flattened in Cutout: to the image they became, unless both ends of a connector
  // would land on that one image (it stays loose where it was, as a free line)
  for (const l of links) {
    if (!l.loose) continue;
    const img = mergedInto.get(l.n.id);
    if (!img) continue;
    const other = links.find(m => m !== l && m.c === l.c);
    if (other && other.loose && mergedInto.get(other.n.id) === img) continue;
    try { l.c[l.end] = { endpointNodeId: img.id, magnet: 'AUTO' }; } catch (_) { /* stays loose */ }
  }
  // Layer order changed in Cutout: the same slots the layers had, in Cutout's order (bottom → top);
  // other layers in between stay where they are
  const stands = order.map(id => result.get(id)).filter(n => n && n.parent === parent), mine = new Set(stands);
  let si = 0;
  const target = parent.children.map(c => (mine.has(c) ? stands[si++] : c)); // others keep their index
  let reordered = false;
  for (let i = 0; i < target.length; i++) { // from the bottom: each step only pulls a node down, nothing placed moves
    if (parent.children[i] === target[i]) continue;
    reordered = true;
    parent.insertChild(i, target[i]);
    if (parent.children[i] !== target[i]) parent.insertChild(i + 1, target[i]); // (index counted with the node still in place)
  }
  for (const [id, s] of result) if (!s.removed && (id.startsWith('new:') || ops.find(o => o.nodeId === id).action !== 'keep')) relaunch(s);
  figma.commitUndo();
  const parts = [];
  if (counts.updated) parts.push(`${counts.updated} updated`);
  if (counts.moved) parts.push(`${counts.moved} moved`);
  if (counts.added) parts.push(`${counts.added} new`);
  if (counts.removed) parts.push(`${counts.removed} removed`);
  if (counts.hidden) parts.push(`${counts.hidden} hidden`);
  if (counts.shown) parts.push(`${counts.shown} shown`);
  if (reordered) parts.push('reordered');
  let text = parts.length ? 'Done: ' + parts.join(', ') : 'No changes';
  if (counts.notMoved) text += `. ${counts.notMoved} in auto layout kept their place`;
  if (skipped.length) text += `. Skipped ${skipped.length} changed in ${FIGJAM ? 'FigJam' : 'Figma'} meanwhile: ${skipped.slice(0, 3).join(', ')}`;
  return text;
}
