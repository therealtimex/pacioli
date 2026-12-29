/**
 * Issue 223: a resident's wages from the 2026 tax period are taxed on Law
 * 109/2025/QH15's five brackets (Art. 9(2), read in the signed text,
 * Công báo số 37, 22-01-2026, p. 37; from the 2026 tax period: Art. 29(2),
 * p. 44), not the 2007 law's seven (Art. 22). A synthetic TT133 company
 * (rule 9: every code and amount is made up).
 *
 * Each case is a resident with no insurance and no dependant, so the
 * assessable income is gross − the personal deduction (11,000,000 to
 * 2025-12-31, 15,500,000 from 2026-01-01). Every tax below is a hand
 * calculation from the tables:
 *
 *   2026 on (a month): to 10M 5%; 10–30M 10%; 30–60M 20%; 60–100M 30%;
 *   above 35%. Tax at each top: 500,000; 2,500,000; 8,500,000; 20,500,000.
 *   To 2025-12-31: to 5M 5%; 5–10M 10%; 10–18M 15%; 18–32M 20%; 32–52M 25%;
 *   52–80M 30%; above 35%. Tax at each top: 250,000; 750,000; 1,950,000;
 *   4,750,000; 9,750,000; 18,150,000.
 *
 * Each boundary b is read at b − 1,000, b and b + 1,000, so the rate below
 * and above it shows in the last digits.
 */
import { paydayOf } from '../payroll/paymentDay';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { calculateVnPayroll } from '../payroll/vnPayroll';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

/** [assessable income, tax to 2025-12-31, tax from 2026-01-01]. */
const AT_NEW_BOUNDARIES: [number, string, string][] = [
  // 10M: old 750,000 (5M at 5% + 5M at 10%); new top of bracket 1.
  [9_999_000, '749900', '499950'],
  [10_000_000, '750000', '500000'],
  [10_001_000, '750150', '500100'],
  // 30M: old 1,950,000 + 12M × 20% = 4,350,000; new top of bracket 2.
  [29_999_000, '4349800', '2499900'],
  [30_000_000, '4350000', '2500000'],
  [30_001_000, '4350200', '2500200'],
  // 60M: old 9,750,000 + 8M × 30% = 12,150,000; new top of bracket 3.
  [59_999_000, '12149700', '8499800'],
  [60_000_000, '12150000', '8500000'],
  [60_001_000, '12150300', '8500300'],
  // 100M: old 18,150,000 + 20M × 35% = 25,150,000; new top of bracket 4.
  [99_999_000, '25149650', '20499700'],
  [100_000_000, '25150000', '20500000'],
  [100_001_000, '25150350', '20500350'],
];

/** The 2007 law's tops, both sides of the date. */
const AT_OLD_BOUNDARIES: [number, string, string][] = [
  [4_999_000, '249950', '249950'],
  [5_000_000, '250000', '250000'],
  // new: 5,001,000 still in bracket 1 at 5%.
  [5_001_000, '250100', '250050'],
  // 18M: new 500,000 + 8M × 10% = 1,300,000.
  [17_999_000, '1949850', '1299900'],
  [18_000_000, '1950000', '1300000'],
  [18_001_000, '1950200', '1300100'],
  // 32M: new 2,500,000 + 2M × 20% = 2,900,000.
  [31_999_000, '4749800', '2899800'],
  [32_000_000, '4750000', '2900000'],
  [32_001_000, '4750250', '2900200'],
  // 52M: new 2,500,000 + 22M × 20% = 6,900,000.
  [51_999_000, '9749750', '6899800'],
  [52_000_000, '9750000', '6900000'],
  [52_001_000, '9750300', '6900200'],
  // 80M: new 8,500,000 + 20M × 30% = 14,500,000.
  [79_999_000, '18149700', '14499700'],
  [80_000_000, '18150000', '14500000'],
  [80_001_000, '18150350', '14500300'],
];

const DEDUCTION = { '2025-12-31': 11_000_000, '2026-01-01': 15_500_000 };
const employee = (code: string, assessable: number, deduction: number) => ({
  code,
  grossPay: String(assessable + deduction),
  insuranceSalary: '0',
  dependants: 0,
});
const codeOf = (i: number) => `B${String(i + 1).padStart(2, '0')}`;

/** December 2025's pay, paid on the day given. */
function december(
  payrollDate: keyof typeof DEDUCTION,
  cases: [number, string, string][]
) {
  const out = calculateVnPayroll({
    period: '2025-12',
    payrollDate,
    region: 'I',
    employees: cases.map(([a], i) =>
      employee(codeOf(i), a, DEDUCTION[payrollDate])
    ),
  } as Any);
  if (!out.ok) throw new Error(JSON.stringify(out.issues));
  return out.run as Any;
}

for (const [label, cases] of [
  ['the new law’s boundaries', AT_NEW_BOUNDARIES],
  ['the 2007 law’s boundaries', AT_OLD_BOUNDARIES],
] as const) {
  test(`${label}: paid 31 December 2025 on the old table, 1 January 2026 on the new`, (t) => {
    const before = december('2025-12-31', cases);
    const after = december('2026-01-01', cases);
    cases.forEach(([assessable, old, now], i) => {
      const a = before.rows[i];
      const b = after.rows[i];
      t.equal(a.assessableIncome, String(assessable), `${a.code} assessable`);
      t.equal(b.assessableIncome, String(assessable), `${b.code} assessable`);
      t.equal(a.amounts.pit, old, `${assessable}: ${old} on 2025-12-31`);
      t.equal(b.amounts.pit, now, `${assessable}: ${now} on 2026-01-01`);
    });
    t.end();
  });
}

