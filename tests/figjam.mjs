// The Figma plugin on a FigJam board, without Figma: runs the plugin's sandbox code (figma-plugin/dist/
// code.js, built from src/code.js + src/layers.js) in a Node context with a stand-in `figma` object
// that plays FigJam. Node types and the look of a pasted image match what FigJam desktop reported
// (probed 2026-11-29): a RECTANGLE named "image 1", fills [white SOLID, IMAGE stretched (CROP, identity
// transform)], one stroke, three shadows, corner radius 4, inside a SECTION; a stamp is a STAMP with an
// image fill; FigJam's own objects (stickies, shapes, sections, connectors…) have no render bounds.
// Checks what the plugin opens and how, and what Done writes back. Placement in FigJam itself: the
// FigJam cases of the placement tests (figma-plugin/src/tests-figjam.js).
// The window side is the same app in FigJam and Figma (tests/page/plugin-tests.js covers it).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

const ID = [[1, 0, 0], [0, 1, 0]];
const PNG = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0];
const WHITE = { type: 'SOLID', color: { r: 1, g: 1, b: 1 }, opacity: 1, visible: true, blendMode: 'NORMAL' };
const shadow = y => ({ type: 'DROP_SHADOW', color: { r: 0, g: 0, b: 0, a: 0.1 }, offset: { x: 0, y }, radius: y * 2, spread: 0, visible: true, blendMode: 'NORMAL' });

/** A stand-in FigJam (or Figma, editorType 'figma') with a section holding the given nodes. */
function stage(editorType = 'figjam') {
  let ids = 100, hashes = 0;
  const calls = { closed: null, posted: [], undo: 0, created: [], exports: [], frames: [], clones: [] };
  const images = new Map(); // hash → size
  const registry = []; // every node made, wherever it is
  const section = { id: '1:1', type: 'SECTION', name: 'Section', children: [], absoluteTransform: ID, relativeTransform: ID, parent: null, removed: false,
    insertChild(i, n) { const at = this.children.indexOf(n); if (at >= 0) this.children.splice(at, 1); n.parent = this; this.children.splice(Math.min(i, this.children.length), 0, n); },
    appendChild(n) { this.insertChild(this.children.length, n); } };
  const page = { id: '0:1', type: 'PAGE', children: [section], selection: [],
    insertChild(i, n) { const at = this.children.indexOf(n); if (at >= 0) this.children.splice(at, 1); if (n.parent && n.parent !== this) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = this; this.children.splice(Math.min(i, this.children.length), 0, n); },
    appendChild(n) { this.insertChild(this.children.length, n); },
    findAllWithCriteria({ types }) { return section.children.filter(c => types.includes(c.type)); } };
  section.parent = page;
  const node = (type, props = {}) => {
    const n = { id: `2:${ids++}`, type, name: type, visible: true, removed: false, locked: false, opacity: 1, blendMode: 'PASS_THROUGH', width: 100, height: 100,
      _t: ID, plugin: {}, relaunch: null,
      get relativeTransform() { return this._t; },
      set relativeTransform(t) { this._t = t; },
      get absoluteTransform() { return this._t; }, // (the section sits at 0, 0)
      get absoluteRenderBounds() { return this.noRender ? null : { x: this._t[0][2], y: this._t[1][2], width: this.width, height: this.height }; },
      get absoluteBoundingBox() { return { x: this._t[0][2], y: this._t[1][2], width: this.width, height: this.height }; },
      get x() { return this._t[0][2]; }, get y() { return this._t[1][2]; },
      set x(v) { this._t = [[1, 0, v], [0, 1, this._t[1][2]]]; }, set y(v) { this._t = [[1, 0, this._t[0][2]], [0, 1, v]]; },
      clone() { const c = node(this.type, { width: this.width, height: this.height, _t: this._t, noRender: this.noRender }); calls.clones.push(c); return c; },
      getPluginData(k) { return this.plugin[k] || ''; }, setPluginData(k, v) { this.plugin[k] = v; },
      setRelaunchData(d) { this.relaunch = d; },
      resizeWithoutConstraints(w, h) { this.width = w; this.height = h; }, resize(w, h) { this.width = w; this.height = h; },
      remove() {
        if (this.gone) throw new Error(`in remove: The node with id "${this.id}" does not exist`);
        this.removed = true; const p = this.parent; if (p) p.children.splice(p.children.indexOf(this), 1); this.parent = null;
        // (FigJam deletes the connectors still joined to it, and doesn't mark them removed)
        for (const c of registry) if (c.type === 'CONNECTOR' && !c.removed && !c.gone && [c.connectorStart, c.connectorEnd].some(e => e && e.endpointNodeId === this.id)) {
          c.gone = true; const q = c.parent; if (q) q.children.splice(q.children.indexOf(c), 1);
        }
      },
      async exportAsync(o) { calls.exports.push({ id: this.id, ...o }); if (o.useAbsoluteBounds && this.noBoxPicture) throw new Error('no box picture'); return new Uint8Array(PNG); },
      ...props };
    registry.push(n);
    return n;
  };
  const image = (x, y, w, h, extra = {}) => {
    const hash = 'img' + hashes++;
    images.set(hash, { width: w, height: h });
    const n = node('RECTANGLE', { name: 'image ' + hashes, width: w, height: h, _t: [[1, 0, x], [0, 1, y]], fills: [WHITE, { type: 'IMAGE', scaleMode: 'CROP', imageTransform: ID, imageHash: hash, visible: true, opacity: 1, blendMode: 'NORMAL', filters: { exposure: 0 } }],
      strokes: [{ type: 'SOLID', color: { r: 0.9, g: 0.9, b: 0.9 }, visible: true }], strokeWeight: 1, strokeAlign: 'OUTSIDE', effects: [shadow(1), shadow(2), shadow(4)], cornerRadius: 4, ...extra });
    section.appendChild(n);
    return n;
  };
  const figma = {
    editorType, mixed: Symbol('mixed'), command: '',
    currentPage: page, root: { documentColorProfile: 'SRGB', children: [page] },
    viewport: { zoom: 1, bounds: { x: 0, y: 0, width: 1000, height: 800 } },
    clientStorage: { async getAsync() { return undefined; }, async setAsync() {} },
    getImageByHash(h) { const s = images.get(h); return s && { async getBytesAsync() { return new Uint8Array(PNG); }, async getSizeAsync() { return s; } }; },
    createImage() { const hash = 'new' + hashes++; images.set(hash, { width: 1, height: 1 }); return { hash }; },
    createRectangle() { const r = node('RECTANGLE', { name: 'Rectangle', fills: [], strokes: [], strokeWeight: 1, strokeAlign: 'INSIDE', effects: [], cornerRadius: 0 }); calls.created.push(r); return r; },
    createFrame() {
      const f = node('FRAME', { children: [], appendChild(n) { n.parent = this; this.children.push(n); n._t = [[1, 0, n._t[0][2] - this._t[0][2]], [0, 1, n._t[1][2] - this._t[1][2]]]; },
        async exportAsync(o) { calls.exports.push({ id: this.id, frame: true, x: this.x, y: this.y, w: this.width, h: this.height, inside: this.children.map(c => `${c.x},${c.y}`).join(), copyT: this.children[0] && this.children[0]._t, ...o }); if (calls.hang) return new Promise(() => {}); return new Uint8Array(PNG); } });
      calls.frames.push(f); return f;
    },
    async getNodeByIdAsync(id) { return [section, ...registry].find(n => n.id === id && !n.removed && !n.gone) || null; },
    handlers: {}, on(type, f) { this.handlers[type] = f; },
    showUI() {}, ui: { postMessage(m) { calls.posted.push(m); }, onmessage: null, resize() {}, reposition() {}, getPosition() { return { canvasSpace: { x: 0, y: 0 }, windowSpace: { x: 0, y: 0 } }; } },
    closePlugin(m) { calls.closed = m === undefined ? '' : m; },
    commitUndo() { calls.undo++; },
    // a group: its place is its children's top left; moving it moves them (the stage's containers sit at 0, 0)
    group(nodes, parent) {
      const g = node('GROUP', { children: [], blendMode: 'PASS_THROUGH',
        get relativeTransform() { const x = Math.min(...this.children.map(c => c._t[0][2])), y = Math.min(...this.children.map(c => c._t[1][2])); return [[1, 0, x], [0, 1, y]]; },
        set relativeTransform(t) { const o = this.relativeTransform; for (const c of this.children) c._t = [[1, 0, c._t[0][2] + t[0][2] - o[0][2]], [0, 1, c._t[1][2] + t[1][2] - o[1][2]]]; },
        get absoluteTransform() { return this.relativeTransform; } });
      for (const n of nodes) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = g; g.children.push(n); }
      parent.appendChild(g); calls.groups = (calls.groups || []).concat(g);
      return g;
    },
  };
  const container = (props = {}) => node('SECTION', { noRender: true, children: [], ...props,
    insertChild(i, n) { const at = this.children.indexOf(n); if (at >= 0) this.children.splice(at, 1); n.parent = this; this.children.splice(Math.min(i, this.children.length), 0, n); },
    appendChild(n) { this.insertChild(this.children.length, n); } });
  return { figma, calls, section, node, image, container };
}

