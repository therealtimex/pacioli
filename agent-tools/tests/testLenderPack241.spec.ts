/**
 * Issue 241 round 2b: the lender and covenant pack (spec 06, 4.5, 6.3,
 * 6.4, 7, 9 checks 1, 4, 6, 7, 8) and the brief's covenants (D6).
 *
 * Companies (synthetic, shared rule 9), built from documents:
 * - L (companyL241): 6.1–6.3, Bank D's set as the owner saved it;
 * - L2: L plus a dividend of 110,000 on 2026-12-31 (check 7);
 * - L3: one Opening Entry, D/E 500,000.10 ÷ 250,000.00 (check 8), with
 *   Share Capital (Equity) as the lead decided for #241 (Q1); L3b puts
 *   the same 250,000.00 on Shareholder Funds under Liabilities > Capital
 *   Account, as a company set up before issue 243 keeps it (the chart
 *   no longer has it), for the #243 line;
 * - V: Vietnam, Circular 99 (6.4, check 6);
 * - N: a US nonprofit with no current groups (check 8).
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setCovenants } from '../covenants';
import {
  isTestDate,
  lastTestDate,
  monthEnd,
  nextTestDate,
} from '../packs/lenderPack';
import { exactQuotient } from '../packs/lines';
import {
  AS_OF,
  BANK,
  companyL,
  counts,
  je,
  line,
  opened,
  read,
} from './companyL241';
import { checkEquality } from './packEquality';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pack = (fyo: Fyo, input: Record<string, unknown>) =>
  read(fyo, 'get_lender_pack', input);
const refusal = async (fyo: Fyo, input: Record<string, unknown>) => {
  try {
    await pack(fyo, input);
    return null;
  } catch (e) {
    const err = e as { code: string; details?: Record<string, unknown> };
    return [err.code, err.details?.sourceCode ?? null, err.details?.field];
  }
};
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: "Bank D's facility letter (synthetic)",
};
const BANK_D = {
  lender: 'Bank D',
  covenants: [
    {
      measure: 'currentRatio',
      comparator: '>=',
      threshold: '1.50',
      testFrequency: 'quarterly',
    },
    {
      measure: 'debtToEquity',
      comparator: '<=',
      threshold: '2.00',
      testFrequency: 'quarterly',
    },
    {
      measure: 'dscr',
      comparator: '>=',
      threshold: '1.25',
      testFrequency: 'quarterly',
    },
    {
      measure: 'minimumCash',
      comparator: '>=',
      threshold: '100000',
      testFrequency: 'monthly',
    },
  ],
  loanAccounts: ['Loans-Current', 'Loans-Non Current'],
  interestAccounts: ['Interest on Loan'],
  nextTwelveMonthsDebtService: { amount: '148000', statedOn: '2026-12-31' },
} as const;
const saveBankD = (fyo: Fyo) =>
  setCovenants(fyo, { ...BANK_D, ...owner } as Any);

/** A covenant's figures, short: [status, shown, exact, compares' values]. */
const brief = (r: Any, measure: string, lender = 0) => {
  const c = r.lenders[lender].covenants.find((x: Any) => x.measure === measure);
  return [
    c.status,
    c.shown,
    c.exact,
    c.compares?.map((id: string) => String(line(r, id).value)) ?? null,
  ];
};
const sentence = (r: Any, measure: string, lender = 0) =>
  r.lenders[lender].covenants.find((x: Any) => x.measure === measure).sentence;

/* ------------------------------------------------------------------ */
/* The calendar                                                        */
/* ------------------------------------------------------------------ */

test('test dates: monthly, the fiscal quarters, the fiscal year end', (t) => {
  t.equal(monthEnd(2028, 2), '2028-02-29', 'a leap February');
  t.deepEqual(
    ['2026-03-31', '2026-04-30', '2026-12-31'].map((d) =>
      isTestDate('quarterly', d, 1)
    ),
    [true, false, true],
    'calendar quarters'
  );
  t.deepEqual(
    ['2026-05-31', '2026-06-30', '2027-03-31'].map((d) =>
      isTestDate('quarterly', d, 4)
    ),
    [false, true, true],
    'a year from April: quarters end in June, September, December, March'
  );
  t.equal(isTestDate('annually', '2027-03-31', 4), true, 'its year end');
  t.equal(nextTestDate('quarterly', '2026-11-30', 1), '2026-12-31');
  t.equal(nextTestDate('annually', '2026-12-31', 1), '2027-12-31');
  t.equal(
    lastTestDate('quarterly', '2027-01-26', 1),
    '2026-12-31',
    'the last test on or before asOf'
  );
  t.equal(lastTestDate('monthly', '2026-12-31', 1), '2026-12-31');
  t.equal(lastTestDate('monthly', '2026-12-30', 1), '2026-11-30');
  t.end();
});

