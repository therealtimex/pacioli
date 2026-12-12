/**
 * Pacioli (#104 P5, tools-dev; team/core-dev/plan-104.md §P5, Product/UX
 * W9): the Form 1120-H engine (regional/forms/us1120h.ts), pure, on
 * classed figures. The tool that reads the books into it comes with P0's
 * chart and classes.
 *
 * - The issue's example: 40 units at 250 a month, 20,000 to the reserve,
 *   1,200 of reserve interest: 99.0%, 100%, homes met; line 19 1,100.00,
 *   tax 330.00.
 * - Each test at its edge, on cents or counts, never on a rounded percent;
 *   a failed test in words with no figures; the homes test by area for a
 *   condominium and by lots for a residential association (Regulations
 *   section 1.528-4); not stated in words.
 * - Line 20: half a cent up; 0 when line 19 is 0 or less. Item E apart.
 * - The due date (the 3rd month for a June 30 year); a year before the
 *   table refused.
 * - The default classes by account number on P0's chart (core-dev: P5 owns
 *   them).
 * Synthetic figures only (rule 9).
 */
import test from 'tape';
import {
  defaultExpenseClass,
  defaultIncomeClass,
  dueDateMoved,
  dueDateOf,
  ExpenditureItem,
  FORM_1120H_PREVIEW_NOTE,
  form1120HPreview,
  Form1120HInput,
  IncomeItem,
  percentText,
  UnitItem,
} from 'regional/forms/us1120h';
import type { Fyo } from 'fyo';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { unclassedWords } from '../tools/us1120h';

const c = (dollars: number) => BigInt(Math.round(dollars * 100));
const units = (n: number, area: number | null = 1000): UnitItem[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `Unit ${101 + i}`,
    residential: true,
    area,
  }));
const property = (account: string, dollars: number): ExpenditureItem => ({
  account,
  amount: c(dollars),
  kind: 'expense',
  property: true,
  directlyConnected: false,
});

/** The issue's example, on its own synthetic association. */
const example = (over: Partial<Form1120HInput> = {}): Form1120HInput => ({
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  kind: 'condominium',
  income: [
    { account: '4100 - Assessments', amount: c(120000), class: 'exempt' },
    {
      account: '4950 - Interest - reserve',
      amount: c(1200),
      class: 'other',
      line: '2',
    },
  ],
  expenditures: [
    property('6100 - Management', 60000),
    property('6300 - Landscaping', 30000),
    property('6200 - Insurance', 10000),
  ],
  excluded: [
    {
      account: '3910 - Transfers to reserve fund',
      amount: c(20000),
      why: 'transfer',
    },
  ],
  units: units(40),
  ...over,
});

test('the issue’s example: 99.0%, 100%, homes met; line 19 1,100.00 and tax 330.00', (t) => {
  const r = form1120HPreview(example());
  const line = (n: string) => r.lines?.find((x) => x.line === n);
  t.deepEqual(
    [
      r.statusNote,
      r.grossIncome.words,
      r.expenditure.words,
      r.homes.words,
      r.items,
      r.mayFile1120H,
      r.notThisYear,
    ],
    [
      FORM_1120H_PREVIEW_NOTE,
      'Gross income test: 99.0% of gross income is exempt function income (at least 60% needed). Met.',
      "Expenditure test: 100% of expenditures are for the association's property (at least 90% needed). Met.",
      "Homes test: 100% of the units' area is used as homes (at least 85% needed). Met.",
      { B: '120000.00', C: '100000.00', D: '100000.00', E: '0.00' },
      true,
      null,
    ],
    'the three tests met, in Product/UX’s words; the 20,000 transfer is in no total'
  );
  t.deepEqual(
    [
      line('2')?.amount,
      line('2')?.accounts,
      line('8')?.amount,
      line('16')?.amount,
      line('17')?.amount,
      line('18')?.amount,
      line('19')?.amount,
      line('20')?.amount,
      [r.taxableIncome, r.tax],
      r.lines?.map((x) => x.line),
      r.expenditure.excluded,
    ],
    [
      '1200.00',
      [{ account: '4950 - Interest - reserve', amount: '1200.00' }],
      '1200.00',
      '0.00',
      '1200.00',
      '100.00',
      '1100.00',
      '330.00',
      ['1100.00', '330.00'],
      [
        '1',
        '2',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        '11',
        '12',
        '13',
        '14',
        '15',
        '16',
        '17',
        '18',
        '19',
        '20',
      ],
      [
        {
          account: '3910 - Transfers to reserve fund',
          amount: '20000.00',
          why: 'transfer',
        },
      ],
    ],
    '1,200 − 0 − 100 = 1,100; 30% = 330.00; lines 1–20 in order; the transfer listed as excluded'
  );
  t.deepEqual(
    [r.dueDate, r.dueNote, r.choice],
    [
      '2027-04-15',
      'Due 2027-04-15: the 15th day of the 4th month after the year ends (the next business day if that is a legal holiday).',
      "The association chooses each year between Form 1120-H (its tax for 2026: 330.00) and Form 1120, which can give less tax; Pacioli doesn't compare them. Check with your preparer.",
    ],
    'the due date and the choice'
  );
  t.end();
});

