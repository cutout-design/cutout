// The shared pixel core (cutout/pixels.js) on its own: wide color (Display P3) and the checks a
// Figma plugin uses to pick how to save. Run by tests/run.mjs (npm test).
window.pixelsTests = async () => {
  const P = window.CutoutPixels, results = [];
  // OffscreenCanvas, or a plain canvas where there is none (Playwright's WebKit)
  const OC = window.OffscreenCanvas || function (w, h) { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); c.convertToBlob = (o = {}) => new Promise(r => c.toBlob(r, o.type || 'image/png', o.quality)); return c; };
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const iccOf = b => { // the PNG's color profile chunk, if any
    for (let i = 8; i < b.length - 8;) {
      const len = (b[i] << 24 | b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]) >>> 0, t = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
      if (t === 'iCCP' || t === 'cICP') return t;
      if (t === 'IDAT') return '';
      i += 12 + len;
    }
    return '';
  };
  // A made-up wide-color image: vivid P3 red and green, and a gray
  const p3 = new OC(30, 10), g = p3.getContext('2d', { colorSpace: 'display-p3' });
  g.fillStyle = 'color(display-p3 1 0 0)'; g.fillRect(0, 0, 10, 10);
  g.fillStyle = 'color(display-p3 0 1 0)'; g.fillRect(10, 0, 10, 10);
  g.fillStyle = 'color(display-p3 0.5 0.5 0.5)'; g.fillRect(20, 0, 10, 10);
  const p3Blob = await p3.convertToBlob({ type: 'image/png' });
  const p3Bmp = await createImageBitmap(p3Blob);
  const readP3 = async blob => {
    const k = new OC(30, 10), x = k.getContext('2d', { colorSpace: 'display-p3' });
    x.drawImage(await createImageBitmap(blob), 0, 0);
    const d = x.getImageData(0, 0, 30, 10, { colorSpace: 'display-p3' }).data, px = i => [...d.slice(i * 4, i * 4 + 3)].join(',');
    return [px(5 * 30 + 5), px(5 * 30 + 15), px(5 * 30 + 25)];
  };
  if (!P.canP3) { // Firefox, WebKit: no Display P3 canvases, so no wide color at all
    const red = P.makeCanvas(4, 4), rg = P.ctx2d(red); rg.fillStyle = '#ff0000'; rg.fillRect(0, 0, 4, 4);
    check('without P3 canvases, nothing counts as wide color', !P.hasWideColors(red) && !P.hasWideColors(p3Bmp));
    P.setColorSpace('display-p3');
    check('...and the working space stays sRGB', P.colorSpace() === 'srgb');
    return results;
  }
  try {
    check('the app works in sRGB', P.colorSpace() === 'srgb');
    check('a P3 photo is seen as wide color', P.hasWideColors(p3Bmp));
    const srgb = P.makeCanvas(30, 10), sg = P.ctx2d(srgb);
    sg.fillStyle = '#ff0000'; sg.fillRect(0, 0, 15, 10); sg.fillStyle = '#808080'; sg.fillRect(15, 0, 15, 10);
    check('an sRGB image is not (pure red included)', !P.hasWideColors(srgb));
    // An sRGB JPEG with saturated colors next to each other (P3 rounding put these 2–3 levels out)
    const j = new OC(400, 300), jg = j.getContext('2d');
    jg.fillStyle = '#3366cc'; jg.fillRect(0, 0, 400, 300); jg.fillStyle = '#ffaa00'; jg.fillRect(100, 100, 100, 100);
    jg.fillStyle = '#00ff00'; jg.fillRect(250, 100, 60, 60); jg.fillStyle = '#ff00ff'; jg.fillRect(320, 100, 60, 60);
    // Soft edges: a blue circle on transparency (its faint edge pixels read far outside sRGB in P3)
    const soft = P.makeCanvas(60, 60), so = P.ctx2d(soft);
    so.fillStyle = '#0000ff'; so.beginPath(); so.arc(30, 30, 22.3, 0, Math.PI * 2); so.fill();
    check('an sRGB shape with soft edges is not', !P.hasWideColors(soft));
    check('an sRGB JPEG with saturated colors is not',!P.hasWideColors(await createImageBitmap(await j.convertToBlob({ type: 'image/jpeg', quality: 0.9 }))));

    // Editing in P3 keeps the colors and the profile; Delete (clearPixels) on the way
    P.setColorSpace('display-p3');
    const c = P.makeCanvas(30, 10);
    P.ctx2d(c).drawImage(p3Bmp, 0, 0);
    const sel = P.selFromRect({ x: 0, y: 0, w: 2, h: 2 });
    const res = P.clearPixels({ x: 0, y: 0, canvas: c }, sel, 0);
    const full = P.makeCanvas(30, 10);
    P.ctx2d(full).drawImage(res.canvas, res.x, res.y);
    const outBlob = await P.canvasToBlob(full, 'image/png');
    const out = new Uint8Array(await outBlob.arrayBuffer());
    const [red, green, gray] = await readP3(outBlob);
    check('P3 red survives an edit', red === '255,0,0', red);
    check('P3 green survives an edit', green === '0,255,0', green);
    check('gray is unchanged', gray === '127,127,127', gray);
    check('the saved PNG keeps a color profile', !!iccOf(out), iccOf(out) || 'none');
    check('cleared pixels are transparent', P.hasTransparency(full) && !P.hasTransparency(c));
    check('ImageData follows the working space', P.imageData(new Uint8ClampedArray(4), 1, 1).colorSpace === 'display-p3');
  } finally {
    P.setColorSpace('srgb');
  }
  check('back in sRGB, new canvases are sRGB', P.ctx2d(P.makeCanvas(2, 2)).getContextAttributes().colorSpace === 'srgb');
  return results;
};
