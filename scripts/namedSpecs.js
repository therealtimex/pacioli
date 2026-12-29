#!/usr/bin/env node
/*
 * Pacioli: runs the spec files named in the variable SPECS, for
 * .github/workflows/named-specs.yml (a run a person starts by hand).
 *
 *   SPECS='tests/a.spec.ts, ui/tests/b.spec.ts' node scripts/namedSpecs.js
 *   ... node scripts/namedSpecs.js --list    only says which files it would run
 *
 * A comma or a new line stands between two names: some folders have a space.
 * What is in SPECS was typed into a form, so it is never read by a shell: each
 * name has to be a spec file that git has in this commit, letter by letter,
 * and one that isn't stops the run before any test. An empty list stops it
 * too, since scripts/test.sh without a file runs the whole suite.
 *
 * Exit code: scripts/test.sh's; 2 when the list isn't right.
 */
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/** The names in `text`, each once, by whether they are among `known`. */
function namedSpecs(text, known) {
  const names = text.split(/[\n,]/).map((name) => name.trim());
  const files = [...new Set(names.filter(Boolean))];
  const specs = new Set(known.filter((f) => f.endsWith('.spec.ts')));
  return {
    files: files.filter((f) => specs.has(f)),
    wrong: files.filter((f) => !specs.has(f)),
  };
}

const quoted = (name) => JSON.stringify(name).replace(/#/g, '\\u0023');

function main(args) {
  const known = execFileSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 2 ** 20,
  }).split('\0');
  const { files, wrong } = namedSpecs(process.env.SPECS ?? '', known);
  if (wrong.length || !files.length) {
    // As JSON and without '#': GitHub reads '::error::' at a line's start and
    // '##[error]' anywhere in it as a command.
    for (const f of wrong)
      console.error(`Not a spec file of this commit: ${quoted(f)}`);
    if (!files.length) console.error('No spec file is named: nothing was run');
    return 2;
  }
  console.log(`${files.length} spec file(s):\n  ${files.join('\n  ')}`);
  if (args.includes('--list')) return 0;
  const run = spawnSync(path.join(ROOT, 'scripts', 'test.sh'), files, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (run.error) console.error(String(run.error));
  return run.status ?? 1;
}

module.exports = { namedSpecs };
if (require.main === module) process.exitCode = main(process.argv.slice(2));
