/**
 * Pacioli (#105 piece 105-5, tools-dev; plan-105 §5, Product/UX B4, Q1, Q2
 * and words-105-5): a private foundation's minimum distribution, Form
 * 990-PF Parts IX–XII.
 *
 * - The engine (regional/forms/us990pfDistribution.ts), pure: the issue's
 *   example made exact (1d 2,000,000.00; line 4 30,000.00; MIR 98,500.00;
 *   distributable 97,666.00; 80,000.00 distributed; 17,666.00 to
 *   distribute by the end of next year); the next year (due from 90 days
 *   before; late on a closed year; an excess carried); a carryover aging
 *   out (expiring) and one applied oldest first; a missing month; a short
 *   year; the cash, fundraising, other-asset and debt sentences.
 * - The tool on a synthetic foundation's books, from 2025: the stated
 *   opening, Parts IX–XII from the values and the trial balance, 2026
 *   rolled from Pacioli's 2025 figures (due, then late), other assets
 *   undetermined until recorded.
 * - The owner's figures (POST /api/approvals/settings form990pfFigure):
 *   recorded, the same again, and the refusals.
 * Synthetic figures only (rule 9).
 */
import test from 'tape';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import {
  DistributionInput,
  distributionPreview,
  GRANTS_PAID_BASIS,
  NOT_IN_PACIOLI,
} from 'regional/forms/us990pfDistribution';
import { FORM_990PF_PREVIEW_NOTE } from 'regional/forms/us990pf';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { distributionOf } from '../tools/us990pfDistribution';

const c = (dollars: number) => BigInt(Math.round(dollars * 100));
const SOURCE = 'Form 990-PF 2025, Part XII (synthetic)';
const PLACE =
  "the approval page's settings, under Form 990-PF: figures from your preparer";

const monthEnds = (year: number, count: number) =>
  Array.from({ length: count }, (_, i) =>
    new Date(Date.UTC(year, i + 1, 0)).toISOString().slice(0, 10)
  );
const months = (year: number, count = 12, value = 1950000) =>
  monthEnds(year, count).map((asOf) => ({
    asOf,
    investments: c(value) as bigint | null,
    cashStart: c(50000),
    cashEnd: c(50000),
  }));

const example = (over: Partial<DistributionInput> = {}): DistributionInput => ({
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  nextToDate: '2027-12-31',
  today: '2027-02-01',
  months: months(2026),
  otherAssetAccounts: [],
  otherAssetsStated: null,
  debtAccounts: [],
  debtStated: null,
  tax: c(834),
  grantsExpense: c(70000),
  grantsPayableChange: 0n,
  expenses: [
    {
      account: '6100 - Administrative salaries and benefits',
      amount: c(10000),
    },
  ],
  payables: [],
  notCounted: [],
  leftOut: [],
  opening: {
    from: 'stated',
    undistributed: 0n,
    older: 0n,
    excess: [],
    source: SOURCE,
  },
  ...over,
});

test('the issue’s example made exact: 17,666.00 to distribute by the end of next year, in B4’s words', (t) => {
  const r = distributionPreview(example());
  t.deepEqual(
    [
      [r.status, r.statusNote, r.decided, r.yearInProgress],
      [
        r.partIX.line1a,
        r.partIX.line1b,
        r.partIX.line1c,
        r.partIX.line1d,
        r.partIX.line2,
        r.partIX.line3,
        r.partIX.line4,
        r.partIX.line5,
        r.partIX.line6,
      ],
      [r.partX.line1, r.partX.line2a, r.partX.line7],
      [r.partXI.grantsPaid, r.partXI.line1a, r.partXI.line4],
      [
        r.partXII.line1,
        r.partXII.line2a,
        r.partXII.line4a,
        r.partXII.line4d,
        r.partXII.line4e,
        r.partXII.line5,
        r.partXII.line6e,
        r.partXII.line6f,
      ],
      r.headline,
      r.reason,
      r.sentences.opening,
      r.sentences.grantsPaid,
      r.sentences.notInPacioli,
      r.warnings,
      r.carry,
    ],
    [
      ['preview', FORM_990PF_PREVIEW_NOTE, true, false],
      [
        '1950000.00',
        '50000.00',
        '0.00',
        '2000000.00',
        '0.00',
        '2000000.00',
        '30000.00',
        '1970000.00',
        '98500.00',
      ],
      ['98500.00', '834.00', '97666.00'],
      ['70000.00', '80000.00', '80000.00'],
      [
        '97666.00',
        '0.00',
        '0.00',
        '80000.00',
        '0.00',
        '0.00',
        '0.00',
        '17666.00',
      ],
      'To distribute by 2027-12-31: 17,666.00.',
      '5% of the average value of investments and cash not used for charitable work: 98,500.00; less the excise tax, 834.00; less what was distributed in 2026, 80,000.00.',
      "Carried into 2026: undistributed income from 2025, 0.00. From 'Form 990-PF 2025, Part XII (synthetic)' (as you recorded).",
      GRANTS_PAID_BASIS,
      NOT_IN_PACIOLI,
      [],
      { undistributed: c(17666), older: 0n, excess: [] },
    ],
    'Parts IX–XII; the headline and reason word for word'
  );
  t.end();
});

