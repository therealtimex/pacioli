/**
 * imac-spec-leaks: tests/harness/isolate.ts lets go of what a file's ended
 * tests hold. Tape keeps every test until the process exits, and each test's
 * function (_cb) holds its spec file's module scope; [file done] swaps it for
 * an empty function on each of the file's tests that has ended.
 *
 * Two fixtures run in a child tape with --expose-gc: the first's module scope
 * holds an object only its test uses, and the second checks, by a WeakRef,
 * that it is collected after the first file's [file done]. Without the
 * harness it is kept, so the fixtures do detect the leak.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { releaseEnded } from './isolate';

const root = path.resolve(__dirname, '..', '..');
const fixtures = ['releaseFirst', 'releaseSecond'].map((n) =>
  path.join('tests', 'harness', 'fixtures', `${n}.fixture.ts`)
);

function runTape(withHarness: boolean, expect: 'released' | 'kept') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-release-'));
  const out = spawnSync(
    './scripts/runner.sh',
    [
      './node_modules/.bin/tape',
      ...(withHarness ? ['-r', './tests/harness/isolate.ts'] : []),
      ...fixtures,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        TMPDIR: tmp,
        TMP: tmp,
        TEMP: tmp,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --expose-gc`.trim(),
        PACIOLI_RELEASE_EXPECT: expect,
      },
      encoding: 'utf8',
      timeout: 120_000,
    }
  );
  fs.rmSync(tmp, { recursive: true, force: true });
  return { status: out.status, tap: `${out.stdout}${out.stderr}` };
}

test("releaseEnded: an ended test's function is swapped for an empty one; a pending test keeps its own", (t) => {
  const first = () => 'first';
  const pending = () => 'pending';
  const outside = () => 'outside';
  const tests = [
    { ended: true, _cb: outside },
    { ended: true, _cb: first },
    { ended: false, _cb: pending },
    { ended: true, _cb: outside },
  ];
  t.equal(releaseEnded(tests, 1, 3), 1, 'one released');
  const swapped = tests[1]._cb as () => unknown;
  t.notEqual(swapped, first, 'the ended test no longer holds its function');
  t.equal(
    typeof swapped,
    'function',
    'but still has one, so tape reports as before'
  );
  t.equal(swapped(), undefined, 'an empty one');
  t.equal(tests[2]._cb, pending, 'a test not ended keeps its function');
  t.equal(tests[0]._cb, outside, 'before the range: kept');
  t.equal(tests[3]._cb, outside, 'after the range: kept');
  t.equal(releaseEnded(tests, 1, 3), 0, 'a second pass releases nothing more');
  t.end();
});

test("with the harness, a file's module scope is collected after its tests end", (t) => {
  const { status, tap } = runTape(true, 'released');
  t.equal(status, 0, 'the fixtures pass');
  t.notOk(/^not ok/m.test(tap), 'no "not ok" line');
  t.match(tap, /^ok \d+ the object releaseFirst's scope held is released/m);
  t.end();
});

test('without the harness, it is kept (the fixtures detect the leak)', (t) => {
  const { status, tap } = runTape(false, 'kept');
  t.equal(status, 0, 'the fixtures pass');
  t.notOk(/^not ok/m.test(tap), 'no "not ok" line');
  t.match(tap, /^ok \d+ the object releaseFirst's scope held is kept/m);
  t.end();
});
