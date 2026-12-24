# Cutout for Figma

A Figma plugin that opens the selected layers in Cutout's own window, so you can edit their pixels
without leaving Figma: remove a background, cut part of a screenshot out, fill, erase, flatten, and
more. Click **Done** and the result goes back into the file; **Cancel** changes nothing.

It isn't published yet. To try it, build it and load it in Figma desktop as a development plugin.

## How it works

- The plugin window is Cutout itself: `build.mjs` inlines the app's `cutout/` files into one HTML page,
  as Figma needs, together with the plugin's host code. Cutout runs in host mode there (see
  `window.cutoutHost` in `cutout/app.js`): saving files, the theme and Cutout menus, the system
  clipboard and a few shortcuts Figma keeps are switched off; everything else is the same app.
- `src/code.js` and `src/layers.js` run in Figma's sandbox. They read the selected layers (an image
  layer's own pixels, other layers rendered as PNG) and, on Done, write the result back as one undo
  step: edited layers get their new pixels, moved, hidden and deleted ones follow, new layers are added
  as images, and untouched layers stay exactly as they were.
- An image layer Figma shows at another size than its pixels (a pasted screenshot often is) opens at
  its own pixels, so edits keep them all. Cutout's **Original size** then marks it, and Done puts it
  back to 100% in Figma, one image pixel per Figma pixel (its image isn't uploaded again unless edited).
- `src/host-pre.js` (before `app.js`) and `src/host.js`, `src/host.css` (after it) connect Cutout's
  window to Figma: Done and Cancel, resizing and maximizing the window (from the keyboard: Tab to the
  bottom right corner, arrow keys resize, Enter maximizes or goes back), colors in the file's color
  profile (sRGB or Display P3, with an image's numbers kept exactly), and the question before scaling
  anything down to Figma's 4096 px limit.
- It runs in FigJam too, by the same rule (fix a pasted screenshot on a board: hide details with Smart
  fill or a fill, cut a piece out, remove a background). A pasted FigJam image has FigJam's white frame
  (a white fill and border, a shadow, round corners; on by default, the user can turn it off): Cutout
  edits only the image and keeps the frame setting, and new images from Cutout come back without it,
  as FigJam's Copy as PNG pastes back (the plugin follows Copy as PNG wherever it can). FigJam's own objects (stickies, shapes, code blocks, tables, stamps…) open as
  pictures, outlines and shadows included: left alone they stay what they are, edited they become images
  in their own look (no frame). Connectors are never deleted with an
  object: they join its image, the image it was flattened into, or stay loose when it was deleted.
  Connectors open too (select shapes with their arrows and flatten them into one picture); a connector
  goes where its ends are, so moving it alone in Cutout leaves it in place. Objects in and out of a
  section can be opened together, and a selected section opens what's in it: the section itself stays
  on the board as it is (FigJam gives no exact place for a section's picture).
- To turn an object into an image without editing it (a sticky, a shape, a text), select it alone in
  Cutout and Flatten it (Ctrl+E, it says Flattened): Done then puts it back as an image. Without that,
  Done leaves objects you didn't change as they are. On a photo, or an object already flattened, it says
  Already an image. In the app itself Flatten still needs two or more layers.
- No network: the manifest allows no domains, and the window's content security policy allows no
  connections either. Settings and the window size are kept in Figma's `clientStorage` on your computer.

## Build

From the repository root:

```
node figma-plugin/build.mjs
```

This writes `figma-plugin/dist/` (not committed): `ui.html` and `code.js` for the plugin, and
`dist/tests/`, a separate development plugin with the placement tests.

## Load it in Figma

Development plugins run in the Figma desktop app.

1. In Figma, open the menu → **Plugins** → **Development** → **Import plugin from manifest…**
2. Choose `figma-plugin/manifest.json`. The plugin appears as **Cutout**.
3. Select one or more layers (in FigJam, objects) and run **Cutout** (Plugins, or Quick actions with Ctrl+/ or ⌘/).
   Layers Cutout has edited show an **Open in Cutout** button in the right panel, under Tools.

After changing anything in `cutout/` or `src/`, build again; Figma picks up the new files the next
time the plugin runs.

## Tests

- `npm test` includes the plugin's window (`tests/page/plugin-tests.js`): it builds the plugin, opens
  its window in the test app and plays Figma's part with made-up images, checking what goes back on
  Done or Cancel (an edited image, a Display P3 file's numbers kept, Flatten, the 4096 px question).
- `npm test` also runs `tests/figjam.mjs`: the plugin's sandbox code (`dist/code.js`) on a stand-in
  FigJam board, checking how each kind of object opens and that Done keeps FigJam's look.
- The placement tests need Figma: import `figma-plugin/dist/tests/manifest.json` the same way and run
  **Cutout placement tests** → **Run placement tests** in any file. They build a "Plugin cases" page
  with a made-up card image in many setups (crops, rotation, frames, instances, auto layout, groups,
  several layers) and label each case with its result; a WRONG or ERROR label means a failure.
