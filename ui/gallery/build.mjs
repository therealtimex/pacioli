#!/usr/bin/env node
/**
 * Build the Pacioli design gallery (#77) into static files.
 *
 *   node ui/gallery/build.mjs              → ui/gallery/dist/ (replaced)
 *   node ui/gallery/build.mjs --out <dir>  → <dir>, which must not exist or be empty
 *
 * The app's Vite config (ui/vite.config.mjs) with the gallery as its root
 * and the gallery's Tailwind (the app's, plus the gallery's files). Assets
 * are relative (base './'), so the files work from any folder or path.
 * No token, no company data but the sample company, nothing per machine.
 *
 * G3 S10c: the one difference from the app's build is swaps.json. Each
 * module it names (relative to ui/) is replaced, for this build only, by
 * the gallery's stand-in: useApi by sampleApi.ts, which answers from each
 * entry's sample data, so a component that calls the server draws here as
 * it is. The app's build and its config never read swaps.json.
 */
import autoprefixer from 'autoprefixer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwind from 'tailwindcss';
import { build } from 'vite';
import app from '../vite.config.mjs';

process.env.BROWSERSLIST_IGNORE_OLD_DATA = '1';
const galleryDir = path.dirname(fileURLToPath(import.meta.url));
const uiDir = path.dirname(galleryDir);
const swaps = Object.fromEntries(
  Object.entries(
    JSON.parse(fs.readFileSync(path.join(galleryDir, 'swaps.json'), 'utf8'))
  ).map(([from, to]) => [path.join(uiDir, from), path.join(uiDir, to)])
);
/** Resolves each swapped module to its stand-in, wherever it's imported. */
const swap = {
  name: 'pacioli-gallery-swaps',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!importer) return null;
    const r = await this.resolve(source, importer, {
      ...options,
      skipSelf: true,
    });
    return r && swaps[r.id] ? swaps[r.id] : null;
  },
};
const i = process.argv.indexOf('--out');
const custom = i !== -1 ? process.argv[i + 1] : undefined;
if (i !== -1 && !custom) {
  console.error('usage: node ui/gallery/build.mjs [--out <dir>]');
  process.exit(2);
}
const outDir = path.resolve(custom ?? path.join(galleryDir, 'dist'));
if (custom && fs.existsSync(outDir) && fs.readdirSync(outDir).length) {
  console.error(`${outDir} is not empty; give a new or empty directory`);
  process.exit(2);
}

await build({
  ...app,
  root: galleryDir,
  base: './',
  plugins: [swap, ...app.plugins],
  logLevel: process.argv.includes('--quiet') ? 'warn' : 'info',
  css: {
    postcss: {
      plugins: [
        tailwind(path.join(galleryDir, 'tailwind.config.cjs')),
        autoprefixer(),
      ],
    },
  },
  // Only ever empties ui/gallery/dist or a directory checked empty above.
  // No module-preload polyfill: it is the one `fetch` Vite would add, and
  // the gallery's build holds none (a check reads the built files).
  build: {
    ...app.build,
    outDir,
    emptyOutDir: true,
    modulePreload: { polyfill: false },
  },
  define: { ...app.define, __PACIOLI_DEV__: 'false' },
});
console.log(outDir);