/** Runs the built plugin code against a stage; resolves once it closed or opened its window. */
async function run(code, st, selection) {
  st.figma.currentPage.selection = selection;
  const ctx = vm.createContext({ figma: st.figma, __html__: '<html>"__CUTOUT_PREFS__"</html>', console, Uint8Array, Promise, Object, Math, JSON, Number, String, Set, Map, Symbol, Array, Error });
  vm.runInContext(code, ctx);
  for (let i = 0; i < 200 && st.calls.closed === null && !st.calls.posted.length; i++) await new Promise(r => setTimeout(r, 5));
  return ctx;
}
async function done(st, msg) {
  st.calls.closed = null;
  await st.figma.ui.onmessage(msg);
  for (let i = 0; i < 200 && st.calls.closed === null; i++) await new Promise(r => setTimeout(r, 5));
  return st.calls.closed;
}
const tr = n => `${n.relativeTransform[0][2]}, ${n.relativeTransform[1][2]}`;
const plainImg = n => !!n && n.fills.length === 1 && n.fills[0].type === 'IMAGE' && n.effects.length === 0 && n.strokes.length === 0;
const looksLikeFigJam = n => n.fills.length === 2 && n.fills[0].type === 'SOLID' && n.fills[1].type === 'IMAGE' && n.strokes.length === 1 && n.effects.length === 3 && n.cornerRadius === 4;

