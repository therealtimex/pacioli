/**
 * core r103 (brief 10, H1): scripts/test.sh in shards (scripts/testShards.js).
 *
 * - The plan: every file in exactly one shard, the slow ones spread out.
 * - The joined TAP: numbered again from 1, one plan and one footer; a shard
 *   killed by a signal, or failing with no failing test, is a failing test
 *   of its own that names its files.
 * - The real test.sh with `--shards 2` over spec files of this test's own
 *   (in a temp folder): one summary, a deliberately failing test named and
 *   the run failed; a shard whose process is killed fails the run.
 * - The floor still stops a full run before anything starts.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const shards = require(path.join(ROOT, 'scripts', 'testShards.js')) as {
  plan: (
    files: string[],
    n: number,
    times: Record<string, number>
  ) => { files: string[]; seconds: number }[];
  joinTap: (
    results: {
      index: number;
      shard: { files: string[] };
      code: number | null;
      signal: string | null;
      tap: string;
    }[]
  ) => { text: string; failed: number; crashed: number };
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-shards-'));
const spec = (name: string, body: string) => {
  const f = path.join(dir, name);
  // Plain CommonJS: a spec outside the repo can't resolve tape by name, and
  // isn't type-checked.
  fs.writeFileSync(
    f,
    `const test = require(${JSON.stringify(
      path.join(ROOT, 'node_modules', 'tape')
    )});\n${body}\n`
  );
  return f;
};

/** scripts/test.sh as the team runs it, without the parent run's timing. */
function testSh(
  args: string[],
  script = path.join(ROOT, 'scripts', 'test.sh'),
  more: Record<string, string> = {}
) {
  const env = { ...process.env };
  delete env.PACIOLI_TEST_TIMES;
  delete env.PACIOLI_TEST_SHARDS;
  delete env.PACIOLI_TEST_RECORD_TIMES;
  Object.assign(env, more);
  const out = spawnSync('sh', [script, ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 240000,
  });
  // tap-spec colours its lines.
  const strip = (s: string) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
  return {
    status: out.status,
    stdout: strip(out.stdout),
    stderr: strip(out.stderr),
  };
}

test('the plan: each file once; the slow ones in different shards', (t) => {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'slow1', 'slow2'];
  const p = shards.plan(files, 2, { slow1: 60, slow2: 50 });
  t.deepEqual(
    p.flatMap((s) => s.files).sort(),
    [...files].sort(),
    'every file, once'
  );
  t.notOk(
    p.some((s) => s.files.includes('slow1') && s.files.includes('slow2')),
    'the two slow files apart'
  );
  t.deepEqual(
    p.map((s) => s.seconds).sort((a, b) => a - b),
    [60, 62],
    'balanced: 50 + 5 x 2 against 60 + 2 (2 s for a file not measured)'
  );
  t.equal(shards.plan(['x'], 4, {}).length, 1, 'no empty shard');
  t.end();
});

