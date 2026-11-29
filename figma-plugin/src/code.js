// Cutout for Figma, Figma side: runs in Figma's sandbox (the document, no browser features).
// Opens the selected layer's image in Cutout's own window (ui.html), and on Done maps Cutout's
// result back: the original image into the same layer, every other Cutout layer as a new image layer
// at the same spot. Coordinates: Cutout's document ("doc") → the original image's pixels ("img") →
// the layer's own space ("local", what the image fill shows) → the page (absolute transforms).

const W = 1120, H = 740;         // first-run window size
const MIN_W = 640, MIN_H = 420;  // smallest the resize grip allows
const MAX = 4096;                // Figma's largest image side
// FigJam boards work as Figma files do: anything opens (images at their own pixels, everything else
// rendered), untouched objects stay what they are, edited ones become images. A pasted image there is
// a rectangle with a white fill under a stretched image fill, a border, a shadow and round corners:
// Cutout edits the image fill, and the rest is FigJam's look, kept (new image layers get it too).
const FIGJAM = figma.editorType === 'figjam';
const profileOf = () => { try { return figma.root.documentColorProfile || 'SRGB'; } catch (_) { return 'SRGB'; } };

function imageFillOf(node) {
  if (!node || !('fills' in node) || node.fills === figma.mixed) return null;
  const fills = node.fills;
  for (let i = fills.length - 1; i >= 0; i--) { // the topmost visible image fill
    const p = fills[i];
    if (p.type === 'IMAGE' && p.visible !== false && p.imageHash) return { index: i, paint: p };
  }
  return null;
}
const isGif = b => b.length > 3 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;

/* ---------- 2D affine transforms as [[a, c, e], [b, d, f]] (Figma's Transform layout) */
const mul = (A, B) => [
  [A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1], A[0][0] * B[0][2] + A[0][1] * B[1][2] + A[0][2]],
  [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1], A[1][0] * B[0][2] + A[1][1] * B[1][2] + A[1][2]],
];
const inv = M => {
  const [[a, c, e], [b, d, f]] = M, det = a * d - b * c;
  return [[d / det, -c / det, (c * f - d * e) / det], [-b / det, a / det, (b * e - a * f) / det]];
};
const translate = (x, y) => [[1, 0, x], [0, 1, y]];
const apply = (M, x, y) => ({ x: M[0][0] * x + M[0][1] * y + M[0][2], y: M[1][0] * x + M[1][1] * y + M[1][2] });
const ID = [[1, 0, 0], [0, 1, 0]];
const absOf = n => (n && n.type !== 'PAGE' && n.type !== 'DOCUMENT' && 'absoluteTransform' in n ? n.absoluteTransform : ID);

/** The original image's pixels → the layer's own space, for the fill's scale mode. Null when it
 *  can't be expressed simply: Tile, a rotated image fill, a rotated or skewed crop. */
function imageToLocal(node, paint, iw, ih) {
  const nw = node.width, nh = node.height;
  if (paint.rotation) return null;
  if (paint.scaleMode === 'CROP' && paint.imageTransform && (Math.abs(paint.imageTransform[0][1]) > 1e-6 || Math.abs(paint.imageTransform[1][0]) > 1e-6)) return null;
  if (paint.scaleMode === 'FILL' || paint.scaleMode === 'FIT') {
    const s = paint.scaleMode === 'FILL' ? Math.max(nw / iw, nh / ih) : Math.min(nw / iw, nh / ih);
    return [[s, 0, (nw - iw * s) / 2], [0, s, (nh - ih * s) / 2]];
  }
  if (paint.scaleMode === 'CROP' && paint.imageTransform) {
    // imageTransform maps the layer (0..1) to the image (0..1); invert it, then scale to pixels
    const T = paint.imageTransform;
    return mul([[nw, 0, 0], [0, nh, 0]], mul(inv([[T[0][0], T[0][1], T[0][2]], [T[1][0], T[1][1], T[1][2]]]), [[1 / iw, 0, 0], [0, 1 / ih, 0]]));
  }
  return null;
}

/** relativeTransform is relative to the nearest container: groups and boolean shapes don't count. */
function containerOf(n) {
  while (n && (n.type === 'GROUP' || n.type === 'BOOLEAN_OPERATION')) n = n.parent;
  return n;
}
const six = M => [[M[0][0], M[0][1], M[0][2]], [M[1][0], M[1][1], M[1][2]]];
// Shows the whole image stretched to the layer (no crop, no letterbox): exact for any aspect
const STRETCH = [[1, 0, 0], [0, 1, 0]];

/** Where new layers can go: next to the image, but never inside a component instance (Figma
 *  doesn't allow it): then next to the outermost instance. */