const nextYear = (qualifying: number, today: string, count: number) =>
  example({
    fiscalYear: '2027',
    fromDate: '2027-01-01',
    toDate: '2027-12-31',
    nextToDate: '2028-12-31',
    today,
    months: months(2027, count),
    grantsExpense: c(qualifying),
    expenses: [],
    opening: { from: 'books', undistributed: c(17666), older: 0n, excess: [] },
  });

test('the next year: due from 90 days before, late on a closed year, an excess carried', (t) => {
  const due = distributionPreview(nextYear(9000, '2027-10-15', 9));
  const early = distributionPreview(nextYear(9000, '2027-10-01', 9));
  const late = distributionPreview(nextYear(13454, '2028-01-10', 12));
  const over = distributionPreview(nextYear(120000, '2028-01-10', 12));
  t.deepEqual(
    [
      due.warnings,
      due.sentences.yearInProgress,
      due.sentences.opening,
      due.reason,
      due.headline,
      due.due,
      early.warnings,
      late.warnings,
      [late.partXII.line6e, late.carry?.older],
      [
        over.partXII.line4a,
        over.partXII.line4d,
        over.partXII.line4e,
        over.partXII.line6f,
        over.partXII.line10,
      ],
      over.headline,
      over.carry?.excess,
    ],
    [
      [
        {
          kind: 'due',
          words:
            "2026's minimum distribution is due by 2027-12-31: 17,666.00. Distributed so far: 9,000.00; left: 8,666.00.",
        },
      ],
      "2027 isn't over: these figures use the month ends to September 2027 and what's been distributed so far.",
      "From Pacioli's 2026 figures.",
      "5% of the average value of investments and cash not used for charitable work: 98,500.00; less the excise tax, 834.00; less what was distributed in 2027 for 2027's own amount, 0.00 (the first 9,000.00 went to 2026's amount).",
      'To distribute by 2028-12-31: 97,666.00.',
      {
        year: '2026',
        by: '2027-12-31',
        amount: '17666.00',
        distributed: '9000.00',
        left: '8666.00',
        shownFrom: '2027-10-02',
      },
      [],
      [
        {
          kind: 'late',
          words:
            "2026's minimum distribution wasn't fully made by 2027-12-31: 4,212.00 is still undistributed. A 30% tax on that amount may apply. Distribute it as soon as you can, and talk to your US preparer.",
        },
      ],
      ['4212.00', c(4212)],
      [
        '17666.00',
        '97666.00',
        '4668.00',
        '0.00',
        [{ year: 2027, amount: '4668.00' }],
      ],
      "2027's minimum distribution is met: nothing more to distribute by 2028-12-31.",
      [{ year: 2027, amount: c(4668) }],
    ],
    'Q1: 90 days; Q2: the 30% named, with the action; 4a before 4d, the rest out of corpus'
  );
  t.end();
});