test('the gross income test at its edge: 60% met, a cent under not; the failure in words, no figures', (t) => {
  const at = (exempt: number, other: number) =>
    form1120HPreview(
      example({
        income: [
          { account: '4100 - Assessments', amount: c(exempt), class: 'exempt' },
          {
            account: '4300 - Member use fees',
            amount: c(other),
            class: 'other',
          },
        ],
      })
    );
  const met = at(60, 40);
  const under = at(59.99, 40.01);
  t.deepEqual(
    [
      [met.grossIncome.result, met.grossIncome.percent, met.mayFile1120H],
      [
        under.grossIncome.result,
        under.grossIncome.percent,
        under.grossIncome.shortBy,
        under.mayFile1120H,
        under.lines,
        under.tax,
        under.notThisYear,
      ],
    ],
    [
      ['met', '60', true],
      [
        'not-met',
        '59.9',
        '0.1',
        false,
        null,
        null,
        "Gross income test: 59.9% of gross income is exempt function income (at least 60% needed). Not met, short by 0.1 percentage points. For 2026 the association can't use Form 1120-H; it would file Form 1120. Check with your preparer.",
      ],
    ],
    '59.99% shows 59.9 (cut down, never up), decided on cents: not met, short by 0.1 from the shown figure, no lines'
  );
  t.end();
});

test('the expenditure test: 90% met, under not; income tax isn’t property; capital spending counts; transfers and investments don’t', (t) => {
  const r = (xs: ExpenditureItem[]) =>
    form1120HPreview(example({ expenditures: xs }));
  const at90 = r([
    property('6100 - Management', 90),
    {
      account: '6800 - Income taxes',
      amount: c(10),
      kind: 'expense',
      property: false,
      directlyConnected: false,
    },
  ]);
  const under = r([
    property('6100 - Management', 89.99),
    {
      account: '6800 - Income taxes',
      amount: c(10.01),
      kind: 'expense',
      property: false,
      directlyConnected: false,
    },
  ]);
  const capital = r([
    property('6100 - Management', 50),
    {
      account: '1510 - Clubhouse roof',
      amount: c(40),
      kind: 'capital',
      property: true,
      directlyConnected: false,
    },
    {
      account: '6800 - Income taxes',
      amount: c(10),
      kind: 'expense',
      property: false,
      directlyConnected: false,
    },
  ]);
  t.deepEqual(
    [
      [
        at90.expenditure.result,
        at90.expenditure.percent,
        at90.items.C,
        at90.items.D,
      ],
      [
        under.expenditure.result,
        under.expenditure.shortBy,
        under.notThisYear?.endsWith(
          "For 2026 the association can't use Form 1120-H; it would file Form 1120. Check with your preparer."
        ),
      ],
      [capital.expenditure.result, capital.items.C, capital.items.D],
      at90.expenditure.excludedNote,
    ],
    [
      ['met', '90', '90.00', '100.00'],
      ['not-met', '0.1', true],
      ['met', '90.00', '100.00'],
      "Transfers to funds held for future costs (such as the reserve) and investments aren't expenditures for the test (Form 1120-H instructions, Item C).",
    ],
    'decided on cents; 6800 counts in D but not C; a 15xx roof counts in both'
  );
  t.end();
});

