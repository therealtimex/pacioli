/**
 * #94 (preview), part 1: the Form 990 summary's gross receipts, the
 * "normally" test, the return type and the gate, on a synthetic US company
 * with the issue's festival (sponsorships 12,000, registrations 24,000,
 * raffle sales 2,500: 38,500, so 990-N in its first year).
 *
 * The company has the Standard US chart until #89 lands; its reporting pack
 * is set through the tool's one reader (setReportingPackForTests). Part VIII
 * and Part IX come with #89's chart.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import {
  decideReturn,
  FORM_990_PREVIEW_NOTE,
  FORM_990_THRESHOLDS,
  fromCents,
  normallyTest,
  toCents,
  YearReceipts,
} from 'regional/forms/us990';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { setReportingPackForTests } from '../tools/us990';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-form990-0123456789';
const fyo = getTestFyo();

const summary = async (input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, 'get_form_990_summary', input)).result as Any;
const refusal = async (input: Record<string, unknown>) => {
  try {
    await summary(input);
    return null;
  } catch (e) {
    const err = e as AgentToolError;
    return [
      err.code,
      (err.details as Any)?.field ?? (err.details as Any)?.reason,
    ];
  }
};

// ---------------------------------------------------------- the decision
const known = (...ys: [number, string, 'books' | 'stated'][]) =>
  new Map<number, YearReceipts>(
    ys.map(([fiscalYear, a, source]) => [
      fiscalYear,
      { fiscalYear, amount: toCents(a), source },
    ])
  );
const decide = (
  g: string,
  a: string,
  n: ReturnType<typeof normallyTest>,
  complete = true
) =>
  decideReturn({
    fiscalYear: 2026,
    grossReceipts: toCents(g),
    grossReceiptsComplete: complete,
    totalAssets: toCents(a),
    normally: n,
  }).returnType;

test('cents: exact both ways', (t) => {
  t.deepEqual(
    ['38500', '38500.5', '0.01', '-12.30', '199999.99'].map((x) =>
      fromCents(toCents(x))
    ),
    ['38500.00', '38500.50', '0.01', '-12.30', '199999.99']
  );
  t.end();
});

test('the normally test: first year 75,000; first two years averaged 60,000; three years averaged 50,000; the limit itself is within', (t) => {
  const first = (a: string) =>
    normallyTest(2026, 2026, known([2026, a, 'books']));
  const two = (a: string, b: string) =>
    normallyTest(2026, 2025, known([2025, a, 'stated'], [2026, b, 'books']));
  const three = (a: string, b: string, c: string) =>
    normallyTest(
      2026,
      2020,
      known([2024, a, 'stated'], [2025, b, 'stated'], [2026, c, 'books'])
    );
  t.deepEqual(
    [
      [first('75000.00').rule, first('75000.00').withinLimit],
      first('75000.01').withinLimit,
      [
        two('60000.00', '60000.00').rule,
        two('60000.00', '60000.00').withinLimit,
      ],
      two('60000.00', '60000.01').withinLimit,
      [
        three('50000.00', '50000.00', '50000.00').rule,
        three('50000.00', '50000.00', '50000.00').withinLimit,
      ],
      three('50000.00', '50000.00', '50000.01').withinLimit,
      // An average a third of a cent over: the sum decides, not a rounded
      // average (150,000.01 / 3 shows as 50,000.00).
      fromCents(three('50000.00', '50000.00', '50000.01').average as bigint),
      three('10000.00', '90000.00', '50000.00').withinLimit,
    ],
    [
      ['first-year', true],
      false,
      ['two-year', true],
      false,
      ['three-year', true],
      false,
      '50000.00',
      true,
    ],
    'each rule at its limit is within it, a cent over is not; the three-year sum decides, so 150,000.01 is over though its average shows 50,000.00'
  );
  t.end();
});

test('the normally test never guesses: a missing year or no firstTaxYear leaves it undecided, with what the known years would give, labelled', (t) => {
  const noFirst = normallyTest(2026, null, known([2026, '38500.00', 'books']));
  const gap = normallyTest(
    2026,
    2022,
    known([2024, '20000.00', 'stated'], [2026, '38500.00', 'books'])
  );
  t.deepEqual(
    [
      [noFirst.decided, noFirst.rule, noFirst.missing, noFirst.withinLimit],
      [
        noFirst.fromKnownYearsOnly?.years.map((y) => y.fiscalYear),
        fromCents(noFirst.fromKnownYearsOnly?.average as bigint),
        noFirst.fromKnownYearsOnly?.wouldBeWithinLimit,
      ],
      [gap.decided, gap.rule, gap.missing],
      [
        gap.fromKnownYearsOnly?.years.map((y) => y.fiscalYear),
        fromCents(gap.fromKnownYearsOnly?.average as bigint),
      ],
    ],
    [
      [false, null, ['firstTaxYear', '2024', '2025'], null],
      [[2026], '38500.00', true],
      [false, 'three-year', ['2025']],
      [[2024, 2026], '29250.00'],
    ],
    'no firstTaxYear: undecided, firstTaxYear and the earlier years missing; a missing 2025 is named, not zero; the known years’ average is given apart'
  );
  t.end();
});

test('the return: 990 at 200,000 receipts or 500,000 assets whatever the test; else 990-N or 990-EZ by the test; undetermined when the test is', (t) => {
  const within = normallyTest(2026, 2026, known([2026, '38500.00', 'books']));
  const over = normallyTest(
    2026,
    2020,
    known(
      [2024, '90000.00', 'stated'],
      [2025, '90000.00', 'stated'],
      [2026, '38500.00', 'books']
    )
  );
  const undecided = normallyTest(
    2026,
    null,
    known([2026, '38500.00', 'books'])
  );
  t.deepEqual(
    [
      decide('38500.00', '10000.00', within),
      decide('38500.00', '10000.00', over),
      decide('199999.99', '10000.00', over),
      decide('200000.00', '10000.00', over),
      decide('38500.00', '499999.99', within),
      decide('38500.00', '500000.00', within),
      decide('38500.00', '10000.00', undecided),
      decide('250000.00', '10000.00', undecided),
      // This year only partly in the books: its figure is a floor; it can
      // prove 990, never 990-N.
      decide('38500.00', '10000.00', within, false),
      decide('250000.00', '10000.00', within, false),
    ],
    [
      '990-N',
      '990-EZ',
      '990-EZ',
      '990',
      '990-N',
      '990',
      'undetermined',
      '990',
      'undetermined',
      '990',
    ],
    '990-N within the test; 990-EZ over it under 200,000/500,000; 990 at either limit; undetermined without the test unless a limit is reached; a partial year proves only 990'
  );
  t.deepEqual(
    FORM_990_THRESHOLDS.map((r) => [r.returnType, r.limits, r.checkedOn]),
    [
      [
        '990-N',
        {
          normally: '50000.00',
          firstYear: '75000.00',
          firstTwoYearsAverage: '60000.00',
        },
        '2026-12-08',
      ],
      [
        '990-EZ',
        { grossReceipts: '200000.00', totalAssets: '500000.00' },
        '2026-12-08',
      ],
      ['990', {}, '2026-12-08'],
    ],
    'the dated threshold table'
  );
  t.end();
});

// ---------------------------------------------------------- on the books
let cash = '';
let loan = '';
const income: string[] = [];
async function post(date: string, rows: [string, number, number][]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}

test('setup: a US company, the festival booked in 2026', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Riverside Festival Synthetic',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const leaves = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        orderBy: 'name',
      })) as Any[]
    ).map((r) => r.name as string);
  cash = (await leaves({ accountType: 'Cash' }))[0];
  loan = (await leaves({ rootType: 'Liability', accountType: '' }))[0];
  income.push(...(await leaves({ rootType: 'Income' })).slice(0, 3));
  // Sponsorships, registrations, raffle sales; the event's costs are
  // expenses and never reduce gross receipts.
  await post('2026-06-01', [
    [cash, 12000, 0],
    [income[0], 0, 12000],
  ]);
  await post('2026-06-20', [
    [cash, 24000, 0],
    [income[1], 0, 24000],
  ]);
  await post('2026-06-21', [
    [cash, 2500, 0],
    [income[2], 0, 2500],
  ]);
  const expense = (await leaves({ rootType: 'Expense' }))[0];
  await post('2026-06-22', [
    [expense, 30000, 0],
    [cash, 0, 30000],
  ]);
  t.ok(
    cash && loan && income.length === 3 && expense,
    `accounts: ${cash}, ${loan}, ${income.join(', ')}, ${expense}`
  );
});

test('the gate: only a company set up with the US nonprofit pack', async (t) => {
  setReportingPackForTests(null);
  const none = await refusal({ fiscalYear: '2026', firstTaxYear: '2026' });
  let message = '';
  try {
    await summary({ fiscalYear: '2026' });
  } catch (e) {
    message = (e as Error).message;
  }
  setReportingPackForTests('in-something');
  const other = await refusal({ fiscalYear: '2026' });
  setReportingPackForTests('us-nonprofit');
  t.deepEqual(
    [
      none,
      other,
      /reportingPack "us-nonprofit"/.test(message),
      /at setup/.test(message),
    ],
    [
      ['BUSINESS_RULE_VIOLATION', 'FORM_990_NOT_A_NONPROFIT'],
      ['BUSINESS_RULE_VIOLATION', 'FORM_990_NOT_A_NONPROFIT'],
      true,
      true,
    ],
    'no pack, or another pack: refused, naming the pack and how a company gets it (setup)'
  );
});

test('books from June: without firstTaxYear, 2026 is not wholly in them, so its 38,500 is a floor and nothing is decided', async (t) => {
  const r = await summary({ fiscalYear: '2026' });
  t.deepEqual(
    [
      r.booksFrom,
      [r.grossReceipts.amount, r.grossReceipts.complete],
      r.returnType,
      r.normally.missing,
      r.normally.fromKnownYearsOnly,
    ],
    [
      '2026-06-01',
      ['38500.00', false],
      'undetermined',
      ['firstTaxYear', '2024', '2025', '2026'],
      null,
    ],
    'June’s books are not the whole of 2026: the year is missing too, and not taken as 38,500'
  );
  t.ok(/38,500 in 2026 \(at least\)/.test(r.reasons[0]), r.reasons[0]);
  // From here the books start on the year's first day: a member's loan.
  await post('2026-01-01', [
    [cash, 1000, 0],
    [loan, 0, 1000],
  ]);
});

test('the festival, its first tax year: gross receipts 38,500, 990-N', async (t) => {
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  t.deepEqual(
    [
      r.status,
      r.statusNote,
      [r.fromDate, r.toDate, r.currency, r.booksFrom],
      [
        r.grossReceipts.amount,
        r.grossReceipts.source,
        r.grossReceipts.complete,
      ],
      [
        r.normally.decided,
        r.normally.rule,
        r.normally.limit,
        r.normally.average,
      ],
      r.normally.years,
      r.totalAssets,
      r.returnType,
      r.mayInstead,
      r.threshold?.returnType,
      r.assumes.length,
    ],
    [
      'preview',
      FORM_990_PREVIEW_NOTE,
      ['2026-01-01', '2026-12-31', 'USD', '2026-01-01'],
      ['38500.00', 'books', true],
      [true, 'first-year', '75000.00', '38500.00'],
      [{ fiscalYear: '2026', amount: '38500.00', source: 'books' }],
      { amount: '9500.00', asOf: '2026-12-31' },
      '990-N',
      ['990-EZ', '990'],
      '990-N',
      3,
    ],
    '38,500 of income (the 30,000 of costs not subtracted), its first year: 990-N, a preview'
  );
  t.ok(
    /38,500.*first tax year.*75,000.*990-N/.test(r.reasons[0]),
    `the reason says it: ${r.reasons[0]}`
  );
});

test('without firstTaxYear, or with earlier years missing: undetermined, never zero; stated years from a return fill them', async (t) => {
  const no = await summary({ fiscalYear: '2026' });
  t.deepEqual(
    [
      no.returnType,
      no.normally.missing,
      no.normally.fromKnownYearsOnly?.years,
      no.normally.fromKnownYearsOnly?.wouldBeWithinLimit,
      /^Not the test/.test(no.normally.fromKnownYearsOnly?.note ?? ''),
      no.reasons.some((x: string) => x.includes('firstTaxYear')),
    ],
    [
      'undetermined',
      ['firstTaxYear', '2024', '2025'],
      ['2026'],
      true,
      true,
      true,
    ],
    'no firstTaxYear: undetermined; it names what it needs; the books’ year alone is labelled “Not the test”'
  );
  const older = await summary({ fiscalYear: '2026', firstTaxYear: '2020' });
  t.deepEqual(
    [older.returnType, older.normally.rule, older.normally.missing],
    ['undetermined', 'three-year', ['2024', '2025']],
    'an older organization whose books start in 2026: the two earlier years are missing'
  );
  const stated = (y2024: string, y2025: string) =>
    summary({
      fiscalYear: '2026',
      firstTaxYear: '2020',
      statedGrossReceipts: [
        { fiscalYear: '2024', amount: y2024, source: '2024 Form 990-N' },
        { fiscalYear: '2025', amount: y2025, source: '2025 Form 990-N' },
      ],
    });
  const at = await stated('30000.00', '81500.00');
  const over = await stated('30000.00', '81500.01');
  t.deepEqual(
    [
      [
        at.returnType,
        at.normally.average,
        at.normally.years.map((y: Any) => [
          y.fiscalYear,
          y.source,
          y.statedSource ?? null,
        ]),
      ],
      [over.returnType, over.reasons.length],
    ],
    [
      [
        '990-N',
        '50000.00',
        [
          ['2024', 'stated', '2024 Form 990-N'],
          ['2025', 'stated', '2025 Form 990-N'],
          ['2026', 'books', null],
        ],
      ],
      ['990-EZ', 2],
    ],
    'stated 2024 and 2025 with the books’ 2026: 150,000 over three years is 990-N; a cent more is 990-EZ'
  );
});

test('refusals: a stated year that is in the books, twice, after the year; firstTaxYear after the year', async (t) => {
  t.deepEqual(
    [
      await refusal({
        fiscalYear: '2026',
        firstTaxYear: '2020',
        statedGrossReceipts: [
          { fiscalYear: '2026', amount: '1.00', source: 'x' },
        ],
      }),
      await refusal({
        fiscalYear: '2026',
        firstTaxYear: '2020',
        statedGrossReceipts: [
          { fiscalYear: '2025', amount: '1.00', source: 'x' },
          { fiscalYear: '2025', amount: '2.00', source: 'y' },
        ],
      }),
      await refusal({
        fiscalYear: '2026',
        statedGrossReceipts: [
          { fiscalYear: '2027', amount: '1.00', source: 'x' },
        ],
      }),
      await refusal({ fiscalYear: '2026', firstTaxYear: '2027' }),
      await refusal({ fiscalYear: '26' }),
    ],
    [
      ['VALIDATION_ERROR', 'statedGrossReceipts[0].fiscalYear'],
      ['VALIDATION_ERROR', 'statedGrossReceipts[1].fiscalYear'],
      ['VALIDATION_ERROR', 'statedGrossReceipts[0].fiscalYear'],
      ['VALIDATION_ERROR', 'firstTaxYear'],
      ['VALIDATION_ERROR', 'fiscalYear'],
    ],
    'each refusal names its field'
  );
});

test('assets: 500,000 at the year’s end makes it 990, whatever the receipts', async (t) => {
  await post('2026-12-30', [
    [cash, 490500, 0],
    [loan, 0, 490500],
  ]);
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  t.deepEqual(
    [
      r.totalAssets.amount,
      r.returnType,
      r.threshold?.returnType,
      r.mayInstead,
      /total assets 500,000 at the end of 2026/.test(r.reasons[0]),
    ],
    ['500000.00', '990', '990', [], true],
    'total assets 500,000.00: 990'
  );
});

test('the CSV and the view', async (t) => {
  const c = await summary({
    fiscalYear: '2026',
    firstTaxYear: '2026',
    format: 'csv',
  });
  const lines = (c.csv as string).trim().split('\n');
  t.deepEqual(
    [
      c.returnType,
      lines[0],
      lines[1],
      lines.some((l) => l.startsWith('grossReceipts,38500.00')),
    ],
    ['990', 'key,value,source,note', `status,${FORM_990_PREVIEW_NOTE}`, true],
    'the CSV: the preview line first, then the figures'
  );
  const view = (query: Record<string, string>) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'form-990-summary',
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    );
  const ok = await view({
    fiscalYear: '2026',
    firstTaxYear: '2020',
    'stated.2024': '30000.00',
    'stated.2025': '1000.00',
  });
  t.deepEqual(
    [
      ok.status,
      (ok.payload as Any).form990.returnType,
      (ok.payload as Any).form990.normally.years.map(
        (y: Any) => y.statedSource ?? y.source
      ),
    ],
    [200, '990', ['stated on the page', 'stated on the page', 'books']],
    'the view is the tool, stated years by query'
  );
  t.equal((await view({ fiscalYear: 'x' })).status, 400, 'a bad year: 400');
  setReportingPackForTests(undefined);
  delete process.env.PACIOLI_APPROVER_TOKEN;
});

closeTestFyo(fyo, __filename);