function placeFor(node) {
  let anchor = node;
  for (let p = node.parent; p && p.type !== 'PAGE'; p = p.parent) if (p.type === 'INSTANCE') anchor = p;
  return { parent: anchor.parent, index: anchor.parent.children.indexOf(anchor) + 1 };
}

/** True if an image layer shows its image at 100%: one image pixel per Figma pixel (or, for a bitmap
 *  this plugin made, the density it tagged). */
async function atFullSize(node, paint) {
  const image = figma.getImageByHash(paint.imageHash);
  if (!image) return true;
  const s = await image.getSizeAsync();
  // (an image cropped by its layer's shape has no plain 100%: it opens as it always did)
  if (paint.scaleMode !== 'CROP' && Math.abs(s.width / s.height - node.width / node.height) >= 0.01) return true;
  const d = node.getPluginData('cutoutHash') === paint.imageHash ? Number(node.getPluginData('cutoutScale')) || 1 : 1;
  return Math.abs(node.width - s.width / d) < 0.5 && Math.abs(node.height - s.height / d) < 0.5;
}

async function start() {
  const sel = figma.currentPage.selection.slice();
  if (!sel.length) { figma.closePlugin(FIGJAM ? 'Select the objects to open in Cutout' : 'Select the layers to open in Cutout'); return; }
  // One layer with an image: that image is the document (full resolution, edits go back into its
  // fill, Trim resizes it). Anything else: each selected layer becomes a bitmap layer (layers.js).
  const node = sel[0];
  // (in FigJam only an image is a rectangle with an image fill: a stamp has one too, and is rendered)
  let found = sel.length === 1 && (!FIGJAM || node.type === 'RECTANGLE') ? imageFillOf(node) : null;
  // An image layer Figma shows at another size than 100% (one image pixel per Figma pixel, as a pasted
  // screenshot often is): opened as a layer, at its own pixels, so Cutout's Original size can mark it
  // and Done puts it back to 100% in Figma, as Restore Image Dimensions does
  // (only a layer the layers path takes as it is: not a main component, inside an instance, a mask… those
  // keep the one-image path, which handles them)
  let at = null;
  if (found && !refuseReason(node) && plainImage(node) && !(await atFullSize(node, found.paint))) {
    const s = await figma.getImageByHash(found.paint.imageHash).getSizeAsync();
    at = s.width / node.width; // (the document at the image's own pixels: edits keep them all)
    found = null;
  }
  let single = null, multi = null;
  if (found) {
    if ('locked' in node && node.locked) { figma.closePlugin('The layer is locked'); return; }
    const image = figma.getImageByHash(found.paint.imageHash);
    if (!image) { figma.closePlugin('Could not read the image'); return; }
    const bytes = await image.getBytesAsync();
    if (isGif(bytes)) { figma.closePlugin('GIF images are not supported yet'); return; }
    single = { bytes, size: await image.getSizeAsync() };
  } else {
    multi = await openLayers(sel, at);
    if (!multi) return; // closed with a message
  }

  // Window size and Cutout's settings, kept on this computer between runs
  let win = null, prefs = null;
  try { win = await figma.clientStorage.getAsync('windowSize'); prefs = await figma.clientStorage.getAsync('prefs'); } catch (_) { /* first run */ }
  const fit = s => ({ w: Math.max(MIN_W, Math.round(s.w)), h: Math.max(MIN_H, Math.round(s.h)) });
  win = win && win.w ? fit(win) : { w: W, h: H };
  // Cutout reads its settings as it starts, before any message arrives: put them into the page
  const prefsJson = JSON.stringify(prefs || {}).replace(/</g, '\\u003c');
  const html = __html__.replace('"__CUTOUT_PREFS__"', () => prefsJson); // (a function: no $ patterns)
  figma.showUI(html, { width: win.w, height: win.h, themeColors: true, title: 'Cutout' });
  if (single) figma.ui.postMessage({ type: 'open', bytes: single.bytes, width: single.size.width, height: single.size.height, name: node.name, nodeId: node.id, profile: profileOf() });
  else figma.ui.postMessage({ type: 'openLayers', k: multi.k, union: multi.union, shrunk: multi.shrunk, parentId: node.parent.id, layers: multi.layers, profile: profileOf() });

  let resizeFrom = null; // window position and zoom when an edge drag began
  let maximized = null;  // size and position to go back to after a double-click maximize
  figma.ui.onmessage = async msg => {
    if (msg.type === 'cancel') { figma.closePlugin(); return; }
    if (msg.type === 'close') { figma.closePlugin(msg.message); return; }
    if (msg.type === 'prefs') { figma.clientStorage.setAsync('prefs', msg.prefs).catch(() => {}); return; }
    if (msg.type === 'resize') {
      // Resizing by hand ends a maximize: the next double-click maximizes again (not "back")
      if (msg.begin) maximized = null;
      if (msg.begin) { try { resizeFrom = { pos: figma.ui.getPosition().canvasSpace, zoom: figma.viewport.zoom }; } catch (_) { resizeFrom = null; } }
      const s = fit(msg);
      figma.ui.resize(s.w, s.h);
      if (resizeFrom && (msg.dx || msg.dy)) figma.ui.reposition(resizeFrom.pos.x + (msg.dx || 0) / resizeFrom.zoom, resizeFrom.pos.y + (msg.dy || 0) / resizeFrom.zoom);
      if (msg.end) { resizeFrom = null; figma.clientStorage.setAsync('windowSize', s).catch(() => {}); }
      return;
    }
    if (msg.type === 'maximize') {
      // Maximize, or go back if the window is still where maximize put it (Figma tells a plugin
      // nothing when its window is dragged, so a moved window counts as not maximized)
      const z = figma.viewport.zoom, b = figma.viewport.bounds, pad = 12, title = 40, p = figma.ui.getPosition();
      const toCanvas = w => ({ x: p.canvasSpace.x + (w.x - p.windowSpace.x) / z, y: p.canvasSpace.y + (w.y - p.windowSpace.y) / z });
      if (maximized && maximized.at && Math.abs(p.windowSpace.x - maximized.at.x) < 3 && Math.abs(p.windowSpace.y - maximized.at.y) < 3) {
        figma.ui.resize(maximized.w, maximized.h);
        const back = toCanvas(maximized.win); // (in window space, so panning the canvas meanwhile doesn't matter)
        figma.ui.reposition(back.x, back.y);
        maximized = null;
        return;
      }
      maximized = { w: msg.w, h: msg.h, win: p.windowSpace };
      const remember = () => { try { maximized.at = figma.ui.getPosition().windowSpace; } catch (_) { /* restores by double-click no more */ } };
      if (msg.ow && msg.oh && p.windowSpace) {
        // As big as Figma lets it be, centered over the whole Figma window (side panels included).
        // Measured in Figma desktop: window space starts right under the tab bar (about 40 px), and
        // Figma keeps a plugin window about 50 px smaller than that area, so 24 px on each side.
        const m = 24, tabs = 40;
        figma.ui.resize(Math.max(MIN_W, msg.ow - m * 2), Math.max(MIN_H, msg.oh - tabs - m * 2 - title));
        const at = toCanvas({ x: m, y: m });
        figma.ui.reposition(at.x, at.y);
        remember();
        return;
      }
      // (without the window's size: the visible canvas area, screen size = canvas bounds × zoom)
      figma.ui.resize(Math.max(MIN_W, Math.round(b.width * z) - pad * 2), Math.max(MIN_H, Math.round(b.height * z) - pad * 2 - title));
      figma.ui.reposition(b.x + pad / z, b.y + pad / z);
      return;
    }
    if (msg.type === 'doneLayers') {
      try { figma.closePlugin(await putBackLayers(msg)); }
      catch (e) { figma.closePlugin('Could not update the layers (' + (e && e.message || e) + '). Undo to revert anything changed'); }
      return;
    }
    if (msg.type !== 'done') return;
    try { figma.closePlugin(await putBack(msg, found.paint.imageHash, single.size)); }
    catch (e) { figma.closePlugin('Could not update the layer: ' + (e && e.message || e)); }
  };
}