test('the homes test: by area for a condominium, by lots for a residential association; not stated in words', (t) => {
  const condo = (res: number, other: number) =>
    form1120HPreview(
      example({
        units: [
          { name: 'Unit 101', residential: true, area: res },
          { name: 'Shop 1', residential: false, area: other },
        ],
      })
    ).homes;
  const lots = (res: number, other: number) =>
    form1120HPreview(
      example({
        kind: 'residential',
        units: [
          ...units(res, null),
          ...Array.from({ length: other }, (_, i) => ({
            name: `Lot C${i + 1}`,
            residential: false,
            area: null,
          })),
        ],
      })
    ).homes;
  const missing = form1120HPreview(
    example({
      units: [...units(2), { name: 'Unit 201', residential: true, area: null }],
    })
  );
  const noKind = form1120HPreview(example({ kind: null }));
  const failed = form1120HPreview(
    example({
      kind: 'residential',
      units: [
        ...units(16, null),
        ...Array.from({ length: 4 }, (_, i) => ({
          name: `Lot C${i + 1}`,
          residential: false,
          area: null,
        })),
      ],
    })
  );
  t.deepEqual(
    [
      [condo(850, 150).result, condo(850, 150).percent],
      [
        condo(849.99, 150.01).result,
        condo(849.99, 150.01).percent,
        condo(849.99, 150.01).shortBy,
      ],
      [lots(17, 3).result, lots(17, 3).words, lots(17, 3).basis],
      [lots(16, 4).result, lots(16, 4).shortBy],
    ],
    [
      ['met', '85'],
      ['not-met', '84.9', '0.1'],
      [
        'met',
        'Homes test: 85% of the lots are zoned residential (at least 85% needed). Met.',
        'lots',
      ],
      ['not-met', '5'],
    ],
    '85% of the area or of the lots, exactly; a hundredth of a square foot under is not met'
  );
  t.deepEqual(
    [
      [
        missing.homes.result,
        missing.homes.missingArea,
        missing.homes.words,
        missing.mayFile1120H,
        missing.tax,
      ],
      [noKind.homes.result, noKind.homes.words, noKind.mayFile1120H],
      [failed.mayFile1120H, failed.lines, failed.notThisYear],
    ],
    [
      [
        'not-stated',
        ['Unit 201'],
        "Homes test: not stated. Confirm that at least 85% of the units' area is used as homes, or give each unit's area and use.",
        true,
        '330.00',
      ],
      [
        'not-stated',
        "Homes test: not stated. Record the kind of association (condominium management or residential real estate management) in Settings, on the Association tab. A condominium's test counts the units' area used as homes; a residential association's counts the lots zoned residential. At least 85% is needed either way.",
        true,
      ],
      [
        false,
        null,
        "Homes test: 80% of the lots are zoned residential (at least 85% needed). Not met, short by 5 percentage points. For 2026 the association can't use Form 1120-H; it would file Form 1120. Check with your preparer.",
      ],
    ],
    'not stated: the figures stay, with the words for the owner to confirm; not met: no figures'
  );
  t.end();
});

