/**
 * For testLoadOrder.spec.ts, in a process of its own: node loadOrder.cjs
 * <folder> ... prints one line of JSON, what each file of the folders' import
 * circles reads too early when it is the first one loaded.
 *
 * Files that import each other in a circle load in an order that depends on
 * which of them comes first. One that needs another's export while it loads
 * (a class it extends, a tool's inputs) can then find it unset. Only the files
 * of a circle can meet one of theirs half loaded, so each of them is loaded
 * first once, with its circle emptied before; everything else loads once.
 */
/* eslint-disable */
const fs = require('fs');
const Module = require('module');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const own = (file) =>
  file.startsWith(root + path.sep) && !file.includes('/node_modules/');
const rel = (file) => path.relative(root, file);

const imports = new Map(); // file -> the files it asks for while it loads
const code = new Map(); // file -> its translation, made once
const loading = [];
const early = new Map(); // what is read too early -> the first files
const threw = [];
let first = 'the server';

/** The file that asked: the nearest one of ours in the stack. */
function reader() {
  const lines = (new Error().stack || '').split('\n');
  for (const line of lines) {
    const at = /\(?(\/[^():]+\.ts):\d+:\d+\)?$/.exec(line);
    if (at && own(at[1])) return at[1];
  }
  return '';
}

/** The exports of a file that is still loading, watched. */
const watched = (module, file) =>
  new Proxy(module.exports, {
    get(exports, name) {
      const value = exports[name];
      if (
        value === undefined &&
        !module.loaded &&
        typeof name === 'string' &&
        name !== '__esModule'
      ) {
        const by = reader();
        if (by && by !== file) {
          const what = `${rel(by)} reads ${name} of ${rel(file)}`;
          if (!early.has(what)) early.set(what, new Set());
          early.get(what).add(first);
        }
      }
      return value;
    },
  });

const load = Module._extensions['.ts'];
Module._extensions['.ts'] = (module, file) => {
  if (!own(file)) return load(module, file);
  module.exports = watched(module, file);
  loading.push(file);
  if (!imports.has(file)) imports.set(file, new Set());
  try {
    if (code.has(file)) return module._compile(code.get(file), file);
    const compile = module._compile;
    module._compile = function (text, name) {
      code.set(file, text);
      module._compile = compile;
      return compile.call(this, text, name);
    };
    return load(module, file);
  } finally {
    loading.pop();
  }
};
const request = Module._load;
Module._load = function (name, parent, ...rest) {
  if (parent && loading[loading.length - 1] === parent.filename) {
    const file = Module._resolveFilename(name, parent, ...rest);
    if (path.isAbsolute(file) && file.endsWith('.ts') && own(file))
      imports.get(parent.filename).add(file);
  }
  return request.call(this, name, parent, ...rest);
};

const walk = (folder) =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'tests' ? [] : walk(file);
    return /\.ts$/.test(file) && !/\.d\.ts$/.test(file) ? [file] : [];
  });

/** The import circles (Tarjan's strongly connected parts), without recursion. */
function circles() {
  const index = new Map();
  const low = new Map();
  const stack = [];
  const open = new Set();
  const found = [];
  for (const start of imports.keys()) {
    if (index.has(start)) continue;
    const work = [[start, null]];
    while (work.length) {
      const top = work[work.length - 1];
      const file = top[0];
      if (!top[1]) {
        index.set(file, index.size);
        low.set(file, index.get(file));
        stack.push(file);
        open.add(file);
        top[1] = (imports.get(file) || new Set()).values();
      }
      const next = top[1].next();
      if (!next.done) {
        if (!index.has(next.value)) work.push([next.value, null]);
        else if (open.has(next.value))
          low.set(file, Math.min(low.get(file), index.get(next.value)));
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low.set(parent, Math.min(low.get(parent), low.get(file)));
      }
      if (low.get(file) !== index.get(file)) continue;
      const circle = [];
      do {
        circle.push(stack.pop());
        open.delete(circle[circle.length - 1]);
      } while (circle[circle.length - 1] !== file);
      if (circle.length > 1) found.push(circle);
    }
  }
  return found;
}

const tryLoad = (file) => {
  try {
    require(file);
  } catch (err) {
    threw.push(`${rel(file)}: ${String(err.message).split('\n')[0]}`);
  }
};

const folders = process.argv.slice(2);
// server/index.ts starts the server; app.ts is the first file that it loads.
if (folders.includes('server')) tryLoad(path.join(root, 'server/app.ts'));
for (const folder of folders)
  for (const file of walk(path.join(root, folder)))
    if (rel(file) !== path.join('server', 'index.ts') && !imports.has(file)) {
      first = rel(file);
      tryLoad(file);
    }

const all = circles();
for (const circle of all)
  for (const file of circle) {
    for (const one of circle) delete require.cache[one];
    first = rel(file);
    tryLoad(file);
  }

process.stdout.write(
  JSON.stringify({
    files: imports.size,
    circles: all.map((circle) => circle.length).sort((a, b) => b - a),
    early: [...early].map(([what, firsts]) => ({ what, first: [...firsts] })),
    threw,
  }) + '\n'
);
process.exit(0);