test('a carryover from 5 years back ages out (expiring); carryovers are applied oldest first', (t) => {
  const aging = distributionPreview(
    example({
      today: '2026-11-15',
      months: months(2026, 10),
      grantsExpense: c(110000),
      opening: {
        from: 'stated',
        undistributed: 0n,
        older: 0n,
        excess: [
          { year: 2021, amount: c(1500) },
          { year: 2024, amount: c(800) },
        ],
        source: SOURCE,
      },
    })
  );
  const oldest = distributionPreview(
    example({
      grantsExpense: c(86166),
      opening: {
        from: 'stated',
        undistributed: 0n,
        older: 0n,
        excess: [
          { year: 2022, amount: c(1000) },
          { year: 2024, amount: c(800) },
        ],
        source: SOURCE,
      },
    })
  );
  t.deepEqual(
    [
      aging.partXII.line3,
      [
        aging.partXII.line3f,
        aging.partXII.line4e,
        aging.partXII.line5,
        aging.partXII.line6a,
        aging.partXII.line8,
        aging.partXII.line9,
      ],
      aging.partXII.line10,
      aging.warnings,
      aging.sentences.opening,
      [
        oldest.partXII.line4d,
        oldest.partXII.line5,
        oldest.partXII.line6f,
        oldest.partXII.line8,
        oldest.partXII.line10,
      ],
      oldest.reason,
    ],
    [
      [
        { year: 2021, amount: '1500.00' },
        { year: 2024, amount: '800.00' },
      ],
      ['2300.00', '22334.00', '0.00', '24634.00', '1500.00', '23134.00'],
      [
        { year: 2024, amount: '800.00' },
        { year: 2026, amount: '22334.00' },
      ],
      [
        {
          kind: 'expiring',
          words:
            "1,500.00 of extra distributions from 2021 can't be used after this year.",
        },
      ],
      "Carried into 2026: undistributed income from 2025, 0.00; extra distributions from 2021, 1,500.00, and from 2024, 800.00. From 'Form 990-PF 2025, Part XII (synthetic)' (as you recorded).",
      [
        '96166.00',
        '1500.00',
        '0.00',
        '0.00',
        [{ year: 2024, amount: '300.00' }],
      ],
      '5% of the average value of investments and cash not used for charitable work: 98,500.00; less the excise tax, 834.00; less what was distributed in 2026, 96,166.00; less extra distributions carried from earlier years, 1,500.00.',
    ],
    'line 8 is 2021’s; 2022’s is used before 2024’s'
  );
  t.end();
});