test('line 20: half a cent up; 0 when line 19 is 0 or less; deductions by line; Item E apart from gross income', (t) => {
  const run = (
    income: IncomeItem[],
    expenditures: ExpenditureItem[] = example()
      .expenditures as ExpenditureItem[]
  ) => form1120HPreview(example({ income, expenditures }));
  const base: IncomeItem = {
    account: '4100 - Assessments',
    amount: c(120000),
    class: 'exempt',
  };
  const half = run([
    base,
    {
      account: '4900 - Interest - operating',
      amount: c(100.05),
      class: 'other',
      line: '2',
    },
  ]);
  const below = run([
    base,
    {
      account: '4900 - Interest - operating',
      amount: c(80),
      class: 'other',
      line: '2',
    },
  ]);
  const connected = run(
    [
      base,
      { account: '4300 - Member use fees', amount: c(5000), class: 'other' },
      {
        account: '4960 - Municipal bond interest',
        amount: c(700),
        class: 'taxExempt',
      },
    ],
    [
      property('6100 - Management', 90000),
      {
        account: '6350 - Clubhouse rental costs',
        amount: c(1000),
        kind: 'expense',
        property: true,
        directlyConnected: true,
        line: '10',
      },
      {
        account: '6810 - Licenses',
        amount: c(400),
        kind: 'expense',
        property: false,
        directlyConnected: true,
        line: '12',
      },
      {
        account: '6900 - Bank charges',
        amount: c(100),
        kind: 'expense',
        property: false,
        directlyConnected: true,
      },
    ]
  );
  const line = (r: typeof half, n: string) =>
    r.lines?.find((x) => x.line === n)?.amount;
  t.deepEqual(
    [
      [line(half, '19'), half.tax],
      [
        line(below, '17'),
        line(below, '19'),
        below.tax,
        below.taxableIncome,
        below.lines?.find((x) => x.line === '19')?.note,
        half.lines?.find((x) => x.line === '19')?.note,
      ],
      [
        line(connected, '7'),
        line(connected, '10'),
        line(connected, '12'),
        line(connected, '15'),
        line(connected, '16'),
        line(connected, '19'),
        connected.tax,
        connected.items.E,
        connected.grossIncome.total,
      ],
    ],
    [
      ['0.05', '0.02'],
      // Sweep 12-12 (verifier-2 r187 S4-1): line 17 keeps its figure; 19 is 0.
      [
        '80.00',
        '0.00',
        '0.00',
        '0.00',
        "Line 19 is 0.00, not −20.00: taxable income is what's left after the deductions, if anything, and an association can't carry a loss to another year.",
        undefined,
      ],
      [
        '5000.00',
        '1000.00',
        '400.00',
        '100.00',
        '1500.00',
        '3400.00',
        '1020.00',
        '700.00',
        '125000.00',
      ],
    ],
    '0.015 → 0.02; line 19 0.00 (not −20.00), said, → no tax; member use fees on 7, deductions on 10/12/15, tax-exempt interest on E only'
  );
  t.end();
});

test('the due date, a percent shown, a year before the table refused, no gross income not stated', (t) => {
  let refused = '';
  try {
    form1120HPreview(
      example({
        fiscalYear: '2024',
        fromDate: '2024-01-01',
        toDate: '2024-12-31',
      })
    );
  } catch (e) {
    refused = String((e as Error).message);
  }
  const none = form1120HPreview(example({ income: [] }));
  const weekend = form1120HPreview(
    example({
      fiscalYear: '2027',
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
    })
  );
  t.deepEqual(
    [
      [
        dueDateOf('2026-12-31'),
        dueDateOf('2026-06-30'),
        dueDateOf('2026-03-31'),
        dueDateOf('2026-09-30'),
      ],
      [weekend.dueDate, weekend.dueNote, dueDateMoved('2029-04-15')],
      [percentText(2n, 3n), percentText(1n, 1n), percentText(1999n, 2000n)],
      refused,
      [
        none.grossIncome.result,
        none.mayFile1120H,
        none.lines,
        none.notThisYear,
      ],
    ],
    [
      ['2027-04-15', '2026-09-15', '2026-07-15', '2027-01-15'],
      [
        '2028-04-17',
        'Due 2028-04-17: the 15th day of the 4th month after the year ends is 2028-04-15, a weekend, so it moves to the next business day.',
        '2029-04-16',
      ],
      ['66.6', '100', '99.9'],
      'Form 1120-H: Pacioli has the figures for tax years from 2025-01-01 only; 2024 begins 2024-01-01.',
      [
        'not-stated',
        false,
        null,
        "Whether the association can use Form 1120-H for 2026 isn't known yet: Gross income test: no gross income is recorded for 2026 yet, so there's nothing to measure. Record the year's assessments and other income first.",
      ],
    ],
    'June 30 → the 3rd month; a Saturday 15th shows the Monday; 2/3 reads 66.6 and 99.95% 99.9 (cut down); 2024 refused; no income: not known, record the year'
  );
  t.end();
});

