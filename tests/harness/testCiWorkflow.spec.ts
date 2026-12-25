/**
 * Task ci2: .github/workflows/test.yml, read as text (no YAML reader is a
 * dependency). macOS runs in one job, macos-small, what Ubuntu runs in
 * run-month's jobs and ui-build: a country added to one and not to the other
 * fails here. And the parts of the test legs: on each system they are one
 * whole, and every spec file is in exactly one of them.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { trackedSpecs } = require(path.join(
  ROOT,
  'scripts',
  'specFloor.js'
)) as { trackedSpecs: (root: string) => string[] };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { partFiles } = require(path.join(ROOT, 'scripts', 'testShards.js')) as {
  partFiles: (
    files: string[],
    part: string,
    times: Record<string, number>
  ) => string[];
};

const workflow = fs.readFileSync(
  path.join(ROOT, '.github', 'workflows', 'test.yml'),
  'utf8'
);

/** One job's lines, without comments, from its name to the next job's. */
function job(name: string): string {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n') + 7);
  const lines = jobs.split('\n').filter((l) => !/^\s*#/.test(l));
  const from = lines.indexOf(`  ${name}:`);
  if (from < 0) return '';
  const next = lines.findIndex((l, i) => i > from && /^ {2}\S/.test(l));
  return lines.slice(from, next < 0 ? undefined : next).join('\n');
}
/** A job's steps, each from its `- name:`. */
const stepsOf = (text: string) => text.split(/^ {6}(?=- )/m).slice(1);
const all = (text: string, re: RegExp) =>
  [...text.matchAll(re)].map((m) => m.slice(1).join(' | ')).sort();

test('ci: the macOS job runs every month that Ubuntu runs', (t) => {
  const ubuntu = all(
    job('run-month'),
    /- country: '([^']+)'\n +tz: '([^']+)'\n +compare: '([^']+)'/g
  );
  const listed = /country: \[([^\]]+)\]/.exec(job('run-month'))?.[1] ?? '';
  t.deepEqual(
    ubuntu.map((m) => m.split(' | ')[0]),
    all(listed, /'([^']+)'/g),
    'each country has its two time zones'
  );
  const macos = all(
    job('macos-small'),
    /TZ: (\S+)\n +run: >-\n +node tests\/invariants\/run-month\.mjs\n +--country "([^"]+)"\n +--compare-tz "([^"]+)"/g
  ).map((m) => {
    const [tz, country, compare] = m.split(' | ');
    return [country, tz, compare].join(' | ');
  });
  t.deepEqual(macos.sort(), ubuntu, 'the same countries and time zones');
  t.ok(macos.length >= 3, `${macos.length} months`);
  const ports = all(job('macos-small'), /--port (\d+)/g);
  t.equal(new Set(ports).size, macos.length, 'each on a port of its own');
  t.end();
});

test('ci: a step of the macOS job runs also when an earlier one failed', (t) => {
  const steps = stepsOf(job('macos-small'));
  const checks = steps.filter((s) => /^ +run: /m.test(s) && !/id: /.test(s));
  t.equal(checks.length, 4, 'three months and the build');
  for (const s of checks)
    t.ok(
      s.includes(
        "if: ${{ !cancelled() && steps.install.outcome == 'success' }}"
      ),
      s.split('\n')[0]
    );
  t.ok(checks.some((s) => s.includes('run: yarn ui:build')));
  t.ok(job('ui-build').includes('run: yarn ui:build'));
  t.end();
});

test('ci: which jobs take a Mac, and when', (t) => {
  t.deepEqual(
    [
      'plan',
      'test',
      'typecheck',
      'run-month',
      'ui-build',
      'macos-small',
    ].filter((name) => job(name).includes('macos-latest')),
    ['test', 'macos-small']
  );
  t.ok(
    job('macos-small').includes("if: ${{ needs.plan.outputs.full == 'true' }}"),
    'the small job in a full run only'
  );
  t.notOk(/continue-on-error/.test(job('macos-small')), 'no failure hidden');
  t.end();
});

/** The parts a system runs: the matrix's, less those it excludes. */
function partsOn(os: string) {
  const text = job('test');
  const listed = /^ +part: \[([^\]]+)\]/m.exec(text)?.[1] ?? '';
  const out = all(text, /- os: (\S+)\n +part: '([^']+)'/g);
  return all(listed, /'([^']+)'/g).filter((p) => !out.includes(`${os} | ${p}`));
}

test('ci: on each system the test parts are one whole, each spec in one', (t) => {
  t.ok(job('test').includes('run: yarn test --part ${{ matrix.part }}\n'));
  const times = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'tests', 'shardTimes.json'), 'utf8')
  ) as Record<string, number>;
  // One that has no time yet, as a file added later.
  const specs = [...trackedSpecs(ROOT), 'ui/tests/testAddedLater.spec.ts'];
  t.ok(specs.length > 1000, `${specs.length} spec files`);
  for (const [os, count] of [
    ['ubuntu-latest', 3],
    ['macos-latest', 1],
  ] as [string, number][]) {
    const parts = partsOn(os);
    t.deepEqual(
      parts,
      Array.from({ length: count }, (_, i) => `${i + 1}/${count}`),
      `${os}: every part, once`
    );
    const files = parts.map((p) => partFiles(specs, p, times));
    t.ok(
      files.every((f) => f.length),
      `${os}: ${files.map((f) => f.length).join(' + ')} files`
    );
    t.deepEqual(
      files.flat().sort(),
      [...specs].sort(),
      `${os}: each file once`
    );
  }
  // No part is left out in one time zone alone.
  t.notOk(/tz: \S+\n +part:|part: \S+\n +tz:/.test(job('test')));
  t.end();
});
