window.saveTests = async () => {
  const C = window.Cutout, S = C.state, $ = s => document.querySelector(s);
  const results = [], wait = ms => new Promise(r => setTimeout(r, ms));
  const check = (name, ok, info = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`);
  const key = (k, o = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true, cancelable: true, ...o }));
  const image = (w, h, color) => { const c = C.makeCanvas(w, h), g = C.ctx2d(c); g.fillStyle = color; g.fillRect(0, 0, w, h); return c; };
  const toastText = () => $('#toast').textContent;
  // Wait until a condition holds (up to 5 s) instead of a fixed pause: a save takes longer on a slow
  // machine (the CI runner once needed more than 0.8 s, and the checks after it then failed in a chain).
  const until = async (cond, ms = 5000) => { for (const end = Date.now() + ms; !cond() && Date.now() < end;) await wait(25); return cond(); };
  const savedAs = name => () => toastText().startsWith(`Saved ${name}`);
  // The test app's Save dialog answers by itself (tests/harness.js): out.png, or the name given here,
  // as if typed or picked there (the format follows the name, as with Save as type / Format).
  const answer = async name => { console.log('cutout-test:save-as ' + name); await wait(50); };
  C.addImageLayer(image(50, 40, '#f00'), 'One'); await wait(30);
  $('#toast').textContent = '';
  key('s', { ctrlKey: true });
  check('first save goes straight to the system Save dialog', await until(savedAs('out.png')), toastText());
  C.addImageLayer(image(20, 20, '#00f'), 'Two'); await wait(30);
  $('#toast').textContent = ''; // so the message below is from this save, not the first one
  key('s', { ctrlKey: true });
  check('saving again is silent (same document)', await until(savedAs('out.png')), toastText());
  // Save as, picking JPEG in the dialog: the format follows the file name
  await answer('photo.jpg');
  $('#toast').textContent = '';
  key('S', { ctrlKey: true, shiftKey: true });
  check('Save as asks again; a .jpg name saves JPEG', await until(savedAs('photo.jpg')), toastText());
  $('#toast').textContent = '';
  key('s', { ctrlKey: true });
  check('...and Ctrl+S then saves to that file', await until(savedAs('photo.jpg')), toastText());
  // start over: delete everything, add a new image
  key('a', { ctrlKey: true }); await wait(20); key('Delete');
  check('document is empty', await until(() => S.layers.length === 0, 2000), `${S.layers.length} layers`);
  C.addImageLayer(image(30, 30, '#0f0'), 'New'); await wait(30);
  await answer('fresh.png');
  $('#toast').textContent = '';
  key('s', { ctrlKey: true });
  check('after starting over, Save asks again', await until(savedAs('fresh.png')), toastText());
  // undo back to the old document does not matter here; the save target stays forgotten (safe side)
  return results;
};