test('the default classes by number on P0’s chart: the longest prefix wins; an unnamed income account is other, never exempt', (t) => {
  const inc = (n: string) => {
    const d = defaultIncomeClass(n);
    return [d.class, d.line ?? null, d.named];
  };
  t.deepEqual(
    [
      [
        '4100',
        '4110',
        '4150',
        '4200',
        '4300',
        '4910',
        '4950',
        '4920',
        '4930',
        '4990',
      ].map(inc),
      ['6100', '6800', '6810', '7000'].map(
        (n) => defaultExpenseClass(n).property
      ),
      defaultExpenseClass('6100').directlyConnected,
    ],
    [
      [
        ['exempt', null, true],
        ['exempt', null, true],
        ['exempt', null, true],
        ['exempt', null, true],
        ['other', '7', true],
        ['other', '2', true],
        ['other', '2', true],
        ['other', '7', true],
        ['exempt', null, true],
        ['other', '7', false],
      ],
      [true, false, true, true],
      false,
    ],
    'assessments, late fees and discounts exempt; use fees and interest other; 6800 not property (6810 is); none connected'
  );
  t.end();
});

/* ------------------------------------------------- the tool, on the books */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-form-1120h-104-0123456789';
const opened: Fyo[] = [];
let seq = 0;

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Preview Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `p5-${tool}-${++seq}`,
    agentId: 'p5-agent',
    reason: 'the association year (synthetic)',
    ...input,
  });
const preview = (fyo: Fyo) =>
  read(fyo, 'get_form_1120h_preview', { fiscalYear: '2026' });

