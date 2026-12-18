// ESLint, run by the tests workflow only (npm run lint): it catches undefined and unused names, typos the
// browser would only report when that line runs. Nothing here changes how Cutout is built or shipped.
// ESLint's recommended rules, with these changes:
//   no-unused-vars: unused arguments are allowed (callbacks keep their full signatures for readability),
//     and so are names starting with _ and the rest of a { a, ...rest } that leaves out a. Top-level
//     names in plain scripts aren't checked: they are how those files share code (index.html loads them
//     in order), so "unused" there only means "used by another file".
//   no-empty: an empty catch is how Cutout says "this may fail and that's fine" (each has a comment).
//   no-useless-assignment: off. It flags `let x = null` that every branch then sets, a style choice,
//     not a bug (two places in app.js).
import js from '@eslint/js';
import globals from 'globals';

const unused = vars => ['error', { vars, args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }];
const figmaSandbox = { ...globals.es2021, console: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', figma: 'readonly', __html__: 'readonly', __uiFiles__: 'readonly' };

export default [
  {
    ignores: ['node_modules/**', 'dist/**', 'cutout/vendor/**', 'site/**',
      // The plugin's sandbox files are joined into one script by build.mjs (code.js + layers.js, plus the
      // test files for the test plugin), so they are checked as built: dist/tests/code.js has all four.
      'figma-plugin/dist/*', '!figma-plugin/dist/tests/', 'figma-plugin/dist/tests/*', '!figma-plugin/dist/tests/code.js',
      'figma-plugin/src/code.js', 'figma-plugin/src/layers.js', 'figma-plugin/src/tests.js', 'figma-plugin/src/tests-figjam.js'],
  },
  js.configs.recommended,
  {
    rules: {
      'no-unused-vars': unused('all'),
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-useless-assignment': 'off',
    },
  },
  // The app's page: plain scripts loaded in order by cutout/index.html, sharing a few globals.
  {
    files: ['cutout/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, fzstd: 'readonly', kiwi: 'readonly', CutoutPixels: 'readonly', cutoutPatchFill: 'readonly' } },
    rules: { 'no-unused-vars': unused('local') },
  },
  { files: ['cutout/fill.js'], languageOptions: { globals: { cutoutPatchFill: 'off' } } }, // fill.js defines it
  // Electron's main process and preload, build configs and small scripts: CommonJS in Node.
  {
    files: ['main.js', 'preload.js', 'electron-builder.*.js', 'tests/harness.js', 'tests/window-menu-main.js', 'tests/mas/*.js', 'scripts/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
  },
  // Node scripts and test runners (ES modules).
  {
    files: ['**/*.mjs'],
    languageOptions: { sourceType: 'module', globals: { ...globals.node } },
  },
  // Page test suites: evaluated in Cutout's page by tests/run.mjs, each defining window.<name>().
  {
    files: ['tests/page/*.js', 'tests/host-stub.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, Cutout: 'readonly', CutoutPixels: 'readonly', cutoutPatchFill: 'readonly' } },
    rules: { 'no-unused-vars': unused('local') },
  },
  // The Figma plugin: its window (host-pre.js, host.js) and its sandbox code as built.
  {
    files: ['figma-plugin/src/host-pre.js', 'figma-plugin/src/host.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, Cutout: 'readonly' } },
    rules: { 'no-unused-vars': unused('local') },
  },
  {
    files: ['figma-plugin/dist/tests/code.js'],
    languageOptions: { sourceType: 'script', globals: figmaSandbox },
    rules: { 'no-unused-vars': unused('local') },
  },
];
