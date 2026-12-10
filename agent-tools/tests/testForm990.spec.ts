/**
 * #94 (preview), part 1: the Form 990 summary's gross receipts, the
 * "normally" test, the return type and the gate, on a synthetic US company
 * with the issue's festival (sponsorships 12,000, registrations 24,000,
 * raffle sales 2,500: 38,500, so 990-N in its first year).
 *
 * The company is set up on #89's US nonprofit chart; a second one, on the
 * Standard US chart, is refused. Part VIII by account (1c, 8a/8b, 9a/9b,
 * membership dues on 2 or 1b) and Part IX by function.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import type { Fyo } from 'fyo';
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
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-form990-0123456789';
const fyo = getTestFyo();
/** A company on the Standard US chart, for the gate. */
const std = getTestFyo();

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

test('a partial year: a floor already over the limit is not 990-N; 990 at 500,000 assets, else 990-EZ while the year stays under 200,000', (t) => {
  const floor = (a: string): YearReceipts => ({
    fiscalYear: 2026,
    amount: toCents(a),
    source: 'books-floor',
  });
  // Three-year rule (first tax year 2020), 2024 and 2025 stated.
  const three = (f: string) =>
    normallyTest(
      2026,
      2020,
      known([2024, '60000.00', 'stated'], [2025, '60000.00', 'stated']),
      { floor: floor(f) }
    );
  // Two-year rule (first tax year 2025).
  const two = (f: string) =>
    normallyTest(2026, 2025, known([2025, '110000.00', 'stated']), {
      floor: floor(f),
    });
  // First year: its own figure is never a floor (it's wholly in the books),
  // but a floor over 75,000 would prove over.
  const first = normallyTest(2026, 2026, new Map(), {
    floor: floor('75000.01'),
  });
  const over = three('30000.01');
  const full = (n: ReturnType<typeof normallyTest>, g: string, a: string) => {
    const d = decideReturn({
      fiscalYear: 2026,
      grossReceipts: toCents(g),
      grossReceiptsComplete: false,
      totalAssets: toCents(a),
      normally: n,
    });
    return [d.returnType, d.mayInstead, d.reasons];
  };
  t.deepEqual(
    [
      [over.decided, over.withinLimit, over.onFloor, over.missing],
      over.years.map((y) => y.source),
      [three('30000.00').decided, three('30000.00').missing],
      [two('0.00').decided, two('0.00').onFloor],
      [two('10000.01').decided, two('10000.01').withinLimit],
      [first.withinLimit, first.onFloor],
    ],
    [
      [true, false, true, []],
      ['stated', 'stated', 'books-floor'],
      [false, ['2026']],
      [false, false],
      [true, false],
      [false, true],
    ],
    'the floor decides only when the sum is already over (150,000.01 > 150,000; 120,000.01 > 120,000); at the limit it stays undecided'
  );
  t.deepEqual(
    [
      full(over, '30000.01', '10000.00'),
      full(over, '30000.01', '500000.00'),
      full(three('30000.00'), '30000.00', '10000.00')[0],
      full(over, '200000.00', '10000.00')[0],
    ],
    [
      [
        '990-EZ',
        ['990'],
        [
          'gross receipts normally at least 50,000: averaged over 2024, 2025, 2026 (limit 50,000), over it (2026 isn’t wholly in the books: its 30,000.01 so far is a floor, and already over), so not 990-N',
          'gross receipts at least 30,000.01 in 2026 and total assets 10,000 under 500,000, so 990-EZ while the whole year’s gross receipts stay under 200,000; 990 if they reach it',
        ],
      ],
      [
        '990',
        [],
        [
          'gross receipts normally at least 50,000: averaged over 2024, 2025, 2026 (limit 50,000), over it (2026 isn’t wholly in the books: its 30,000.01 so far is a floor, and already over), so not 990-N',
          'total assets 500,000 at the end of 2026 are 500,000 or more, so 990',
        ],
      ],
      'undetermined',
      '990',
    ],
    'over on the floor: 990-EZ (with what would make it 990) or 990 by assets; at the limit, undetermined; receipts of 200,000 so far: 990'
  );
  t.end();
});

