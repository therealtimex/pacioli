/**
 * `yarn rta:check` (Spike 04 / WP2.8) on the synthetic RTA-shaped data in
 * fixtures/rta-synthetic: a CĐSPS and an NKC built from the same made-up
 * entries (with one "Đã ĐK" voucher left out of the CĐSPS), Q3 2026 sales
 * XML, a purchase list and expected.json. Invariants 15–18 must pass; the
 * same command runs locally on RTA's data in ~/.pacioli/rta.
 */
import { spawnSync } from 'child_process';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..', '..');

test('rta:check on synthetic data: invariants 15–18 pass', (t) => {
  const run = spawnSync(
    path.join(ROOT, 'scripts', 'runner.sh'),
    [
      path.join(ROOT, 'scripts', 'rta', 'check.ts'),
      '--dir',
      path.join(__dirname, 'fixtures', 'rta-synthetic'),
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 300_000,
      env: { ...process.env, PACIOLI_AGENT_TOOL_TOKEN: '' },
    }
  );
  const out = `${run.stdout}${run.stderr}`;
  t.equal(run.status, 0, 'exit code 0');
  for (const id of ['15', '16', '17', '18']) {
    t.ok(
      new RegExp(`^\\[${id}\\] .* PASS`, 'm').test(out),
      `invariant ${id} passes`
    );
  }
  t.ok(
    /refused vouchers 1, debit 27182818\.00: equal to the difference/.test(out),
    'the refused voucher explains the journal–trial balance gap'
  );
  t.ok(
    /rounding 4111: -162527036\.5 → -162527037/.test(out),
    'opening roundings are listed'
  );
  if (run.status !== 0) t.comment(out.slice(-3000));
  t.end();
});
