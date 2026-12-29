/**
 * scripts/dailyMacs.js starts the day's macOS runs on master, and leaves out
 * those that a version tag of the same commit has already.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'dailyMacs.js');
type Run = {
  id: number;
  event: string;
  head_branch: string | null;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at?: string;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { FILES, tagsRun } = require(SCRIPT) as {
  FILES: string[];
  tagsRun: (runs: Run[], now: number) => Run | undefined;
};

const NOW = Date.parse('2026-12-30T11:20:00Z');
const ago = (hours: number, from = NOW) =>
  new Date(from - hours * 3600 * 1000).toISOString();
const run = (over: Partial<Run> = {}): Run => ({
  id: 7,
  event: 'push',
  head_branch: 'v0.4.88',
  status: 'completed',
  conclusion: 'success',
  created_at: ago(2),
  ...over,
});

test('daily Macs: which run of a tag makes another one needless', (t) => {
  for (const [what, over, want] of [
    ['green, 2 hours old', {}, true],
    ['green, 19.9 hours old', { created_at: ago(19.9) }, true],
    ['green, 20 hours old', { created_at: ago(20) }, false],
    ['green, some days old', { created_at: ago(90) }, false],
    [
      'old, and started again today',
      { created_at: ago(90), run_started_at: ago(3) },
      true,
    ],
    ['waiting', { status: 'queued', conclusion: null }, true],
    ['running', { status: 'in_progress', conclusion: null }, true],
    [
      'running since yesterday',
      { status: 'in_progress', conclusion: null, created_at: ago(23) },
      true,
    ],
    ['failed', { conclusion: 'failure' }, false],
    ['cancelled', { conclusion: 'cancelled' }, false],
    ['skipped', { conclusion: 'skipped' }, false],
    ['timed out', { conclusion: 'timed_out' }, false],
    ['green on master', { head_branch: 'master' }, false],
    [
      'running on master',
      { head_branch: 'master', status: 'in_progress', conclusion: null },
      false,
    ],
    ['on a branch named/v0.4.88', { head_branch: 'named/v0.4.88' }, false],
    ['without a branch', { head_branch: null }, false],
    ['on the tag, started by hand', { event: 'workflow_dispatch' }, true],
    [
      "a pull request's branch named like a version",
      { event: 'pull_request', head_branch: 'v1.2.3', created_at: ago(1) },
      false,
    ],
    ['a name that only begins so', { head_branch: 'v1.2.3-mine' }, false],
  ] as [string, Partial<Run>, boolean][])
    t.equal(Boolean(tagsRun([run(over)], NOW)), want, what);
  t.equal(tagsRun([], NOW), undefined, 'no run at all');
  t.equal(
    tagsRun([run({ conclusion: 'failure' }), run({ id: 8 })], NOW)?.id,
    8,
    'a failed one, and a green one after it'
  );
  t.end();
});

const SHA = 'a1'.repeat(20);

/** The script with a stand-in for `gh`, which notes each call. */
function start(
  answers: Record<string, Run[] | 'no answer'>,
  { refused = '', env = {} as Record<string, string> } = {}
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-daily-'));
  try {
    const calls = path.join(dir, 'calls');
    const page = path.join(dir, 'page.md');
    fs.writeFileSync(calls, '');
    fs.writeFileSync(
      path.join(dir, 'gh'),
      `#!${process.execPath}
const fs = require('fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n');
const file = /workflows\\/([^/]+)\\//.exec(args.join(' '))[1];
if (args.includes('POST')) {
  if (file === ${JSON.stringify(
    refused
  )}) { console.error('HTTP 403'); process.exit(1); }
} else {
  const runs = (${JSON.stringify(answers)})[file] ?? [];
  if (runs === 'no answer') { console.error('HTTP 502'); process.exit(1); }
  console.log(JSON.stringify({ total_count: runs.length, workflow_runs: runs }));
}
`,
      { mode: 0o755 }
    );
    const done = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      env: {
        PATH: dir,
        GITHUB_REPOSITORY: 'therealtimex/pacioli',
        GITHUB_SHA: SHA,
        GITHUB_STEP_SUMMARY: page,
        ...env,
      },
    });
    const all = fs
      .readFileSync(calls, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as string[]);
    return {
      code: done.status,
      out: done.stdout,
      asked: all.filter((a) => !a.includes('POST')),
      started: all.filter((a) => a.includes('POST')),
      page: fs.existsSync(page) ? fs.readFileSync(page, 'utf8') : '',
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const post = (file: string) => [
  'api',
  '--method',
  'POST',
  `repos/therealtimex/pacioli/actions/workflows/${file}/dispatches`,
  '-f',
  'ref=master',
];

test('daily Macs: what is started on master, and what is said', (t) => {
  const none = start({});
  t.equal(none.code, 0);
  t.deepEqual(none.started, FILES.map(post), 'without a tag: all four');
  t.deepEqual(
    none.asked,
    FILES.map((f) => [
      'api',
      `repos/therealtimex/pacioli/actions/workflows/${f}/runs?head_sha=${SHA}&per_page=100`,
    ]),
    'asked for this commit'
  );

  const recent = ago(2, Date.now());
  const some = start({
    'macos-test-utc.yml': [run({ created_at: recent })],
    'macos-test-vietnam.yml': [
      run({ id: 9, status: 'queued', conclusion: null }),
    ],
    'macos-small.yml': [run({ created_at: recent, conclusion: 'failure' })],
  });
  t.equal(some.code, 0);
  t.deepEqual(
    some.started,
    ['macos-small.yml', 'macos-test-los-angeles.yml'].map(post),
    'one that failed, and one that no tag has'
  );
  for (const said of [
    'macos-test-utc.yml: left out, v0.4.88 has run 7 (green)',
    'macos-test-vietnam.yml: left out, v0.4.88 has run 9 (queued)',
    'macos-small.yml: started on master, no run of a version tag',
  ]) {
    t.ok(some.out.includes(said), said);
    t.ok(some.page.includes(`- ${said}\n`), "and on the run's page");
  }
  t.end();
});

test('daily Macs: when GitHub does not answer, or refuses', (t) => {
  const dumb = start({ 'macos-test-utc.yml': 'no answer' });
  t.equal(dumb.code, 0);
  t.deepEqual(dumb.started, FILES.map(post), 'no answer: started all the same');
  t.ok(/macos-test-utc\.yml: started .*didn't say.*HTTP 502/.test(dumb.out));

  const refused = start({}, { refused: 'macos-small.yml' });
  t.equal(refused.code, 1, 'one not started: the run is red');
  t.equal(refused.started.length, FILES.length, 'the others are started');
  t.ok(refused.out.includes('macos-small.yml: NOT STARTED: HTTP 403'));
  t.ok(refused.page.includes('macos-small.yml: NOT STARTED'));

  for (const env of [
    { GITHUB_SHA: '' },
    { GITHUB_SHA: 'master' },
    { GITHUB_REPOSITORY: 'a/b/../c' },
  ] as Record<string, string>[]) {
    const odd = start({}, { env });
    t.notEqual(odd.code, 0, JSON.stringify(env));
    t.equal(odd.asked.length + odd.started.length, 0, 'nothing asked');
  }
  t.end();
});
