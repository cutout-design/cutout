'use strict';
// Runs before Cutout's app.js: tells Cutout it runs inside the Figma plugin (window.cutoutHost,
// read once by app.js; see "Host" there). code.js puts the saved settings in place of the marker.
window.cutoutHost = {
  /** Cutout features with no meaning here: saving files (Done puts the result back), the theme menu
   *  (Figma's theme decides), the Cutout menu (About, links: those go on the Community page), the
   *  system clipboard (plugins can't write images to it; copies stay inside Cutout), and decoding a
   *  Figma copy (needs figma.js and the network; the plugin has neither), New (the document is the
   *  Figma layer's image), and dragging layers out as files. */
  off: ['saveFile', 'theme', 'appMenu', 'clipboard', 'figmaPaste', 'new', 'dragOut'],
  /** Shortcuts Figma keeps for itself (checked in Figma desktop: Ctrl+1 goes to Home, Ctrl+O too,
   *  Ctrl+Alt+I opens developer tools) or also acts on (Ctrl+Alt+C copies properties): Cutout ignores
   *  them and leaves them out of its menus and tooltips. */
  takenKeys: ['Ctrl+1', 'Ctrl+O', 'Ctrl+Alt+I', 'Ctrl+Alt+C'],
  prefs: "__CUTOUT_PREFS__",
  savePrefs(p) { parent.postMessage({ pluginMessage: { type: 'prefs', prefs: p } }, '*'); },
  theme() { return document.documentElement.classList.contains('figma-dark') ? 'dark' : 'light'; },
  done(doc) { window.CutoutHost.done(doc); },
};
if (typeof window.cutoutHost.prefs !== 'object') window.cutoutHost.prefs = {}; // the stand-in test page has no settings
