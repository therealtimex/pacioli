/**
 * Lets plain Node load Pacioli's TypeScript: the server (server/start.js)
 * and, in a built app, the scripts people run (scripts/runner.sh).
 *
 * Issue 374: a built app has its files translated once, by the build
 * (server/translate.js). They are loaded here; the compiler isn't, which was
 * most of every start. A translation is used only for a source with the very
 * bytes it was made from, so it's never older than the source beside it.
 * Whatever has none is translated now by ts-node, as in a checkout.
 */
/* eslint-disable */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const project = path.join(root, 'tsconfig.json');
/** What the compiler is given, here and by the build. */
const COMPILER = { project, compilerOptions: { module: 'commonjs' } };
const FOLDER = path.join(root, 'translated');
const INDEX = path.join(FOLDER, 'index.json');
const PACK = path.join(FOLDER, 'pack.txt');

const sha256 = (bytes) =>
  crypto.createHash('sha256').update(bytes).digest('hex');

/** `file` as the index names it, or null: not one of the app's own files. */
function nameOf(file) {
  const name = path.relative(root, file).split(path.sep).join('/');
  if (name.startsWith('../') || path.isAbsolute(name)) return null;
  return name.split('/').includes('node_modules') ? null : name;
}

/** The build's index, or null: none, or not one for this folder's files. */
function readIndex() {
  try {
    const index = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    return index.tsconfig === sha256(fs.readFileSync(project)) &&
      index.bytes === fs.statSync(PACK).size
      ? index
      : null;
  } catch {
    return null;
  }
}

function readPack([start, length]) {
  const fd = fs.openSync(PACK, 'r');
  try {
    const bytes = Buffer.alloc(length);
    if (fs.readSync(fd, bytes, 0, length, start) !== length)
      throw new Error(`${PACK} is shorter than its index says`);
    return bytes.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

/** The app's own files that had to be translated now, by name. */
const translatedNow = [];

function useTranslated(index) {
  const files = new Map(Object.entries(index.files));
  /** The files loaded from the pack, for the lines in an error's trace. */
  const loaded = new Map();

  let service;
  const translate = (source, file, name) => {
    if (!translatedNow.length)
      console.error(
        `[pacioli] ${
          name ?? file
        } wasn't translated by the build: translating it now, which makes this start slower`
      );
    translatedNow.push(name ?? file);
    service ??= require('ts-node').create({ ...COMPILER, transpileOnly: true });
    return service.compile(source.toString('utf8'), file);
  };

  const asBefore = require.extensions['.js'];
  for (const extension of ['.js', '.ts']) {
    require.extensions[extension] = function (module, file) {
      const name = nameOf(file);
      // As ts-node does: packages, and a .cjs file (which gets here as .js).
      if (
        path.extname(file) !== extension ||
        (name === null && file.split(path.sep).includes('node_modules'))
      )
        return asBefore(module, file);
      const source = fs.readFileSync(file);
      const entry = name === null ? undefined : files.get(name);
      if (entry?.sha256 !== sha256(source))
        return module._compile(translate(source, file, name), file);
      loaded.set(file, entry);
      return module._compile(readPack(entry.code), file);
    };
  }

  // An error's trace names the lines of the source, as with ts-node, whose
  // copy of source-map-support this is. A map is read when a trace needs it.
  const tsNode = path.dirname(require.resolve('ts-node/package.json'));
  require(require.resolve('@cspotcode/source-map-support', {
    paths: [tsNode],
  })).install({
    environment: 'node',
    retrieveSourceMap(file) {
      const entry = loaded.get(path.normalize(file));
      if (!entry) return null;
      const map = JSON.parse(readPack(entry.map));
      return { url: file, map: { ...map, file, sources: [file] } };
    },
  });
}

const index = process.env.PACIOLI_TS_TYPECHECK === 'true' ? null : readIndex();
if (index) useTranslated(index);
else
  require('ts-node').register({
    ...COMPILER,
    transpileOnly: process.env.PACIOLI_TS_TYPECHECK !== 'true',
  });
require('tsconfig-paths').register({
  baseUrl: root,
  paths: require(project).compilerOptions.paths,
});

module.exports = {
  COMPILER,
  FOLDER,
  INDEX,
  PACK,
  nameOf,
  root,
  sha256,
  translatedNow,
  usesTranslated: !!index,
};