test('the third tax year: the three-year and two-year rules both run unless firstTaxYearShort is false; they agree, or it is the preparer’s question', (t) => {
  const third = (
    a: string,
    b: string,
    c: string | null,
    short?: boolean | null
  ) =>
    normallyTest(
      2026,
      2024,
      c === null
        ? known([2024, a, 'stated'], [2025, b, 'stated'])
        : known([2024, a, 'stated'], [2025, b, 'stated'], [2026, c, 'books']),
      { firstTaxYearShort: short }
    );
  const r = (n: ReturnType<typeof normallyTest>) => {
    const d = decideReturn({
      fiscalYear: 2026,
      grossReceipts: toCents('38500.00'),
      grossReceiptsComplete: true,
      totalAssets: toCents('10000.00'),
      normally: n,
    });
    return [d.returnType, d.reasons];
  };
  // Three-year 153,500 over 150,000; two-year 115,000 within 120,000.
  const differ = third('60000.00', '55000.00', '38500.00');
  const agreeOver = third('70000.00', '60000.00', '38500.00');
  const agreeWithin = third('40000.00', '40000.00', '38500.00');
  t.deepEqual(
    [
      [differ.decided, differ.rule, differ.missing, differ.ageQuestion?.agree],
      [
        differ.ageQuestion?.threeYearWithinLimit,
        differ.ageQuestion?.twoYear.withinLimit,
        differ.ageQuestion?.twoYear.needs,
        fromCents(differ.ageQuestion?.twoYear.average as bigint),
      ],
      r(differ),
      [
        agreeOver.decided,
        agreeOver.withinLimit,
        agreeOver.rule,
        agreeOver.ageQuestion?.agree,
      ],
      r(agreeOver)[0],
      [agreeWithin.withinLimit, r(agreeWithin)[0]],
      // Said full: the three-year rule alone, no question.
      [
        third('60000.00', '55000.00', '38500.00', false).withinLimit,
        third('60000.00', '55000.00', '38500.00', false).ageQuestion,
      ],
      // Said short: still the preparer's question when they differ.
      [
        third('60000.00', '55000.00', '38500.00', true).decided,
        /^Its third tax year: .* It was formed after the first day of 2024, so it is under three years old at the end of 2026, and Appendix B doesn’t say on which date the age counts: a question for the preparer, not chosen here\.$/.test(
          third('60000.00', '55000.00', '38500.00', true).ageQuestion
            ?.note as string
        ),
      ],
      // 2026 missing: the two-year rule is decided, the three-year isn't.
      [
        third('60000.00', '55000.00', null).decided,
        third('60000.00', '55000.00', null).missing,
        third('60000.00', '55000.00', null).ageQuestion?.agree,
      ],
      // The fourth tax year and the second: no question.
      normallyTest(
        2026,
        2023,
        known(
          [2024, '60000.00', 'stated'],
          [2025, '55000.00', 'stated'],
          [2026, '38500.00', 'books']
        )
      ).ageQuestion,
      normallyTest(
        2026,
        2025,
        known([2025, '60000.00', 'stated'], [2026, '38500.00', 'books'])
      ).ageQuestion,
    ],
    [
      [false, 'three-year', [], false],
      [false, true, [2024, 2025], '57500.00'],
      [
        'undetermined',
        [
          '990-N or 990-EZ: gross receipts 38,500 in 2026 and total assets 10,000 are under the 990-EZ limits; the normally test’s rule is the preparer’s question',
          'Its third tax year: the three-year rule (2024, 2025, 2026, limit 50,000) is over the limit; the two-year rule (its first two tax years 2024 and 2025, limit 60,000) is within the limit. Appendix B of the Instructions for Form 990 goes by age: “between 1 and 3 years old”, the first two tax years; “three years old or more”, the three years ending with this one. If it was formed after the first day of 2024, it is under three years old at the end of 2026, and Appendix B doesn’t say on which date the age counts: a question for the preparer, not chosen here. If it existed on the first day of 2024, give firstTaxYearShort: false (the three-year rule).',
        ],
      ],
      [true, false, 'three-year', true],
      '990-EZ',
      [true, '990-N'],
      [false, null],
      [false, true],
      [false, ['2026'], null],
      null,
      null,
    ],
    'the rules differ: undetermined, both results and why, never chosen; they agree: decided, saying so; false: the three-year rule; only the third tax year asks'
  );
  t.end();
});

