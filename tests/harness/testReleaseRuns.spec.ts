/**
 * Task ci2: scripts/releaseRuns.js says how a release's runs on GitHub stand.
 * What isn't known to have passed is never green.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'releaseRuns.js');
type Job = {
  name: string;
  status: string;
  conclusion: string | null;
  runner_name: string | null;
};
type Run = {
  id: number;
  path: string;
  event: string;
  head_branch: string;
  status: string;
  conclusion: string | null;
  jobs: Job[];
};
type State = { workflow: string; id?: number; state: string; why: string };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { releaseState, remedy } = require(SCRIPT) as {
  releaseState: (
    list: { workflow: string; jobs: string[] }[],
    runs: Run[],
    tags?: string[]
  ) => State[];
  remedy: (state: State, repository: string, ref: string) => string;
};

/** A job as GitHub gives it: one without a machine has no runner. */
const job = (
  name: string,
  conclusion: string | null = 'success',
  runner: string | null = 'GitHub Actions 1'
): Job => ({
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  runner_name: runner,
});
const run = (jobs: Job[], more: Partial<Run> = {}): Run => ({
  id: 1,
  path: '.github/workflows/mac.yml',
  event: 'push',
  head_branch: 'v1',
  status: jobs.every((j) => j.conclusion) ? 'completed' : 'in_progress',
  conclusion: jobs.every((j) => j.conclusion === 'success')
    ? 'success'
    : 'failure',
  jobs,
  ...more,
});
const LISTED = [{ workflow: 'mac.yml', jobs: ['a', 'b'] }];
const of = (...runs: Run[]) => {
  const [{ state, why }] = releaseState(LISTED, runs);
  return `${state}: ${why}`;
};

test('release runs: one run', (t) => {
  const cancelled = { conclusion: 'cancelled' };
  for (const [what, got, want] of [
    ['all passed', of(run([job('a'), job('b')])), 'green: 2 jobs'],
    ['no run', of(), 'missing: no run'],
    ['a listed job is absent', of(run([job('a')])), 'missing: not run: b'],
    [
      'a listed job was skipped',
      of(run([job('a'), job('b', 'skipped', null)], { conclusion: 'success' })),
      'missing: not run: b',
    ],
    ['no job at all', of(run([])), 'missing: not run: a, b'],
    [
      'the file could not be read',
      of(run([], { conclusion: 'startup_failure' })),
      'failed: the run itself: startup_failure',
    ],
    ['one failed', of(run([job('a'), job('b', 'failure')])), 'failed: b'],
    [
      'one failed, another still runs',
      of(run([job('a', null), job('b', 'failure')])),
      'failed: b',
    ],
    [
      'one failed, another was dropped',
      of(run([job('a', 'cancelled', null), job('b', 'timed_out')])),
      'failed: b',
    ],
    [
      'a word GitHub may add later',
      of(run([job('a'), job('b', 'new_word')])),
      'failed: b',
    ],
    [
      'a job that is not listed failed',
      of(run([job('a'), job('b'), job('c', 'failure')])),
      'failed: c',
    ],
    ['one runs', of(run([job('a'), job('b', null)])), 'running: b'],
    [
      'waiting, no job yet',
      of(run([], { status: 'queued', conclusion: null })),
      'running: its jobs start',
    ],
    [
      'the run is still open though its jobs have passed',
      of(run([job('a'), job('b')], { status: 'in_progress' })),
      'running: its jobs start',
    ],
    [
      'no machine came',
      of(run([job('a'), job('b', 'cancelled', '')], cancelled)),
      'dropped: b (no machine came)',
    ],
    [
      'somebody stopped it',
      of(run([job('a'), job('b', 'cancelled')], cancelled)),
      'dropped: b (stopped while it ran)',
    ],
    [
      'the jobs passed, and GitHub says otherwise of the run',
      of(run([job('a'), job('b')], { conclusion: 'failure' })),
      'failed: the run itself: failure',
    ],
  ])
    t.equal(got, want, what);
  t.end();
});

test('release runs: several runs of one file', (t) => {
  const green = run([job('a'), job('b')], { id: 5 });
  const failed = run([job('a'), job('b', 'failure')], { id: 3 });
  const dropped = run([job('a'), job('b', 'cancelled', '')], { id: 7 });
  const running = run([job('a'), job('b', null)], { id: 9 });
  const id = (...runs: Run[]) => {
    const [s] = releaseState(LISTED, runs);
    return `${s.state} ${s.id}`;
  };
  t.equal(id(green, failed), 'failed 3', 'a green one hides no failure');
  t.equal(id(dropped, green), 'green 5', 'a dropped one started anew');
  t.equal(
    id(running, green),
    'running 9',
    'a failed one that was started again may fail again'
  );
  t.equal(id(dropped, running), 'running 9');
  t.equal(
    of({ ...green, event: 'pull_request' }),
    'missing: no run',
    'a pull request tests a merge'
  );
  t.equal(
    of({ ...green, path: '.github/workflows/other-mac.yml' }),
    'missing: no run',
    'another file'
  );
  t.end();
});

