// TEMPORARY probe (reverted after one run): the pixel core's P3 Delete case, step by step
window.probeApp = async () => {
  const P = window.CutoutPixels, out = [];
  const say = (k, v) => out.push(`INFO  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  const OC = window.OffscreenCanvas;
  const p3 = new OC(30, 10), g = p3.getContext('2d', { colorSpace: 'display-p3' });
  say('offscreen P3 context space', g.getContextAttributes ? g.getContextAttributes().colorSpace : '?');
  g.fillStyle = 'color(display-p3 1 0 0)'; g.fillRect(0, 0, 10, 10);
  const blob = await p3.convertToBlob({ type: 'image/png' });
  say('P3 PNG bytes', blob.size);
  const bmp = await createImageBitmap(blob);
  say('bitmap size', [bmp.width, bmp.height]);
  say('canP3', P.canP3);
  for (const wrf of [true, false]) {
    const c = document.createElement('canvas'); c.width = 30; c.height = 10;
    const x = c.getContext('2d', { colorSpace: 'display-p3', willReadFrequently: wrf });
    x.drawImage(bmp, 0, 0);
    let px; try { px = [...x.getImageData(5, 5, 1, 1, { colorSpace: 'display-p3' }).data].join(','); } catch (e) { px = e.name; }
    say(`P3 canvas (willReadFrequently ${wrf}) after drawImage, pixel 5,5`, px);
  }
  P.setColorSpace('display-p3');
  const c = P.makeCanvas(30, 10);
  say('makeCanvas space', P.spaceOf(c));
  P.ctx2d(c).drawImage(bmp, 0, 0);
  say('makeCanvas after drawImage, pixel 0,0', [...P.ctx2d(c).getImageData(0, 0, 1, 1).data].join(','));
  const res = P.clearPixels({ x: 0, y: 0, canvas: c }, P.selFromRect({ x: 0, y: 0, w: 2, h: 2 }), 0);
  say('clearPixels result', res ? [res.x, res.y, res.canvas.width, res.canvas.height] : 'null');
  P.setColorSpace('srgb');
  return out;
};
