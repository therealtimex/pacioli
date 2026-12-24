/**
 * Issue 374: translates the app's TypeScript once, for a built app
 * (local-app/build.mjs runs it in the app folder). server/register.js loads
 * the result instead of the compiler.
 *
 *   node server/translate.js           translates
 *   node server/translate.js --check   checks every part of it, and loads the
 *                                      server from it: fails if any file
 *                                      still needs the compiler
 *
 * It writes translated/pack.txt, the code and the map of its lines to the
 * source's, and translated/index.json, which has the SHA-256 of each source
 * and of both its parts in the pack. The compiler and its options are the
 * ones a start without them uses (ts-node's own service), so what runs is the
 * same code.
 */
/* eslint-disable */
const fs = require('fs');
const path = require('path');
// A builder's own settings for ts-node don't change what is shipped.
for (const name of Object.keys(process.env))
  if (name.startsWith('TS_NODE_')) delete process.env[name];
const register = require('./register');
const { COMPILER, FOLDER, INDEX, PACK, nameOf, root, sha256 } = register;

/** Not run by the server or a script: the pages (ui/build.mjs builds them), tests. */
const NOT_IN = new Set(['node_modules', 'tests', 'ui', 'docs', 'translated']);

function* sources(folder) {
  const entries = fs.readdirSync(folder, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!NOT_IN.has(entry.name) && !entry.name.startsWith('.'))
        yield* sources(file);
    } else if (/\.(ts|js)$/.test(entry.name) && !entry.name.endsWith('.d.ts'))
      yield file;
  }
}

const MAP = '//# sourceMappingURL=data:application/json;charset=utf-8;base64,';

function translate() {
  const service = require('ts-node').create({
    ...COMPILER,
    transpileOnly: true,
  });
  const parts = [];
  let bytes = 0;
  const add = (text) => {
    const part = Buffer.from(text, 'utf8');
    parts.push(part);
    bytes += part.length;
    return [bytes - part.length, part.length, sha256(part)];
  };
  const files = {};
  for (const file of sources(root)) {
    const source = fs.readFileSync(file);
    const output = service.compile(source.toString('utf8'), file);
    const at = output.lastIndexOf(MAP);
    if (at < 0) throw new Error(`${file} was translated without its lines`);
    // The build's folder isn't where the app runs: the loader names the file.
    const { version, names, mappings } = JSON.parse(
      Buffer.from(output.slice(at + MAP.length), 'base64').toString('utf8')
    );
    files[nameOf(file)] = {
      sha256: sha256(source),
      code: add(output.slice(0, at)),
      map: add(JSON.stringify({ version, names, mappings, sources: [] })),
    };
  }
  fs.mkdirSync(FOLDER, { recursive: true });
  fs.writeFileSync(PACK, Buffer.concat(parts));
  // Last: without it the pack isn't used.
  fs.writeFileSync(
    INDEX,
    JSON.stringify({
      typescript: service.ts.version,
      tsconfig: sha256(fs.readFileSync(COMPILER.project)),
      bytes,
      files,
    }) + '\n'
  );
  return { files: Object.keys(files).length, bytes };
}

function check() {
  if (!register.usesTranslated)
    throw new Error(`${INDEX} isn't there, or isn't for these files`);
  for (const [name, entry] of Object.entries(register.readIndex().files)) {
    const source = fs.readFileSync(path.join(root, name));
    if (register.translationOf(entry, source) === null)
      throw new Error(`the translation of ${name} isn't of this source`);
    register.readPack(entry.map);
  }
  require(path.join(root, 'server', 'app.ts'));
  const compiler = Object.keys(require.cache).filter((file) =>
    file.includes(`${path.sep}node_modules${path.sep}typescript${path.sep}`)
  );
  if (register.translatedNow.length || compiler.length)
    throw new Error(
      `the server still loads the compiler, for ${
        register.translatedNow.join(', ') || compiler[0]
      }`
    );
  console.log('loaded');
}

if (process.argv.includes('--check')) check();
else {
  const { files, bytes } = translate();
  console.log(`translated ${files} files, ${(bytes / 1e6).toFixed(1)} MB`);
}
