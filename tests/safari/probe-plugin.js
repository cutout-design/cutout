// TEMPORARY probe (reverted after one run): the plugin's FigJam box placement and large tiles, step by step
window.probePlugin = async () => {
  const C = window.Cutout, S = C.state, out = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const say = (k, v) => out.push(`INFO  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
  const sent = [];
  addEventListener('message', e => { const m = e.data && e.data.pluginMessage; if (m && m.type !== 'open' && m.type !== 'openLayers') sent.push(m); });
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: o.code || 'Key' + k.toUpperCase(), bubbles: true, cancelable: true, ...o }));
  const png = async (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')); return new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()); };
  const summary = m => m && JSON.stringify(m, (k, v) => (v instanceof Uint8Array ? `<${v.length} bytes>` : v)).slice(0, 700);
  window.__errors = [];
  // FigJam box placement
  S.layers.length = 0; C.changed();
  const sticky = g => { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(0, 0, 60, 50); g.fillStyle = 'rgb(250,220,90)'; g.fillRect(10, 2, 40, 40); };
  const boxOnly = g => { g.fillStyle = 'rgb(250,220,90)'; g.fillRect(0, 0, 40, 40); };
  sent.length = 0;
  postMessage({ pluginMessage: { type: 'openLayers', k: 2, union: { x: 10, y: 0, w: 40, h: 40 }, parentId: '0:1', profile: 'SRGB',
    layers: [{ nodeId: '2:6', name: 'Note', kind: 'render', framed: true, bytes: await png(60, 50, sticky), boxBytes: await png(40, 40, boxOnly), box: { x: 20, y: 10, width: 20, height: 20 }, rect: { x: 10, y: 0, w: 40, h: 40 }, index: 0, px: null, tagged: false, w: 30, h: 25 }] } }, '*');
  for (let i = 0; i < 60 && !(S.layers[0] && S.layers[0].name === 'Note') && !sent.length; i++) await wait(50);
  say('FigJam: layers', S.layers.map(l => `${l.name} ${l.canvas.width}x${l.canvas.height}`));
  say('FigJam: sent', sent.map(summary));
  say('FigJam: toast', document.querySelector('#toast').textContent);
  say('FigJam: page errors', window.__errors);
  // large tiles
  window.__errors = []; sent.length = 0;
  const wide = async (nodeId, name, x) => ({ nodeId, name, kind: 'render', bytes: await png(80, 60, g => { g.fillStyle = 'rgb(200,30,40)'; g.fillRect(0, 0, 80, 60); }), rect: { x, y: 0, w: 40, h: 30 }, index: 0, px: null, tagged: false, w: 40, h: 30 });
  postMessage({ pluginMessage: { type: 'openLayers', k: 2, union: { x: 0, y: 0, w: 2600, h: 30 }, parentId: '0:1', profile: 'SRGB', layers: [await wide('4:1', 'Left', 0), await wide('4:3', 'Right', 2560)] } }, '*');
  for (let i = 0; i < 60 && !(S.layers[0] && S.layers[0].name === 'Left'); i++) await wait(50);
  say('tiles: layers', S.layers.map(l => `${l.name} ${l.canvas.width}x${l.canvas.height} at ${l.x},${l.y}`));
  say('tiles: artboard', [S.artboard.w, S.artboard.h]);
  S.sel = null; S.selected = new Set(S.layers.map(l => l.id)); S.active = S.layers[S.layers.length - 1].id; C.changed();
  key('e', { ctrlKey: true }); await wait(100);
  say('tiles: after flatten', S.layers.map(l => `${l.name} ${l.canvas.width}x${l.canvas.height}`));
  sent.length = 0; key('s', { ctrlKey: true });
  for (let i = 0; i < 100 && !sent.length && !document.querySelector('dialog[open]'); i++) await wait(50);
  await wait(300);
  say('tiles: sent', sent.map(summary));
  say('tiles: dialog', (document.querySelector('dialog[open]') || {}).textContent || 'none');
  say('tiles: page errors', window.__errors);
  const big = document.createElement('canvas'); big.width = 5200; big.height = 60; const bg = big.getContext('2d'); bg.fillRect(0, 0, 5200, 60);
  say('5200x60 canvas toBlob bytes', (await new Promise(r => big.toBlob(r, 'image/png')) || { size: 'null' }).size);
  S.layers.length = 0; C.changed();
  return out;
};
