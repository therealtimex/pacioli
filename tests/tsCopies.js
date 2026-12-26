/*
 * Compiled copies of the TypeScript that a test run loads. ts-node compiles
 * every file at every start, about 1,000 of them for one spec: 13 of its 15
 * seconds on the test farm.
 *
 * With PACIOLI_TS_COPIES set to a folder that is there, scripts/runner.sh loads
 * this instead of ts-node/register in a test run. ts-node is registered as it
 * always is; only what it would compile is first looked for in the folder.
 *
 *   node tests/tsCopies.js --fill <folder>   compiles all of this checkout
 *
 * A copy is found by a hash of the source's bytes, its full path, what ts-node
 * gives the compiler, both their versions and this file. So a changed file has
 * no copy, wherever the folder comes from, and is compiled as ever and added.
 * A copy has its own hash on its first line: one that isn't whole isn't used.
 * It is written under a name of its own and renamed, so two runs side by side
 * never read half of one. Nothing is ever deleted here.
 *
 * Unset, or a folder that isn't there: ts-node alone, as before.
 *
 * In tests/ and not in scripts/: the plugin's archive has scripts/, and no
 * folder of this name (plugin/build.mjs).
 */
/* eslint-disable @typescript-eslint/no-var-requires */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const sha256 = (...parts) => {
  const hash = crypto.createHash('sha256');
  for (const part of parts)
    hash.update(`${Buffer.byteLength(part)}:`).update(part);
  return hash.digest('hex');
};

/** `service.compile` of ts-node, by way of the folder. */
function withCopies(service, folder) {
  const compile = service.compile;
  const same = sha256(
    fs.readFileSync(__filename),
    require('ts-node/package.json').version,
    service.ts.version,
    JSON.stringify(service.config.options)
  );
  /** What was read from a copy: ts-node knows only the lines of its own. */
  const read = new Map();
  service.compile = (code, file, ...more) => {
    // ts-node's own prompt compiles parts of a file.
    if (more.length) return compile(code, file, ...more);
    const at = path.join(folder, sha256(same, file, code));
    try {
      const copy = fs.readFileSync(at, 'utf8');
      const end = copy.indexOf('\n');
      const output = copy.slice(end + 1);
      if (copy.slice(0, end) === sha256(output)) {
        read.set(file, output);
        return output;
      }
    } catch {
      // None yet.
    }
    const output = compile(code, file);
    const own = `${at}.${process.pid}.new`;
    try {
      fs.writeFileSync(own, `${sha256(output)}\n${output}`);
      fs.renameSync(own, at);
    } catch {
      // A folder that can't be written to: this run compiles it again.
    }
    return output;
  };
  // An error's trace names the lines of the source, as ts-node's does.
  const tsNode = path.dirname(require.resolve('ts-node/package.json'));
  require(require.resolve('@cspotcode/source-map-support', {
    paths: [tsNode],
  })).install({
    environment: 'node',
    retrieveFile: (file) => read.get(file.replace(/^file:\/\//, '')) ?? null,
  });
  return service;
}

/** ts-node, registered as `ts-node/register` does it. */
function register(folder) {
  const service = require('ts-node').register();
  // Type errors aren't in a copy: a run that wants them compiles.
  const usable =
    folder && service.options.transpileOnly && fs.existsSync(folder);
  return usable ? withCopies(service, path.resolve(folder)) : service;
}

/** Every file of this checkout that ts-node would compile, once. */
function fill(folder) {
  fs.mkdirSync(folder, { recursive: true });
  // As scripts/runner.sh has it for a test run.
  process.env.TS_NODE_COMPILER_OPTIONS = '{"module":"commonjs"}';
  process.env.TS_NODE_TRANSPILE_ONLY = 'true';
  const service = register(folder);
  const root = path.resolve(__dirname, '..');
  const files = require('child_process')
    .execFileSync('git', ['ls-files', '-z', '*.ts', '*.js'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    .split('\0')
    .filter((f) => f && !f.endsWith('.d.ts'))
    .map((f) => path.join(root, f))
    .filter((f) => fs.existsSync(f) && !service.ignored(f));
  let failed = 0;
  for (const file of files)
    try {
      // As Node reads it for ts-node.
      service.compile(
        fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''),
        file
      );
    } catch (e) {
      failed += 1;
      console.error(`tests/tsCopies.js: ${file}: ${e.message}`);
    }
  console.log(
    `tests/tsCopies.js: ${files.length - failed} compiled files in ${folder}`
  );
  if (failed) process.exitCode = 1;
}

if (require.main === module) {
  const [option, folder] = process.argv.slice(2);
  if (option !== '--fill' || !folder) {
    console.error('usage: node tests/tsCopies.js --fill <folder>');
    process.exitCode = 1;
  } else fill(path.resolve(folder));
} else register(process.env.PACIOLI_TS_COPIES);
