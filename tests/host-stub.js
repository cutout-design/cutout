// A stand-in host for tests/page/host-tests.js: what a page that runs Cutout inside another app (the
// Figma plugin) sets before app.js loads. tests/run.mjs injects it before the page's own scripts
// (DevTools Page.addScriptToEvaluateOnNewDocument), reloads, runs the suite, then removes it.
window.__host = { prefs: null, done: null, theme: 'dark' };
window.cutoutHost = {
  off: ['saveFile', 'theme', 'appMenu', 'clipboard', 'figmaPaste', 'new', 'dragOut'],
  takenKeys: ['Ctrl+1', 'Ctrl+O', 'Ctrl+Alt+T'], // (the plugin keeps other keys; Ctrl+Alt+T stands in for one that has a command, Trim to content)
  prefs: { wandTol: 77 },
  savePrefs(p) { window.__host.prefs = p; },
  theme() { return window.__host.theme; },
  done(doc) { window.__host.done = doc; },
};
