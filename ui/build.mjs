#!/usr/bin/env node
/**
 * Build the Pacioli approval UI (ui/) into static files the server serves at /.
 *
 *   node ui/build.mjs              → ui/dist/ (replaced)
 *   node ui/build.mjs --out <dir>  → <dir>, which must not exist or be empty
 *
 * Vite + Vue 3 + Tailwind (the repo's own toolchain), with its own Tailwind
 * config and no Electron renderer code. The output is plain files: no token,
 * no company data, nothing generated per machine.
 *
 * #36: also the PDF viewer's frame (ui/pdf-frame/ → <out>/pdf-frame/) and
 * pdf.js as published, two files only (pdfjs-dist legacy/build/pdf.min.mjs
 * and legacy/build/pdf.worker.min.mjs → <out>/pdf-frame/pdfjs/): no
 * sandbox, viewer, source maps, fonts or CMaps. The legacy build carries
 * core-js polyfills: the modern build needs Map.getOrInsertComputed and
 * friends, which Firefox ESR 140 and earlier Safari do not have. server/routes/ui.ts serves them.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'vite';
import config from './vite.config.mjs';

// caniuse-lite's age warning is noise for a local build.
process.env.BROWSERSLIST_IGNORE_OLD_DATA = '1';
const uiDir = config.root;
const i = process.argv.indexOf('--out');
const custom = i !== -1 ? process.argv[i + 1] : undefined;
if (i !== -1 && !custom) {
  console.error('usage: node ui/build.mjs [--out <dir>]');
  process.exit(2);
}
const outDir = path.resolve(custom ?? path.join(uiDir, 'dist'));
if (custom && fs.existsSync(outDir) && fs.readdirSync(outDir).length) {
  console.error(`${outDir} is not empty; give a new or empty directory`);
  process.exit(2);
}

await build({
  ...config,
  logLevel: process.argv.includes('--quiet') ? 'warn' : 'info',
  // Only ever empties ui/dist or a directory checked empty above.
  build: { ...config.build, outDir },
  define: { ...config.define, __PACIOLI_DEV__: 'false' },
});
const FRAME_FILES = ['pdf-frame.html', 'pdf-frame.js', 'pdf-frame.css'];
const PDFJS_FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'];
const frameOut = path.join(outDir, 'pdf-frame');
fs.mkdirSync(path.join(frameOut, 'pdfjs'), { recursive: true });
for (const f of FRAME_FILES)
  fs.copyFileSync(path.join(uiDir, 'pdf-frame', f), path.join(frameOut, f));
const pdfjsBuild = path.join(
  path.dirname(
    createRequire(import.meta.url).resolve('pdfjs-dist/package.json')
  ),
  'legacy',
  'build'
);
for (const f of PDFJS_FILES)
  fs.copyFileSync(path.join(pdfjsBuild, f), path.join(frameOut, 'pdfjs', f));
console.log(outDir);