// r130 (Product/UX S4): "is can't be decided yet" read as two verbs, and
// three missing items read "a and b and c".
test('r130: the reasons’ grammar: a rule not yet decided, and a list of what is missing', (t) => {
  const thirdOpen = normallyTest(
    2026,
    2024,
    known([2024, '60000.00', 'stated'], [2025, '55000.00', 'stated'])
  );
  const none = decideReturn({
    fiscalYear: 2026,
    grossReceipts: toCents('38500.00'),
    grossReceiptsComplete: true,
    totalAssets: toCents('10000.00'),
    normally: normallyTest(2026, null, known()),
  });
  const note = thirdOpen.ageQuestion?.note ?? '';
  t.deepEqual(
    [
      /the three-year rule \(2024, 2025, 2026, limit 50,000\) can’t be decided yet; the two-year rule \(its first two tax years 2024 and 2025, limit 60,000\) is within the limit\./.test(
        note
      ),
      /\bis can’t\b|\bis can't\b/.test(note),
      none.reasons[0].split('; ')[1],
    ],
    [
      true,
      false,
      'the normally test needs firstTaxYear (the organization’s first tax year), gross receipts for 2024 (statedGrossReceipts), gross receipts for 2025 (statedGrossReceipts) and gross receipts for 2026 (statedGrossReceipts)',
    ],
    'a rule not yet decided "can’t be decided yet", a decided one "is within/over the limit"; a list of what is missing joined "a, b and c"'
  );
  t.end();
});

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

test('the return: 990 at 200,000 receipts; else 990-N within the test whatever the assets; else 990 at 500,000 assets, 990-EZ under; undetermined when the test is', (t) => {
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
      // Assets of 500,000 or more never take 990-N away (Instructions for
      // Form 990, General Instruction A); they only rule out 990-EZ.
      decide('38500.00', '500000.00', over),
      decide('38500.00', '500000.00', undecided),
      decide('38500.00', '500000.00', within, false),
    ],
    [
      '990-N',
      '990-EZ',
      '990-EZ',
      '990',
      '990-N',
      '990-N',
      'undetermined',
      '990',
      'undetermined',
      '990',
      '990',
      'undetermined',
      'undetermined',
    ],
    '990-N within the test, at any assets; 990-EZ over it under 200,000/500,000; 990 at 200,000 receipts, or at 500,000 assets over the test; undetermined without the test unless receipts reach 200,000; a partial year proves only 990'
  );
  const full = (a: string, n: ReturnType<typeof normallyTest>) => {
    const d = decideReturn({
      fiscalYear: 2026,
      grossReceipts: toCents('38500.00'),
      grossReceiptsComplete: true,
      totalAssets: toCents(a),
      normally: n,
    });
    return [d.returnType, d.mayInstead, d.reasons.length, d.reasons.at(-1)];
  };
  t.deepEqual(
    [
      full('499999.99', within),
      full('500000.00', within),
      full('500000.00', over),
      full('500000.00', undecided).slice(0, 3),
      /^990-N or 990: .* so not 990-EZ; the normally test needs firstTaxYear/.test(
        full('500000.00', undecided)[3] as string
      ),
    ],
    [
      [
        '990-N',
        ['990-EZ', '990'],
        1,
        'gross receipts normally 38,500: in 2026, its first tax year (limit 75,000), so 990-N',
      ],
      [
        '990-N',
        ['990'],
        2,
        'total assets 500,000 at the end of 2026 are 500,000 or more, so it may file 990 instead, not 990-EZ',
      ],
      [
        '990',
        [],
        2,
        'total assets 500,000 at the end of 2026 are 500,000 or more, so 990',
      ],
      ['undetermined', [], 1],
      true,
    ],
    'at 500,000 assets: 990-N may instead be only 990; over the test, 990; undecided, "990-N or 990" and what is missing'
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
/** Account names by number, after setup (the pack's chart is numbered). */
const byNumber = new Map<string, string>();
const n = (num: string) => {
  const name = byNumber.get(num);
  if (!name) throw new Error(`no account ${num}`);
  return name;
};
async function post(date: string, rows: [string, number, number][]) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account: n(account),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}
async function loadChart() {
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
}
/** A company's own account, under a numbered group of the chart. */
async function ownAccount(number: string, name: string, parent: string) {
  // A number, or a root's name (the roots have none).
  const parentAccount = /^\d+$/.test(parent) ? n(parent) : parent;
  const parentDoc = await fyo.doc.getDoc('Account', parentAccount);
  const doc = fyo.doc.getNewDoc('Account', {
    name,
    accountNumber: number,
    parentAccount,
    rootType: parentDoc.rootType as string,
    isGroup: false,
  });
  await doc.sync();
  await loadChart();
}
const line = (r: Any, code: string) =>
  r.partVIII.lines.find((l: Any) => l.line === code);

