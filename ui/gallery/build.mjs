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
