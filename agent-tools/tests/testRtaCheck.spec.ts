/**
 * `yarn rta:check` (Spike 04 / WP2.8) on the synthetic RTA-shaped data in
 * fixtures/rta-synthetic: a CĐSPS and an NKC built from the same made-up
 * entries (with one "Đã ĐK" voucher left out of the CĐSPS), Q3 2026 sales
 * XML, a purchase list and expected.json. Invariants 15–18 must pass; the
 * same command runs locally on RTA's data in ~/.pacioli/rta.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';

const ROOT = path.join(__dirname, '..', '..');
const SYNTHETIC = path.join(__dirname, 'fixtures', 'rta-synthetic');
const CDSPS = path.join('derived', 'cdsps-2025.csv');
const NKC = path.join(
  'source',
  '2025-yearend',
  '2025',
  'NKC-2025-synthetic.csv'
);

function check(dir: string, ...extra: string[]) {
  const run = spawnSync(
    path.join(ROOT, 'scripts', 'runner.sh'),
    [path.join(ROOT, 'scripts', 'rta', 'check.ts'), '--dir', dir, ...extra],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 300_000,
      env: { ...process.env, PACIOLI_AGENT_TOOL_TOKEN: '' },
    }
  );
  return { status: run.status, out: `${run.stdout}${run.stderr}` };
}

/** A copy of the synthetic data with one file changed. */
function mutated(file: string, edit: (text: string) => string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-check-test-'));
  fs.cpSync(SYNTHETIC, dir, { recursive: true });
  const target = path.join(dir, file);
  const before = fs.readFileSync(target, 'utf8');
  const after = edit(before);
  if (after === before) throw new Error(`the edit did not change ${file}`);
  fs.writeFileSync(target, after);
  return dir;
}

test('rta:check on synthetic data: invariants 15–18 pass', (t) => {
  const run = check(SYNTHETIC, '--sales-account', '51131');
  const out = run.out;
  t.equal(run.status, 0, 'exit code 0');
  for (const id of ['15', '16', '17', '18']) {
    t.ok(
      new RegExp(`^\\[${id}\\] .* PASS`, 'm').test(out),
      `invariant ${id} passes`
    );
  }
  t.ok(
    /refused vouchers 1, debit 27182818: equal to the difference/.test(out),
    'the refused voucher explains the journal–trial balance gap'
  );
  t.ok(
    /rounding 4111: -162527036\.5 → -162527037/.test(out),
    'opening roundings are listed'
  );
  t.ok(
    /^\[17\] .* PASS  3 sales \(to 51131\), 4 purchase invoices \(to 64227\), 1 converted on the list, 0 refused$/m.test(
      out
    ),
    'invariant 17: sales to the leaf given, the USD row converted on the list, nothing refused'
  );
  t.ok(
    /converted on the list 1K26TBB-4711: USD 1,23 USD at 25\.477 VND\/USD, booked at 28657 \+ VAT 2866/.test(
      out
    ),
    'the converted row is printed with what the list states'
  );
  if (run.status !== 0) t.comment(out.slice(-3000));
  t.end();
});

test('rta:check: 5113 with sub-accounts needs --sales-account', (t) => {
  const { status, out } = check(SYNTHETIC, '--only', '15,17');
  t.equal(status, 1, 'exit code 1');
  t.ok(
    /^\[17\] .* FAIL  VALIDATION_ERROR: .*5113.* is a group/m.test(out),
    'the default 5113 is a group here: a FAIL line naming it'
  );
  t.notOk(/^\s+at /m.test(out), 'no stack trace');
  t.end();
});

test('rta:check: a trial balance whose sides differ is a FAIL line, not a crash', (t) => {
  // One side only: 1,000 more closing debit on 111 and 1111.
  const dir = mutated(CDSPS, (text) =>
    text
      .replace(/^(111,Tiền mặt,.*),7434796,0$/m, '$1,7435796,0')
      .replace(/^(1111,Tiền Việt Nam,.*),7434796,0$/m, '$1,7435796,0')
  );
  try {
    const { status, out } = check(dir, '--only', '15,16');
    t.equal(status, 1, 'exit code 1');
    t.ok(
      /^\[15\] .* FAIL  VALIDATION_ERROR: /m.test(out),
      'invariant 15 FAILs with the refusal'
    );
    t.ok(
      /^\[16\] .* FAIL /m.test(out),
      'invariant 16 (opened from the unchanged opening columns) FAILs on the closing difference'
    );
    t.ok(
      /^rta:check: 15 FAIL, 16 FAIL$/m.test(out),
      'the summary line is printed'
    );
    t.notOk(/^\s+at /m.test(out), 'no stack trace');
    if (status !== 1) t.comment(out.slice(-3000));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});

test('rta:check: spreadsheet float noise is not printed', (t) => {
  const dir = mutated(NKC, (text) =>
    text
      .replace(/,27182818,$/m, ',27182818.000000004,')
      .replace(/,,27182818$/m, ',,27182818.000000004')
  );
  try {
    const { status, out } = check(dir, '--only', '15,16');
    t.equal(status, 0, 'exit code 0');
    t.ok(
      /refused vouchers 1, debit 27182818: equal to the difference/.test(out),
      'the refused total is printed as the source shows it'
    );
    t.ok(
      /^\s+refused 2025-04-16 .* 27182818$/m.test(out),
      'the refused voucher too'
    );
    t.notOk(/27182818\.0/.test(out), 'no float noise');
    if (status !== 0) t.comment(out.slice(-3000));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});
