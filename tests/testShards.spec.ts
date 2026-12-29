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
 * - tools r193 (core r142's WIP, the macOS CI out-of-memory): the shard
 *   count is raised so no shard holds more than 250 files (451 files on the
 *   macOS runner's 3 cores and 3.9 GB: 2, where it was 1); each shard gets
 *   `--max-old-space-size` from the memory budget (at least 3 GB), and a
 *   NODE_OPTIONS that already sets it is kept.
 * - imac-shard-plan: at most 160 files a shard and at least 1.5 GB of heap,
 *   so today's macOS runner (479 files, 3 cores, 4.2 GB) takes 3 shards of
 *   1.5 GB each, measured faster than 2 of 3 GB.
 * - More shards than run at once when the files outgrow 160 each: 1,171 files
 *   on that runner are 9 shards, 3 at once, where 3 of 390 files ran out of
 *   memory.
 */
import { spawn, spawnSync } from 'child_process';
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
  drawInTurn: (
    shards: { files: string[]; seconds: number }[],
    times: Record<string, number>
  ) => { files: string[]; seconds: number }[];
  partFiles: (
    files: string[],
    part: string,
    times: Record<string, number>
  ) => string[];
  joinTap: (
    results: {
      index: number;
      shard: { files: string[] };
      code: number | null;
      signal: string | null;
      tap: string;
      at?: { step: string; file: string } | null;
      stopped?: string;
      began?: boolean;
    }[]
  ) => { text: string; failed: number; crashed: number };
  shardCount: (
    asked: number,
    fileCount?: number,
    cores?: number,
    mem?: number
  ) => { n: number; why: string };
  namedCount: (
    fileCount: number,
    cores?: number,
    mem?: number,
    platform?: string
  ) => { n: number; why: string };
  shardNodeOptions: (
    n: number,
    mem?: number,
    given?: string,
    share?: boolean
  ) => string;
  groupCount: (asked: number, n: number, fileCount: number) => number;
  atMost: <T, R>(
    n: number,
    items: T[],
    run: (item: T, i: number) => Promise<R>
  ) => Promise<R[]>;
};
const GB = 2 ** 30;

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

test('tools r193: the shard count by files as well as memory; each shard’s heap ceiling', (t) => {
  const n = (files: number, cores: number, mem: number, asked = 0) =>
    shards.shardCount(asked, files, cores, mem).n;
  t.deepEqual(
    [
      // The macOS runner that died: 451 files, 3 cores, 3.9 GB.
      n(451, 3, 3.9 * GB),
      // imac-shard-plan: that runner today, 479 files and 4.2 GB.
      n(479, 3, 4.2 * GB),
      n(160, 3, 3.9 * GB),
      n(161, 3, 3.9 * GB),
      n(100, 3, 3.9 * GB),
      n(451, 12, 40 * GB),
      n(1200, 3, 3.9 * GB),
      n(1200, 2, 3.9 * GB),
      n(451, 1, 3.9 * GB),
      n(451, 3, 3.9 * GB, 2),
      shards.shardCount(0, 451, 3, 3.9 * GB).why,
    ],
    [
      3,
      3,
      1,
      2,
      1,
      4,
      3,
      2,
      1,
      2,
      '3 cores, 3.9 GB available (about 2 GB a shard), 451 files (at most 160 a shard), at most 4',
    ],
    'more shards when the files outgrow 160 a shard, never above the cores or 4; --shards wins'
  );
  t.deepEqual(
    [
      shards.shardNodeOptions(2, 3.9 * GB, ''),
      shards.shardNodeOptions(3, 4.2 * GB, ''),
      shards.shardNodeOptions(4, 40 * GB, '--foo'),
      shards.shardNodeOptions(2, 3.9 * GB, '--max-old-space-size=1234'),
    ],
    [
      '--max-old-space-size=1996',
      '--max-old-space-size=1536',
      '--foo --max-old-space-size=10240',
      '--max-old-space-size=1234',
    ],
    'at least 1.5 GB, else the shard’s share; a given ceiling is kept'
  );
  t.end();
});

test('several named files: as many processes as cores, files and memory allow', (t) => {
  const n = (files: number, cores: number, gb: number, platform = 'linux') =>
    shards.namedCount(files, cores, gb * GB, platform).n;
  t.deepEqual(
    [n(1, 16, 31.4), n(3, 16, 31.4), n(60, 16, 31.4), n(600, 16, 31.4)],
    [1, 3, 12, 12],
    'a farm machine of 8 cores: never more than files, 2.5 GB each'
  );
  t.deepEqual(
    [n(60, 4, 7.8), n(62, 2, 3.9), n(60, 2, 1)],
    [3, 1, 1],
    'of 2 cores three; of 1 core one, where two were killed for memory'
  );
  t.deepEqual(
    [n(60, 10, 40, 'darwin'), n(60, 3, 3.9, 'darwin'), n(2, 10, 40, 'darwin')],
    [4, 1, 2],
    'on a Mac at most four, as the full run'
  );
  const o = shards.shardNodeOptions;
  t.deepEqual(
    [
      o(3, 7.8 * GB, '--max-old-space-size=6500', true),
      o(3, 7.8 * GB, '--foo --max-old-space-size=6500 --bar', true),
      o(3, 7.8 * GB, '--max-old-space-size=1234', true),
      o(1, 7.8 * GB, '--max-old-space-size=6500', true),
      o(3, 7.8 * GB, '--max-old-space-size=6500'),
      o(3, 7.8 * GB, '', true),
    ],
    [
      '--max-old-space-size=2662',
      '--foo --max-old-space-size=2662 --bar',
      '--max-old-space-size=1234',
      '--max-old-space-size=6500',
      '--max-old-space-size=6500',
      '--max-old-space-size=2662',
    ],
    'a ceiling given for one process is lowered to the share of each, if nobody asked for so many'
  );
  t.end();
});

test('more shards than run at once, so none holds more than 160 files', async (t) => {
  const g = shards.groupCount;
  t.deepEqual(
    [g(0, 3, 1171), g(0, 4, 1171), g(0, 3, 480), g(0, 3, 481), g(0, 1, 451)],
    [9, 8, 3, 6, 3],
    'a multiple of how many run at once'
  );
  t.deepEqual([g(0, 1, 1), g(0, 1, 160)], [1, 1], 'a small run is one shard');
  t.deepEqual([g(12, 12, 1171), g(2, 2, 1171)], [12, 2], 'as asked');
  const files = Array.from({ length: 1171 }, (_, i) => `f${i}.spec.ts`);
  const most = Math.max(
    ...shards.plan(files, g(0, 3, 1171), {}).map((s) => s.files.length)
  );
  t.ok(most <= 160, `the largest has ${most}`);

  let running = 0;
  let peak = 0;
  const order: number[] = [];
  const got = await shards.atMost(3, [30, 5, 5, 5, 5, 5, 5], async (ms, i) => {
    order.push(i);
    peak = Math.max(peak, ++running);
    await new Promise((r) => setTimeout(r, ms));
    running--;
    return i;
  });
  t.deepEqual(got, [0, 1, 2, 3, 4, 5, 6], 'every result, in the order given');
  t.deepEqual([peak, order], [3, got], 'three at once, started in order');
  t.end();
});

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

test('the plan: the shards draw the gallery one after another', (t) => {
  const draws = (n: number) => `ui/tests/testGalleryPages${n}.spec.ts`;
  const others = ['a', 'b', 'c', 'd'];
  const shard = (n: number) => ({ files: [...others, draws(n)], seconds: 9 });
  const none = { files: ['x', 'y'], seconds: 2 };
  const order = (n: number, times = {}) =>
    shards
      .drawInTurn(
        [none, ...Array.from({ length: n }, (_, i) => shard(i))],
        times
      )
      .map((s) => s.files.map((f) => (/Gallery/.test(f) ? '*' : f)).join(''));
  t.deepEqual(
    order(3),
    ['xy', '*abcd', 'ab*cd', 'abcd*'],
    'at the start, in the middle, at the end; a shard that draws nothing as it was'
  );
  t.deepEqual(order(1), ['xy', 'abcd*'], 'only one draws: where it stood');
  t.deepEqual(
    order(3, { a: 60, b: 1, c: 1, d: 1 }),
    ['xy', '*abcd', 'a*bcd', 'abcd*'],
    'by time, not by the number of files'
  );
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
      at: { step: 'testing', file: 'four' },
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
      'not ok 6 shard 3 crashed (signal SIGKILL) while testing four (file 2 of 2)'
    ) && lines.includes('    at: shard 3 (three, four)'),
    'the killed shard: a failing test naming the file it was in, and all'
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

test('test.sh with three named files: one summary, however many processes; PACIOLI_TEST_SHARDS=1 is one', (t) => {
  const files = ['first', 'second', 'third'].map((k) =>
    spec(
      `named${k}.spec.cjs`,
      `test('the ${k} file', (t) => { t.${
        k === 'second' ? "equal(1, 2, 'planted')" : "ok(true, 'fine')"
      }; t.end(); });`
    )
  );
  const facts = (out: ReturnType<typeof testSh>) => [
    out.status === 0,
    /^\s*total:\s+(\d+)$/m.exec(out.stdout)?.[1],
    /^\s*passing:\s+(\d+)$/m.exec(out.stdout)?.[1],
    /^\s*failing:\s+(\d+)$/m.exec(out.stdout)?.[1],
    out.stdout.includes('planted'),
  ];
  const own = testSh(files);
  const one = testSh(files, undefined, { PACIOLI_TEST_SHARDS: '1' });
  t.deepEqual(facts(own), [false, '3', '2', '1', true], 'by the rule');
  t.deepEqual(facts(one), facts(own), 'the same in one process');
  t.notOk(/shards \(/.test(one.stderr), 'asked for one: no shards');
  t.comment(/\d+ shards \(.*/.exec(own.stderr)?.[0] ?? 'one process here');
  const single = testSh([files[0]]);
  t.deepEqual(
    [single.status, /shards \(/.test(single.stderr)],
    [0, false],
    'one file: one process'
  );
  t.end();
});

test('tools r193: test.sh --shards 2 gives each shard process its heap ceiling, or keeps the one given', (t) => {
  const body = (want: string) =>
    `test('heap', (t) => { t.ok(${want}.test(process.env.NODE_OPTIONS || ''), 'NODE_OPTIONS: ' + process.env.NODE_OPTIONS); t.end(); });`;
  const a = spec('heap1.spec.cjs', body('/--max-old-space-size=\\d+/'));
  const b = spec('heap2.spec.cjs', body('/--max-old-space-size=\\d+/'));
  const own = testSh(['--shards', '2', a, b], undefined, { NODE_OPTIONS: '' });
  const c = spec('heap3.spec.cjs', body('/^--max-old-space-size=1234$/'));
  const d = spec('heap4.spec.cjs', body('/^--max-old-space-size=1234$/'));
  // Task ck1 (Refs #152): unpinned. With PACIOLI_TEST_NOW set (a clock
  // run), tests/clock.cjs adds its --require to the children's
  // NODE_OPTIONS, and the exact match below would see it. An empty pin is
  // no pin (scripts/runner.sh, tests/clock.cjs).
  const given = testSh(['--shards', '2', c, d], undefined, {
    NODE_OPTIONS: '--max-old-space-size=1234',
    PACIOLI_TEST_NOW: '',
  });
  t.deepEqual(
    [
      own.status,
      /each with --max-old-space-size=\d+:/.test(own.stderr),
      /^\s*passing:\s+2$/m.test(own.stdout),
      given.status,
      /each with --max-old-space-size=1234:/.test(given.stderr),
      /^\s*passing:\s+2$/m.test(given.stdout),
    ],
    [0, true, true, 0, true, true],
    'both shards see the flag; a NODE_OPTIONS that sets it is kept as given'
  );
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

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  test(`testShards.js stopped by ${signal}: its shards end too`, async (t) => {
    // Each shard names its process, then would run for a minute.
    const pids = path.join(dir, `pids-${signal}`);
    fs.mkdirSync(pids);
    const slow = ['a', 'b'].map((name) =>
      spec(
        `slow-${signal}-${name}.spec.cjs`,
        `test('goes on', (t) => {
  require('fs').writeFileSync(${JSON.stringify(
    path.join(pids, name)
  )}, String(process.pid));
  setTimeout(() => t.end(), 60000);
});`
      )
    );
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PACIOLI_TEST_SHARDS_ASKED: '2',
    };
    delete env.PACIOLI_TEST_TIMES;
    const run = spawn(
      process.execPath,
      [path.join(ROOT, 'scripts', 'testShards.js'), ...slow],
      { cwd: ROOT, env, stdio: 'ignore' }
    );
    const ended = new Promise((resolve) => run.on('exit', resolve));
    const until = async (done: () => boolean, ms: number) => {
      for (const end = Date.now() + ms; !done() && Date.now() < end; )
        await new Promise((r) => setTimeout(r, 100));
      return done();
    };
    const lives = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const files = slow.map((_, i) => path.join(pids, 'ab'[i]));
    const written = (f: string) =>
      fs.existsSync(f) && !!fs.readFileSync(f, 'utf8');
    const began = await until(() => files.every(written), 60000);
    t.ok(began, 'both shards run');
    const shardPids = files.filter(written).map((f) => +fs.readFileSync(f));
    t.ok(shardPids.every(lives), 'and are alive');
    run.kill(signal);
    t.equal(await ended, 130, 'the run ends with 130');
    t.ok(await until(() => !shardPids.some(lives), 5000), 'no shard goes on');
    for (const pid of shardPids.filter(lives)) process.kill(pid, 'SIGKILL');
  });

// 518a791c, 29 Dec 2026: a stopped run said nothing of what it had done.
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  test(`a run stopped by ${signal} shows its results, and names the file that hangs`, async (t) => {
    const mark = path.join(dir, `hangs-${signal}`);
    const fine = spec(
      `stop-${signal}-fine.spec.cjs`,
      `test('ends well', (t) => { t.ok(true, 'a result of the shard that ended'); t.end(); });`
    );
    const hangs = spec(
      `stop-${signal}-hangs.spec.cjs`,
      `test('goes on for ever', (t) => {
  t.ok(true, 'a result before it hangs');
  t.equal(1, 2, 'a failure before it hangs');
  require('fs').writeFileSync(${JSON.stringify(mark)}, 'x');
  setInterval(() => {}, 1000);
});`
    );
    // And a spec of the repo, whose process never ends.
    const real = 'tests/testArabicLocaleFormatting.spec.ts';
    const realMark = path.join(dir, `hangs-real-${signal}`);
    const keep = path.join(dir, `keep-${signal}.cjs`);
    fs.writeFileSync(
      keep,
      `const fs = require('fs');
const at = process.env.PACIOLI_TEST_AT;
const write = fs.writeFileSync;
if (at)
  fs.writeFileSync = function (file, text, ...more) {
    write.call(this, file, text, ...more);
    if (file === at && JSON.parse(text).step === 'testing') {
      setInterval(() => {}, 1000);
      write.call(this, ${JSON.stringify(realMark)}, 'x');
    }
  };
`
    );
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_OPTIONS: `--require ${keep}`,
    };
    delete env.PACIOLI_TEST_TIMES;
    const run = spawn(
      'sh',
      [
        path.join(ROOT, 'scripts', 'test.sh'),
        '--shards',
        '3',
        fine,
        hangs,
        real,
      ],
      { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let said = '';
    for (const from of [run.stdout, run.stderr])
      from.on(
        'data',
        (b) => (said += String(b).replace(/\u001b\[[0-9;]*m/g, ''))
      );
    const ended = new Promise((resolve) => run.on('close', resolve));
    const ready = () =>
      fs.existsSync(mark) &&
      fs.existsSync(realMark) &&
      /shard \d finished/.test(said);
    for (const end = Date.now() + 90000; !ready() && Date.now() < end; )
      await new Promise((r) => setTimeout(r, 100));
    t.ok(ready(), 'one shard has ended, two hang');
    run.kill(signal);
    t.equal(await ended, 130, 'the run ends with 130');
    for (const what of [
      'a result of the shard that ended',
      'a result before it hangs',
      'a failure before it hangs',
    ])
      t.ok(said.includes(what), `shown: ${what}`);
    const where = `stopped (${signal}) while testing ${real} (file 1 of 1)`;
    t.ok(said.includes(where), where);
    t.equal(
      (said.match(/✖ shard \d stopped/g) ?? []).length,
      4,
      'both that hang are failures, in the results and in the list at the end'
    );
    t.ok(
      /^\s*failing:\s+3$/m.test(said),
      'counted as failed: the failure, and the two that were stopped'
    );
    t.equal(pushGated(said), 'suite has failures', 'never a green suite');
  });

test('the joined TAP of a stopped run: every shard is in it, also one that had not begun', (t) => {
  const green =
    'TAP version 13\n# one\nok 1 fine\n\n1..1\n# tests 1\n# pass  1\n\n# ok\n';
  const j = shards.joinTap([
    { index: 0, shard: { files: ['one'] }, code: 0, signal: null, tap: green },
    {
      index: 1,
      shard: { files: ['two', 'three'] },
      code: null,
      signal: null,
      stopped: 'SIGTERM',
      began: true,
      tap: 'TAP version 13\n# two\nok 1 so far\n',
      at: { step: 'testing', file: 'three' },
    },
    {
      index: 2,
      shard: { files: ['four'] },
      code: null,
      signal: null,
      stopped: 'SIGTERM',
      began: false,
      tap: '',
    },
  ]);
  t.deepEqual([j.failed, j.crashed], [2, 0], 'two failing, no crash');
  for (const line of [
    'ok 1 fine',
    'ok 2 so far',
    'not ok 3 shard 2 stopped (SIGTERM) while testing three (file 2 of 2)',
    'not ok 4 shard 3 had not begun when the run was stopped (SIGTERM)',
    '1..4',
  ])
    t.ok(j.text.split('\n').includes(line), line);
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

test('test.sh: a shard that dies names the file it was in', (t) => {
  // A spec of the repo, killed as it starts loading or testing.
  const file = 'tests/testArabicLocaleFormatting.spec.ts';
  for (const step of ['loading', 'testing']) {
    const kill = path.join(dir, `kill-${step}.cjs`);
    fs.writeFileSync(
      kill,
      `const fs = require('fs');
const at = process.env.PACIOLI_TEST_AT;
const write = fs.writeFileSync;
if (at)
  fs.writeFileSync = function (file, text, ...more) {
    write.call(this, file, text, ...more);
    if (file === at && JSON.parse(text).step === '${step}')
      process.kill(process.pid, 'SIGKILL');
  };
`
    );
    const out = testSh(['--shards', '1', '--part', '1/1', file], undefined, {
      NODE_OPTIONS: `--require ${kill}`,
    });
    t.equal(out.status, 1, 'exit 1');
    t.ok(
      out.stdout.includes(`while ${step} ${file} (file 1 of 1)`),
      /✖ .*crashed.*/.exec(out.stdout)?.[0] ?? out.stderr.slice(-300)
    );
  }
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
      // Task ci1: the floor is git's tracked specs; a default pattern
      // that reaches one file misses the rest. (One that can't reach this
      // spec: were the floor off, the copy mustn't run it again.)
      .replace(
        "set -- './**/tests/**/*.spec.ts'",
        "set -- './tests/testRunner*.spec.ts'"
      )
  );
  const floor = testSh([], copy);
  t.deepEqual(
    [
      floor.status,
      /but git tracks \d+: \d+ not matched/.test(floor.stderr),
      /type-checking/.test(floor.stdout),
      /shards/.test(floor.stderr),
    ],
    [1, true, false, false],
    'below the floor: exit 1, before the type-check and the shards'
  );
  t.end();
});

test('ci2: test.sh --part runs one part; the parts together are the whole', (t) => {
  const files = ['a', 'b', 'c', 'd', 'e'].map((n) =>
    spec(
      `part-${n}.spec.ts`,
      `test('part ${n}', (t) => { t.pass(); t.pass(); t.end(); });`
    )
  );
  const ran = ['1/2', '2/2'].map((part) => {
    const { status, stdout } = testSh(['--part', part, ...files]);
    t.equal(status, 0, `part ${part} is green`);
    return ['a', 'b', 'c', 'd', 'e'].filter((n) =>
      new RegExp(`^ *part ${n}$`, 'm').test(stdout)
    );
  });
  t.ok(
    ran.every((r) => r.length),
    'neither is empty'
  );
  t.deepEqual(ran.flat().sort(), ['a', 'b', 'c', 'd', 'e'], 'each file once');
  const empty = testSh([`--part=3/3`, ...files.slice(0, 2)]);
  t.equal(empty.status, 1, 'a part without files fails');
  t.match(empty.stderr, /part 3\/3 has no spec file/);
  for (const wrong of ['', '0/3', '4/3', '1', '1/', '/3', 'a/3', '1/3/3'])
    t.match(
      testSh([`--part=${wrong}`, files[0]]).stderr,
      /--part must be like 1\/3/,
      `refused: "${wrong}"`
    );
  t.end();
});

test('test.sh --no-gallery: the drawing left out, and said last', (t) => {
  // These sources as they are, committed or not: a commit on no branch.
  const git = (...args: string[]) =>
    spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const base = git('stash', 'create') || git('rev-parse', 'HEAD');
  const DRAWS = 'ui/tests/testGalleryPages1.spec.ts';
  const good = spec(
    'with a space.spec.ts',
    "test('not the gallery', (t) => { t.pass(); t.end(); });"
  );
  const bad = spec(
    'red.spec.ts',
    "test('red', (t) => { t.fail('red'); t.end(); });"
  );
  const last = (out: string) => out.trim().split('\n').at(-1) ?? '';
  for (const shards of [[], ['--shards=2']]) {
    const said = shards.join('') || 'one process';
    const out = testSh([...shards, `--no-gallery=${base}`, good, good, DRAWS]);
    t.equal(out.status, 0, `${said}: ${out.stderr.slice(0, 300)}`);
    t.match(out.stdout, /not the gallery/, 'the rest runs');
    t.notOk(/part 1 of the pages/.test(out.stdout), 'the drawing doesn’t');
    t.match(last(out.stdout), /^SKIP: this is not a whole run: 1 spec file/);
    t.equal(pushGated(out.stdout), 'SKIP lines', 'push-gated refuses it');
    const red = testSh([...shards, `--no-gallery=${base}`, good, bad, DRAWS]);
    t.equal(red.status, 1, `${said}: a failure stays one`);
    t.match(last(red.stdout), /^SKIP: this is not a whole run/);
  }
  const whole = testSh([`--no-gallery=${base}`, good]);
  t.notOk(/SKIP/.test(whole.stdout), 'nothing was left out: nothing is said');
  for (const [args, why] of [
    [['--no-gallery', good], /needs the commit whose run drew the gallery/],
    [['--no-gallery=', good], /needs the commit whose run drew the gallery/],
    [['--no-gallery=no-such-commit', good], /git can't compare/],
    [[`--no-gallery=${base}`, DRAWS], /leaves no spec file to run/],
  ] as [string[], RegExp][]) {
    const out = testSh(args);
    t.equal(out.status, 1, args[0]);
    t.match(out.stderr, why);
  }
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});

test('the parts do not depend on a machine’s language (task ci2)', (t) => {
  // Files of one weight, by their code units: a language would put a before B.
  const [first, second] = [1, 2].map((i) =>
    shards.partFiles(['tests/a.spec.ts', 'tests/B.spec.ts'], `${i}/2`, {})
  );
  t.deepEqual([first, second], [['tests/B.spec.ts'], ['tests/a.spec.ts']]);
  t.end();
});