export default async function figjamTests({ root }) {
  const results = [];
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const code = fs.readFileSync(path.join(root, 'figma-plugin', 'dist', 'code.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'figma-plugin', 'manifest.json'), 'utf8'));
  check('the manifest lists FigJam next to Figma', manifest.editorType.includes('figjam') && manifest.editorType.includes('figma'), manifest.editorType.join());

  // FigJam's own objects open as rendered pictures, at their box (they have no render bounds), the
  // same rule as in Figma files: untouched ones stay what they are, edited ones become images
  const kinds = ['STICKY', 'SHAPE_WITH_TEXT', 'CODE_BLOCK', 'TABLE', 'WIDGET', 'WASHI_TAPE', 'STAMP', 'HIGHLIGHT'];
  const wrong = [];
  for (const type of kinds) {
    const st = stage(), n = st.node(type, { noRender: type !== 'HIGHLIGHT', width: 240, height: 160, _t: [[1, 0, 50], [0, 1, 60]] });
    if (type === 'STAMP') n.fills = [{ type: 'IMAGE', scaleMode: 'CROP', imageTransform: ID, imageHash: 'stamp', visible: true }]; // (a stamp's picture is an image fill)
    st.section.appendChild(n);
    await run(code, st, [n]);
    const m = st.calls.posted[0], l = m && m.layers && m.layers[0], ex = st.calls.exports[0], ex2 = st.calls.exports[1];
    // pictured twice, all of it and cropped to its box (the window finds the one in the other), planned
    // with 40 px around the box (an outline or shadow outside it is kept), nothing added to the board; a
    // highlight (a vector, with render bounds) as it is
    const framed = type !== 'HIGHLIGHT';
    const right = framed ? l && l.framed && l.rect.x === 10 && l.rect.w === 320 && ex && !ex.frame && ex.id === n.id && !ex.useAbsoluteBounds && ex2 && ex2.id === n.id && ex2.useAbsoluteBounds && !!l.boxBytes && l.box.x === 50 && l.box.width === 240 && !st.calls.frames.length
      : l && !l.framed && l.rect.x === 50 && l.rect.w === 240 && ex && !ex.frame && !l.boxBytes;
    if (!m || m.type !== 'openLayers' || l.kind !== 'render' || !right) wrong.push(`${type}: ${m ? m.type + ' ' + (l && l.kind) + ' ' + JSON.stringify(l && l.rect) + (ex ? ' frame ' + !!ex.frame : '') : st.calls.closed}`);
  }
  check('stickies, shapes, code blocks, tables, widgets, washi tape, stamps and highlights open as pictures', !wrong.length, wrong.join('; '));
  // A section: what's in it opens (sections inside included); the section itself stays as it is
  {
    const st = stage(), inner = st.node('SECTION', { noRender: true, children: [] }), k = st.node('STICKY', { noRender: true }), sub = st.node('SECTION', { noRender: true, children: [] }), t = st.node('SHAPE_WITH_TEXT', { noRender: true });
    st.section.appendChild(inner); inner.children.push(k, sub); k.parent = inner; sub.parent = inner; sub.children.push(t); t.parent = sub;
    await run(code, st, [inner]);
    const m = st.calls.posted[0];
    check('a selected section opens what is in it, a section inside included', !!m && m.layers.map(l => l.nodeId).sort().join() === [k.id, t.id].sort().join() && !m.layers.some(l => l.nodeId === inner.id || l.nodeId === sub.id), m ? m.layers.map(l => l.name).join() : st.calls.closed);
  }
  {
    const st = stage(), empty = st.node('SECTION', { noRender: true, children: [] }); st.section.appendChild(empty);
    await run(code, st, [empty]);
    check('...an empty section: nothing to open', st.calls.closed === 'Nothing visible to open' && !st.calls.posted.length, st.calls.closed);
  }
  // Sections (owner's rules): hidden contents or a locked section open nothing; a locked object a section
  // brought in is left out
  {
    const st = stage(), hid = st.container({ sectionContentsHidden: true }), k = st.node('STICKY', { noRender: true }); st.section.appendChild(hid); hid.appendChild(k);
    await run(code, st, [hid]);
    check('a section with its contents hidden opens nothing', st.calls.closed === 'Nothing visible to open' && !st.calls.posted.length, st.calls.closed);
  }
  {
    // ("Lock all": the objects stay in it; "Lock background only" moves them out onto the board)
    const st = stage(), lk = st.container({ locked: true }), k = st.node('STICKY', { noRender: true }); st.section.appendChild(lk); lk.appendChild(k);
    await run(code, st, [lk]);
    check('...a locked section opens nothing (unlock it first)', st.calls.closed === 'Unlock the section first' && !st.calls.posted.length, st.calls.closed);
  }
  {
    const st = stage(), lk = st.container({ locked: true }), k = st.node('STICKY', { noRender: true }); st.section.appendChild(lk); lk.appendChild(k);
    await run(code, st, [k]);
    check('...and an object picked inside a locked section is refused', st.calls.closed === 'Unlock the section first' && !st.calls.posted.length, st.calls.closed);
  }
  {
    const st = stage(), sec = st.container(), a = st.node('STICKY', { noRender: true }), b = st.node('STICKY', { noRender: true, locked: true }); st.section.appendChild(sec); sec.appendChild(a); sec.appendChild(b);
    await run(code, st, [sec]);
    const m = st.calls.posted[0];
    check('...a locked object in a selected section is left out, the rest opens', !!m && m.layers.length === 1 && m.layers[0].nodeId === a.id, m ? m.layers.map(l => l.nodeId).join() : st.calls.closed);
  }
  {
    const st = stage(), sec = st.container(), a = st.node('STICKY', { noRender: true, locked: true }); st.section.appendChild(sec); sec.appendChild(a);
    await run(code, st, [sec]);
    check('...a section whose objects are all locked: unlock them first', st.calls.closed === 'Unlock the objects first' && !st.calls.posted.length, st.calls.closed);
  }
  {
    // a section that isn't at the bottom of the board, its contents flattened: the new image goes into it
    const st = stage(), first = st.node('STICKY', { noRender: true }); st.section.appendChild(first);
    const sec = st.container(); st.section.appendChild(sec);
    const a = st.node('STICKY', { noRender: true, width: 100, height: 100 }), b = st.node('STICKY', { noRender: true, width: 100, height: 100, _t: [[1, 0, 200], [0, 1, 0]] }); sec.appendChild(a); sec.appendChild(b);
    await run(code, st, [sec]);
    const m = st.calls.posted[0];
    const said = m && await done(st, { type: 'doneLayers', k: m.k, union: m.union, parentId: m.parentId, topIndex: 1, order: ['new:1'],
      ops: m.layers.map(l => ({ nodeId: l.nodeId, opened: l, action: 'remove' })), added: [{ id: 1, name: 'Flat', x: 0, y: 0, w: 300 * m.k, h: 100 * m.k, visible: true, bytes: [1], density: m.k, from: m.layers.map(l => l.nodeId) }] });
    const img = st.calls.created[0];
    check('a selected section flattened: the new image goes into that section', !!m && m.parentId === sec.id && !!img && img.parent === sec, `${m && m.parentId} / ${img && img.parent && img.parent.id} (section ${sec.id}); ${said}`);
  }
  {
    // a turned sticky whose box picture fails: pictured through the temporary frame, its copy placed by
    // its whole transform, not its x
    const c = Math.cos(Math.PI / 12), sn = Math.sin(Math.PI / 12);
    const st = stage(), k = st.node('STICKY', { noRender: true, noBoxPicture: true, width: 240, height: 240, _t: [[c, -sn, 300], [sn, c, 200]] }); st.section.appendChild(k);
    await run(code, st, [k]);
    const ex = st.calls.exports.find(e => e.frame), T = ex && ex.copyT;
    check('no box picture: a turned sticky goes into the temporary frame turned, where it is', !!T && Math.abs(T[0][0] - c) < 1e-9 && Math.abs(T[1][0] - sn) < 1e-9 && Math.abs(T[0][2] - (300 - ex.x)) < 1e-9 && Math.abs(T[1][2] - (200 - ex.y)) < 1e-9, JSON.stringify(T));
  }
  {
    // Figma stops the plugin while a picture is being taken: the temporary frame is removed on close
    const st = stage(), k = st.node('STICKY', { noRender: true, noBoxPicture: true }); st.section.appendChild(k);
    st.calls.hang = true;
    await run(code, st, [k]);
    const f = st.calls.frames[0], before = !!f && !f.removed;
    if (st.figma.handlers.close) st.figma.handlers.close();
    check('...stopped while picturing: the temporary frame is removed when the plugin closes', before && f.removed && f.name === 'Cutout (temporary)', `${before}, ${f && f.removed}, ${f && f.name}`);
  }
  // A connector: pictured through a temporary frame around its box (a copy inside, in its place), both removed
  {
    const st = stage(), c = st.node('CONNECTOR', { noRender: true, width: 140, height: 0, strokeWeight: 2, _t: [[1, 0, 300], [0, 1, 200]] }); st.section.appendChild(c);
    await run(code, st, [c]);
    const m = st.calls.posted[0], l = m && m.layers && m.layers[0], ex = st.calls.exports.find(e => e.frame), f = st.calls.frames[0], cp = st.calls.clones[0];
    check('a connector opens as a picture through a temporary frame, 40 px around its box, a copy in its place', !!l && l.kind === 'render' && l.rect.x === 260 && l.rect.y === 160 && l.rect.w === 220 && l.rect.h === 80 && !!ex && ex.x === 260 && ex.w === 220 && ex.inside === '40,40' && ex.constraint.value === m.k,
      l ? `${JSON.stringify(l.rect)}; ${ex ? 'frame at ' + ex.x + ', copy at ' + ex.inside : 'no frame'}` : st.calls.closed);
    check('...the frame and the copy are removed again, the connector untouched', !!f && f.removed && !!cp && cp.removed && !c.removed && c.x === 300, `frame ${f && f.removed}, copy ${cp && cp.removed}`);
  }
  {
    const st = stage(), k = st.node('STICKY', { noRender: true, name: 'Note', width: 200, height: 200, _t: [[1, 0, 300], [0, 1, 100]] }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: k.id, magnet: 'AUTO' }, connectorEnd: { endpointNodeId: 'other', magnet: 'AUTO' } }); st.section.appendChild(c);
    await run(code, st, [k]);
    const m = st.calls.posted[0], o = m.layers[0];
    const said = await done(st, { type: 'doneLayers', k: m.k, union: m.union, parentId: m.parentId, topIndex: 0,
      ops: [{ nodeId: o.nodeId, opened: o, action: 'replace', visible: true, bytes: [7], density: m.k, x: 0, y: 0, w: o.rect.w * m.k, h: o.rect.h * m.k }], added: [], order: [o.nodeId] });
    const img = st.calls.created[0];
    // (pictured 40 px around its box; the plugin window trims the empty margin, not played here)
    check('an edited sticky becomes an image in its place, as a plain picture (its look is in its pixels)', said === 'Done: 1 updated' && k.removed && !!img && img.name === 'Note' && tr(img) === '260, 60' && img.width === 280 && img.fills.length === 1 && img.effects.length === 0, `${said}; ${img ? img.fills.length + ' fills at ' + tr(img) : 'no image'}`);
    check('...and a connector joined to it joins the image', !!img && c.connectorStart.endpointNodeId === img.id && c.connectorEnd.endpointNodeId === 'other', c.connectorStart.endpointNodeId);
  }
  {
    // everything selected and flattened into one: the shapes and the arrow between them (removing a
    // shape makes FigJam delete the arrow before its own turn comes)
    const st = stage(), a = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 100, height: 100, _t: [[1, 0, 0], [0, 1, 0]] }), b = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 100, height: 100, _t: [[1, 0, 300], [0, 1, 0]] });
    st.section.appendChild(a); st.section.appendChild(b);
    const c = st.node('CONNECTOR', { noRender: true, width: 200, height: 0, _t: [[1, 0, 100], [0, 1, 50]], connectorStart: { endpointNodeId: a.id, magnet: 'RIGHT' }, connectorEnd: { endpointNodeId: b.id, magnet: 'LEFT' } }); st.section.appendChild(c);
    await run(code, st, [a, b, c]);
    const m = st.calls.posted[0];
    const said = m && await done(st, { type: 'doneLayers', k: m.k, union: m.union, parentId: m.parentId, topIndex: 2, order: ['new:5'],
      ops: m.layers.map(l => ({ nodeId: l.nodeId, opened: l, action: 'remove' })), added: [{ id: 5, name: 'All', x: 0, y: 0, w: 400 * m.k, h: 100 * m.k, visible: true, bytes: [3], density: m.k, from: m.layers.map(l => l.nodeId) }] });
    check('everything selected and flattened, arrow included: one image, no error', said === 'Done: 1 new, 3 removed' && a.removed && b.removed && (c.removed || c.gone) && st.calls.created.length === 1, said || st.calls.closed);
  }
  // Connectors are never deleted along with an object (FigJam deletes them when their object goes)
  {
    // a shape and its connector opened together; only the shape edited: the connector stays, joined to its image
    const st = stage(), k = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 100, height: 100, _t: [[1, 0, 0], [0, 1, 0]] }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { noRender: true, width: 140, height: 0, _t: [[1, 0, 100], [0, 1, 50]], connectorStart: { endpointNodeId: k.id, magnet: 'RIGHT' }, connectorEnd: { endpointNodeId: 'other', magnet: 'AUTO' } }); st.section.appendChild(c);
    await run(code, st, [k, c]);
    const m = st.calls.posted[0], ok = m.layers.find(l => l.nodeId === k.id), oc = m.layers.find(l => l.nodeId === c.id);
    await done(st, { type: 'doneLayers', k: m.k, union: m.union, parentId: m.parentId, topIndex: 1, added: [], order: [ok.nodeId, oc.nodeId],
      ops: [{ nodeId: ok.nodeId, opened: ok, action: 'replace', visible: true, bytes: [7], density: m.k, x: 0, y: 0, w: 100 * m.k, h: 100 * m.k }, { nodeId: oc.nodeId, opened: oc, action: 'keep', visible: true, x: 0, y: 0, w: 1, h: 1 }] });
    const img = st.calls.created[0];
    check('a shape and its connector opened, only the shape edited: the connector joins the image of the shape', !c.removed && !!img && c.connectorStart.endpointNodeId === img.id, JSON.stringify(c.connectorStart));
  }
  const layersDone = (st, m, ops, added = [], order) => done(st, { type: 'doneLayers', k: m.k, union: m.union, parentId: m.parentId, topIndex: 0, ops, added, order: order || ops.filter(o => o.action !== 'remove').map(o => o.nodeId) });
  {
    // a group of two shapes, a connector joined to one of them (inside it); the group is edited
    const st = stage(), a = st.node('SHAPE_WITH_TEXT', { noRender: true, _t: [[1, 0, 0], [0, 1, 0]] }), b = st.node('SHAPE_WITH_TEXT', { noRender: true, _t: [[1, 0, 150], [0, 1, 0]] });
    const g = st.node('GROUP', { name: 'Group', width: 250, height: 100, children: [a, b], findAll() { return this.children.slice(); }, findOne(f) { return this.children.find(f) || null; } });
    a.parent = g; b.parent = g; st.section.appendChild(g);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: b.id, magnet: 'RIGHT' }, connectorEnd: { endpointNodeId: 'other', magnet: 'AUTO' } }); st.section.appendChild(c);
    await run(code, st, [g]);
    const m = st.calls.posted[0], o = m.layers[0];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'replace', visible: true, bytes: [7], density: m.k, x: 0, y: 0, w: 250 * m.k, h: 100 * m.k }]);
    const img = st.calls.created[0];
    check('a group edited: a connector joined to a shape inside it joins its image', g.removed && !!img && c.connectorStart.endpointNodeId === img.id && c.connectorStart.magnet === 'AUTO', JSON.stringify(c.connectorStart));
  }
  {
    // two stickies flattened into one in Cutout (both removed, one new image), each with a connector
    const st = stage(), a = st.node('STICKY', { noRender: true, width: 100, height: 100, _t: [[1, 0, 0], [0, 1, 0]] }), b = st.node('STICKY', { noRender: true, width: 100, height: 100, _t: [[1, 0, 400], [0, 1, 0]] });
    st.section.appendChild(a); st.section.appendChild(b);
    const ca = st.node('CONNECTOR', { connectorStart: { endpointNodeId: a.id, magnet: 'AUTO' }, connectorEnd: { endpointNodeId: 'x', magnet: 'AUTO' } });
    const cb = st.node('CONNECTOR', { connectorStart: { endpointNodeId: 'y', magnet: 'AUTO' }, connectorEnd: { endpointNodeId: b.id, position: { x: 100, y: 50 } } });
    const ab = st.node('CONNECTOR', { name: 'Between', connectorStart: { endpointNodeId: a.id, magnet: 'RIGHT' }, connectorEnd: { endpointNodeId: b.id, magnet: 'LEFT' } }); // (between the two)
    st.section.appendChild(ca); st.section.appendChild(cb); st.section.appendChild(ab);
    await run(code, st, [a, b]);
    const m = st.calls.posted[0], [oa, ob] = m.layers;
    const said = await layersDone(st, m, [{ nodeId: oa.nodeId, opened: oa, action: 'remove' }, { nodeId: ob.nodeId, opened: ob, action: 'remove' }],
      [{ id: 9, name: 'Flat', x: 0, y: 0, w: 500 * m.k, h: 100 * m.k, visible: true, bytes: [5], density: m.k, from: [oa.nodeId, ob.nodeId] }], ['new:9']);
    const flat = st.calls.created[0];
    check('two stickies flattened into one: both connectors join the new image', a.removed && b.removed && !!flat && ca.connectorStart.endpointNodeId === flat.id && cb.connectorEnd.endpointNodeId === flat.id, `${said}; ${JSON.stringify(ca.connectorStart)} / ${JSON.stringify(cb.connectorEnd)}`);
    check('...a connector between the two stays a free line where it was (not looped onto the image)', !ab.removed && !ab.connectorStart.endpointNodeId && !ab.connectorEnd.endpointNodeId && ab.connectorStart.position.x === 100 && ab.connectorEnd.position.x === 400,
      `${JSON.stringify(ab.connectorStart)} / ${JSON.stringify(ab.connectorEnd)}`);
    check('...and the new image has no white frame (as FigJam\'s Copy as PNG pastes back)', plainImg(flat),
      flat ? `${flat.fills.map(f => f.type).join('+')}, stroke ${flat.strokes.length}` : 'none');
  }
  {
    // an object deleted in Cutout: its connector is left loose where it was, not deleted
    const st = stage(), k = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 100, height: 80, _t: [[1, 0, 200], [0, 1, 100]] }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: 'other', magnet: 'AUTO' }, connectorEnd: { endpointNodeId: k.id, magnet: 'LEFT' } }); st.section.appendChild(c);
    await run(code, st, [k]);
    const m = st.calls.posted[0], o = m.layers[0];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'remove' }]);
    check('an object deleted in Cutout: its connector stays, loose where it was joined (the left side)', k.removed && !c.removed && !c.connectorEnd.endpointNodeId && c.connectorEnd.position && c.connectorEnd.position.x === 200 && c.connectorEnd.position.y === 140, JSON.stringify(c.connectorEnd));
    // and a new layer that only happens to cover its place doesn't take the connector
  }
  {
    const st = stage(), k = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 100, height: 80, _t: [[1, 0, 200], [0, 1, 100]] }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: 'other', magnet: 'AUTO' }, connectorEnd: { endpointNodeId: k.id, magnet: 'AUTO' } }); st.section.appendChild(c);
    await run(code, st, [k]);
    const m = st.calls.posted[0], o = m.layers[0];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'remove' }], [{ id: 4, name: 'Pasted', x: 0, y: 0, w: 100 * m.k, h: 80 * m.k, visible: true, bytes: [1], density: m.k, from: [] }], ['new:4']);
    check('...a new layer that only covers its place doesn\'t take its connector', !c.removed && !c.connectorEnd.endpointNodeId, JSON.stringify(c.connectorEnd));
  }
  {
    // an end pinned to a spot on a sticky keeps that spot on the sticky's image
    const st = stage(), k = st.node('STICKY', { noRender: true, width: 200, height: 200 }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: k.id, position: { x: 30, y: 170 } }, connectorEnd: { endpointNodeId: 'other', magnet: 'AUTO' } }); st.section.appendChild(c);
    await run(code, st, [k]);
    const m = st.calls.posted[0], o = m.layers[0];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'replace', visible: true, bytes: [7], density: m.k, x: 0, y: 0, w: o.rect.w * m.k, h: o.rect.h * m.k }]);
    const img = st.calls.created[0];
    check('a connector end pinned to a spot keeps its spot on the image', !!img && c.connectorStart.endpointNodeId === img.id && c.connectorStart.position && img.x + c.connectorStart.position.x === 30 && img.y + c.connectorStart.position.y === 170, JSON.stringify(c.connectorStart)); // (the same canvas point: the image starts 40 px before the box)
  }
  {
    // a turned object: FigJam keeps a pinned end in the object's own coordinates, so its spot turns with it
    // (a shape turned 90° at 300, 100: its own point 30, 0 is the canvas point 300, 130)
    const st = stage(), k = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 200, height: 100, _t: [[0, -1, 300], [1, 0, 100]] }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: k.id, position: { x: 30, y: 0 } }, connectorEnd: { endpointNodeId: 'other', magnet: 'AUTO' } }); st.section.appendChild(c);
    await run(code, st, [k]);
    const m = st.calls.posted[0], o = m.layers[0];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'replace', visible: true, bytes: [7], density: m.k, x: 0, y: 0, w: o.rect.w * m.k, h: o.rect.h * m.k }]);
    const img = st.calls.created[0], p = c.connectorStart.position;
    check('a turned object edited: a pinned end keeps the same canvas spot on its image', !!img && c.connectorStart.endpointNodeId === img.id && !!p && Math.abs(img.x + p.x - 300) < 1e-9 && Math.abs(img.y + p.y - 130) < 1e-9, JSON.stringify(c.connectorStart));
  }
  {
    // a turned object deleted: its connector stays loose at the turned side's middle (RIGHT of 200 × 100 is its own 200, 50)
    const st = stage(), k = st.node('SHAPE_WITH_TEXT', { noRender: true, width: 200, height: 100, _t: [[0, -1, 300], [1, 0, 100]] }); st.section.appendChild(k);
    const c = st.node('CONNECTOR', { connectorStart: { endpointNodeId: 'other', magnet: 'AUTO' }, connectorEnd: { endpointNodeId: k.id, magnet: 'RIGHT' } }); st.section.appendChild(c);
    await run(code, st, [k]);
    const m = st.calls.posted[0], o = m.layers[0];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'remove' }]);
    const p = c.connectorEnd.position;
    check('...deleted: its connector stays loose at the turned side', k.removed && !c.connectorEnd.endpointNodeId && !!p && p.x === 250 && p.y === 300, JSON.stringify(c.connectorEnd));
  }
  {
    // a result past Figma's 4096 px (a whole board flattened) goes as tiles at full resolution, one group
    // in the section where the new image goes, each tile in its place (they overlap by 2 px, later on top)
    const st = stage(), a = st.node('STICKY', { noRender: true, width: 200, height: 200, _t: [[1, 0, 100], [0, 1, 50]] }); st.section.appendChild(a);
    await run(code, st, [a]);
    const m = st.calls.posted[0], o = m.layers[0];
    const tiles = [{ x: 0, y: 0, w: 4096, h: 3000, bytes: [1] }, { x: 4094, y: 0, w: 906, h: 3000, bytes: [2] }];
    await layersDone(st, m, [{ nodeId: o.nodeId, opened: o, action: 'remove' }], [{ id: 5, name: 'Board', x: 0, y: 0, w: 5000, h: 3000, visible: true, tiles, density: 2, from: [o.nodeId] }], ['new:5']);
    const g = (st.calls.groups || [])[0], kids = g ? g.children : [], ux = m.union.x, uy = m.union.y;
    check('a result wider than 4096 px goes back as a group of full-size tiles in the section', !!g && g.parent === st.section && g.name === 'Board' && kids.length === 2 && kids.every(c => c.type === 'RECTANGLE' && c.fills[0].type === 'IMAGE'),
      g ? `${g.parent && g.parent.id} ${g.name} ${kids.length}` : 'no group');
    check('...each tile in its place, at its own size (2 image px per board px)', kids.length === 2 && kids[0].x === ux && kids[0].y === uy && kids[0].width === 2048 && kids[1].x === ux + 2047 && kids[1].width === 453 && kids[1].height === 1500,
      kids.map(c => `${c.x},${c.y} ${c.width}x${c.height}`).join(' / '));
  }
  {
    const st = stage(), img = st.image(0, 0, 480, 300), n = st.node('STICKY', { noRender: true }); st.section.appendChild(n);
    await run(code, st, [img, n]);
    const m = st.calls.posted[0];
    check('an image with a sticky: both open, the image at its own pixels', !!m && m.type === 'openLayers' && m.layers.map(l => l.kind).sort().join() === 'image,render', m ? m.layers.map(l => l.kind).join() : st.calls.closed);
  }
  {
    const st = stage();
    await run(code, st, []);
    check('nothing selected says to select objects', st.calls.closed === 'Select the objects to open in Cutout', st.calls.closed);
  }

  // One pasted image: opened at its own pixels; Done edits the image fill and keeps FigJam's look
  {
    const st = stage(), img = st.image(912, 720, 480, 300);
    await run(code, st, [img]);
    const open = st.calls.posted[0];
    check('a pasted image opens as the document', !!open && open.type === 'open' && open.width === 480 && open.height === 300 && open.nodeId === img.id && open.profile === 'SRGB', open ? open.type : st.calls.closed);
    const said = await done(st, { type: 'done', nodeId: img.id, artboard: { w: 480, h: 300 }, origin: { x: 0, y: 0, sx: 1, sy: 1 }, resized: false,
      base: { bytes: [1, 2, 3], fullBytes: [1, 2, 3] }, layers: [{ name: 'Circle', x: 350, y: 130, w: 80, h: 80, bytes: [4, 5] }] });
    const piece = st.calls.created[0];
    check('Done: new pixels in the image fill, the white card, border, shadow and corners kept', said === 'Image updated, 1 new layer' && looksLikeFigJam(img) && img.fills[1].imageHash.startsWith('new'), said);
    check('...the new layer has no white frame and sits where it was cut', plainImg(piece) && piece.parent === st.section && tr(piece) === '1262, 850' && piece.width === 80, piece ? `${piece.fills.map(f => f.type).join('+')} at ${tr(piece)}` : 'none');
    check('...as one undo step, with the Open in Cutout button on both', st.calls.undo === 1 && !!img.relaunch && !!piece.relaunch, `undo steps: ${st.calls.undo}`);
  }
  // Trimmed: the image layer shrinks to the result, content stays put, its look kept
  {
    const st = stage(), img = st.image(100, 50, 480, 300);
    await run(code, st, [img]);
    const said = await done(st, { type: 'done', nodeId: img.id, artboard: { w: 200, h: 120 }, origin: { x: -40, y: -30, sx: 1, sy: 1 }, resized: true,
      base: { bytes: [1], fullBytes: [1] }, layers: [] });
    check('Trim: the image shrinks in place and keeps its FigJam look', said === 'Image updated' && img.width === 200 && img.height === 120 && tr(img) === '140, 80' && looksLikeFigJam(img), `${said}; ${img.width} × ${img.height} at ${tr(img)}`);
  }
  // Several images: each a layer at its own pixels (not a render with FigJam's border in it)
  {
    const st = stage(), a = st.image(0, 0, 480, 300), b = st.image(600, 0, 200, 200);
    await run(code, st, [a, b]);
    const open = st.calls.posted[0];
    check('two images open as two image layers, at their own pixels', !!open && open.type === 'openLayers' && open.layers.length === 2 && open.layers.every(l => l.kind === 'image'), open ? open.layers.map(l => l.kind).join() : st.calls.closed);
    if (open) {
      const [la, lb] = open.layers, k = open.k;
      const said = await done(st, { type: 'doneLayers', k, union: open.union, parentId: open.parentId, topIndex: 1,
        ops: [{ nodeId: la.nodeId, opened: la, action: 'image', visible: true, bytes: [9], density: 1, place: false, x: 0, y: 0, w: 480 * k, h: 300 * k, dx: 0, dy: 0 },
              { nodeId: lb.nodeId, opened: lb, action: 'move', visible: false, x: 600 * k, y: 20 * k, w: 200 * k, h: 200 * k, dx: 0, dy: 20 }],
        added: [{ id: 7, name: 'Piece', x: 10 * k, y: 10 * k, w: 50 * k, h: 50 * k, visible: true, bytes: [8], density: k }],
        order: [la.nodeId, lb.nodeId, 'new:7'] });
      const added = st.calls.created[0];
      check('...Done: edited, moved, hidden and new layers; the images keep their frame, the new one has none', said === 'Done: 1 updated, 1 moved, 1 new, 1 hidden' && b.visible === false && looksLikeFigJam(a) && a.fills[1].imageHash.startsWith('new') && tr(b) === '600, 20' && looksLikeFigJam(b) && plainImg(added) && tr(added) === '10, 10' && st.calls.undo === 1, said);
    }
  }
  {
    const st = stage(), a = st.image(0, 0, 480, 300), b = st.image(600, 0, 200, 200);
    b.fills = [WHITE, Object.assign({}, b.fills[1], { imageTransform: [[0.5, 0, 0.25], [0, 0.5, 0.25]] })]; // cropped with FigJam's crop tool
    await run(code, st, [a, b]);
    const m = st.calls.posted[0];
    check('a cropped image among several opens as it shows (rendered)', !!m && m.layers.map(l => l.kind).join() === 'image,render', m ? m.layers.map(l => l.kind).join() : st.calls.closed);
  }
  {
    const st = stage(), a = st.image(0, 0, 480, 300), b = st.image(600, 0, 200, 200);
    st.section.children.splice(st.section.children.indexOf(b), 1); b.parent = st.figma.currentPage; // (b on the board, outside the section)
    await run(code, st, [a, b]);
    const m = st.calls.posted[0];
    check('objects in and out of a section open together, each with its own parent', !!m && m.layers.length === 2 && m.parentId === st.section.id && m.layers.some(l => l.parentId === st.figma.currentPage.id) && m.layers.some(l => l.parentId === st.section.id),
      m ? m.layers.map(l => l.parentId).join() : st.calls.closed);
    if (m) {
      const [la, lb] = m.layers, k = m.k;
      const said = await done(st, { type: 'doneLayers', k, union: m.union, parentId: m.parentId, topIndex: 1, added: [], order: [la.nodeId, lb.nodeId],
        ops: m.layers.map(l => ({ nodeId: l.nodeId, opened: l, action: 'move', visible: true, x: 0, y: 0, w: 1, h: 1, dx: 10, dy: 0 })) });
      check('...and Done moves both (neither counts as changed in Figma meanwhile)', said === 'Done: 2 moved' && a.x === 10 && b.x === 610, said);
    }
  }
  // In Figma design files nothing changes: a framed image opens, and new layers are plain images
  {
    const st = stage('figma'), img = st.image(0, 0, 480, 300);
    await run(code, st, [img]);
    await done(st, { type: 'done', nodeId: img.id, artboard: { w: 480, h: 300 }, origin: { x: 0, y: 0, sx: 1, sy: 1 }, resized: false, base: null, layers: [{ name: 'P', x: 0, y: 0, w: 10, h: 10, bytes: [1] }] });
    const piece = st.calls.created[0];
    check('in a Figma design file, new layers stay plain image layers', !!piece && piece.fills.length === 1 && piece.fills[0].type === 'IMAGE' && piece.effects.length === 0, piece ? piece.fills.map(f => f.type).join('+') : st.calls.closed);
  }
  return results;
}
