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
      env: {
        ...process.env,
        PACIOLI_AGENT_TOOL_TOKEN: '',
        // brief 10 H3a (agent r194): the CLI without ts-node's type check
        // on each start (tsc checks it once per round; core r103 sets the
        // same in runner.sh).
        TS_NODE_TRANSPILE_ONLY: 'true',
      },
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
    /^\[16\] .* PASS  .*get_trial_balance_tt133 \d+ rows equal to the ledger/m.test(
      out
    ),
    'invariant 16: get_trial_balance_tt133 agrees with the ledger (Spike 05)'
  );
  t.ok(
    /refused vouchers 1, debit 27182818: equal to the difference/.test(out),
    'the refused voucher explains the journal–trial balance gap'
  );
  t.ok(
    /rounding 4111: -170627036\.5 → -170627037/.test(out),
    'opening roundings are listed'
  );
  t.ok(
    /^\[17\] .* PASS  3 sales \(to 51131\), 5 purchase invoices \(to 64227\), 2 converted on the list, 0 refused, get_vat_invoice_list and get_trial_balance_tt133 agree$/m.test(
      out
    ),
    'invariant 17: sales to the leaf given, the USD and EUR rows converted on the list, nothing refused'
  );
  t.ok(
    /converted on the list 1K26TBB-4711: USD 1,23 USD at 25\.477 VND\/USD, booked at 31337 \+ VAT 3057/.test(
      out
    ),
    'the converted row is printed with what the list states'
  );
  t.ok(
    /converted on the list 1K26TBB-4790: EUR 1,25 EUR at 27\.000 VND\/EUR, booked at 33750 \+ VAT 3510/.test(
      out
    ),
    'the EUR fee posts its printed VAT through its basis (0.13 EUR × 27000), not round(net × 10%) = 3375'
  );
  t.ok(
    /^\[15\] .* PASS .* 2 foreign-currency accounts: opening faithful to the FX file, its VND checked against CĐSPS; exchange accounts: 515-08 \/ 635-08$/m.test(
      out
    ),
    'invariant 15: the opening faithful to the FX file, its VND checked against CĐSPS; 515-08 / 635-08 set'
  );
  t.ok(
    /^\s+1122-01 USD: opening 618\.47 USD, FX file 618\.47 \(fidelity to the file\); opening VND 15707964 from CĐSPS, FX file 15707963\.55 \(independent check\)$/m.test(
      out
    ) &&
      /^\s+1122-02 EUR: opening 300 EUR, FX file 300 \(fidelity to the file\); opening VND 8100000 from CĐSPS, FX file 8100000 \(independent check\)$/m.test(
        out
      ),
    'each foreign balance after the opening equals the file'
  );
  t.ok(
    /^\[16\] .* PASS .* 3 lines on foreign-currency accounts as fxAdjustment \(opening 2, NKC 1; VND only, foreign balances untouched\)/m.test(
      out
    ),
    'invariant 16: the fxAdjustment lines are counted'
  );
  if (run.status !== 0) t.comment(out.slice(-3000));
  t.end();
});

test('rta:check: whose sales the folder holds (issue 339)', (t) => {
  const OWN = '9900000999';
  const args = ['--sales-account', '51131', '--only', '15,16,17'];
  const unknown = mutated('expected.json', (text) =>
    text.replace(`"sellerTaxId": "${OWN}",`, '')
  );
  t.ok(
    /^\[17\] .* FAIL .*sellerTaxId: .*tax code/m.test(
      check(unknown, ...args).out
    ),
    'not said: asked for, not taken from the files'
  );
  const said = check(unknown, ...args, '--seller-tax-id', OWN);
  t.ok(/^\[17\] .* PASS/m.test(said.out), 'said as an option');
  const other = mutated(
    path.join('source', '2026', 'einvoice', '1C26TXX_0000001.xml'),
    (text) => text.replace(`<MST>${OWN}</MST>`, '<MST>0109990009</MST>')
  );
  const refused = check(other, ...args);
  t.ok(
    refused.status !== 0 && /not-our-invoice/.test(refused.out),
    'another seller’s file: refused, and listed'
  );
  t.end();
});

test('rta:check: the FX file is checked against CĐSPS', (t) => {
  const FX = path.join('derived', 'fx-opening-2026.json');
  // The file's VND balance must be CĐSPS's: 1 đồng more is a FAIL.
  const wrong = mutated(FX, (text) =>
    text.replace('"vnd": 8100000', '"vnd": 8100001')
  );
  const missing = mutated(FX, (text) => {
    const fx = JSON.parse(text);
    delete fx.accounts['1122-02'];
    return JSON.stringify(fx);
  });
  try {
    const a = check(wrong, '--only', '15');
    t.equal(a.status, 1, 'exit code 1');
    t.ok(
      /^\[15\] .* FAIL /m.test(a.out) &&
        /^\s+1122-02 EUR: .*FX file 8100001 \(independent check\): the FX file's VND differs from CĐSPS$/m.test(
          a.out
        ),
      "the FX file's VND differs from CĐSPS: the independent check fails"
    );
    // 1122-02 is then not a foreign-currency account in the chart: its
    // opening is plain VND, and the file no longer names it.
    const b = check(missing, '--only', '15');
    t.equal(b.status, 0, 'only the accounts the file names are foreign');
    t.ok(/1 foreign-currency accounts: opening faithful/.test(b.out));
  } finally {
    fs.rmSync(wrong, { recursive: true, force: true });
    fs.rmSync(missing, { recursive: true, force: true });
  }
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
      .replace(/^(111,Tiền mặt,.*),7433796,0$/m, '$1,7434796,0')
      .replace(/^(1111,Tiền Việt Nam,.*),7433796,0$/m, '$1,7434796,0')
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