async function post(
  fyo: Fyo,
  date: string,
  rows: [string, number, number][],
  entryType = 'Journal Entry'
) {
  const names = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) names.set(String(r.accountNumber), String(r.name));
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: new Date(`${date}T00:00:00`),
  });
  for (const [n, debit, credit] of rows)
    await je.append('accounts', {
      account: names.get(n),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}

test('the tool: a condominium’s year from the books; a close changes nothing; the view', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const fyo = await company('hoa');
  await write(fyo, 'update_hoa_settings', { associationKind: 'condominium' });
  for (const [name, share, area] of [
    ['Unit 1 (synthetic)', '45', '1000'],
    ['Unit 2 (synthetic)', '55', '1250'],
  ])
    await write(fyo, 'create_property_unit', { name, share, area });
  // A unit no longer in use (disabled): not counted.
  await write(fyo, 'create_property_unit', {
    name: 'Unit 3 (synthetic, closed)',
    share: '0',
    area: '5000',
    residential: false,
  });
  const closedUnit = await fyo.doc.getDoc(
    ModelNameEnum.PropertyUnit,
    'Unit 3 (synthetic, closed)'
  );
  await closedUnit.setAndSync('disabled', true);
  await post(fyo, '2026-02-01', [
    ['1010', 99000, 0],
    ['4110', 0, 99000],
  ]);
  await post(fyo, '2026-03-01', [
    ['1051', 1000, 0],
    ['4950', 0, 1000],
  ]);
  await post(fyo, '2026-04-01', [
    ['6700', 50000, 0],
    ['6500', 20000, 0],
    ['1010', 0, 70000],
  ]);
  await post(fyo, '2026-05-01', [
    ['1510', 5000, 0],
    ['1010', 0, 5000],
  ]);
  await post(fyo, '2026-06-01', [
    ['3910', 20000, 0],
    ['3920', 0, 20000],
  ]);
  await post(fyo, '2026-07-01', [
    ['1400', 10000, 0],
    ['1051', 0, 10000],
  ]);
  const p = await preview(fyo);
  const lines = (p.lines as Any[])
    .filter((l) => l.amount !== '0.00')
    .map((l) => [l.line, l.amount]);
  t.deepEqual(
    [
      [p.grossIncome.result, p.grossIncome.exempt, p.grossIncome.total],
      [p.expenditure.result, p.expenditure.property, p.expenditure.total],
      p.expenditure.items.map((i: Any) => [i.account, i.amount, i.kind]),
      p.expenditure.excluded.map((i: Any) => [i.account, i.amount, i.why]),
      [p.homes.result, p.homes.basis, p.homes.residential, p.homes.total],
      lines,
      [p.taxableIncome, p.tax, p.dueDate, p.notThisYear],
      p.notes,
      p.unclassed,
    ],
    [
      ['met', '99000.00', '100000.00'],
      ['met', '75000.00', '75000.00'],
      [
        ['1510 - Buildings and improvements', '5000.00', 'capital'],
        ['6500 - Insurance', '20000.00', 'expense'],
        ['6700 - Repairs, maintenance and grounds', '50000.00', 'expense'],
      ],
      [
        ['1400 - Reserve investments', '10000.00', 'investment'],
        ['3910 - Transfers to reserve fund', '20000.00', 'transfer'],
      ],
      ['met', 'area', '2250', '2250'],
      [
        ['2', '1000.00'],
        ['8', '1000.00'],
        ['17', '1000.00'],
        ['18', '100.00'],
        ['19', '900.00'],
        ['20', '270.00'],
      ],
      ['900.00', '270.00', '2027-04-15', null],
      [
        {
          account: '4950 - Interest - reserve',
          note: "Interest earned on the reserve (money set aside for future costs) isn't exempt function income (Form 1120-H instructions).",
          recordAt: { account: '4950 - Interest - reserve', fromYear: '2026' },
        },
      ],
      [],
    ],
    '99% exempt, 100% property (capital in; the reserve transfer and investment out), homes 100%; line 19 900.00, tax 270.00'
  );
  await post(
    fyo,
    '2026-12-31',
    [
      ['4110', 99000, 0],
      ['4950', 1000, 0],
      ['6700', 0, 50000],
      ['6500', 0, 20000],
      ['3100', 0, 30000],
    ],
    'Closing Entry'
  );
  const closed = await preview(fyo);
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'form-1120h-preview',
      query: { fiscalYear: '2026' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  t.deepEqual(
    [closed, view.status, (view.payload as Any).form1120h?.tax],
    [p, 200, '270.00'],
    'the close changes nothing; the view mirrors the tool'
  );
  t.end();
});

test('the tool: a failed test shows no figures; the kind not recorded; an income account the defaults don’t name', async (t) => {
  const fyo = await company('hoa');
  const root = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Income', parentAccount: null as Any },
    })) as Any[]
  )[0].name;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '4400 - Parking (synthetic)',
      accountNumber: '4400',
      parentAccount: root,
      rootType: 'Income',
      isGroup: false,
    })
    .sync();
  // No number of its own, under 4100 - Assessments: exempt, as its group.
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Pool assessments (synthetic)',
      parentAccount: '4100 - Assessments',
      rootType: 'Income',
      isGroup: false,
    })
    .sync();
  await post(fyo, '2026-02-01', [
    ['1010', 40000, 0],
    ['4110', 0, 40000],
  ]);
  const pool = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date('2026-02-02T00:00:00'),
  });
  await pool.append('accounts', {
    account: '1010 - Cash on hand',
    debit: fyo.pesa(10000),
    credit: fyo.pesa(0),
  } as Any);
  await pool.append('accounts', {
    account: 'Pool assessments (synthetic)',
    debit: fyo.pesa(0),
    credit: fyo.pesa(10000),
  } as Any);
  await pool.sync();
  await pool.submit();
  await post(fyo, '2026-03-01', [
    ['1010', 40000, 0],
    ['4300', 0, 40000],
  ]);
  await post(fyo, '2026-03-02', [
    ['1010', 10000, 0],
    ['4400', 0, 10000],
  ]);
  await post(fyo, '2026-04-01', [
    ['6700', 30000, 0],
    ['1010', 0, 30000],
  ]);
  const p = await preview(fyo);
  t.deepEqual(
    [
      [p.grossIncome.result, p.grossIncome.percent, p.grossIncome.shortBy],
      / 10,000\.00 of the gross income is in accounts Pacioli doesn't sort by default \(see the accounts below\)\.$/.test(
        p.grossIncome.words
      ),
      p.mayFile1120H,
      /it would file Form 1120\. Check with your preparer\.$/.test(
        p.notThisYear ?? ''
      ),
      [p.taxableIncome, p.tax],
      [p.homes.result, p.kind],
      /^Homes test: not stated\. Record the kind of association \(condominium management or residential real estate management\) in Settings, on the Association tab\./.test(
        p.homes.words
      ),
      p.unclassed,
      p.unclassedWords,
      p.notes.map((n: Any) => n.account),
    ],
    [
      ['not-met', '50', '10'],
      true,
      false,
      true,
      [null, null],
      ['not-stated', null],
      true,
      [
        {
          account: '4400 - Parking (synthetic)',
          amount: '10000.00',
          recordAt: { account: '4400 - Parking (synthetic)', fromYear: '2026' },
        },
      ],
      "4400 - Parking (synthetic) isn't among the accounts Pacioli sorts by default, so it's counted as other income, not as exempt function income, in the 60% test. Ask your preparer whether it's exempt function income instead (if it is, the test may pass), and record their answer in the approval page's settings, under Accounts on Form 1120-H.",
      ['4300 - Member use fees'],
    ],
    '50% exempt: not met by 10 points, no figures; the kind not recorded; 4400 other and listed'
  );
  t.end();
});