test('a missing month: not decided, named, never taken as 0; a short year of 184 days', (t) => {
  const m = months(2026);
  m[2] = { ...m[2], investments: null };
  const missing = distributionPreview(
    example({ months: m, opening: { from: 'unknown', why: 'notStated' } })
  );
  // Product/UX on 105-5 as built, #4: each clause's own next step.
  const none = distributionPreview(
    example({ months: [], today: '2026-01-20' })
  );
  const prevOpen = distributionPreview(
    example({
      months: m,
      opening: { from: 'unknown', why: 'previousUndecided' },
    })
  );
  // verifier-2 r189 S4-1: cash paid mid-May; 1b averages each month's
  // start and end, not the end alone.
  const midMonth = distributionPreview(
    example({
      months: months(2026).map((x, i) =>
        i < 4
          ? x
          : i === 4
          ? { ...x, cashEnd: c(40000) }
          : { ...x, cashStart: c(40000), cashEnd: c(40000) }
      ),
    })
  );
  const short = distributionPreview(
    example({ fromDate: '2026-07-01', months: months(2026).slice(6), tax: 0n })
  );
  // Product/UX on 105-6 as built, S4-5 (and r189 S4-2): "Record it" for
  // last year's amount alone; every month said once, "so far" mid-year.
  const onlyOpening = distributionPreview(
    example({ opening: { from: 'unknown', why: 'notStated' } })
  );
  const noValues = months(2026).map((x) => ({ ...x, investments: null }));
  const allMissing = distributionPreview(example({ months: noValues }));
  const soFar = distributionPreview(
    example({ months: noValues.slice(0, 5), today: '2026-06-10' })
  );
  t.deepEqual(
    [
      [
        missing.decided,
        missing.partIX.line1a,
        missing.partIX.line6,
        missing.partIX.fromKnownMonthsOnly,
      ],
      missing.missing,
      missing.headline,
      missing.reason,
      missing.recordAt,
      missing.carry,
      [
        short.partIX.line5,
        short.partIX.line6,
        short.partIX.shortYear?.days,
        short.partIX.shortYear?.ofYear,
      ],
      short.sentences.shortYear,
      none.headline,
      prevOpen.headline,
      midMonth.partIX.line1b,
      onlyOpening.headline,
      allMissing.headline,
      soFar.headline,
    ],
    [
      [false, null, null, '1950000.00'],
      {
        months: ['2026-03'],
        opening: 'notStated',
        otherAssets: false,
        acquisitionDebt: false,
      },
      "The minimum distribution can't be worked out yet: values are missing for March 2026, and last year's undistributed amount isn't known. Record them, or ask your preparer for last year's figure.",
      null,
      [{ section: 'form990pfFigure', fiscalYear: '2026', kind: 'opening' }],
      null,
      ['1970000.00', '49654.79', 184, 365],
      '2026 is a short year (184 days), so the 5% is taken for 184 of 365 days: 49,654.79.',
      "The minimum distribution can't be worked out yet: no month of 2026 has ended yet. It can be worked out once January 2026 ends.",
      "The minimum distribution can't be worked out yet: values are missing for March 2026, and 2025's minimum distribution isn't worked out yet. Open 2025's figures to see what they're missing. Record them.",
      // (4 × 100,000 + (50,000 + 40,000) + 7 × 80,000) ÷ 24
      '43750.00',
      "The minimum distribution can't be worked out yet: last year's undistributed amount isn't known. Record it, or ask your preparer for last year's figure.",
      "The minimum distribution can't be worked out yet: values are missing for every month of 2026. Record them.",
      "The minimum distribution can't be worked out yet: values are missing for every month of 2026 so far. Record them.",
    ],
    'B4’s missing-input sentence; line 6 × 184/365'
  );
  t.end();
});

test('the cash basis by direction, fundraising, other assets and debt in Product/UX’s words', (t) => {
  const rose = distributionPreview(
    example({
      payables: [{ account: '2010 - Accounts payable', amount: c(6000) }],
      notCounted: [
        {
          account: '7100 - Fundraising salaries and benefits',
          amount: c(2400),
        },
      ],
      otherAssetAccounts: [
        '1110 - Accounts receivable',
        '1200 - Prepaid expenses',
      ],
      debtAccounts: ['2700 - Loans payable'],
    })
  );
  const fell = distributionPreview(
    example({
      payables: [{ account: '2010 - Accounts payable', amount: -c(6000) }],
      otherAssetAccounts: ['1200 - Prepaid expenses'],
      otherAssetsStated: {
        amount: c(3200),
        source: 'Preparer letter (synthetic)',
      },
      debtAccounts: ['2700 - Loans payable'],
      debtStated: { amount: 0n, source: 'Preparer letter (synthetic)' },
    })
  );
  t.deepEqual(
    [
      rose.sentences.cash,
      [rose.partXI.cashAdjustment, rose.partXI.line1a],
      rose.partXI.notCounted.map((x) => x.words),
      rose.sentences.otherAssets,
      rose.sentences.acquisitionDebt,
      rose.headline,
      rose.recordAt.map((x) => x.kind),
      fell.sentences.cash,
      [
        fell.partXI.cashAdjustment,
        fell.partXI.line1a,
        fell.partIX.line1c,
        fell.partIX.line1d,
        fell.partIX.line2,
      ],
      fell.sentences.otherAssets,
      fell.sentences.acquisitionDebt,
      fell.recordAt,
    ],
    [
      "The form counts what was paid in the year. Pacioli's books record grants and expenses when they're owed, not when they're paid. Payables rose by 6,000.00 in the year: owed but not yet paid, so left out. Your preparer confirms the cash figure.",
      ['-6000.00', '74000.00'],
      [
        '7100 - Fundraising salaries and benefits, 2,400.00: not counted as a qualifying distribution. Your preparer decides whether any of it is charitable.',
      ],
      `1110 - Accounts receivable and 1200 - Prepaid expenses have balances. Your preparer decides how much of them counts toward the minimum (line 1c, other assets) and how much is used for charitable work. Record their figure, or 0, in ${PLACE}.`,
      `2700 - Loans payable has a balance, so the debt taken on to buy investments isn't known. Record your preparer's figure, or 0 if none of it was for investments, in ${PLACE}.`,
      "The minimum distribution can't be worked out yet: other assets (line 1c) aren't known, and debt for investments (line 2) isn't known. Record them.",
      ['otherAssets', 'acquisitionDebt'],
      "The form counts what was paid in the year. Pacioli's books record grants and expenses when they're owed, not when they're paid. Payables fell by 6,000.00: paid this year for earlier years, so added. Your preparer confirms the cash figure.",
      ['6000.00', '86000.00', '3200.00', '2003200.00', '0.00'],
      "Recorded for 2026: other assets (line 1c), 3,200.00, from 'Preparer letter (synthetic)' (as you recorded).",
      "Recorded for 2026: debt for investments (line 2), 0.00, from 'Preparer letter (synthetic)' (as you recorded).",
      [],
    ],
    'S4 words; a recorded figure is used and echoed'
  );
  t.end();
});

