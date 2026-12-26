/**
 * Pacioli: scripts/test.sh's spec floor.
 *
 * Task ci1: the floor is read from git (scripts/specFloor.js), not the
 * hand-edited MIN_SPEC_FILES every change that added a spec had to raise
 * (each merge touched that one line). Pinned here, in a throwaway git
 * repository:
 * - every tracked spec matched: it passes, and says how many;
 * - a pattern that silently matches fewer files (verifier-2 r84 note 1's
 *   concern, #55's moved folder or `**` read as `*`): exit 1, naming them;
 * - a spec deleted in the change (from disk, or with `git rm`) lowers the
 *   floor by itself; a committed new spec raises it;
 * - outside a git checkout it stops, saying so: never silently off;
 * - a spec where no run looks for it: exit 1, naming it;
 * - scripts/test.sh has no hand-edited floor left, and calls this one.
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..');
const FLOOR = path.join(ROOT, 'scripts', 'specFloor.js');
const ALL = './**/tests/**/*.spec.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-floor-'));
const repo = path.join(dir, 'repo');

function git(...args: string[]) {
  return execFileSync('git', args, {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'floor',
      GIT_AUTHOR_EMAIL: 'floor@example.com',
      GIT_COMMITTER_NAME: 'floor',
      GIT_COMMITTER_EMAIL: 'floor@example.com',
    },
  });
}

function put(file: string) {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), '// a spec\n');
}

function floor(cwd: string, ...patterns: string[]) {
  const out = spawnSync(process.execPath, [FLOOR, ...patterns], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
  });
  return { status: out.status, stdout: out.stdout, stderr: out.stderr };
}

test('specFloor: set up a git repository with three specs', (t) => {
  fs.mkdirSync(repo);
  git('init', '-q');
  put('tests/testA.spec.ts');
  put('pkg/tests/testB.spec.ts');
  put('pkg/tests/deep/testC.spec.ts');
  put('tests/helper.ts');
  git('add', '-A');
  git('commit', '-q', '-m', 'specs');
  t.pass('three tracked specs and a helper');
  t.end();
});

test('specFloor: every tracked spec matched passes, and says how many', (t) => {
  const out = floor(repo, ALL);
  t.deepEqual(
    [out.status, out.stdout.trim()],
    [0, '3 matched, 3 tracked'],
    'exit 0: 3 matched, 3 tracked'
  );
  t.end();
});

test('specFloor: a pattern that matches fewer files stops, naming them', (t) => {
  const out = floor(repo, './**/tests/*.spec.ts');
  t.deepEqual(
    [out.status, out.stderr.trim()],
    [
      1,
      'scripts/test.sh: 2 spec files matched, but git tracks 3: 1 not matched (pkg/tests/deep/testC.spec.ts)',
    ],
    'one level only: the deeper spec is named'
  );
  const none = floor(repo, './tests/*.spec.ts');
  t.equal(none.status, 1, 'a moved folder: exit 1');
  t.ok(
    /1 spec files matched, but git tracks 3: 2 not matched \(pkg\/tests\/deep\/testC\.spec\.ts, pkg\/tests\/testB\.spec\.ts\)/.test(
      none.stderr
    ),
    none.stderr
  );
  t.end();
});

test('specFloor: a deleted spec lowers the floor; a committed new one raises it', (t) => {
  fs.renameSync(
    path.join(repo, 'pkg/tests/deep/testC.spec.ts'),
    path.join(dir, 'C.bak')
  );
  t.equal(
    floor(repo, './**/tests/*.spec.ts').status,
    0,
    'deleted on disk, not yet committed: passes'
  );
  git('rm', '-q', '--cached', 'pkg/tests/deep/testC.spec.ts');
  git('commit', '-q', '-m', 'drop C');
  t.deepEqual(
    [floor(repo, ALL).status, floor(repo, ALL).stdout.trim()],
    [0, '2 matched, 2 tracked'],
    'deleted in a commit: 2 tracked'
  );
  put('pkg/tests/deep/testD.spec.ts');
  t.equal(
    floor(repo, './**/tests/*.spec.ts').status,
    0,
    'a new spec counts once git tracks it'
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'add D');
  const out = floor(repo, './**/tests/*.spec.ts');
  t.deepEqual(
    [
      out.status,
      /git tracks 3: 1 not matched \(pkg\/tests\/deep\/testD\.spec\.ts\)/.test(
        out.stderr
      ),
    ],
    [1, true],
    'committed: the floor is 3, and the narrow pattern misses it'
  );
  t.end();
});

test('specFloor: a spec that no run looks for stops, naming it', (t) => {
  for (const stray of [
    'src/notInTests.spec.ts',
    'pkg/tests.spec.ts',
    'tests/testE.spec.js',
  ]) {
    put(stray);
    t.equal(floor(repo, ALL).status, 0, 'git doesn’t track it yet');
    git('add', '-A');
    const out = floor(repo, ALL);
    t.deepEqual(
      [out.status, out.stderr.trim()],
      [
        1,
        `scripts/test.sh: nothing runs ${stray}: move it into a tests/ folder, named .spec.ts`,
      ],
      stray
    );
    git('rm', '-q', '-f', stray);
  }
  t.equal(floor(repo, ALL).status, 0, 'gone: passes');
  t.end();
});

test('specFloor: outside a git checkout it stops, saying so', (t) => {
  const bare = path.join(dir, 'not-a-repo');
  fs.mkdirSync(bare);
  const out = floor(bare, ALL);
  t.deepEqual(
    [
      out.status,
      /the spec floor reads git's tracked files, and git couldn't list them/.test(
        out.stderr
      ),
    ],
    [1, true],
    out.stderr
  );
  t.end();
});

test("specFloor: this repository's full pattern matches every tracked spec", (t) => {
  const out = floor(ROOT, ALL);
  t.equal(out.status, 0, `exit 0 ${out.stderr}`.trim());
  t.ok(
    /^(\d+) matched, \1 tracked$/.test(out.stdout.trim()),
    out.stdout.trim()
  );
  t.end();
});

test('scripts/test.sh: no hand-edited floor; the full run calls specFloor', (t) => {
  const sh = fs.readFileSync(path.join(ROOT, 'scripts', 'test.sh'), 'utf8');
  t.notOk(/^\s*MIN_SPEC_FILES=/m.test(sh), 'no MIN_SPEC_FILES line to raise');
  t.ok(
    /node \.\/scripts\/specFloor\.js "\$@"/.test(sh),
    'the default run checks the floor'
  );
  t.end();
});

test('specFloor: cleanup', (t) => {
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