test('the unsorted accounts’ sentence: by whether the lines show; the test may pass only when the 60% test failed; the place last (Product/UX on P5 and P5b)', (t) => {
  const shown = { linesShown: true, grossFailed: false };
  const gross = { linesShown: false, grossFailed: true };
  const other = { linesShown: false, grossFailed: false };
  t.deepEqual(
    [
      unclassedWords([], shown),
      unclassedWords([], gross),
      unclassedWords(['4400 - Parking'], shown),
      unclassedWords(
        ['4400 - Parking', '4410 - Laundry', '4420 - Storage'],
        shown
      ),
      unclassedWords(['4400 - Parking'], gross),
      unclassedWords(['4400 - Parking', '4410 - Laundry'], gross),
      unclassedWords(['4400 - Parking'], other),
    ],
    [
      null,
      null,
      "4400 - Parking isn't among the accounts Pacioli sorts by default, so it's counted as other income: taxed on line 7, and not as exempt function income in the 60% test. Ask your preparer whether it's exempt function income instead, and record their answer in the approval page's settings, under Accounts on Form 1120-H.",
      "4400 - Parking, 4410 - Laundry and 4420 - Storage aren't among the accounts Pacioli sorts by default, so they're counted as other income: taxed on line 7, and not as exempt function income in the 60% test. Ask your preparer whether they're exempt function income instead, and record their answer in the approval page's settings, under Accounts on Form 1120-H.",
      "4400 - Parking isn't among the accounts Pacioli sorts by default, so it's counted as other income, not as exempt function income, in the 60% test. Ask your preparer whether it's exempt function income instead (if it is, the test may pass), and record their answer in the approval page's settings, under Accounts on Form 1120-H.",
      "4400 - Parking and 4410 - Laundry aren't among the accounts Pacioli sorts by default, so they're counted as other income, not as exempt function income, in the 60% test. Ask your preparer whether they're exempt function income instead (if they are, the test may pass), and record their answer in the approval page's settings, under Accounts on Form 1120-H.",
      "4400 - Parking isn't among the accounts Pacioli sorts by default, so it's counted as other income, not as exempt function income, in the 60% test. Ask your preparer whether it's exempt function income instead, and record their answer in the approval page's settings, under Accounts on Form 1120-H.",
    ]
  );
  t.end();
});

test('the tool: a year before the form’s table is refused in words, not an internal error (verifier-2 r187 S3-1)', async (t) => {
  const fyo = await company('hoa');
  let got: Any = null;
  try {
    await read(fyo, 'get_form_1120h_preview', { fiscalYear: '2024' });
  } catch (e) {
    const err = e as AgentToolError;
    got = [err.code, err.message, (err.details as Any)?.field];
  }
  t.deepEqual(got, [
    'VALIDATION_ERROR',
    "fiscalYear: Pacioli's Form 1120-H preview starts with 2025, so there's no preview for 2024. Choose 2025 or later.",
    'fiscalYear',
  ]);
  t.end();
});

test('the tool: refused for a company that isn’t an association', async (t) => {
  const fyo = await company('c-corp');
  let got: Any = null;
  try {
    await preview(fyo);
  } catch (e) {
    const err = e as AgentToolError;
    got = [err.code, (err.details as Any)?.reason, err.message];
  }
  t.deepEqual(got, [
    'BUSINESS_RULE_VIOLATION',
    'FORM_1120H_NOT_AN_ASSOCIATION',
    "Form 1120-H is for a homeowners' or condo association, and this company is a C corporation in 2026, so there's no Form 1120-H preview. If it is an association, change its type in Settings.",
  ]);
  t.end();
});

test('close the companies', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