// The tool on a synthetic foundation's books.

const APPROVER_TOKEN = 'test-approver-token-distribution-105-0123456789ab';
const opened: Fyo[] = [];

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.end();
});

async function company(organizationType: string, from = 2025): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Distribution Sample ${organizationType} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: `${from}-01-01`,
    fiscalYearEnd: `${from}-12-31`,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function numbers(fyo: Fyo) {
  const m = new Map<string, string>();
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) m.set(String(r.accountNumber), String(r.name));
  return (n: string) => {
    const name = m.get(n);
    if (!name) throw new Error(`no account ${n}`);
    return name;
  };
}

async function post(fyo: Fyo, date: string, rows: [string, number, number][]) {
  const n = await numbers(fyo);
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

const settings = (fyo: Fyo, body: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'from the preparer (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const figure = (fyo: Fyo, form990pfFigure: Record<string, unknown>) =>
  settings(fyo, { form990pfFigure });

async function value(fyo: Fyo, asOf: string, fairValue: string) {
  const r = await settings(fyo, {
    investmentValuation: {
      account: '1410',
      asOf,
      fairValue,
      source: `Custodian statement ${asOf.slice(0, 7)} (synthetic)`,
    },
  });
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
}

const distribution = (fyo: Fyo, fiscalYear: string, today: string) =>
  distributionOf({ fyo, store: undefined } as Any, fiscalYear, { today });

async function fails(p: Promise<unknown>): Promise<[string, string, unknown]> {
  try {
    await p;
  } catch (e) {
    const x = e as AgentToolError;
    return [x.code, x.message, x.details?.reason ?? x.details?.field];
  }
  throw new Error('did not fail');
}

let books: Fyo;

test('on the books: 2025 from the stated opening; 2026 rolled from Pacioli’s 2025 figures, due then late', async (t) => {
  const fyo = await company('private-foundation');
  books = fyo;
  await post(fyo, '2024-12-31', [
    ['1410', 1950000, 0],
    ['1010', 50000, 0],
    ['1900', 0, 2000000],
  ]);
  await post(fyo, '2025-03-01', [
    ['5500', 70000, 0],
    ['2500', 0, 70000],
  ]);
  await post(fyo, '2025-04-01', [
    ['2500', 64000, 0],
    ['1410', 0, 64000],
  ]);
  await post(fyo, '2025-05-01', [
    ['6100', 10000, 0],
    ['2010', 0, 10000],
  ]);
  await post(fyo, '2025-06-30', [
    ['1410', 60000, 0],
    ['4911', 0, 60000],
  ]);
  await post(fyo, '2025-07-01', [
    ['2010', 6000, 0],
    ['1410', 0, 6000],
  ]);
  await post(fyo, '2025-08-01', [
    ['7100', 2400, 0],
    ['1410', 0, 2400],
  ]);
  // verifier: depreciation is left out of column (d) (mutant O).
  await post(fyo, '2025-11-30', [
    ['6400', 500, 0],
    ['1900', 0, 500],
  ]);
  await post(fyo, '2025-12-31', [
    ['6600', 834, 0],
    ['2600', 0, 834],
  ]);
  await post(fyo, '2026-05-01', [
    ['5500', 20000, 0],
    ['1410', 0, 20000],
  ]);
  for (const asOf of monthEnds(2025, 12)) await value(fyo, asOf, '1950000.00');
  for (const asOf of monthEnds(2026, 11)) await value(fyo, asOf, '1950000.00');

  const unknown = await distribution(fyo, '2025', '2026-03-01');
  const opening = await figure(fyo, {
    fiscalYear: '2025',
    kind: 'opening',
    amount: '0',
    source: SOURCE,
  });
  const y25 = await distribution(fyo, '2025', '2026-03-01');
  const due = await distribution(fyo, '2026', '2026-10-15');
  const late = await distribution(fyo, '2026', '2027-01-15');
  const viaTool = (
    await invokeAgentTool(fyo, 'get_form_990pf_distribution', {
      fiscalYear: '2025',
    })
  ).result as Any;
  t.deepEqual(
    [
      [unknown.decided, unknown.missing.opening, unknown.recordAt],
      [
        opening.status,
        opening.payload.form990pfFigureRequest.changed,
        opening.payload.form990pfFigureRequest.words.replace(
          / Recorded as .*$/,
          ''
        ),
      ],
      [
        y25.decided,
        y25.partIX.line1a,
        y25.partIX.line1b,
        y25.partIX.line1c,
        y25.partIX.line2,
        y25.partIX.line6,
      ],
      [y25.partX.line2a, y25.partX.line7],
      [
        y25.partXI.grantsExpense,
        y25.partXI.grantsPayableChange,
        y25.partXI.grantsPaid,
        y25.partXI.expenses,
        y25.partXI.payables,
        y25.partXI.line1a,
      ],
      y25.partXI.notCounted.map((x: Any) => x.account),
      y25.partXI.leftOut,
      y25.headline,
      [
        due.sentences.opening,
        due.previousYear,
        due.partXII.line2a,
        due.partXII.line4a,
        due.partXII.line6e,
        due.partXII.line6f,
      ],
      due.warnings,
      due.headline,
      [late.decided, late.missing.months],
      late.headline,
      late.warnings,
      [viaTool.headline, 'carry' in viaTool],
    ],
    [
      [
        false,
        'notStated',
        [{ section: 'form990pfFigure', fiscalYear: '2025', kind: 'opening' }],
      ],
      [
        200,
        true,
        "Carried into 2025: undistributed income from 2024, 0.00. From 'Form 990-PF 2025, Part XII (synthetic)' (as you recorded).",
      ],
      [true, '1950000.00', '50000.00', '0.00', '0.00', '98500.00'],
      ['834.00', '97666.00'],
      [
        '70000.00',
        '6000.00',
        '64000.00',
        [
          {
            account: '6100 - Administrative salaries and benefits',
            amount: '10000.00',
          },
        ],
        [{ account: '2010 - Accounts payable', change: '4000.00' }],
        '70000.00',
      ],
      ['7100 - Fundraising salaries and benefits'],
      [
        {
          account: '6400 - Depreciation',
          amount: '500.00',
          why: 'depreciation',
        },
        {
          account: '6600 - Excise tax on investment income',
          amount: '834.00',
          why: 'excise',
        },
      ],
      'To distribute by 2026-12-31: 27,666.00.',
      [
        "From Pacioli's 2025 figures.",
        { year: '2025', decided: true },
        '27666.00',
        '20000.00',
        '7666.00',
        '98500.00',
      ],
      [
        {
          kind: 'due',
          words:
            "2025's minimum distribution is due by 2026-12-31: 27,666.00. Distributed so far: 20,000.00; left: 7,666.00.",
        },
      ],
      'To distribute by 2027-12-31: 98,500.00.',
      [false, ['2026-12']],
      "The minimum distribution can't be worked out yet: values are missing for December 2026. Record them.",
      [
        {
          kind: 'late',
          words:
            "2025's minimum distribution wasn't fully made by 2026-12-31: 7,666.00 is still undistributed. A 30% tax on that amount may apply. Distribute it as soon as you can, and talk to your US preparer.",
        },
      ],
      ['To distribute by 2026-12-31: 27,666.00.', false],
    ],
    'the books, the stated opening, the roll; the tool answers without cents'
  );
  t.end();
});

test('other assets: undetermined until the owner records them; then used and echoed', async (t) => {
  const fyo = books;
  await post(fyo, '2026-06-15', [
    ['1200', 1000, 0],
    ['1410', 0, 1000],
  ]);
  const before = await distribution(fyo, '2026', '2026-10-15');
  const set = await figure(fyo, {
    fiscalYear: '2026',
    kind: 'otherAssets',
    amount: '3200.00',
    source: 'Preparer letter (synthetic)',
  });
  const again = await figure(fyo, {
    fiscalYear: '2026',
    kind: 'otherAssets',
    amount: '3200',
    source: 'Preparer letter (synthetic)',
  });
  const after = await distribution(fyo, '2026', '2026-10-15');
  const read = await handleApprovalsRequest(
    {
      method: 'GET',
      action: 'settings',
      query: {},
      body: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.deepEqual(
    [
      [before.decided, before.missing.otherAssets, before.recordAt],
      before.sentences.otherAssets,
      [
        set.payload.form990pfFigureRequest.changed,
        set.payload.changed,
        set.payload.actionIds.length,
      ],
      set.payload.form990pfFigureRequest.words.replace(/ Recorded as .*$/, ''),
      [
        again.payload.form990pfFigureRequest.changed,
        again.payload.form990pfFigureRequest.words,
        again.payload.changed,
      ],
      [
        after.decided,
        after.partIX.line1c,
        after.partIX.line1d,
        after.sentences.otherAssets,
      ],
      ((read as Any).payload.settings.form990pfFigures as Any[]).map((f) => [
        f.kind,
        f.fiscalYear,
        f.amount,
      ]),
    ],
    [
      [
        false,
        true,
        [
          {
            section: 'form990pfFigure',
            fiscalYear: '2026',
            kind: 'otherAssets',
          },
        ],
      ],
      `1200 - Prepaid expenses has a balance. Your preparer decides how much of it counts toward the minimum (line 1c, other assets) and how much is used for charitable work. Record their figure, or 0, in ${PLACE}.`,
      [true, true, 1],
      "Recorded for 2026: other assets (line 1c), 3,200.00, from 'Preparer letter (synthetic)' (as you recorded).",
      [
        false,
        "Nothing changed: 2026's other assets (line 1c) are already 3,200.00, from 'Preparer letter (synthetic)'.",
        false,
      ],
      [
        true,
        '3200.00',
        '2003200.00',
        "Recorded for 2026: other assets (line 1c), 3,200.00, from 'Preparer letter (synthetic)' (as you recorded).",
      ],
      [
        ['opening', '2025', '0.00'],
        ['otherAssets', '2026', '3200.00'],
      ],
    ],
    'S3: the place, the recorded words, the same again'
  );
  t.end();
});

test('the preparer’s figures are refused in words, nothing saved', async (t) => {
  const fyo = books;
  const nonprofit = await company('nonprofit');
  const said = async (f: Fyo, body: Record<string, unknown>) => {
    const r = await figure(f, body);
    return [
      r.status,
      r.payload.details?.issues?.[0]?.message ?? r.payload.error,
      r.payload.details?.reason,
    ];
  };
  const ok = {
    fiscalYear: '2027',
    kind: 'opening',
    amount: '100.00',
    source: SOURCE,
  };
  const results = [
    await said(fyo, { ...ok, fiscalYear: '2026' }),
    await said(fyo, { ...ok, fiscalYear: '2024' }),
    await said(nonprofit, { ...ok, fiscalYear: '2026' }),
    await said(nonprofit, { ...ok, fiscalYear: '2026', kind: 'otherAssets' }),
  ];
  // A foundation whose first year in Pacioli is 2027 (books from 2027).
  const fresh = await company('private-foundation', 2027);
  results.push(
    await said(fresh, {
      ...ok,
      excess: [{ fromYear: '2021', amount: '5.00' }],
    }),
    await said(fresh, {
      ...ok,
      excess: [{ fromYear: '2027', amount: '5.00' }],
    }),
    await said(fresh, { ...ok, amount: '-1.00' }),
    await said(fresh, { ...ok, source: '  ' }),
    await said(fresh, {
      ...ok,
      kind: 'otherAssets',
      excess: [{ fromYear: '2025', amount: '5.00' }],
    }),
    await said(fresh, {
      ...ok,
      excess: [
        { fromYear: '2025', amount: '5.00' },
        { fromYear: '2025', amount: '6.00' },
      ],
    })
  );
  const stored = (
    await fresh.db.getAllRaw('Form990PFFigure', { fields: ['name'] })
  ).length;
  t.deepEqual(
    [...results, stored],
    [
      [
        422,
        "Pacioli has 2025 in its books as a private foundation for the whole year, so 2026's opening figures come from there. Record an opening only for a foundation's first year in Pacioli. Nothing was saved.",
        'FORM_990PF_OPENING_IN_THE_BOOKS',
      ],
      [
        400,
        "Pacioli's Form 990-PF figures start with 2025, so there's nothing to record for 2024. Choose 2025 or later. Nothing was saved.",
        'FORM_990PF_YEAR_BEFORE_THE_FORM',
      ],
      [
        422,
        "In 2026 this company is a nonprofit, not a private foundation, so there's no minimum distribution to carry. Nothing was saved.",
        'FORM_990PF_NOT_A_FOUNDATION_YEAR',
      ],
      [
        422,
        "In 2026 this company is a nonprofit, not a private foundation, so there's no minimum distribution to work out. Nothing was saved.",
        'FORM_990PF_NOT_A_FOUNDATION_YEAR',
      ],
      [
        400,
        "Extra distributions from 2021 can't be used in 2027. They last five years, so 2022 is the oldest. Nothing was saved.",
        'FORM_990PF_EXCESS_TOO_OLD',
      ],
      [
        400,
        "Extra distributions carried into 2027 come from earlier years. 2027 isn't one. Nothing was saved.",
        'FORM_990PF_EXCESS_NOT_EARLIER',
      ],
      [
        400,
        "An amount can't be below 0.00. Nothing was saved.",
        'FORM_990PF_BELOW_ZERO',
      ],
      [
        400,
        "Say where the figures come from, for example 'Form 990-PF 2025, Part XII'. Nothing was saved.",
        'FORM_990PF_NO_SOURCE',
      ],
      [
        400,
        'Extra distributions are recorded with the figures carried from last year, not with other assets (line 1c). Nothing was saved.',
        'FORM_990PF_EXCESS_NOT_FOR_THIS',
      ],
      [
        400,
        'Extra distributions from 2025 are given twice: give each year once. Nothing was saved.',
        'FORM_990PF_EXCESS_TWICE',
      ],
      0,
    ],
    'refusals 1–6 of words-105-5, and the form’s first year'
  );
  t.end();
});

test('the tool’s refusals: a year before the form; not a foundation that year', async (t) => {
  const nonprofit = opened[1];
  t.deepEqual(
    [
      await fails(
        invokeAgentTool(books, 'get_form_990pf_distribution', {
          fiscalYear: '2024',
        })
      ),
      await fails(
        invokeAgentTool(nonprofit, 'get_form_990pf_distribution', {
          fiscalYear: '2026',
        })
      ),
    ],
    [
      [
        'VALIDATION_ERROR',
        "Pacioli's Form 990-PF figures start with 2025, so there's no minimum distribution for 2024. Choose 2025 or later.",
        'FORM_990PF_YEAR_BEFORE_THE_FORM',
      ],
      [
        'BUSINESS_RULE_VIOLATION',
        'The minimum distribution is for a private foundation, and this company is a nonprofit in 2026. If it is a foundation, change its type in Settings.',
        'FORM_990PF_NOT_A_FOUNDATION_YEAR',
      ],
    ],
    'words-105-5 §4'
  );
  t.end();
});

test('close the companies', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