test('setup: a company on the US nonprofit chart, the festival booked in 2026', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Riverside Festival Synthetic',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  await loadChart();
  // Sponsorships, registrations, raffle tickets; the event's and the
  // raffle's costs are expenses and never reduce gross receipts.
  await post('2026-06-01', [
    ['1010', 12000, 0],
    ['4320', 0, 12000],
  ]);
  await post('2026-06-20', [
    ['1010', 24000, 0],
    ['4310', 0, 24000],
  ]);
  await post('2026-06-21', [
    ['1010', 2500, 0],
    ['4340', 0, 2500],
  ]);
  await post('2026-06-22', [
    ['8100', 20000, 0],
    ['8300', 8000, 0],
    ['8400', 2000, 0],
    ['1010', 0, 30000],
  ]);
  t.equal(
    await fyo.getValue('AccountingSettings', 'reportingPack'),
    'us-nonprofit',
    'the pack is set at setup'
  );
});

test('the gate: a company on the Standard US chart is refused, and is not offered US-990-PVIII', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(std, {
      country: 'United States',
      companyName: 'Standard Synthetic',
      fiscalYearStart: '2026-01-01',
    }),
    std
  );
  let refused: AgentToolError | null = null;
  try {
    await invokeAgentTool(std, 'get_form_990_summary', { fiscalYear: '2026' });
  } catch (e) {
    refused = e as AgentToolError;
  }
  const offered = async (f: Fyo) =>
    (
      (await invokeAgentTool(f, 'list_statutory_forms', {})).result as Any
    ).forms.find((x: Any) => x.id === 'US-990-PVIII')?.applies;
  t.deepEqual(
    [
      refused?.code,
      (refused?.details as Any)?.reason,
      /reportingPack "us-nonprofit"/.test(refused?.message ?? ''),
      /at setup/.test(refused?.message ?? ''),
      await offered(std),
      await offered(fyo),
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'FORM_990_NOT_A_NONPROFIT',
      true,
      true,
      false,
      true,
    ],
    'refused, naming the pack and how a company gets it (setup); the form applies to the pack company only'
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
  // An older organization: 2024 and 2025 stated, 2026's 38,500 a floor.
  const older = (y2024: string, y2025: string) =>
    summary({
      fiscalYear: '2026',
      firstTaxYear: '2020',
      statedGrossReceipts: [
        { fiscalYear: '2024', amount: y2024, source: '2024 Form 990-EZ' },
        { fiscalYear: '2025', amount: y2025, source: '2025 Form 990-EZ' },
      ],
    });
  const floorOver = await older('60000.00', '51500.01');
  const floorAt = await older('60000.00', '51500.00');
  t.deepEqual(
    [
      [
        floorOver.returnType,
        floorOver.mayInstead,
        floorOver.normally.onFloor,
        floorOver.normally.average,
        floorOver.normally.years.map((y: Any) => y.source),
        floorOver.grossReceipts.complete,
      ],
      /while the whole year’s gross receipts stay under 200,000; 990 if they reach it$/.test(
        floorOver.reasons[1]
      ),
      [floorAt.returnType, floorAt.normally.missing, floorAt.normally.onFloor],
    ],
    [
      [
        '990-EZ',
        ['990'],
        true,
        '50000.00',
        ['stated', 'stated', 'books-floor'],
        false,
      ],
      true,
      ['undetermined', ['2026'], false],
    ],
    'books from June: 60,000 + 51,500.01 + at least 38,500 is over 150,000, so not 990-N: 990-EZ (assets 8,500); at exactly 150,000 the floor proves nothing'
  );
  // From here the books start on the year's first day: a member's loan.
  await post('2026-01-01', [
    ['1010', 1000, 0],
    ['2700', 0, 1000],
  ]);
});