test('the ratio op: 6 places, half away from zero, as kpis ratio()', (t) => {
  t.deepEqual(
    [
      exactQuotient('300000', '156000', 6),
      exactQuotient('440000', '300000', 6),
      exactQuotient('500000.10', '250000.00', 6),
      exactQuotient('-1', '8', 2),
      exactQuotient('1', '0', 6),
    ],
    ['1.923077', '1.466667', '2.000000', '-0.13', null]
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* L: 6.3, check 4                                                     */
/* ------------------------------------------------------------------ */

let l: Fyo;
let lPack: Any;
let actionId: string;

test('check 4: the lender pack for L at 2026-12-31 (6.3)', async (t) => {
  l = await companyL();
  const saved = await saveBankD(l);
  actionId = String(saved.actionId);
  lPack = await pack(l, { testDate: AS_OF });
  const r = lPack;
  t.equal(r.lenders.length, 1);
  const d = r.lenders[0];
  t.deepEqual(
    [d.lender, d.actionId],
    ['Bank D', actionId],
    "the set's version"
  );
  t.deepEqual(
    r.measures.map((id: string) => [id, line(r, id).value]),
    [
      ['current.ratio', '2.000000'],
      ['quick.ratio', '1.466667'],
      ['de.ratio', '1.500000'],
      ['cash.atTest', '180000.00'],
    ],
    'the measures, the quick ratio shown though not a covenant'
  );
  t.deepEqual(
    [
      line(r, 'quick.assets').value,
      line(r, 'quick.inventories').value,
      line(r, 'quick.inventories').inputs.map(
        (id: string) => line(r, id).detail.account
      ),
    ],
    ['440000.00', '160000.00', ['Stock in Hand']],
    'quick assets: current assets less the one Stock-typed account'
  );
  t.deepEqual(
    brief(r, 'currentRatio'),
    ['met', '2.00', '2.000000', ['600000.00', '450000.0000']],
    'current: 600,000 ≥ 450,000'
  );
  t.deepEqual(
    brief(r, 'debtToEquity'),
    ['met', '1.50', '1.500000', ['660000.00', '880000.0000']],
    'D/E: 660,000 ≤ 880,000'
  );
  t.deepEqual(
    brief(r, 'dscr'),
    ['met', '1.92', '1.923077', ['300000.00', '195000.0000']],
    'DSCR: 300,000 ≥ 195,000'
  );
  t.deepEqual(
    brief(r, 'minimumCash'),
    ['met', '180000.00', null, ['180000.00', '100000']],
    'minimum cash: 180,000 ≥ 100,000'
  );
  t.deepEqual(
    d.covenants.map((c: Any) => [
      line(r, c.headroom.percent).value,
      c.headroom.amounts.map((id: string) => line(r, id).value),
    ]),
    [
      ['25.0', ['100000.00', '150000.0000']],
      ['25.0', ['110000.00']],
      ['35.0', ['105000.0000']],
      ['44.4', ['80000.00']],
    ],
    "6.3's headroom: percent and the amounts an owner can act on"
  );
  t.deepEqual(
    sentence(r, 'currentRatio'),
    {
      en: 'Current ratio: 2.00, required at least 1.50: met (600,000 is at least 450,000); headroom 25.0%; current liabilities could rise by 100,000; current assets could fall by 150,000',
      vi: 'Hệ số thanh toán ngắn hạn: 2,00, yêu cầu ít nhất 1,50: đạt (600.000 không thấp hơn 450.000); khoảng an toàn 25,0%; nợ ngắn hạn có thể tăng thêm 100.000; tài sản ngắn hạn có thể giảm 150.000',
    },
    'the owner words, en and vi'
  );
  t.deepEqual(
    sentence(r, 'debtToEquity').en,
    'Debt to equity: 1.50, required at most 2.00: met (660,000 is at most 880,000); headroom 25.0%; equity could fall by 110,000'
  );
  // The DSCR's derived lines.
  t.deepEqual(
    line(r, 'sets[0].dscr.ebitda').inputs.map((id: string) => [
      id,
      line(r, id).value,
    ]),
    [
      ['dscr.netProfit', '150485.00'],
      ['sets[0].dscr.interest', '36000.00'],
      ['sets[0].dscr.incomeTax', '13515.00'],
      ['sets[0].dscr.depreciation', '100000.00'],
    ],
    'EBITDA = 150,485 + 36,000 + 13,515 + 100,000'
  );
  t.deepEqual(
    [
      line(r, 'sets[0].dscr.incomeTax').sentence.en,
      line(r, 'sets[0].dscr.depreciation').sentence.en,
    ],
    [
      'Income tax: 13,515 (default: type Tax)',
      'Depreciation: 100,000 (default: type Depreciation)',
    ],
    'each says which accounts it used'
  );
  const repaid = line(r, 'sets[0].dscr.principal');
  t.deepEqual(
    repaid.inputs.map((id: string) => [
      id,
      line(r, id).value,
      line(r, `${id}.a`).value,
      line(r, `${id}.b`).value,
    ]),
    [
      ['sets[0].dscr.principal[0]', '30000.00', '30000.00', '-39000.00'],
      ['sets[0].dscr.principal[1]', '30000.00', '30000.00', '-39000.00'],
      ['sets[0].dscr.principal[2]', '30000.00', '30000.00', '-39000.00'],
      ['sets[0].dscr.principal[3]', '30000.00', '30000.00', '-39000.00'],
      ['sets[0].dscr.principal[4]', '0', '0.00', '0'],
    ],
    'four repayments of min(30,000, 39,000); the reclassification nets to 0 and moves no cash'
  );
  t.equal(repaid.value, '120000.00');
  t.deepEqual(
    d.leftOut,
    [
      {
        referenceType: 'JournalEntry',
        referenceName: 'JV-1001',
        why: 'Opening Entry',
      },
    ],
    'the Opening Entry is left out'
  );
  const doc = line(r, 'sets[0].dscr.principal[0].a[0]');
  t.deepEqual(
    [doc.source.tool, doc.source.path, Object.keys(doc.source.input).sort()],
    [
      'get_general_ledger',
      'closingBalance',
      ['account', 'fromDate', 'referenceName', 'referenceType', 'toDate'],
    ],
    "each document's amount is a ledger line, repeatable"
  );
  t.equal(line(r, 'sets[0].dscr.debtService').value, '156000.00');
  t.deepEqual(
    [
      line(r, 'sets[0].dscr.projected').value,
      line(r, 'sets[0].dscr.projected').sentence.en,
    ],
    [
      '2.027027',
      'DSCR, next 12 months (projected: from your stated repayment schedule, not from the books): 2.027027',
    ],
    'projected, from the stated 148,000, and said so'
  );
  t.deepEqual(
    d.leaves.loanAccounts,
    [
      'Amount Owing to Directors',
      'Bank Overdraft Account',
      'Secured Loans',
      'Unsecured Loans',
      'Loans-Non Current',
    ],
    "the leaves used: Loans-Current's four and Loans-Non Current"
  );
  t.deepEqual(d.leaves.interestAccounts, ['Interest on Loan']);
  t.deepEqual(d.leaves.incomeTaxAccounts, ['Income Tax']);
  t.ok(
    d.leaves.depreciationAccounts.includes('Dep-Plant & Machinery'),
    'depreciation: the Depreciation-typed leaves'
  );
  // Breach ahead, row 8.
  t.deepEqual(
    d.breachAhead.map((id: string) => line(r, id).value),
    ['96000.00', '4000.00'],
    'minimum cash breached ahead in row 8, short by 4,000'
  );
  t.deepEqual(
    [
      line(r, d.breachAhead[0]).source.path,
      line(r, d.breachAhead[0]).detail,
      line(r, d.breachAhead[1]).sentence.en,
    ],
    [
      'rows[7].closingCash',
      { fromDate: '2027-02-15', toDate: '2027-02-21' },
      'Minimum cash breached ahead, first in week 8 (15 Feb–21 Feb 2027), at 96,000: short by 4,000',
    ]
  );
  t.deepEqual(
    r.statements.map((id: string) => [id, line(r, id).value]),
    [
      ['statements.totalAsset', '1100000.00'],
      ['de.liabilities', '660000.00'],
      ['de.equity', '440000.00'],
      ['statements.income', '2000000.00'],
      ['statements.expense', '1849515.00'],
      ['dscr.netProfit', '150485.00'],
    ],
    'the statements'
  );
  t.equal(
    r.basis.sentence.en,
    'Balances at 31 Dec 2026; the DSCR over 1 Jan 2026–31 Dec 2026. A status is decided on the amounts, never on a rounded ratio; limits are inclusive.'
  );
  const said = r.unknowns.map((u: Any) => u.sentence.en);
  for (const s of [
    'Prepaid expenses are counted in quick assets.',
    'The SBA-style adjustments (owner’s draws, one-off items, capital spending) are not made to EBITDA; interest is the amount expensed.',
    'Ratio covenants (current, quick, debt to equity) can’t be projected: the forecast holds cash only.',
    'The books are unaudited.',
    'The month is not closed.',
    'The month’s controls review: not built yet (#241 round 3)',
  ])
    t.ok(said.includes(s), `what we don't know: ${s}`);
  t.ok(
    r.unknowns.some(
      (u: Any) => u.from === 'source' && u.source.tool === 'get_cash_forecast'
    ),
    "the forecast's cannotKnow, quoted"
  );
  t.notOk(
    said.some((s: string) => s.includes('#243')),
    "L's capital is on Equity accounts: no #243 line"
  );
  t.end();
});

test("check 1: L's lender pack, every line equal to its source or its formula", async (t) => {
  const n = await checkEquality(t, l, lPack, 'L lender');
  t.ok(n >= 60, `${n} lines`);
});

test('the pack writes nothing, and a second read is the same', async (t) => {
  const before = await counts(l);
  const again = await pack(l, { testDate: AS_OF });
  t.deepEqual(await counts(l), before, 'no row written');
  t.deepEqual(again, lPack, 'the same pack');
  t.end();
});

test('not a test date: figures, the next test, no status (7.7)', async (t) => {
  const r = await pack(l, { testDate: '2026-11-30', lender: 'Bank D' });
  const c = r.lenders[0].covenants;
  t.deepEqual(
    c.map((x: Any) => [x.measure, x.due, x.status, x.nextTest]),
    [
      ['currentRatio', false, null, '2026-12-31'],
      ['debtToEquity', false, null, '2026-12-31'],
      ['dscr', false, null, '2026-12-31'],
      ['minimumCash', true, 'met', null],
    ],
    'the quarterly ones wait for 31 December; minimum cash is monthly'
  );
  t.equal(
    c[0].sentence.en,
    'Current ratio: 7.90, required at least 1.50: not a test date; next test 31 Dec 2026'
  );
  t.deepEqual(
    [line(r, 'sets[0].dscr.ratio').sentence.en, r.lenders[0].months],
    ['DSCR, 11 months, not annualised: 1.781955', 11],
    'fewer than 12 months: said (7.5)'
  );
  t.end();
});

test('refused: NOT_FOUND, TEST_DATE_NOT_MONTH_END', async (t) => {
  t.deepEqual(await refusal(l, { testDate: AS_OF, lender: 'Bank Z' }), [
    'NOT_FOUND',
    null,
    'lender',
  ]);
  t.deepEqual(await refusal(l, { testDate: '2026-12-30' }), [
    'BUSINESS_RULE_VIOLATION',
    'TEST_DATE_NOT_MONTH_END',
    'testDate',
  ]);
  t.end();
});

/* ------------------------------------------------------------------ */
/* L2: check 7                                                         */
/* ------------------------------------------------------------------ */

test('check 7: at the threshold (L2), and the brief fires D1 and D6', async (t) => {
  const l2 = await companyL({ dividend: true });
  await saveBankD(l2);
  const r = await pack(l2, { testDate: AS_OF });
  t.deepEqual(
    brief(r, 'debtToEquity'),
    ['met', '2.00', '2.000000', ['660000.00', '660000.0000']],
    'D/E exactly 2.000000 against ≤ 2.00: met (inclusive)'
  );
  t.deepEqual(
    brief(r, 'minimumCash'),
    ['breached', '70000.00', null, ['70000.00', '100000']],
    'minimum cash 70,000 against ≥ 100,000: breached'
  );
  const cash = r.lenders[0].covenants.find(
    (x: Any) => x.measure === 'minimumCash'
  );
  t.deepEqual(
    [
      cash.headroom.percent,
      cash.headroom.amounts.map((id: string) => line(r, id).sentence.en),
    ],
    [null, ['cash short by 30,000']],
    'the shortfall, in the same terms; no percent while breached'
  );
  t.deepEqual(
    r.lenders[0].breachAhead.map((id: string) => line(r, id).value),
    ['62000.00', '38000.00'],
    'breached ahead from row 1 (62,000)'
  );
  const current = r.lenders[0].covenants.find(
    (x: Any) => x.measure === 'currentRatio'
  );
  t.deepEqual(
    [
      current.status,
      current.shown,
      line(r, current.headroom.percent).value,
      line(r, current.headroom.amounts[0]).value,
    ],
    ['met', '1.63', '8.2', '26666.67'],
    'current 1.63, met, 8.2%: current liabilities could rise by 26,666.67'
  );
  t.equal(line(r, 'quick.ratio').value, '1.100000', 'quick 1.10');
  await checkEquality(t, l2, r, 'L2 lender');

  const b = await read(l2, 'get_owner_brief', { asOf: AS_OF });
  const d1 = b.decisions.find((x: Any) => x.rule === 'D1');
  t.deepEqual(
    [d1.lines, d1.sentence.en],
    [
      ['cash.lowestWeek'],
      'Cash falls to −14,000 in the week of 15 Feb, below 0: plan now.',
    ],
    'D1: below 0 is said before the minimum'
  );
  const d6 = b.decisions.filter((x: Any) => x.rule === 'D6');
  t.deepEqual(
    d6.map((x: Any) => x.sentence),
    [
      {
        en: 'Bank D: Minimum cash is not met at 31 Dec 2026 (actual 70,000, required at least 100,000).',
        vi: 'Bank D: Tiền tối thiểu không đạt tại ngày 31/12/2026 (thực tế 70.000, yêu cầu ít nhất 100.000).',
      },
    ],
    'D6: minimum cash not met at its last test'
  );
  t.deepEqual(
    d6[0].lines,
    [
      'covenants.at[2026-12-31].sets[0].covenants[3].threshold',
      'covenants.at[2026-12-31].cash.atTest',
    ],
    'D6 names its lines: the limit and the cash at the last test'
  );
  t.ok(
    d6[0].lines.every((id: string) => b.lines.some((x: Any) => x.id === id)),
    'every line D6 names is in the brief'
  );
  t.deepEqual(
    b.decisions.map((x: Any) => x.rule),
    ['D1', 'D2', 'D4', 'D5', 'D6'],
    'the decisions in rule order'
  );
  t.equal(
    line(b, 'covenants.breached').sentence.en,
    '1 covenant breached at the last test.'
  );
  await checkEquality(t, l2, b, 'L2 brief');
  t.end();
});

/* ------------------------------------------------------------------ */
/* L3: check 8 (just over), and the #243 line                          */
/* ------------------------------------------------------------------ */

async function companyL3(capital: 'Share Capital' | 'Shareholder Funds') {
  const fyo = getTestFyo();
  opened.push(fyo);
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Sample Lantern Three Pte. Ltd.',
    bankName: BANK,
    country: 'Singapore',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, fyo);
  // Issue 243: a company set up before the chart was fixed still has
  // Liabilities > Capital Account > Shareholder Funds.
  if (capital === 'Shareholder Funds')
    for (const [name, parentAccount, isGroup] of [
      ['Capital Account', 'Liabilities', true],
      ['Shareholder Funds', 'Capital Account', false],
    ] as const)
      await fyo.doc
        .getNewDoc('Account', {
          name,
          parentAccount,
          isGroup,
          rootType: 'Liability',
        })
        .sync();
  await je(
    fyo,
    '2026-10-01',
    [
      [BANK, '750000.10', 0],
      ['Unsecured Loans', 0, '500000.10'],
      [capital, 0, '250000.00'],
    ] as Any,
    'Opening Entry'
  );
  await setCovenants(fyo, {
    lender: 'Bank D',
    covenants: [
      {
        measure: 'debtToEquity',
        comparator: '<=',
        threshold: '2.00',
        testFrequency: 'quarterly',
      },
    ],
    ...owner,
  } as Any);
  return fyo;
}

test('check 8: L3 just over: 2.000000 shown to 6 places, breached, equity short by 0.05', async (t) => {
  const l3 = await companyL3('Share Capital');
  const r = await pack(l3, { testDate: AS_OF });
  t.deepEqual(
    brief(r, 'debtToEquity'),
    ['breached', '2.000000', '2.000000', ['500000.10', '500000.0000']],
    '500,000.10 > 500,000.00: breached, and 2.00 would hide it'
  );
  const c = r.lenders[0].covenants[0];
  t.deepEqual(
    c.headroom.amounts.map((id: string) => [
      line(r, id).value,
      line(r, id).sentence.en,
    ]),
    [['-0.05', 'equity short by 0.05']],
    '"equity short by 0.05"'
  );
  t.equal(
    c.sentence.en,
    'Debt to equity: 2.000000, required at most 2.00: not met (500,000.10 is above 500,000); equity short by 0.05'
  );
  t.deepEqual(
    [line(r, 'current.assets').status, line(r, 'current.assets').code],
    ['unavailable', 'AFTER_LAST_ENTRY'],
    'no entry since 1 December: the current ratio is refused, the rest stands'
  );
  await checkEquality(t, l3, r, 'L3 lender');
  const b = await read(l3, 'get_owner_brief', { asOf: AS_OF });
  t.deepEqual(
    b.decisions
      .filter((x: Any) => x.rule === 'D6')
      .map((x: Any) => x.sentence.en),
    [
      'Bank D: Debt to equity is not met at 31 Dec 2026 (actual 2.000000, required at most 2.00).',
    ],
    'D6 in the brief, to 6 places'
  );
  t.end();
});

test("#243: capital kept under Liabilities is named in what we don't know (L3b)", async (t) => {
  const l3b = await companyL3('Shareholder Funds');
  const r = await pack(l3b, { testDate: AS_OF });
  const u = r.unknowns.find((x: Any) =>
    x.sentence.en.includes('under Liabilities')
  );
  t.deepEqual(
    u && [u.lines, u.sentence],
    [
      ['de.capitalAsLiability[0]'],
      {
        en: 'Your chart keeps Shareholder Funds under Liabilities, so debt to equity counts it as debt, not equity. A journal entry to an equity account moves it.',
        vi: 'Hệ thống tài khoản của bạn để Shareholder Funds trong Nợ phải trả, nên hệ số nợ/vốn chủ sở hữu tính chúng là nợ, không phải vốn. Một bút toán chuyển sang tài khoản vốn chủ sở hữu sẽ chuyển chúng.',
      },
    ],
    'named, by root and name, with its balance as a line'
  );
  t.equal(line(r, 'de.capitalAsLiability[0]').value, '250000.00');
  t.deepEqual(
    [r.lenders[0].covenants[0].status, line(r, 'de.ratio').fact],
    ['unknown', 'equity is zero or negative'],
    'with no equity left, D/E is unknown, never negative (7.4)'
  );
  await checkEquality(t, l3b, r, 'L3b lender');
  t.end();
});

test('#243: a loan, lease or provision named with capital or reserve is a real liability, not named', async (t) => {
  const l3 = await companyL3('Share Capital');
  for (const name of [
    'Working Capital Loan',
    'Capital lease obligation',
    'Reserve for warranties',
  ]) {
    await l3.doc
      .getNewDoc('Account', {
        name,
        parentAccount: 'Loans-Current',
        rootType: 'Liability',
        isGroup: false,
      })
      .sync();
    await je(l3, '2026-12-31', [
      [BANK, 1000, 0],
      [name, 0, 1000],
    ]);
  }
  const r = await pack(l3, { testDate: AS_OF });
  t.deepEqual(
    [
      r.lines.filter((l: Any) => l.id.includes('capitalAsLiability')).length,
      r.unknowns.some((x: Any) => x.sentence.en.includes('under Liabilities')),
    ],
    [0, false],
    'none of the three is named as capital'
  );
  t.end();
});

test('issue 243 piece 2: equity kept under Assets (Guatemala set up before) is named too', async (t) => {
  const g = getTestFyo();
  opened.push(g);
  const options = await resolveSetupWizardOptions(g, {
    companyName: 'Sample Lantern Guatemala S.A.',
    bankName: BANK,
    country: 'Guatemala',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, g);
  // A company set up before keeps Patrimonio typed Asset.
  for (const name of [
    'Patrimonio - 3',
    'Capital',
    'Resultados del Ejercicio',
    'Utilidades Retenidas',
  ])
    await g.db.update('Account', { name, rootType: 'Asset' });
  const loan = (
    (await g.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', isGroup: false, accountType: '' },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  )[0].name;
  await je(g, '2026-10-01', [
    [BANK, '750000', 0],
    [loan, 0, '500000'],
    ['Capital', 0, '250000'],
  ]);
  // Verifier S4 (v44): an equity account under Assets with entries that
  // net to 0 is not named.
  await je(g, '2026-10-02', [
    [BANK, '1000', 0],
    ['Utilidades Retenidas', 0, '1000'],
  ]);
  await je(g, '2026-10-03', [
    ['Utilidades Retenidas', '1000', 0],
    [BANK, 0, '1000'],
  ]);
  await setCovenants(g, {
    lender: 'Bank D',
    covenants: [
      {
        measure: 'debtToEquity',
        comparator: '<=',
        threshold: '2.00',
        testFrequency: 'quarterly',
      },
    ],
    ...owner,
  } as Any);
  const r = await pack(g, { testDate: AS_OF });
  const u = r.unknowns.find((x: Any) => x.sentence.en.includes('under Assets'));
  t.deepEqual(
    u && [u.lines, u.sentence.en],
    [
      ['de.equityAsAsset[0]'],
      'Your chart keeps Capital under Assets, so debt to equity leaves it out of equity. A journal entry to an equity account moves it.',
    ],
    'named, with its balance as a line'
  );
  t.equal(line(r, 'de.equityAsAsset[0]').value, '-250000.00');
  t.notOk(
    r.lines.some((l: Any) => l.id.includes('equityAsAsset[1]')),
    'only the account with a balance'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* V: check 6                                                          */
/* ------------------------------------------------------------------ */

async function leaf(fyo: Fyo, prefix: string) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
    filters: { isGroup: false },
    orderBy: 'accountNumber',
    order: 'asc',
  })) as { name: string; accountNumber?: string }[];
  const hit = rows.find((r) =>
    String(r.accountNumber ?? '').startsWith(prefix)
  );
  if (!hit) throw new Error(`no leaf under ${prefix}`);
  return hit.name;
}

test('check 6: V (Vietnam, Circular 99): line 140, the line 321 note, Vietnamese words', async (t) => {
  const v = getTestFyo();
  opened.push(v);
  const options = await resolveSetupWizardOptions(v, {
    companyName: 'Công ty Mẫu Vân',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, v);
  const a = (n: string) => leaf(v, n);
  const m = 1_000_000;
  await je(
    v,
    '2026-10-01',
    [
      [await a('1111'), 100 * m, 0],
      [await a('1121'), 300 * m, 0],
      [await a('131'), 200 * m, 0],
      [await a('156'), 300 * m, 0],
      [await a('331'), 0, 250 * m],
      [await a('341'), 0, 200 * m],
      [await a('411'), 0, 450 * m],
    ],
    'Opening Entry'
  );
  await je(v, '2026-12-31', [
    [await a('1121'), 50 * m, 0],
    [await a('1111'), 0, 50 * m],
  ]);
  const r = await pack(v, { testDate: AS_OF });
  t.equal(line(r, 'current.assets').status, 'available', 'not refused');
  t.deepEqual(
    r.measures.map((id: string) => line(r, id).value),
    ['2.000000', '1.333333', '1.000000', '400000000.00'],
    'current 2.00, quick 1.33, D/E 1.00; cash 400 million'
  );
  const inv = line(r, 'quick.inventories');
  t.deepEqual(
    [inv.value, inv.source.tool, inv.source.input],
    ['300000000.00', 'get_statutory_form', { form: 'VN-B01-DN', asOf: AS_OF }],
    'inventories: B01 line 140'
  );
  t.deepEqual(
    line(r, 'quick.ratio').sentence.vi,
    'Hệ số thanh toán nhanh: 1,333333',
    'the Vietnamese term (4.9), a decimal comma'
  );
  const note = r.unknowns.find((x: Any) =>
    (x.lines ?? []).includes('vn.currentLoans')
  );
  t.deepEqual(
    [line(r, 'vn.currentLoans').value, note?.sentence],
    [
      '200000000.00',
      {
        en: 'Line 321 holds 200,000,000 of loans, long-term ones (341) included: a long-term loan counts as current here.',
        vi: 'Mã số 321 gồm 200.000.000 khoản vay, kể cả khoản vay dài hạn (341): khoản vay dài hạn được tính vào nợ ngắn hạn ở đây.',
      },
    ],
    "the note, with line 321's amount"
  );
  t.deepEqual(r.lenders, [], 'no set: the measures, no tests, no DSCR');
  await checkEquality(t, v, r, 'V lender');
  t.end();
});

test('V with sales: the 214 default reads only documents that credit 214, and says it is the default', async (t) => {
  const v = getTestFyo();
  opened.push(v);
  const options = await resolveSetupWizardOptions(v, {
    companyName: 'Công ty Mẫu Vân Hai',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(':memory:', options, v);
  const a = (n: string) => leaf(v, n);
  const m = 1_000_000;
  await je(
    v,
    '2026-01-01',
    [
      [await a('1121'), 500 * m, 0],
      [await a('211'), 120 * m, 0],
      [await a('341'), 0, 200 * m],
      [await a('411'), 0, 420 * m],
    ],
    'Opening Entry'
  );
  const sales = async (count: number, from: number) => {
    for (let i = 0; i < count; i++)
      await je(v, `2026-${String(((from + i) % 12) + 1).padStart(2, '0')}-10`, [
        [await a('131'), 10 * m, 0],
        [await a('511'), 0, 10 * m],
      ]);
  };
  await sales(10, 0);
  await je(v, '2026-06-30', [
    [await a('642'), 5 * m, 0],
    [await a('214'), 0, 5 * m],
  ]);
  await je(v, '2026-07-15', [
    [await a('341'), 20 * m, 0],
    [await a('635'), 2 * m, 0],
    [await a('1121'), 0, 22 * m],
  ]);
  await setCovenants(v, {
    lender: 'Ngân hàng Mẫu',
    covenants: [
      {
        measure: 'dscr',
        comparator: '>=',
        threshold: '1.25',
        testFrequency: 'annually',
      },
    ],
    loanAccounts: [await a('341')],
    interestAccounts: [await a('635')],
    ...owner,
  } as Any);
  const dep = (r: Any) =>
    r.lines
      .filter((l: Any) => l.id.startsWith('sets[0].dscr.depreciation'))
      .map((l: Any) => l.id);
  const before = await pack(v, { testDate: AS_OF });
  await sales(10, 10);
  const r = await pack(v, { testDate: AS_OF });
  t.deepEqual(
    [dep(before).length, dep(r).length],
    [6, 6],
    'one document credits 214: its 6 lines, the same after 10 more sales'
  );
  const total = line(r, 'sets[0].dscr.depreciation');
  t.deepEqual(
    [total.value, total.sentence],
    [
      '5000000.00',
      {
        en: 'Depreciation: 5,000,000 (default: 214)',
        vi: 'Khấu hao: 5.000.000 (mặc định: 214)',
      },
    ],
    'the 214 pairing: 5 million, and its sentence says it is the default'
  );
  await checkEquality(t, v, r, 'V2 lender');
  t.end();
});

/* ------------------------------------------------------------------ */
/* N: check 8 (refused, and what still stands)                         */
/* ------------------------------------------------------------------ */

test('check 8: N (US nonprofit): no current groups, the covenant unknown; D/E still 0.88', async (t) => {
  const n = getTestFyo();
  opened.push(n);
  const options = await resolveSetupWizardOptions(n, {
    country: 'United States',
    companyName: 'Sample Harbor Pantry (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  } as Any);
  await setupInstance(':memory:', options, n);
  const a = (no: string) => leaf(n, no);
  await je(
    n,
    '2026-11-01',
    [
      [await a('1010'), 300000, 0],
      [await a('2700'), 0, 120000],
      [await a('2010'), 0, 30000],
      [await a('3100'), 0, 150000],
    ],
    'Opening Entry'
  );
  await je(n, '2026-12-15', [
    [await a('1010'), 20000, 0],
    [await a('4110'), 0, 20000],
  ]);
  await setCovenants(n, {
    lender: 'Bank N',
    covenants: [
      {
        measure: 'currentRatio',
        comparator: '>=',
        threshold: '1.20',
        testFrequency: 'quarterly',
      },
    ],
    ...owner,
  } as Any);
  const r = await pack(n, { testDate: AS_OF });
  t.deepEqual(
    [
      'current.assets',
      'current.liabilities',
      'current.ratio',
      'quick.ratio',
    ].map((id) => [
      line(r, id).status,
      line(r, id).reason,
      line(r, id).code ?? line(r, id).fact,
    ]),
    [
      ['unavailable', 'REFUSED', 'NO_CURRENT_GROUPS'],
      ['unavailable', 'REFUSED', 'NO_CURRENT_GROUPS'],
      ['unavailable', 'UNKNOWN', 'input current.assets is unavailable'],
      ['unavailable', 'UNKNOWN', 'input quick.assets is unavailable'],
    ],
    'current and quick: REFUSED NO_CURRENT_GROUPS, never 0'
  );
  t.deepEqual(
    line(r, 'current.ratio').sentence,
    {
      en: 'Current ratio: not known (Current assets: not available, the source refused (NO_CURRENT_GROUPS))',
      vi: 'Hệ số thanh toán ngắn hạn: chưa biết (Tài sản ngắn hạn: không có số liệu, nguồn từ chối (NO_CURRENT_GROUPS))',
    },
    'round 3: the missing input in its own words, no English in the vi'
  );
  const c = r.lenders[0].covenants[0];
  t.deepEqual(
    [c.status, c.compares, c.sentence.en],
    [
      'unknown',
      null,
      'Current ratio: not known (Current assets: not available, the source refused (NO_CURRENT_GROUPS))',
    ],
    'the covenant is unknown'
  );
  t.deepEqual(
    [
      line(r, 'de.ratio').value,
      line(r, 'de.liabilities').value,
      line(r, 'de.equity').value,
    ],
    ['0.882353', '150000.00', '170000.00'],
    'debt to equity still stands: 150,000 ÷ 170,000'
  );
  t.deepEqual([line(r, 'cash.atTest').value], ['320000.00'], 'cash 320,000');
  t.ok(
    r.unknowns.some((u: Any) => u.line === 'current.assets'),
    "the refusal is in what we don't know"
  );
  await checkEquality(t, n, r, 'N lender');
  t.end();
});

test('close', async () => {
  for (const f of opened.splice(0)) await f.close();
});