test('release runs: of a tagged commit only the runs on its tag', (t) => {
  const tagged = run([job('a'), job('b')], { id: 5 });
  const master = { head_branch: 'master' };
  const id = (tags: string[], ...runs: Run[]) => {
    const [s] = releaseState(LISTED, runs, tags);
    return `${s.state} ${String(s.id)}`;
  };
  const left = run([job('a', 'skipped', null)], {
    id: 6,
    conclusion: 'skipped',
    ...master,
  });
  t.equal(id(['v1'], left, tagged), 'green 5', 'left out on master');
  t.equal(
    id(['v1'], { ...tagged, ...master, id: 6 }),
    'missing undefined',
    'a green run on master stands for no run on the tag'
  );
  const failed = run([job('a'), job('b', 'failure')], { id: 4 });
  t.equal(id(['v1'], tagged, { ...failed, ...master }), 'green 5', 'nightly');
  t.equal(id(['v1'], tagged, failed), 'failed 4', 'failed on the tag');
  t.equal(
    id(['v1'], { ...tagged, event: 'workflow_dispatch' }),
    'green 5',
    'started by hand on the tag'
  );
  t.equal(id(['v0', 'v1'], tagged), 'green 5', 'a commit with two tags');
  t.equal(id([], { ...tagged, ...master }), 'green 5', 'without a tag, all');
  t.equal(
    id([], left),
    'missing 6',
    'a run whose tests were left out is never green'
  );
  t.end();
});

test('release runs: what to type', (t) => {
  const s = (state: string) => ({ workflow: 'mac.yml', id: 7, state, why: '' });
  const again = 'gh run rerun 7 --failed --repo o/r';
  t.equal(remedy(s('dropped'), 'o/r', 'v1'), again);
  t.equal(remedy(s('failed'), 'o/r', 'v1'), again);
  t.equal(
    remedy(s('missing'), 'o/r', 'v1'),
    'just pushed? Wait a minute and ask again. If it is still missing: gh workflow run mac.yml --ref v1 --repo o/r'
  );
  t.ok(remedy(s('missing'), 'o/r', 'a9c920b3').includes('--ref <its tag> '));
  t.equal(remedy(s('green'), 'o/r', 'v1'), '');
  t.equal(remedy(s('running'), 'o/r', 'v1'), '');
  t.end();
});

/** The script itself, with a `git` and a `gh` that answer from files. */
test('release runs: the script and its exit code', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-release-runs-'));
  const list = {
    repository: 'o/r',
    runs: [
      { workflow: 'mac.yml', beforePublishing: false, jobs: ['a', 'b'] },
      { workflow: 'test.yml', beforePublishing: true, jobs: ['a', 'b'] },
    ],
  };
  const put = (name: string, value: unknown) =>
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  const program = (name: string, body: string) =>
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, {
      mode: 0o755,
    });
  program(
    'git',
    `case "$1" in rev-parse) [ "$3" = 'v1^{commit}' ] && echo abc;; show) cat '${dir}/list';; tag) cat '${dir}/tags';; esac`
  );
  // As GitHub does: one item on each page here, and the count of all.
  program(
    'gh',
    `case "$2" in
*runs?head_sha=abc*page=1) cat '${dir}/runs1';;
*runs?head_sha=abc*page=2) cat '${dir}/runs2';;
*/1/jobs?filter=latest*) cat '${dir}/jobs1';;
*/2/jobs?filter=latest*) cat '${dir}/jobs2';;
*) echo "HTTP 404" >&2; exit 1;; esac`
  );
  const ask = (...args: string[]) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const { jobs, ...mac } = run([job('a'), job('b')]);
  const both = { total_count: 2, jobs };
  fs.writeFileSync(path.join(dir, 'tags'), 'v1\n');
  put('list', list);
  put('runs1', { total_count: 2, workflow_runs: [mac] });
  put('runs2', {
    total_count: 2,
    workflow_runs: [{ ...mac, id: 2, path: '.github/workflows/test.yml' }],
  });
  put('jobs1', both);
  put('jobs2', both);

  const green = ask('v1');
  t.equal(green.code, 0, green.err);
  t.ok(green.out.includes('green    mac.yml 1: 2 jobs\n'), green.out);
  t.ok(green.out.endsWith('2 of 2 green\n'));

  fs.writeFileSync(path.join(dir, 'tags'), 'v0\n');
  t.equal(ask('v1').code, 1, 'runs on another ref than the tag');
  fs.writeFileSync(path.join(dir, 'tags'), '');
  t.equal(ask('v1').code, 0, 'a commit without a version tag: every run');
  fs.rmSync(path.join(dir, 'tags'));
  t.equal(ask('v1').code, 2, 'its tags are not known');
  fs.writeFileSync(path.join(dir, 'tags'), 'v1\n');

  put('jobs1', { total_count: 2, jobs: [jobs[0], job('b', 'cancelled', '')] });
  const dropped = ask('v1');
  t.equal(dropped.code, 1, 'one dropped: not green');
  t.ok(dropped.out.includes('gh run rerun 1 --failed --repo o/r'));
  t.ok(dropped.out.endsWith('1 of 2 green\n'), dropped.out);
  const publish = ask('--publish', 'v1');
  t.equal(publish.code, 0, 'what a release waits for is green');
  t.notOk(publish.out.includes('mac.yml'));
  t.ok(publish.out.endsWith('1 of 1 green\n'), publish.out);

  put('runs2', { total_count: 2, workflow_runs: [] });
  const short = ask('v1');
  t.equal(short.code, 2, 'fewer runs than GitHub counts');
  t.ok(short.err.includes('1 of 2 workflow_runs'), short.err);
  put('runs1', { total_count: 0, workflow_runs: [] });
  t.equal(ask('v1').code, 1, 'no run');
  t.equal(ask('v2').code, 2, 'no such commit');
  t.equal(ask().code, 2, 'nothing asked');
  t.equal(ask('--all', 'v1').code, 2, 'an unknown word');
  put('list', { ...list, runs: [] });
  t.equal(ask('v1').code, 2, 'an empty list');
  put('list', list);
  program('gh', 'echo "HTTP 502" >&2; exit 1');
  const down = ask('v1');
  t.equal(down.code, 2, 'no answer');
  t.ok(down.err.includes('HTTP 502'), down.err);
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