test('the joined TAP: numbered again; a crashed shard is a failing test', (t) => {
  const tap = (asserts: string[], footer = true) =>
    [
      'TAP version 13',
      '# a test',
      ...asserts.map((a, i) => `${a} ${i + 1} ${a === 'ok' ? 'fine' : 'bad'}`),
      ...(footer ? [`1..${asserts.length}`, '# tests 1', '# ok'] : []),
    ].join('\n');
  const j = shards.joinTap([
    {
      index: 0,
      shard: { files: ['one'] },
      code: 0,
      signal: null,
      tap: tap(['ok', 'ok']),
    },
    {
      index: 1,
      shard: { files: ['two'] },
      code: 1,
      signal: null,
      tap: tap(['ok', 'not ok']),
    },
    {
      index: 2,
      shard: { files: ['three', 'four'] },
      code: null,
      signal: 'SIGKILL',
      tap: tap(['ok'], false),
    },
  ]);
  const lines = j.text.split('\n');
  t.deepEqual(
    lines
      .filter((l) => /^(not )?ok \d+/.test(l))
      .map((l) => l.split(' ').slice(0, 3).join(' ')),
    [
      'ok 1 fine',
      'ok 2 fine',
      'ok 3 fine',
      'not ok 4',
      'ok 5 fine',
      'not ok 6',
    ],
    'numbered 1 to 6 across the shards'
  );
  t.deepEqual(
    [
      lines.filter((l) => l === 'TAP version 13').length,
      lines.filter((l) => /^\d+\.\.\d+$/.test(l)),
    ],
    [1, ['1..6']],
    'one header, one plan'
  );
  t.ok(
    lines.includes(
      'not ok 6 shard 3 crashed (signal SIGKILL) before finishing its files'
    ) && lines.includes('    at: shard 3 (three, four)'),
    'the killed shard: a failing test naming its files'
  );
  t.deepEqual(
    [j.failed, j.crashed],
    [2, 1],
    'two failing, one of them a crash'
  );
  const failedQuietly = shards.joinTap([
    {
      index: 0,
      shard: { files: ['x'] },
      code: 134,
      signal: null,
      tap: tap(['ok']),
    },
  ]);
  t.deepEqual(
    [failedQuietly.failed, failedQuietly.crashed],
    [1, 1],
    'exit 134 (out of memory) with no failing test: a crash'
  );
  const afterRed = shards.joinTap([
    {
      index: 0,
      shard: { files: ['y'] },
      code: 134,
      signal: null,
      tap: tap(['not ok', 'ok'], false),
    },
  ]);
  t.deepEqual(
    [afterRed.failed, afterRed.crashed],
    [2, 1],
    'no plan after a failing test (verifier-2 r103 S3-1): the failure and a crash'
  );
  t.end();
});

/** team/lead/push-gated.sh's three checks on a suite's output, as it runs them. */
function pushGated(output: string): string {
  if (!/^ *passing: +[0-9]+/m.test(output)) return 'no passing line';
  if (/^ *failing: +[1-9]/m.test(output)) return 'suite has failures';
  if (output.includes('SKIP:')) return 'SKIP lines';
  return 'would push';
}

test('test.sh --shards 2, all passing: push-gated reads the joined summary as a green suite', (t) => {
  const a = spec(
    'green1.spec.cjs',
    "test('passes', (t) => { t.ok(true, 'fine'); t.end(); });"
  );
  const b = spec(
    'green2.spec.cjs',
    "test('passes too', (t) => { t.ok(true, 'fine'); t.end(); });"
  );
  const out = testSh(['--shards', '2', a, b]);
  t.equal(out.status, 0, 'exit 0');
  t.equal(
    pushGated(out.stdout + out.stderr),
    'would push',
    "push-gated's checks: a passing line, no failures, no SKIP"
  );
  t.ok(/^\s*total:\s+2$/m.test(out.stdout), 'total: 2, from both shards');
  t.end();
});

test('test.sh --shards 2: one summary; a deliberately failing test is named, and fails the run', (t) => {
  const ok = spec(
    'ok.spec.cjs',
    "test('passes', (t) => { t.ok(true, 'fine'); t.end(); });"
  );
  const bad = spec(
    'bad.spec.cjs',
    "test('fails on purpose', (t) => { t.equal(1, 2, 'a deliberately failing check'); t.end(); });"
  );
  const out = testSh(['--shards', '2', ok, bad]);
  t.equal(out.status, 1, 'exit 1');
  t.ok(/2 shards \(as asked\)/.test(out.stderr), 'the plan is printed');
  t.deepEqual(
    [
      /^\s*total:\s+2$/m.test(out.stdout),
      /^\s*passing:\s+1$/m.test(out.stdout),
      /^\s*failing:\s+1$/m.test(out.stdout),
    ],
    [true, true, true],
    'one summary: total 2, passing 1, failing 1'
  );
  t.equal(
    pushGated(out.stdout + out.stderr),
    'suite has failures',
    "push-gated's checks: not pushed"
  );
  t.ok(
    out.stdout.includes('a deliberately failing check') &&
      out.stdout.includes('fails on purpose'),
    'the failure is named'
  );
  t.end();
});

