/**
 * #36: packages the app is built with but does not run with, left out of the
 * built app folder (local-app/build.mjs) and so of the plugin artifact
 * (plugin/build.mjs stages that folder).
 *
 * - pdfjs-dist: the UI build (ui/build.mjs) copies the two pdf.js files the
 *   PDF viewer's frame imports into ui/dist/pdf-frame/pdfjs/, and the server
 *   serves them from there (server/routes/ui.ts, /pdf-frame/pdfjs/<file>).
 *   Nothing the server runs requires pdfjs-dist. It is removed after the UI
 *   build, once both files are in ui/dist.
 * - @napi-rs/canvas and its per-platform packages (@napi-rs/canvas-<os>-…):
 *   an optional native dependency of pdfjs-dist, for pdf.js under Node
 *   (about 28 MB). The UI build does not load it. It is removed right after
 *   node_modules is cloned.
 *
 * Every removal stays inside the app folder: a path that resolves outside it
 * (a symbolic link) is refused, as the better-sqlite3 rebuild refuses one.
 */
/* eslint-disable */
const fs = require('fs');
const path = require('path');

/** The pdf.js files the frame imports, as ui/build.mjs copies them. */
const PDFJS_FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'];
const PDFJS_DIR = path.join('ui', 'dist', 'pdf-frame', 'pdfjs');

/** node_modules entries (relative) of @napi-rs/canvas and its platform packages. */
function canvasPackages(modules) {
  const scope = path.join(modules, '@napi-rs');
  if (!fs.existsSync(scope)) return [];
  return fs
    .readdirSync(scope)
    .filter((name) => name === 'canvas' || name.startsWith('canvas-'))
    .map((name) => path.join('@napi-rs', name));
}

function removeInside(appDir, rel) {
  const target = path.join(appDir, 'node_modules', rel);
  if (!fs.existsSync(target) && !isLink(target)) return false;
  const app = fs.realpathSync(appDir);
  const parent = fs.realpathSync(path.dirname(target));
  if (!(parent + path.sep).startsWith(app + path.sep) || isLink(target)) {
    throw new Error(
      `${target} is not inside ${appDir} as a directory of its own; refusing to remove it`
    );
  }
  fs.rmSync(target, { recursive: true, force: true });
  return true;
}

function isLink(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

/** After node_modules is cloned: remove @napi-rs/canvas*. Returns what went. */
function pruneAfterClone(appDir) {
  const modules = path.join(appDir, 'node_modules');
  const removed = canvasPackages(modules).filter((rel) =>
    removeInside(appDir, rel)
  );
  const scope = path.join(modules, '@napi-rs');
  if (fs.existsSync(scope) && !fs.readdirSync(scope).length)
    fs.rmdirSync(scope);
  return removed;
}

/**
 * After the UI build: with both pdf.js files in ui/dist, remove pdfjs-dist.
 * Throws, removing nothing, if either file is missing.
 */
function pruneAfterUiBuild(appDir) {
  const missing = PDFJS_FILES.filter(
    (f) => !fs.existsSync(path.join(appDir, PDFJS_DIR, f))
  );
  if (missing.length) {
    throw new Error(
      `the UI build left no ${missing.join(
        ', '
      )} in ${PDFJS_DIR}; pdfjs-dist is kept`
    );
  }
  return removeInside(appDir, 'pdfjs-dist') ? ['pdfjs-dist'] : [];
}

/** What a built or staged app folder must look like: [] when it is right. */
function prunedProblems(appDir) {
  const modules = path.join(appDir, 'node_modules');
  const problems = canvasPackages(modules).map(
    (rel) => `node_modules/${rel.split(path.sep).join('/')} is still there`
  );
  if (fs.existsSync(path.join(modules, 'pdfjs-dist')))
    problems.push('node_modules/pdfjs-dist is still there');
  for (const f of PDFJS_FILES)
    if (!fs.existsSync(path.join(appDir, PDFJS_DIR, f)))
      problems.push(`${PDFJS_DIR.split(path.sep).join('/')}/${f} is missing`);
  return problems;
}

module.exports = {
  PDFJS_DIR,
  PDFJS_FILES,
  canvasPackages,
  pruneAfterClone,
  pruneAfterUiBuild,
  prunedProblems,
};
