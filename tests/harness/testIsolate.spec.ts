/**
 * #55: tests/harness/isolate.ts keeps each spec file to itself in the one
 * tape process. Two fixtures run in a child tape: the first changes env,
 * umask, the working folder, a repo class's methods and temp folders, at
 * load and in a test; the second checks it sees none of it. Without the
 * harness the second fails, so the fixtures do detect the leaks.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const root = path.resolve(__dirname, '..', '..');
const fixture = (n: string) =>
  path.join('tests', 'harness', 'fixtures', `${n}.fixture.ts`);
const fixtures = ['leaky', 'clean'].map(fixture);

function runTape(
  withHarness: boolean,
  files = fixtures,
  more: Record<string, string> = {}
) {
  const u = process.umask(0o022);
  process.umask(u);
  // The control run (no harness) leaves its folders: give it its own.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-isolate-'));
  const out = spawnSync(
    './scripts/runner.sh',
    [
      './node_modules/.bin/tape',
      ...(withHarness ? ['-r', './tests/harness/isolate.ts'] : []),
      ...files,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        TMPDIR: tmp,
        TMP: tmp,
        TEMP: tmp,
        PACIOLI_ISOLATE_UMASK: u.toString(8),
        ...more,
      },
      encoding: 'utf8',
      timeout: 120_000,
    }
  );
  // What the run left in the temp folder it was given: the harness makes
  // its own pacioli-run-* there and removes it at exit (verifier-2 r39
  // note 1).
  const runFolders = fs
    .readdirSync(tmp)
    .filter((n) => n.startsWith('pacioli-run-'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return { status: out.status, tap: `${out.stdout}${out.stderr}`, runFolders };
}

test('isolate: the second file sees nothing the first one changed', (t) => {
  const { status, tap, runFolders } = runTape(true);
  t.equal(status, 0, 'the fixtures pass');
  t.deepEqual(runFolders, [], "the run's own temp folder is gone at exit");
  t.match(tap, /# fail\s+0|# ok/, 'no failing assertion');
  t.notOk(/^not ok/m.test(tap), 'no "not ok" line');
  const leak = tap
    .split('\n')
    .find((l) => l.includes('isolate: tests/harness/fixtures/leaky'));
  t.ok(leak, 'the leaky file is named');
  for (const what of [
    'env PACIOLI_ISOLATE_TEST',
    'umask 77',
    'cwd',
    'patched tests/harness/fixtures/widget.ts Widget',
    'temp pacioli-leaky-load-',
    'pacioli-leaky-test-',
  ])
    t.ok(leak?.includes(what), `it left: ${what}`);
  t.notOk(
    leak?.includes('PACIOLI_ISOLATE_LOAD'),
    'its own load-time env is setup, not a leak'
  );
  t.notOk(
    tap.includes('isolate: tests/harness/fixtures/clean'),
    'the clean file leaves nothing'
  );
  t.end();
});

test('isolate: without the harness the same fixtures fail (control)', (t) => {
  const { status, tap } = runTape(false);
  t.notEqual(status, 0, 'the run fails');
  for (const what of [
    'no load-time env',
    'no test-time env',
    'the umask',
    'the working folder',
    'the prototype',
    'no static added',
    'its temp folders removed',
  ])
    t.ok(new RegExp(`^not ok \\d+ ${what}$`, 'm').test(tap), `fails: ${what}`);
  t.end();
});

test('isolate: the run folder removed from outside: the run goes on, the file fails by name (lead r41)', (t) => {
  const { status, tap } = runTape(true, [fixture('vanish'), fixture('clean')]);
  t.notEqual(status, 0, 'the run fails');
  t.notOk(/ENOENT|scandir/.test(tap), 'no crash on the missing folder');
  t.ok(
    /^not ok \d+ isolate: the run's temp folder .* was gone after tests\/harness\/fixtures\/vanish\.fixture\.ts \(something outside this run removed it\); made again$/m.test(
      tap
    ),
    'a named failure of the file that saw it gone'
  );
  t.equal((tap.match(/^not ok/gm) ?? []).length, 1, 'only that one');
  t.ok(
    /^ok \d+ its temp folders removed$/m.test(tap) && /^# (pass|ok)/m.test(tap),
    'the next file ran in the folder made again, and the run finished'
  );
  t.end();
});

test('isolate: a page compiled by one file is forgotten before the next (core r103: shards group files anew)', (t) => {
  const files = [fixture('sfcFirst'), fixture('sfcSecond')];
  const on = runTape(true, files);
  t.equal(on.status, 0, 'with the harness: the second file sees no page');
  t.ok(
    /^ok \d+ nothing compiled by the file before$/m.test(on.tap),
    'the check ran'
  );
  const off = runTape(false, files);
  t.notEqual(off.status, 0, 'without it the page is still cached (control)');
  t.ok(
    /^not ok \d+ nothing compiled by the file before$/m.test(off.tap),
    'and the check names it'
  );
  t.end();
});

test('isolate: the browser globals a ui spec sets are put back; its own load-time ones are its setup (ui r154: testUiR142/R143 left a window with its store)', (t) => {
  const files = [fixture('browserFirst'), fixture('browserSecond')];
  const on = runTape(true, files);
  t.equal(on.status, 0, 'with the harness: the second file sees none of them');
  t.ok(
    /^ok \d+ its own load-time navigator$/m.test(on.tap),
    "the first file's tests still see its own load-time navigator"
  );
  t.ok(
    /^ok \d+ no load-time global of a file loaded after it$/m.test(on.tap) &&
      /^ok \d+ its own load-time location$/m.test(on.tap),
    'each file sees its own load-time globals, not a later-loaded file’s'
  );
  const leak = on.tap
    .split('\n')
    .find((l) => l.includes('isolate: tests/harness/fixtures/browserFirst'));
  t.ok(leak?.includes('globals window'), `the leak named: ${leak ?? ''}`);
  t.notOk(
    leak?.includes('navigator'),
    'its load-time navigator is setup, not a leak'
  );
  const off = runTape(false, files);
  t.notEqual(off.status, 0, 'without it the window stays (control)');
  t.ok(
    /^not ok \d+ no window left by the file before$/m.test(off.tap),
    'and the check names it'
  );
  t.end();
});

test('isolate: the ui session a spec signs in is put back; its own load-time sign-in is its setup (task ck1: testOverdueRefusedSw1 left the next file in Polish)', (t) => {
  const files = [fixture('sessionFirst'), fixture('sessionSecond')];
  const on = runTape(true, files);
  t.equal(on.status, 0, 'with the harness: the second file starts signed out');
  t.ok(
    /^ok \d+ its own load-time sign-in$/m.test(on.tap),
    "the first file's tests still see its own load-time sign-in"
  );
  t.ok(
    /^ok \d+ signed out: no token, company or name left by the file before$/m.test(
      on.tap
    ) && /^ok \d+ no language left by the file before$/m.test(on.tap),
    'the second file checked it'
  );
  const leak = on.tap
    .split('\n')
    .find((l) => l.includes('isolate: tests/harness/fixtures/sessionFirst'));
  t.ok(
    leak?.includes('session company, lang, role, token'),
    `the leak named: ${leak ?? ''}`
  );
  t.notOk(
    on.tap.includes('isolate: tests/harness/fixtures/sessionSecond'),
    'signed in and out, as takeBack does: nothing named (the last name is kept by signOut)'
  );
  const off = runTape(false, files);
  t.notEqual(off.status, 0, 'without it the sign-in stays (control)');
  t.ok(
    /^not ok \d+ signed out: no token, company or name left by the file before$/m.test(
      off.tap
    ) && /^not ok \d+ no language left by the file before$/m.test(off.tap),
    'and the checks name it'
  );
  t.end();
});

test('isolate: a spec that forgets the session’s module ends without a failure, and what it left is put back', (t) => {
  const alone = runTape(true, [fixture('sessionForgets')]);
  t.equal(alone.status, 0, 'alone it passes');
  t.notOk(/^not ok/m.test(alone.tap), 'no "not ok" line');
  t.ok(
    /isolate: tests\/harness\/fixtures\/sessionForgets\S* left session lang, role, token/.test(
      alone.tap
    ),
    'what it left is named'
  );
  const files = [fixture('sessionForgets'), fixture('sessionSecond')];
  const both = runTape(true, files);
  t.equal(both.status, 0, 'the next file, loaded before, starts signed out');
  t.notEqual(runTape(false, files).status, 0, 'and without the harness not');
  t.end();
});

test('isolate: after the session’s module is loaded anew, the new one counts', (t) => {
  const files = [fixture('sessionReloads'), fixture('sessionLate')];
  const { status, tap } = runTape(true, files);
  t.equal(status, 0, 'a later file that takes it then is signed out');
  t.ok(
    /isolate: tests\/harness\/fixtures\/sessionReloads\S* left session role, token/.test(
      tap
    ),
    'what was left on the new one is named'
  );
  t.notEqual(runTape(false, files).status, 0, 'and without the harness not');
  t.end();
});

test('isolate: two files that sign the same company in while they load each start with it', (t) => {
  const on = runTape(true, [
    fixture('sessionSameOne'),
    fixture('sessionSameTwo'),
  ]);
  t.equal(on.status, 0, 'both pass');
  for (const n of ['One', 'Two'])
    t.ok(
      new RegExp(`^ok \\d+ sessionSame${n}: its own company$`, 'm').test(
        on.tap
      ),
      `sessionSame${n} has its company`
    );
  t.end();
});

test('isolate: a clock one file pins (tests/pinClock.ts) is its own: the next file loads and runs on the run’s (task ck1)', (t) => {
  const files = [fixture('pinFirst'), fixture('pinSecond')];
  const on = runTape(true, files);
  t.equal(on.status, 0, 'with the harness: both files pass');
  for (const what of [
    'at its load: its own clock',
    'in its tests: its own clock',
    'new Date() and Date() too',
    "luxon's now too",
    'a child that inherits the env: the same clock',
    'at its load: not the file before’s clock',
    'in its tests: not the file before’s clock',
    'nor its pin in the env',
  ])
    t.ok(
      on.tap
        .split('\n')
        .some((l) => /^ok \d+ /.test(l) && l.replace(/^ok \d+ /, '') === what),
      `ran: ${what}`
    );
  t.notOk(
    on.tap.includes('isolate: tests/harness/fixtures/pinFirst'),
    'pinned while it loaded: its setup, not a leak'
  );
  const off = runTape(false, files);
  t.notEqual(off.status, 0, 'without it the pin stays (control)');
  t.ok(
    /^not ok \d+ at its load: not the file before’s clock$/m.test(off.tap) &&
      /^not ok \d+ in its tests: not the file before’s clock$/m.test(off.tap),
    'and the checks name it'
  );
  t.end();
});

test('isolate: a file’s time is real when its test moves the clock (ci2)', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-times-'));
  const times = path.join(dir, 'times.jsonl');
  const { status } = runTape(true, [fixture('movesClock')], {
    PACIOLI_TEST_TIMES: times,
  });
  t.equal(status, 0, 'the fixture passes');
  const { seconds } = JSON.parse(fs.readFileSync(times, 'utf8')) as {
    seconds: number;
  };
  t.ok(seconds >= 0 && seconds < 600, `${seconds} s`);
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
