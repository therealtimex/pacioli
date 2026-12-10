/**
 * Pacioli (verifier-2 r84 note 1, lead r98): scripts/test.sh's spec-count
 * floor guards its own form. From 397c3b43 until f412adb3 master's line
 * read `MIN_SPEC_FILES=\e[33m227\e[39m` (a pasted colour code): the
 * compare `[ "$count" -lt "$MIN_SPEC_FILES" ]` errored, so the floor was
 * silently off and a short default run passed as green.
 *
 * - The file's own value is a plain number, byte for byte.
 * - A copy of the script whose value isn't a number (the colour-coded
 *   form, empty, a stray letter) stops at once: exit 1, saying so, before
 *   it counts or runs anything.
 * - A copy with a plain number goes past the guard (it then reports that
 *   there is no such spec file as the made-up name it is given).
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..');
const runner = fs.readFileSync(path.join(ROOT, 'scripts', 'test.sh'), 'utf8');
const LINE = /^MIN_SPEC_FILES=(.*)$/m;

/** Runs a copy of the script with `value` as its floor. */
function runWith(value: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-floor-'));
  const copy = path.join(dir, 'test.sh');
  fs.writeFileSync(copy, runner.replace(LINE, () => `MIN_SPEC_FILES=${value}`));
  try {
    return spawnSync('sh', [copy, 'no-such-spec-file.spec.ts'], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 60000,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('scripts/test.sh: its MIN_SPEC_FILES is a plain number', (t) => {
  const m = LINE.exec(runner);
  t.ok(m, 'the line is there');
  t.ok(/^[0-9]+$/.test(m?.[1] ?? ''), `plain digits, no other byte (${JSON.stringify(m?.[1])})`);
  t.end();
});

test('scripts/test.sh: a floor that is not a number stops the run', (t) => {
  for (const [what, value] of [
    ['a colour-coded number', '\u001b[33m231\u001b[39m'],
    ['empty', ''],
    ['a stray letter', '23l'],
  ]) {
    const out = runWith(value);
    t.deepEqual(
      [out.status, /MIN_SPEC_FILES isn't a number/.test(out.stderr), /spec file\(s\)/.test(out.stdout)],
      [1, true, false],
      `${what}: exit 1, saying so, before counting`
    );
  }
  t.end();
});

test('scripts/test.sh: a plain number passes the guard', (t) => {
  const out = runWith('231');
  t.deepEqual(
    [out.status, /MIN_SPEC_FILES isn't a number/.test(out.stderr), /no such spec file/.test(out.stderr)],
    [1, false, true],
    'past the guard: it counts, and finds no file of that name'
  );
  t.end();
});
