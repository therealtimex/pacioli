#!/usr/bin/env node
/*
 * scripts/test.sh --no-gallery=<commit>: the spec files without the four that
 * draw the design gallery (15% of a full run), when the gallery is the same as
 * at that commit, whose own run has drawn it.
 *
 * Usage: node scripts/noGallery.js <commit> <pattern or file>...
 *   Prints the files that are left, one a line. Exits 1, naming the files,
 *   when what the gallery is drawn from isn't as it was at the commit:
 *   changed, new or deleted, committed or not. So nobody has to judge whether
 *   a change touches it.
 */
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');

/** The specs that draw it. testGallery.spec.ts, on the builds, always runs. */
const DRAWS = /(^|\/)ui\/tests\/testGalleryPages\d+\.spec\.ts$/;

/** What the gallery's build reads, as ui/tests/prebuilt.ts has it. */
const SKIP = ['ui/tests', 'ui/dist', 'ui/gallery/dist', 'ui/node_modules'];
const OUTSIDE = ['agent-tools/viewTypes.ts', 'package.json', 'yarn.lock'];
/** And what draws the build. */
const DRAWING = ['ui/tests/galleryPass.ts', 'ui/tests/prebuilt.ts'];

/** Whether the gallery is drawn from this file, as git names it. */
function drawnFrom(file) {
  if (OUTSIDE.includes(file) || DRAWING.includes(file) || DRAWS.test(file))
    return true;
  return file.startsWith('ui/') && !SKIP.some((p) => file.startsWith(`${p}/`));
}

const git = (args) =>
  execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/** What it is drawn from and isn't as at `base`, in the working folder. */
function changedSince(base) {
  const commit = git(['rev-parse', '--verify', `${base}^{commit}`]).trim();
  const files = [
    // Without renames, so that the old name is there too.
    git(['diff', '--name-only', '--no-renames', '-z', commit, '--']),
    git(['ls-files', '--others', '--exclude-standard', '-z']),
  ];
  return [...new Set(files.join('\0').split('\0'))].filter(drawnFrom).sort();
}

/** The files of the patterns, as tape's own glob finds them. */
function filesOf(args) {
  const glob = require('module').createRequire(require.resolve('tape'))('glob');
  return args.flatMap((a) => (glob.hasMagic(a) ? glob.sync(a) : [a]));
}

function main([base, ...args]) {
  const stop = (why) => {
    process.stderr.write(`scripts/test.sh: --no-gallery: ${why}\n`);
    process.exit(1);
  };
  let changed;
  try {
    changed = changedSince(base);
  } catch (e) {
    stop(`git can't compare with "${base}": ${e.stderr || e.message}`);
  }
  if (changed.length)
    stop(
      `the gallery isn't as it was at ${base}, so it has to be drawn: run without this option. Changed: ${changed
        .slice(0, 5)
        .join(', ')}${
        changed.length > 5 ? ` and ${changed.length - 5} more` : ''
      }`
    );
  const left = filesOf(args).filter(
    (f) => !DRAWS.test(f.split(path.sep).join('/'))
  );
  process.stdout.write(left.map((f) => `${f}\n`).join(''));
}

module.exports = { DRAWS, OUTSIDE, SKIP, drawnFrom };
if (require.main === module) main(process.argv.slice(2));