// r129: the year's first day and the books' first day are calendar days, the
// same on a machine in any zone. Local getters gave the day before west of
// UTC (2025-12-31 for 2026-01-01 in Los Angeles). Pinned here, whatever TZ
// the suite runs under.
test('r129: the fiscal year and the books’ first day are the same in Los Angeles and at UTC+14', async (t) => {
  const hadTz = Object.prototype.hasOwnProperty.call(process.env, 'TZ');
  const tz = process.env.TZ;
  const days = async () => {
    const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
    return [r.fromDate, r.toDate, r.booksFrom, r.grossReceipts.complete];
  };
  try {
    for (const zone of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = zone;
      t.deepEqual(
        await days(),
        ['2026-01-01', '2026-12-31', '2026-01-01', true],
        `${zone}: 2026 runs 2026-01-01 to 2026-12-31, the books from 2026-01-01, the whole year in them`
      );
    }
  } finally {
    if (hadTz) process.env.TZ = tz;
    else delete process.env.TZ;
  }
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

test('its third tax year: the rules differ, so the preparer decides; firstTaxYearShort false gives the three-year rule (tool and view)', async (t) => {
  // 60,000 + 55,000 + the books' 38,500 = 153,500, over 150,000;
  // 60,000 + 55,000 = 115,000, within 120,000.
  const statedYears = [
    { fiscalYear: '2024', amount: '60000.00', source: '2024 Form 990-N' },
    { fiscalYear: '2025', amount: '55000.00', source: '2025 Form 990-N' },
  ];
  const asked = await summary({
    fiscalYear: '2026',
    firstTaxYear: '2024',
    statedGrossReceipts: statedYears,
  });
  const full = await summary({
    fiscalYear: '2026',
    firstTaxYear: '2024',
    firstTaxYearShort: false,
    statedGrossReceipts: statedYears,
  });
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'form-990-summary',
      query: {
        fiscalYear: '2026',
        firstTaxYear: '2024',
        firstTaxYearShort: 'true',
        'stated.2024': '60000.00',
        'stated.2025': '55000.00',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  const v = (view.payload as Any).form990;
  t.deepEqual(
    [
      [asked.returnType, asked.normally.decided, asked.normally.ageQuestion],
      /preparer’s question$/.test(asked.reasons[0]),
      [full.returnType, full.normally.rule, full.normally.ageQuestion],
      [
        v.returnType,
        v.normally.ageQuestion.firstTaxYearShort,
        /^Its third tax year: .*It was formed after the first day of 2024/.test(
          v.reasons[1]
        ),
      ],
    ],
    [
      [
        'undetermined',
        false,
        {
          firstTaxYearShort: null,
          threeYearWithinLimit: false,
          twoYear: {
            needs: ['2024', '2025'],
            average: '57500.00',
            limit: '60000.00',
            withinLimit: true,
            missing: [],
          },
          agree: false,
          note: asked.reasons[1],
        },
      ],
      true,
      ['990-EZ', 'three-year', null],
      ['undetermined', true, true],
    ],
    'not said: undetermined with both rules; false: the three-year rule, 990-EZ; the view passes firstTaxYearShort'
  );
});

test('Part VIII: sponsorships on 1c, registrations on 8a, the raffle on 9a, their costs on 8b and 9b; gross receipts tie', async (t) => {
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  const amounts = (codes: string[]) => codes.map((c) => [c, line(r, c).amount]);
  t.deepEqual(
    amounts(['1c', '1h', '8a', '8b', '8c', '9a', '9b', '9c', '12', 'GR']),
    [
      ['1c', '12000.00'],
      ['1h', '12000.00'],
      ['8a', '24000.00'],
      ['8b', '28000.00'],
      ['8c', '-4000.00'],
      ['9a', '2500.00'],
      ['9b', '2000.00'],
      ['9c', '500.00'],
      ['12', '8500.00'],
      ['GR', '38500.00'],
    ],
    '1c 12,000; 8a 24,000 less 8b 28,000; 9a 2,500 less 9b 2,000; total revenue 8,500; gross receipts 12 + 8b + 9b = 38,500'
  );
  t.deepEqual(
    [
      line(r, '1c').accounts.map((a: Any) => [a.accountNumber, a.amount]),
      line(r, '8b').accounts.map((a: Any) => [a.accountNumber, a.amount]),
      line(r, '9a').accounts.map((a: Any) => [a.accountNumber, a.amount]),
      r.partVIII.check,
      r.partVIII.unmapped,
      [line(r, '10c').none !== undefined, line(r, '10c').amount],
      line(r, '1g').memo,
    ],
    [
      [['4320', '12000.00']],
      [
        ['8100', '20000.00'],
        ['8300', '8000.00'],
      ],
      [['4340', '2500.00']],
      {
        grossReceipts: '38500.00',
        partVIII: '38500.00',
        ties: true,
        difference: '0.00',
      },
      [],
      [true, '0.00'],
      true,
    ],
    'each line names its accounts, positive; the check ties; nothing unmapped; 10a–c none until a sales-of-inventory account; 1g a memo'
  );
  const form = (
    await invokeAgentTool(fyo, 'get_statutory_form', {
      form: 'US-990-PVIII',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  ).result as Any;
  t.deepEqual(
    [
      ['1c', '8a', '9a', '12', 'GR'].map(
        (c) => form.lines.find((l: Any) => l.code === c).amounts.current
      ),
      form.coverage,
    ],
    [
      ['12000.00', '24000.00', '2500.00', '8500.00', '38500.00'],
      { unmapped: [], overlapping: [], oneSided: [] },
    ],
    'get_statutory_form US-990-PVIII gives the same lines; the chart’s income accounts all mapped, none twice (1g reads 1f.1, not 4130 again)'
  );
});

test('Part IX: columns by group, lines by account; an unnamed account on 24e; event, gaming and exchange costs left out', async (t) => {
  await ownAccount('5500', 'Volunteer travel', '5000');
  // Paid by a member's loan, so cash and total assets stay as they are.
  await post('2026-07-01', [
    ['5100', 3000, 0],
    ['6200', 1000, 0],
    ['7200', 500, 0],
    ['5200', 200, 0],
    ['5500', 700, 0],
    ['6960', 50, 0],
    ['2700', 0, 5450],
  ]);
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  const rows = r.partIX.lines
    .filter((l: Any) => l.total !== '0.00')
    .map((l: Any) => [l.line, l.total, l.program, l.management, l.fundraising]);
  t.deepEqual(
    rows,
    [
      ['7', '3000.00', '3000.00', '0.00', '0.00'],
      ['11g', '1000.00', '0.00', '1000.00', '0.00'],
      ['13', '700.00', '200.00', '0.00', '500.00'],
      ['24e', '700.00', '700.00', '0.00', '0.00'],
      ['25', '5400.00', '3900.00', '1000.00', '500.00'],
    ],
    '5xxx program, 6xxx management, 7xxx fundraising; A = B + C + D'
  );
  t.deepEqual(
    [
      r.partIX.requiredFor,
      r.partIX.unmappedToLine,
      r.partIX.notInPartIX.map((x: Any) => [x.accountNumber, x.amount]),
      r.partIX.check,
      r.returnType,
    ],
    [
      ['990'],
      [{ accountNumber: '5500', account: 'Volunteer travel' }],
      [
        ['6960', '50.00'],
        ['8100', '20000.00'],
        ['8300', '8000.00'],
        ['8400', '2000.00'],
      ],
      {
        expenses: '35450.00',
        leftOut: '30050.00',
        partIX: '5400.00',
        ties: true,
        difference: '0.00',
      },
      '990-N',
    ],
    'the company’s own 5500 on 24e and listed; 81xx–84xx and 6960 not in Part IX, with where they go; the check ties to the year’s expenses'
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

test('refusals: a stated year that is in the books, twice, after the year; firstTaxYear after the year; dues accounts', async (t) => {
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
      await refusal({ fiscalYear: '2026', duesOnLine1b: ['4210'] }),
      await refusal({ fiscalYear: '2026', duesOnLine1b: ['5100'] }),
      await refusal({ fiscalYear: '2026', duesOnLine1b: ['4299'] }),
      await refusal({ fiscalYear: '2026', duesOnLine1b: ['4220', '4220'] }),
    ],
    [
      ['VALIDATION_ERROR', 'statedGrossReceipts[0].fiscalYear'],
      ['VALIDATION_ERROR', 'statedGrossReceipts[1].fiscalYear'],
      ['VALIDATION_ERROR', 'statedGrossReceipts[0].fiscalYear'],
      ['VALIDATION_ERROR', 'firstTaxYear'],
      ['VALIDATION_ERROR', 'fiscalYear'],
      ['VALIDATION_ERROR', 'duesOnLine1b[0]'],
      ['VALIDATION_ERROR', 'duesOnLine1b[0]'],
      ['NOT_FOUND', 'duesOnLine1b[0]'],
      ['VALIDATION_ERROR', 'duesOnLine1b[1]'],
    ],
    'each refusal names its field'
  );
});

test('membership dues: line 2 by default; line 1b when the account is set there', async (t) => {
  await post('2026-08-01', [
    ['2700', 1000, 0],
    ['4220', 0, 1000],
  ]);
  const plain = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  const moved = await summary({
    fiscalYear: '2026',
    firstTaxYear: '2026',
    duesOnLine1b: ['4220'],
  });
  const pick = (r: Any) => [
    r.partVIII.duesOnLine1b,
    ['1b', '1h', '2b', '2g', 'GR'].map((c) => [
      c,
      line(r, c).amount,
      line(r, c).accounts.map((a: Any) => a.accountNumber),
    ]),
    r.partVIII.check.ties,
    r.grossReceipts.amount,
  ];
  t.deepEqual(
    [pick(plain), pick(moved), line(moved, '2b').none],
    [
      [
        [],
        [
          ['1b', '0.00', []],
          ['1h', '12000.00', []],
          ['2b', '1000.00', ['4220']],
          ['2g', '1000.00', []],
          ['GR', '39500.00', []],
        ],
        true,
        '39500.00',
      ],
      [
        ['4220'],
        [
          ['1b', '1000.00', ['4220']],
          ['1h', '13000.00', []],
          ['2b', '0.00', []],
          ['2g', '0.00', []],
          ['GR', '39500.00', []],
        ],
        true,
        '39500.00',
      ],
      '4220 is set on line 1b',
    ],
    'dues 1,000: on 2b by default; on 1b (and out of line 2) when set there; gross receipts the same'
  );
});

test('an income account the mapping misses is listed, and the check says by how much', async (t) => {
  await ownAccount(
    '4500',
    'Rental income (own account)',
    'Revenue and support'
  );
  await post('2026-08-02', [
    ['1010', 300, 0],
    ['4500', 0, 300],
  ]);
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  t.deepEqual(
    [r.partVIII.unmapped, r.partVIII.leftOut, r.partVIII.check],
    [
      [{ account: 'Rental income (own account)', accountNumber: '4500' }],
      [{ account: 'Rental income (own account)', amount: '300.00' }],
      {
        grossReceipts: '39800.00',
        partVIII: '39500.00',
        ties: false,
        difference: '-300.00',
      },
    ],
    'the own 4500 is unmapped, with its 300, and the check is 300 short'
  );
  // Put back: keep the remaining tests' figures.
  await post('2026-08-03', [
    ['4500', 300, 0],
    ['1010', 0, 300],
  ]);
});

test('assets: 500,000 at the year’s end leaves 990-N within the test; it may file 990 instead, not 990-EZ', async (t) => {
  await post('2026-12-30', [
    ['1010', 490500, 0],
    ['2700', 0, 490500],
  ]);
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  t.deepEqual(
    [
      r.totalAssets.amount,
      r.returnType,
      r.threshold?.returnType,
      r.mayInstead,
      /total assets 500,000 at the end of 2026/.test(r.reasons[1]),
    ],
    ['500000.00', '990-N', '990-N', ['990'], true],
    'total assets 500,000.00, receipts 39,500 in the first year: 990-N, or 990 instead'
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
      lines.some((l) => l.startsWith('grossReceipts,39500.00')),
      lines.includes('part,line,label,amount,accounts,note'),
      lines.includes(
        'VIII,1c,Fundraising events,12000.00,4320,sponsorships at events (4320)'
      ),
      lines.includes(
        // core2 r138b (Product/UX r138 S3-2): accounts split by "; ".
        'VIII,8b,Less: direct expenses (fundraising events),28000.00,8100; 8300,'
      ),
      lines.includes(
        'part,line,label,total,program,management,fundraising,accounts'
      ),
      lines.includes(
        'IX,25,Total functional expenses,5400.00,3900.00,1000.00,500.00,'
      ),
      lines.some((l) => /^VIII,10c,[^,]*,,,no sales-of-inventory/.test(l)),
    ],
    [
      '990-N',
      'key,value,source,note',
      `status,${FORM_990_PREVIEW_NOTE}`,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ],
    'the CSV: the preview line first, the figures, then Part VIII and Part IX; a none line has no amount'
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
    'stated.2024': '120000.00',
    'stated.2025': '1000.00',
    duesOnLine1b: '4220',
  });
  const f = (ok.payload as Any).form990;
  t.deepEqual(
    [
      ok.status,
      f.returnType,
      f.mayInstead,
      f.normally.average,
      f.reasons[1],
      f.normally.years.map((y: Any) => y.statedSource ?? y.source),
      f.partVIII.duesOnLine1b,
    ],
    [
      200,
      '990',
      [],
      '53500.00',
      'total assets 500,000 at the end of 2026 are 500,000 or more, so 990',
      ['stated on the page', 'stated on the page', 'books'],
      ['4220'],
    ],
    'the view is the tool: stated years and dues on 1b by query; normally 53,500 over the limit with assets 500,000: 990'
  );
  t.equal((await view({ fiscalYear: 'x' })).status, 400, 'a bad year: 400');
  t.equal(
    (await view({ fiscalYear: '2026', duesOnLine1b: '42x' })).status,
    400,
    'a bad account list: 400'
  );
  delete process.env.PACIOLI_APPROVER_TOKEN;
});

// lead r138, from core r97 (#103): the payroll taxes US payroll books per
// function (models/payroll/us/accounts.ts) are Part IX line 10, not 24e.
test('Part IX line 10: the payroll taxes 5110, 6110 and 7110, by function', async (t) => {
  await ownAccount('5110', 'Program payroll taxes', '5000');
  await ownAccount('6110', 'Administrative payroll taxes', '6000');
  await ownAccount('7110', 'Fundraising payroll taxes', '7000');
  await post('2026-08-01', [
    ['5110', 400, 0],
    ['6110', 300, 0],
    ['7110', 100, 0],
    ['2700', 0, 800],
  ]);
  const r = await summary({ fiscalYear: '2026', firstTaxYear: '2026' });
  const ten = r.partIX.lines.find((l: Any) => l.line === '10');
  t.deepEqual(
    ten && [ten.label, ten.total, ten.program, ten.management, ten.fundraising],
    ['Payroll taxes', '800.00', '400.00', '300.00', '100.00'],
    'line 10: 800, by program, management and fundraising'
  );
  t.deepEqual(
    r.partIX.unmappedToLine
      .map((x: Any) => x.accountNumber)
      .filter((x: string) => ['5110', '6110', '7110'].includes(x)),
    [],
    'none of the three falls to 24e'
  );
  t.equal(
    r.partIX.lines.map((l: Any) => l.line).indexOf('10'),
    r.partIX.lines.map((l: Any) => l.line).indexOf('11g') - 1,
    'line 10 comes before 11g, as on the form'
  );
});

closeTestFyo(std, __filename);
closeTestFyo(fyo, __filename);
