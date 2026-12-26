#!/usr/bin/env node
/*
 * Pacioli (task ci1): the spec floor, read from git.
 *
 * scripts/test.sh's full run must load every spec file the repository
 * holds. It used to compare its count with a hand-edited MIN_SPEC_FILES,
 * which every change that added a spec had to raise, so every merge
 * touched the same line. Now the floor is git's own list: every spec file
 * git tracks (a path with a `tests/` folder in it, ending `.spec.ts`) that
 * is still on disk must be among the files the pattern matched. A pattern
 * that silently matches fewer files (a moved folder, a shell expanding
 * `**` as `*`) names the files it missed and stops the run. A spec deleted
 * in the change is no longer tracked (or no longer on disk), so it
 * lowers the floor by itself; a new spec raises it once it is committed.
 *
 * Nor may a spec lie where no run looks for it (outside a `tests/` folder, or
 * `.spec.js`): two did for days, and one of them was red.
 *
 * Usage: node scripts/specFloor.js <pattern or file>...
 *   Prints "<matched> matched, <tracked> tracked"; exits 1, naming the
 *   files, when a tracked spec isn't matched or lies where nothing runs it,
 *   and when git can't list the tracked files (the floor is never silently
 *   off).
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

/** A spec file, as git lists it: a `tests/` folder somewhere in its path. */
const SPEC = /(^|\/)tests\/(.*\/)?[^/]*\.spec\.ts$/;

/** Anything named as a spec, wherever it lies. */
const NAMED = /\.spec\.[cm]?[jt]sx?$/;

/** The files git tracks under `root` that are on disk, as relative paths. */
function trackedFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return out
    .split('\0')
    .filter((f) => f && fs.existsSync(path.join(root, f)))
    .sort();
}

/** The spec files among them. */
const trackedSpecs = (root) => trackedFiles(root).filter((f) => SPEC.test(f));

/** Those named as a spec that no run looks for. */
const straySpecs = (root) =>
  trackedFiles(root).filter((f) => NAMED.test(f) && !SPEC.test(f));

/** The files `patterns` match, as tape resolves them, relative to `root`. */
function matchedFiles(patterns, root) {
  // tape's own glob, as scripts/test.sh counts with (verifier-2 r37 note 2).
  const glob = require('module').createRequire(require.resolve('tape'))('glob');
  const files = new Set();
  for (const p of patterns) {
    const found = glob.hasMagic(p) ? glob.sync(p, { cwd: root }) : [p];
    for (const f of found)
      files.add(path.relative(root, path.resolve(root, f)));
  }
  return files;
}

/** The tracked specs not among `matched`, in order. */
function missingSpecs(tracked, matched) {
  return tracked.filter((f) => !matched.has(f));
}

module.exports = {
  SPEC,
  trackedSpecs,
  straySpecs,
  matchedFiles,
  missingSpecs,
};

if (require.main === module) {
  const root = process.cwd();
  let tracked;
  let stray;
  try {
    tracked = trackedSpecs(root);
    stray = straySpecs(root);
  } catch (e) {
    const why = String((e && e.stderr) || (e && e.message) || e)
      .trim()
      .split('\n')[0];
    process.stderr.write(
      `scripts/test.sh: the spec floor reads git's tracked files, and git couldn't list them (${why}). ` +
        'Run the full suite from a git checkout.\n'
    );
    process.exit(1);
  }
  if (stray.length) {
    process.stderr.write(
      `scripts/test.sh: nothing runs ${stray.join(', ')}: ` +
        'move it into a tests/ folder, named .spec.ts\n'
    );
    process.exit(1);
  }
  const matched = matchedFiles(process.argv.slice(2), root);
  const missing = missingSpecs(tracked, matched);
  if (missing.length) {
    const shown = missing.slice(0, 10).join(', ');
    const more = missing.length > 10 ? ` and ${missing.length - 10} more` : '';
    process.stderr.write(
      `scripts/test.sh: ${matched.size} spec files matched, but git tracks ${tracked.length}: ` +
        `${missing.length} not matched (${shown}${more})\n`
    );
    process.exit(1);
  }
  process.stdout.write(`${matched.size} matched, ${tracked.length} tracked\n`);
}
