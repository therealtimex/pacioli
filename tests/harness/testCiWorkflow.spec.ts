/**
 * Task ci2: .github/workflows/test.yml, read as text (no YAML reader is a
 * dependency). macOS runs in one job, macos-small, what Ubuntu runs in
 * run-month's jobs and ui-build: a country added to one and not to the other
 * fails here.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';

const workflow = fs.readFileSync(
  path.join(__dirname, '..', '..', '.github', 'workflows', 'test.yml'),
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
