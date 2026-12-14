/**
 * Task ck1 (#152): `scripts/test.sh --ahead=<days>` runs the specs as if
 * it were that many days later (PACIOLI_TEST_NOW, tests/clock.cjs), so a
 * spec that passes today and fails on a later day is found before that
 * day turns master red. Fixture specs in a temp folder say what clock
 * they see; this file's own run may itself be pinned, so the child's
 * environment is cleaned of it and "real now" is read past it.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..');
const DAY = 86_400_000;
/** Ten minutes: a run's start-up, never a day. */
const NEAR = 10 * 60_000;

/** The real time, past this run's own pinned clock if it has one. */
const realNow = (): number =>
  (
    globalThis as { __pacioliTestClock?: { RealDate: DateConstructor } }
  ).__pacioliTestClock?.RealDate.now() ?? Date.now();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-ahead-'));
/** A spec that passes only if its clock is within NEAR of CK1_EXPECT. */
const spec = (name: string) => {
  const f = path.join(dir, name);
  fs.writeFileSync(
    f,
    `const test = require(${JSON.stringify(
      path.join(ROOT, 'node_modules', 'tape')
    )});
test('the clock', (t) => {
  const off = Date.now() - Number(process.env.CK1_EXPECT);
  t.ok(Math.abs(off) < ${NEAR}, 'the clock as expected, off by ' + off + ' ms');
  t.end();
});
`
  );
  return f;
};
const one = spec('ahead1.spec.cjs');
const two = spec('ahead2.spec.cjs');

/** scripts/test.sh as the team runs it, without this run's own clock. */
function testSh(args: string[], more: Record<string, string> = {}) {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const k of [
    'PACIOLI_TEST_NOW',
    'PACIOLI_TEST_CLOCK_OFFSET',
    'PACIOLI_TEST_TIMES',
    'PACIOLI_TEST_SHARDS',
    'PACIOLI_TEST_RECORD_TIMES',
  ])
    delete env[k];
  env.NODE_OPTIONS = (env.NODE_OPTIONS ?? '')
    .replace(/--require\s+("[^"]*clock\.cjs"|\S*clock\.cjs)/g, '')
    .trim();
  Object.assign(env, more);
  const out = spawnSync(
    'sh',
    [path.join(ROOT, 'scripts', 'test.sh'), ...args],
    {
      cwd: ROOT,
      env,
      encoding: 'utf8',
      timeout: 240_000,
    }
  );
  const strip = (s: string) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
  return {
    status: out.status,
    stdout: strip(out.stdout),
    stderr: strip(out.stderr),
  };
}

const PIN_LINE =
  /^scripts\/test\.sh: (\d+) day\(s\) ahead: the clock starts at (\S+) \(PACIOLI_TEST_NOW\)$/;

test('--ahead=3: the first line names the pin, three days from now; the spec sees that clock', (t) => {
  const expect = realNow() + 3 * DAY;
  const out = testSh(['--ahead=3', one], { CK1_EXPECT: String(expect) });
  const first = PIN_LINE.exec(out.stdout.split('\n')[0]);
  t.equal(out.status, 0, 'exit 0');
  t.equal(first?.[1], '3', 'the first line: 3 days ahead');
  t.ok(
    first && Math.abs(Date.parse(first[2]) - expect) < NEAR,
    `the pin is now + 3 days: ${first?.[2]}`
  );
  t.ok(/^\s*passing:\s+1$/m.test(out.stdout), 'the spec passed on that clock');
  t.end();
});

test('--ahead 400 --shards 2: both shards run on the clock 400 days ahead', (t) => {
  const expect = realNow() + 400 * DAY;
  const out = testSh(['--ahead', '400', '--shards', '2', one, two], {
    CK1_EXPECT: String(expect),
  });
  t.equal(out.status, 0, 'exit 0');
  t.ok(PIN_LINE.test(out.stdout.split('\n')[0]), 'the pin line first');
  t.ok(/^\s*passing:\s+2$/m.test(out.stdout), 'passing: 2, one per shard');
  t.end();
});

test('without --ahead: no pin line, the real clock', (t) => {
  const out = testSh([one], { CK1_EXPECT: String(realNow()) });
  t.equal(out.status, 0, 'exit 0');
  t.notOk(/ahead/.test(out.stdout), 'no ahead line');
  t.ok(/^\s*passing:\s+1$/m.test(out.stdout), 'the spec saw the real time');
  t.end();
});

test('--ahead refused: not a whole number of days, none given, or with a PACIOLI_TEST_NOW of your own; nothing runs', (t) => {
  const cases: [string[], Record<string, string>, RegExp][] = [
    [
      ['--ahead=x', one],
      {},
      /--ahead must be a whole number of days, 1 or more, not "x"/,
    ],
    [['--ahead=0', one], {}, /not "0"/],
    [['--ahead=00', one], {}, /not "00"/],
    [['--ahead=', one], {}, /not ""/],
    // A missing number takes the next word, never leaving no spec (a full run).
    [['--ahead', one], {}, /not ".*ahead1\.spec\.cjs"/],
    [
      ['--ahead=1', one],
      { PACIOLI_TEST_NOW: '2027-01-01T00:00:00Z' },
      /--ahead and PACIOLI_TEST_NOW=2027-01-01T00:00:00Z both set the clock: give one/,
    ],
  ];
  for (const [args, more, words] of cases) {
    const out = testSh(args, more);
    t.deepEqual(
      [out.status, words.test(out.stderr), /spec file\(s\)/.test(out.stdout)],
      [1, true, false],
      `test.sh ${args.map((a) => path.basename(a)).join(' ')}${
        more.PACIOLI_TEST_NOW ? ' (pinned)' : ''
      }: exit 1, says why, runs nothing`
    );
  }
  t.end();
});

test('ahead: the temp folder removed', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.notOk(fs.existsSync(dir), 'gone');
  t.end();
});