test('each run names the table it used, and stays a preview', (t) => {
  const before = december('2025-12-31', AT_NEW_BOUNDARIES);
  const after = december('2026-01-01', AT_NEW_BOUNDARIES);
  const was = before.rules.incomeTaxBrackets;
  const now = after.rules.incomeTaxBrackets;
  t.equal(was.from, '2009-01-01');
  t.equal(was.value.length, 7, 'seven brackets to 2025-12-31');
  t.ok(/Điều 22/.test(was.source), 'the 2007 law, Art. 22');
  t.ok(
    /109\/2025\/QH15, Điều 29 khoản 3/.test(was.source),
    'and where it ends'
  );
  t.equal(now.from, '2026-01-01');
  t.deepEqual(
    now.value,
    [
      { upTo: 10_000_000, rate: 0.05 },
      { upTo: 30_000_000, rate: 0.1 },
      { upTo: 60_000_000, rate: 0.2 },
      { upTo: 100_000_000, rate: 0.3 },
      { upTo: null, rate: 0.35 },
    ],
    'five brackets from 2026-01-01'
  );
  t.ok(
    /109\/2025\/QH15, Điều 9 khoản 2.*Điều 29 khoản 2/.test(now.source),
    'Law 109/2025 Art. 9(2), from the 2026 tax period (Art. 29(2))'
  );
  t.equal(now.pendingReview, null, 'read in the law: no longer pending');
  t.equal(was.pendingReview, null);
  const deduction = after.rules.familyDeductions;
  t.ok(/109\/2025\/QH15, Điều 10 khoản 1/.test(deduction.source));
  t.equal(deduction.pendingReview, null);
  for (const r of [before, after]) {
    t.equal(r.status, 'preview', 'still a preview');
    t.ok(/xem trước/.test(r.statusNote), 'with the review note');
  }
  t.end();
});

/**
 * The forms from a run on the new table: the twelve people at the new
 * boundaries, paid in January and in July 2026 (deduction 15,500,000).
 *   tax a run: 1,500,050 + 7,500,100 + 25,500,100 + 61,500,050 = 96,000,300
 *   assessable a run: 3 × (10 + 30 + 60 + 100)M = 600,000,000
 *   taxable income a run: 600,000,000 + 12 × 15,500,000 = 786,000,000
 */
const runOf = (period: string) => ({
  period,
  payrollDate: paydayOf(period, { day: 31, of: 'same' }),
  region: 'I',
  employees: AT_NEW_BOUNDARIES.map(([a], i) =>
    employee(codeOf(i), a, 15_500_000)
  ),
});
const ind = (r: Any): Record<string, string | number> =>
  Object.fromEntries(r.indicators.map((i: Any) => [i.id, i.value]));

test('05/KK-TNCN 2026-Q3 from the July run: the new table’s figures', async (t) => {
  const r = await run('get_pit_return', {
    period: '2026-Q3',
    runs: [runOf('2026-07')],
  });
  t.deepEqual(
    ind(r),
    {
      15: 12,
      16: 12,
      17: 12,
      18: 12,
      19: 0,
      20: '786000000.00',
      21: '786000000.00',
      22: '0.00',
      29: '786000000.00',
      30: '786000000.00',
      31: '0.00',
      32: '600000000.00',
      33: '600000000.00',
      34: '0.00',
      35: '96000300.00',
      42: '96000300.00',
      43: '96000300.00',
      44: '0.00',
    },
    'every indicator, by hand'
  );
  t.ok(/rà soát|review/.test(r.preview), 'the preview sentence');
  const top = r.people.find((p: Any) => p.code === 'B12');
  t.equal(top.taxWithheld, '20500350.00', 'B12: 100,001,000 → 20,500,350');
});

test('05/QTT-TNCN 2026 from the January and July runs', async (t) => {
  const r = await run('get_pit_finalisation', {
    year: 2026,
    runs: [runOf('2026-01'), runOf('2026-07')],
  });
  const i = ind(r);
  t.deepEqual(
    [i[15], i[16], i[17], i[22], i[30], i[33], i[34], i[35]],
    [
      12,
      12,
      12,
      '1572000000.00',
      '1572000000.00',
      '192000600.00',
      '192000600.00',
      '0.00',
    ],
    '[22] = [30] 2 × 786,000,000; [33] = [34] 2 × 96,000,300'
  );
  const row = (code: string) => r.annex.rows.find((x: Any) => x.code === code);
  t.deepEqual(
    [row('B01')['20'], row('B01')['21']],
    ['19998000.00', '999900.00'],
    'B01: 2 × 9,999,000; 2 × 499,950'
  );
  t.deepEqual(
    [row('B12')['20'], row('B12')['21']],
    ['200002000.00', '41000700.00'],
    'B12: 2 × 100,001,000; 2 × 20,500,350'
  );
  t.deepEqual(
    r.quarters.map((q: Any) => [q.quarter, q.fromRuns]),
    [
      ['2026-Q1', '96000300.00'],
      ['2026-Q2', '0.00'],
      ['2026-Q3', '96000300.00'],
      ['2026-Q4', '0.00'],
    ],
    'each quarter from its run'
  );
});

closeTestFyo(fyo, __filename);