test('test.sh --shards 2: a shard whose process is killed fails the run', (t) => {
  const ok = spec(
    'ok2.spec.cjs',
    "test('passes', (t) => { t.ok(true, 'fine'); t.end(); });"
  );
  const killed = spec(
    'killed.spec.cjs',
    "test('dies', () => { process.kill(process.pid, 'SIGKILL'); });"
  );
  const out = testSh(['--shards', '2', ok, killed]);
  t.equal(out.status, 1, 'exit 1');
  t.ok(
    /shard \d crashed/.test(out.stdout),
    `named: ${/✖ .*crashed.*/.exec(out.stdout)?.[0] ?? ''}`
  );
  t.ok(
    /^\s*passing:\s+1$/m.test(out.stdout),
    "the other shard's test still counted"
  );
  t.equal(
    pushGated(out.stdout + out.stderr),
    'suite has failures',
    "push-gated's checks: not pushed"
  );
  t.end();
});

test('test.sh --shards 2: a shard killed after a failing test is still a crash (verifier-2 r103 S3-1)', (t) => {
  const ok = spec(
    'ok3.spec.cjs',
    "test('passes', (t) => { t.ok(true, 'fine'); t.end(); });"
  );
  const redThenKilled = spec(
    'redkilled.spec.cjs',
    [
      "test('red', (t) => { t.equal(1, 2, 'a red check'); t.end(); });",
      "test('dies', () => { process.kill(process.pid, 'SIGKILL'); });",
    ].join('\n')
  );
  const out = testSh(['--shards', '2', ok, redThenKilled]);
  t.equal(out.status, 1, 'exit 1');
  t.ok(/a red check/.test(out.stdout), 'the red check named');
  t.ok(
    /shard \d crashed/.test(out.stdout),
    `and the crash named: ${/✖ .*crashed.*/.exec(out.stdout)?.[0] ?? ''}`
  );
  t.ok(/^\s*failing:\s+2$/m.test(out.stdout), 'two failing');
  t.end();
});

test('test.sh: a named spec that does not exist fails the run, sharded or not (verifier-2 r103 S2-1)', (t) => {
  const ok = spec(
    'ok4.spec.cjs',
    "test('passes', (t) => { t.ok(true, 'fine'); t.end(); });"
  );
  const nope = path.join(dir, 'nope.spec.cjs');
  for (const [how, args, env] of [
    ['--shards 2', ['--shards', '2', ok, nope], {}],
    ['PACIOLI_TEST_SHARDS=2', [ok, nope], { PACIOLI_TEST_SHARDS: '2' }],
    ['one process', [ok, nope], {}],
  ] as [string, string[], Record<string, string>][]) {
    const out = testSh(args, undefined, env);
    t.deepEqual(
      [
        out.status,
        out.stderr.includes(`no such spec file: ${nope}`),
        /passing:/.test(out.stdout),
      ],
      [1, true, false],
      `${how}: exit 1, the file named, nothing run`
    );
  }
  t.end();
});

test('test.sh: --shards takes a whole number; the floor still stops a full run first', (t) => {
  const zero = testSh(['--shards', '0', 'x.spec.ts']);
  t.deepEqual(
    [zero.status, /--shards must be a whole number/.test(zero.stderr)],
    [1, true],
    '--shards 0: refused'
  );
  const copy = path.join(dir, 'test.sh');
  fs.writeFileSync(
    copy,
    fs
      .readFileSync(path.join(ROOT, 'scripts', 'test.sh'), 'utf8')
      .replace(/^MIN_SPEC_FILES=.*$/m, 'MIN_SPEC_FILES=99999')
  );
  const floor = testSh([], copy);
  t.deepEqual(
    [
      floor.status,
      /fewer than the 99999 expected/.test(floor.stderr),
      /type-checking/.test(floor.stdout),
      /shards/.test(floor.stderr),
    ],
    [1, true, false, false],
    'below the floor: exit 1, before the type-check and the shards'
  );
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