/** Figma's right-panel button ("Open in Cutout", manifest relaunchButtons) on a layer Cutout edited. */
function relaunch(n) { try { n.setRelaunchData({ open: '' }); } catch (_) { /* a node that can't hold it */ } }

/** Applies Cutout's result (see host.js done()). Returns the message to show. */
async function putBack(msg, hash0, size) {
  const node = await figma.getNodeByIdAsync(msg.nodeId);
  if (!node || node.removed) return 'The layer is gone, so nothing changed';
  const now = imageFillOf(node);
  if (!now || now.paint.imageHash !== hash0) return 'The layer changed, so nothing changed';
  const paint = now.paint, toLocal = imageToLocal(node, paint, size.width, size.height);
  const o = msg.origin; // where the original image's top left is in Cutout's document, and its scale
  // Cutout's document → the original image's pixels → the layer's own space
  const docToLocal = toLocal && mul(toLocal, [[1 / o.sx, 0, -o.x / o.sx], [0, 1 / o.sy, -o.y / o.sy]]);
  // Everything about where things are, read before anything moves
  const nodeAbs = six(node.absoluteTransform), place = placeFor(node);
  const placeAbs = six(absOf(containerOf(place.parent)));
  const rectOf = (x, y, w, h) => {
    const a = apply(docToLocal, x, y), b = apply(docToLocal, x + w, y + h);
    return { x: a.x, y: a.y, w: Math.max(0.01, b.x - a.x), h: Math.max(0.01, b.y - a.y) };
  };
  const pieces = msg.layers.slice();
  const look = lookOf(node); // (FigJam: new image layers look like FigJam's own images)
  let note = '';

  // 1) The original image back into the same layer
  if (msg.base) {
    // Layers that keep their size when the artboard changed: a frame holding other layers (resizing
    // would move them) and a layer in auto layout (the layout would move it). Their picture becomes
    // the result at the original image's size and place, so nothing moves and nothing is doubled.
    const inFlow = node.parent && 'layoutMode' in node.parent && node.parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE';
    const keepSize = ('children' in node && node.children.length > 0) || inFlow;
    const samePlace = bytes => {
      const fills = node.fills.slice();
      fills[now.index] = Object.assign({}, paint, { imageHash: figma.createImage(new Uint8Array(bytes)).hash });
      node.fills = fills;
    };
    if (!msg.resized) {
      samePlace(msg.base.bytes);
    } else if (!docToLocal) {
      return 'This image fill is tiled or rotated, so its size can’t change. Nothing changed';
    } else if (keepSize) {
      samePlace(msg.base.fullBytes);
      note = '. The layer kept its size';
    } else {
      // Trimmed or resized: the layer takes the artboard's size and place, content stays put
      const r = rectOf(0, 0, msg.artboard.w, msg.artboard.h);
      const before = { t: node.relativeTransform, w: node.width, h: node.height };
      const setSize = (w, h) => { if ('resizeWithoutConstraints' in node) node.resizeWithoutConstraints(w, h); else node.resize(w, h); };
      let moved = true;
      try {
        setSize(r.w, r.h);
        node.relativeTransform = mul(before.t, translate(r.x, r.y));
      } catch (_) {
        // Figma won't move or resize it here (e.g. inside a component instance): put it back as it
        // was, and change only its picture, like a layer that keeps its size
        try { setSize(before.w, before.h); node.relativeTransform = before.t; } catch (_) { /* as it was */ }
        samePlace(msg.base.fullBytes);
        note = '. The layer kept its size';
        moved = false;
      }
      if (moved) {
        const fills = node.fills.slice();
        const p = { type: 'IMAGE', scaleMode: 'CROP', imageTransform: STRETCH, imageHash: figma.createImage(new Uint8Array(msg.base.bytes)).hash };
        if (paint.opacity !== undefined) p.opacity = paint.opacity;
        if (paint.blendMode) p.blendMode = paint.blendMode;
        if (paint.filters) p.filters = paint.filters;
        fills[now.index] = p;
        node.fills = fills;
      }
    }
  }

  // 2) Every other Cutout layer as a new image layer, just above the original
  let added = 0;
  if (pieces.length) {
    if (!docToLocal) return (msg.base ? 'Image updated. ' : '') + 'New layers need an image fill that isn’t tiled or rotated';
    let index = place.index;
    for (const l of pieces) {
      const q = rectOf(l.x, l.y, l.w, l.h), r = figma.createRectangle();
      r.name = l.name || 'Layer';
      r.resizeWithoutConstraints(q.w, q.h);
      r.fills = [{ type: 'IMAGE', scaleMode: 'CROP', imageTransform: STRETCH, imageHash: figma.createImage(new Uint8Array(l.bytes)).hash }];
      dress(r, look);
      place.parent.insertChild(Math.min(index++, place.parent.children.length), r);
      if ('layoutMode' in place.parent && place.parent.layoutMode !== 'NONE') r.layoutPositioning = 'ABSOLUTE';
      r.relativeTransform = six(mul(inv(placeAbs), mul(nodeAbs, translate(q.x, q.y))));
      relaunch(r);
      added++;
    }
  }
  if (msg.base || added) relaunch(node);
  figma.commitUndo(); // one undo step for the whole edit
  if (!msg.base && !added) return 'No changes';
  const what = msg.base ? 'Image updated' : 'Done';
  return (added ? `${what}, ${added} new layer${added > 1 ? 's' : ''}` : what) + note;
}

// After the whole script has loaded (the development build appends the placement tests below)
Promise.resolve().then(() => {
  if (figma.command === 'tests' && typeof runTests === 'function') return runTests();
  return start();
});
