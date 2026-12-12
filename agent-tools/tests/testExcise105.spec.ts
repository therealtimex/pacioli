/**
 * Pacioli (#105 piece 105-4, tools-dev; plan-105 §4, Product/UX B3 and
 * words-105-4): the private foundation's excise tax engine
 * (regional/forms/us990pf.ts), pure, on the year's figures by account.
 *
 * - The plan's example: investment income 58,000.00, gains 9,000.00,
 *   expenses 7,000.00 (fees 5,000.00 and 10% of 20,000.00), net investment
 *   income 60,000.00 × 1.39% = 834.00; 500.00 paid, 334.00 left.
 * - A net loss on sales counts as 0 and reduces nothing; net investment
 *   income never below 0.
 * - A share of 0 is listed; shares to the hundredth of a percent, half up.
 * - The tax half up to the cent; the rate row by the year's first day.
 * - The payment notes (Product/UX words-105-4 S3): the year's payments
 *   settle what 2600 owed at the start (last year's tax) first; owing
 *   nothing at the start, "at least"; none paid at 500.00 or more; overpaid.
 * - The tools on a synthetic foundation's books: get_form_990pf_excise_tax
 *   from the trial balance (4950 and 6600 never count, 4920 isn't
 *   investment income), the next year's payments settling 2600's opening
 *   credit first; set_account_investment_share with its refusals and its
 *   audit record; a nonprofit's year and a year before the rate refused.
 * - 105-4b: only debits to 2600 in an entry that credits bank or cash are
 *   payments; any 49xx income account by number is listed when not
 *   counted.
 * Synthetic figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { invokeAgentTool } from '../invoke';
import { AgentToolError } from '../errors';
import { handleViewRequest } from '../viewHttp';
import { handleApprovalsRequest } from '../approverHttp';
import { companyToday } from 'models/companyTimeZone';
import {
  EXCISE_NOT_COVERED,
  ExciseInput,
  excisePreview,
  exciseRateFor,
  FORM_990PF_PREVIEW_NOTE,
  shareText,
  UNREALIZED_NOTE,
} from 'regional/forms/us990pf';

const c = (dollars: number) => BigInt(Math.round(dollars * 100));

const example = (over: Partial<ExciseInput> = {}): ExciseInput => ({
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  income: [
    { account: '4911 - Dividends and interest from securities', amount: c(50000) },
    { account: '4910 - Interest and dividends', amount: c(8000) },
  ],
  gains: [
    { account: '4941 - Realized gains and losses on investments', amount: c(9000) },
  ],
  fees: [{ account: '6500 - Investment management fees', amount: c(5000) }],
  shared: [
    { account: '6100 - Salaries and wages', amount: c(20000), shareHundredths: 1000n },
    { account: '6200 - Office expenses', amount: c(4000), shareHundredths: 0n },
  ],
  paidInYear: c(500),
  owedAtStart: 0n,
  ...over,
});

test('the plan’s example: 60,000.00 × 1.39% = 834.00, in B3’s words, with how it is made', (t) => {
  const r = excisePreview(example());
  t.deepEqual(
    [
      r.status,
      r.statusNote,
      r.headline,
      r.lines,
      r.investmentExpenses.shared.map((x) => [x.share, x.counted, x.words]),
      r.investmentExpenses.noShareNote,
      [r.netInvestmentIncome, r.tax, r.paidInYear, r.estimatedPaid, r.leftToPay, r.leftIsFloor],
      r.paymentNote,
      [r.rate.text, r.rate.effectiveFrom, r.rate.checkedOn],
      r.capitalGain.lossNote,
      r.unrealizedNote,
      r.notCovered,
    ],
    [
      'preview',
      FORM_990PF_PREVIEW_NOTE,
      "Net investment income 60,000.00 × 1.39% = excise tax 834.00 (a preview). Estimated tax payments are needed when the year's tax is 500.00 or more.",
      [
        'Investment income: 58,000.00 (4910 - Interest and dividends and 4911 - Dividends and interest from securities).',
        'Capital gains: 9,000.00 (4941 - Realized gains and losses on investments).',
        'Investment expenses: 7,000.00 (6500 - Investment management fees, and the part of other expenses counted as investment expenses).',
        'Net investment income: 58,000.00 + 9,000.00 − 7,000.00 = 60,000.00.',
      ],
      [
        ['10', '2000.00', '10% of 6100 - Salaries and wages (2,000.00 of 20,000.00) is counted as an investment expense.'],
        ['0', '0.00', ''],
      ],
      null,
      ['60000.00', '834.00', '500.00', '500.00', '334.00', true],
      "Paid in 2026 from 2600 - Excise tax payable: 500.00. If any of it settled 2025's tax, it isn't 2026's estimated tax. Left to pay for 2026: at least 334.00.",
      ['1.39%', '2019-12-21', '2026-12-11'],
      null,
      UNREALIZED_NOTE,
      EXCISE_NOT_COVERED,
    ],
    'B3 word for word; each figure with its accounts'
  );
  t.end();
});

test('a net loss on sales counts as 0 and reduces nothing; net investment income never below 0', (t) => {
  const loss = excisePreview(
    example({ gains: [{ account: '4941 - Realized gains and losses on investments', amount: -c(3200) }] })
  );
  const under = excisePreview(
    example({
      income: [{ account: '4910 - Interest and dividends', amount: c(1000) }],
      gains: [],
      shared: [],
      paidInYear: 0n,
    })
  );
  t.deepEqual(
    [
      [loss.capitalGain.counted, loss.capitalGain.net, loss.netInvestmentIncome, loss.tax],
      loss.capitalGain.lossNote,
      loss.lines[1],
      [under.netInvestmentIncome, under.tax, under.leftToPay, under.paymentNote],
      under.headline,
      under.lines[3],
      under.investmentExpenses.noShareNote,
    ],
    [
      ['0.00', '-3200.00', '51000.00', '708.90'],
      "Investments sold in 2026 at a net loss of 3,200.00: the capital gain counts as 0.00. The loss doesn't reduce other investment income and isn't carried to another year.",
      'Capital gains: 0.00 (4941 - Realized gains and losses on investments).',
      ['0.00', '0.00', '0.00', ''],
      "Net investment income for 2026 is 0.00, so there's no excise tax.",
      'Net investment income: 1,000.00 + 0.00 − 5,000.00 = −4,000.00, counted as 0.00.',
      'No part of the other management and general expenses is counted as an investment expense. If part of one goes to managing the investments, ask your agent to set how much of it counts, or ask your US preparer.',
    ],
    'the loss: 0 on line 7, other income untouched (58,000 − 7,000 = 51,000 → 708.90); 1,000 − 5,000 → 0, no tax, no payment note; no share above 0: said'
  );
  t.end();
});

test('shares to the hundredth of a percent, half up; the tax half up to the cent', (t) => {
  const r = excisePreview(
    example({
      income: [{ account: '4910 - Interest and dividends', amount: c(100.36) }],
      gains: [],
      fees: [],
      shared: [{ account: '6100 - Salaries and wages', amount: c(0.03), shareHundredths: 5000n }],
      paidInYear: 0n,
    })
  );
  t.deepEqual(
    [
      [shareText(4000n), shareText(1250n), shareText(3333n), shareText(5n)],
      excisePreview(
        example({
          income: [{ account: '4910 - Interest and dividends', amount: c(100.36) }],
          gains: [],
          fees: [],
          shared: [],
          paidInYear: 0n,
        })
      ).tax,
      r.investmentExpenses.shared[0].counted,
      [r.netInvestmentIncome, r.tax],
      r.paymentNote,
    ],
    [
      ['40', '12.5', '33.33', '0.05'],
      '1.40',
      '0.02',
      ['100.34', '1.39'],
      '',
    ],
    '100.36 × 1.39% = 1.395004 → 1.40 (half up); 50% of 0.03 → 0.015 → 0.02; 100.34 × 1.39% = 1.394726 → 1.39; under 500.00 and nothing paid: no note'
  );
  t.end();
});

test('the payment notes; the rate by the year’s first day; a year before it refused', (t) => {
  const none = excisePreview(example({ paidInYear: 0n }));
  const over = excisePreview(example({ paidInYear: c(1000) }));
  // 2600 owed 300.00 at the start (2025's tax): the year's payments settle it first.
  const split = excisePreview(example({ paidInYear: c(800), owedAtStart: c(300) }));
  const splitOver = excisePreview(example({ paidInYear: c(1300), owedAtStart: c(300) }));
  const allPrior = excisePreview(example({ paidInYear: c(200), owedAtStart: c(300) }));
  let refused = '';
  try {
    excisePreview(example({ fiscalYear: '2019', fromDate: '2019-01-01', toDate: '2019-12-31' }));
  } catch (e) {
    refused = (e as Error).message;
  }
  t.deepEqual(
    [
      none.paymentNote,
      [over.paymentNote, over.leftToPay],
      [split.paymentNote, split.settledPrior, split.estimatedPaid, split.leftToPay, split.leftIsFloor],
      splitOver.paymentNote,
      [allPrior.settledPrior, allPrior.estimatedPaid, allPrior.leftToPay],
      [exciseRateFor('2019-12-20'), exciseRateFor('2019-12-21')?.text],
      refused,
    ],
    [
      "No estimated tax is recorded as paid for 2026 yet, and the year's tax is 834.00, so estimated payments are needed. Your preparer works out any penalty for paying late.",
      [
        "Paid in 2026 from 2600 - Excise tax payable: 1,000.00, 166.00 more than 2026's tax. If any of it settled 2025's tax, it isn't 2026's estimated tax. Otherwise your preparer chooses on the return whether the difference is refunded or credited to next year's tax.",
        '0.00',
      ],
      [
        "Paid in 2026 from 2600 - Excise tax payable: 800.00. Of that, 300.00 settled 2025's tax, which 2600 - Excise tax payable held at the start of the year; estimated tax paid for 2026: 500.00. Left to pay for 2026: 334.00.",
        '300.00',
        '500.00',
        '334.00',
        false,
      ],
      "Paid in 2026 from 2600 - Excise tax payable: 1,300.00. Of that, 300.00 settled 2025's tax, which 2600 - Excise tax payable held at the start of the year; estimated tax paid for 2026: 1,000.00. That is 166.00 more than the tax. Your preparer chooses on the return whether the difference is refunded or credited to next year's tax.",
      ['200.00', '0.00', '834.00'],
      [null, '1.39%'],
      'Pacioli figures the excise tax at 1.39%, the rate for tax years that begin after 2019-12-20. The 2019 year began 2019-01-01, so ask your US preparer about that year.',
    ],
    'none paid at 834.00: needed; 2600 owing nothing at the start: "at least", overpaid said; owing 300.00: settled first, the rest is the estimated tax; 200.00 all to 2025; 2019-12-21 is the first day the rate takes'
  );
  t.end();
});

/* ------------------------------------------------ the tools, on books */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];
let seq = 0;
const APPROVER_TOKEN = 'test-approver-token-excise-105-0123456789abcdef';

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  t.end();
});

async function company(organizationType: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Excise Sample ${organizationType} (synthetic)`,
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

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const setShare = (fyo: Fyo, account: string, investmentShare: string) =>
  read(fyo, 'set_account_investment_share', {
    idempotencyKey: `excise105-${++seq}`,
    agentId: 'excise-agent',
    reason: 'investment expense share (synthetic)',
    account,
    investmentShare,
  });
async function fails(p: Promise<unknown>): Promise<[string, string, unknown]> {
  try {
    await p;
  } catch (e) {
    const x = e as AgentToolError;
    return [x.code, x.message, x.details?.reason ?? x.details?.field];
  }
  throw new Error('did not fail');
}

test('get_form_990pf_excise_tax on a foundation’s books: the plan’s example; the next year’s payments settle 2600’s opening first', async (t) => {
  const fyo = await company('private-foundation');
  const B = '1010';
  await post(fyo, '2026-02-10', [[B, 50000, 0], ['4911', 0, 50000]]);
  await post(fyo, '2026-03-10', [[B, 8000, 0], ['4910', 0, 8000]]);
  await post(fyo, '2026-04-10', [[B, 9000, 0], ['4941', 0, 9000]]);
  await post(fyo, '2026-05-10', [['1490', 7000, 0], ['4950', 0, 7000]]);
  await post(fyo, '2026-05-11', [[B, 100, 0], ['4920', 0, 100]]);
  await post(fyo, '2026-06-10', [['6500', 5000, 0], [B, 0, 5000]]);
  await post(fyo, '2026-06-11', [['6100', 20000, 0], [B, 0, 20000]]);
  await post(fyo, '2026-06-12', [['6200', 4000, 0], [B, 0, 4000]]);
  await post(fyo, '2026-06-15', [['2600', 500, 0], [B, 0, 500]]);
  await post(fyo, '2026-12-31', [['6600', 834, 0], ['2600', 0, 834]]);
  const set = await setShare(fyo, '6100', '10');
  const again = await setShare(fyo, '6100 - Administrative salaries and benefits', '10');
  const y26 = await read(fyo, 'get_form_990pf_excise_tax', { fiscalYear: '2026' });
  await post(fyo, '2027-04-15', [['2600', 334, 0], [B, 0, 334]]);
  await post(fyo, '2027-06-15', [['2600', 200, 0], [B, 0, 200]]);
  await post(fyo, '2027-07-10', [[B, 1000, 0], ['4910', 0, 1000]]);
  const y27 = await read(fyo, 'get_form_990pf_excise_tax', { fiscalYear: '2027' });
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'form-990pf-excise-tax',
      query: { fiscalYear: '2026' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  const kinds = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['kind'],
    filters: { kind: 'AccountInvestmentShareChanged' },
  })) as Any[];
  t.deepEqual(
    [
      [set.changed, set.before, set.after, set.words],
      [again.changed, again.auditRecord, again.words],
      kinds.length,
      [
        y26.investmentIncome.total,
        y26.capitalGain.counted,
        y26.investmentExpenses.total,
        y26.netInvestmentIncome,
        y26.tax,
      ],
      y26.headline,
      y26.lines,
      [y26.paidInYear, y26.owedAtStart, y26.estimatedPaid, y26.leftToPay, y26.leftIsFloor],
      y26.unmapped,
      y26.investmentExpenses.shared.map((x: Any) => x.account),
      [
        y27.netInvestmentIncome,
        y27.tax,
        y27.owedAtStart,
        y27.settledPrior,
        y27.estimatedPaid,
        y27.leftToPay,
        y27.leftIsFloor,
      ],
      y27.paymentNote,
      [view.status, (view.payload as Any).exciseTax?.tax],
    ],
    [
      [
        true,
        { investmentShare: '0' },
        { investmentShare: '10' },
        '6100 - Administrative salaries and benefits: 10% now counts as an investment expense, in the excise tax preview of every year.',
      ],
      [
        false,
        null,
        'Nothing changed: 6100 - Administrative salaries and benefits already counts 10% as an investment expense.',
      ],
      1,
      ['58000.00', '9000.00', '7000.00', '60000.00', '834.00'],
      "Net investment income 60,000.00 × 1.39% = excise tax 834.00 (a preview). Estimated tax payments are needed when the year's tax is 500.00 or more.",
      [
        'Investment income: 58,000.00 (4910 - Interest and dividends and 4911 - Dividends and interest from securities).',
        'Capital gains: 9,000.00 (4941 - Realized gains and losses on investments).',
        'Investment expenses: 7,000.00 (6500 - Investment management fees, and the part of other expenses counted as investment expenses).',
        'Net investment income: 58,000.00 + 9,000.00 − 7,000.00 = 60,000.00.',
      ],
      ['500.00', '0.00', '500.00', '334.00', true],
      [],
      ['6100 - Administrative salaries and benefits', '6200 - Professional fees'],
      ['1000.00', '13.90', '334.00', '334.00', '200.00', '0.00', false],
      "Paid in 2027 from 2600 - Excise tax payable: 534.00. Of that, 334.00 settled 2026's tax, which 2600 - Excise tax payable held at the start of the year; estimated tax paid for 2027: 200.00. That is 186.10 more than the tax. Your preparer chooses on the return whether the difference is refunded or credited to next year's tax.",
      [200, '834.00'],
    ],
    '4950, 4920 and 6600 left out; 6100 at 10%; 2027: 2600 owed 334.00 at the start, settled first, 200.00 is 2027’s estimated tax'
  );
  t.end();
});

test('105-4b: a debit to 2600 that isn’t a payment isn’t paid; a 49xx outside the 4900 group is listed (verifier-2 r183 S3-1, S3-2)', async (t) => {
  const fyo = await company('private-foundation');
  const B = '1010';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: '4960 - Royalties (synthetic)',
      accountNumber: '4960',
      parentAccount: 'Revenue and support',
      rootType: 'Income',
      isGroup: false,
    })
    .sync();
  await post(fyo, '2026-02-10', [[B, 50000, 0], ['4911', 0, 50000]]);
  await post(fyo, '2026-03-10', [[B, 300, 0], ['4960', 0, 300]]);
  await post(fyo, '2026-06-15', [['2600', 500, 0], [B, 0, 500]]);
  await post(fyo, '2026-11-30', [['6600', 900, 0], ['2600', 0, 900]]);
  // The accrual corrected down: no bank or cash in the entry.
  await post(fyo, '2026-12-31', [['2600', 100, 0], ['6600', 0, 100]]);
  // Cash debited (money in) with 2600: not a payment either.
  await post(fyo, '2026-12-31', [['2600', 50, 0], [B, 50, 0], ['6600', 0, 100]]);
  const r = await read(fyo, 'get_form_990pf_excise_tax', { fiscalYear: '2026' });
  t.deepEqual(
    [
      [r.paidInYear, r.otherDebitsOn2600, r.estimatedPaid, r.tax, r.leftToPay],
      r.unmapped,
      r.investmentIncome.total,
    ],
    [
      ['500.00', '150.00', '500.00', '695.00', '195.00'],
      [{ account: '4960 - Royalties (synthetic)', amount: '300.00' }],
      '50000.00',
    ],
    'the corrections (100.00, and 50.00 with cash coming in) aren’t paid; 500.00 is, from cash; 4960 under the root listed, not counted'
  );
  t.end();
});

test('set_account_investment_share refused in the owner’s words; a nonprofit’s year and a year before the rate refused', async (t) => {
  const fyo = await company('private-foundation');
  const charity = await company('nonprofit');
  t.deepEqual(
    [
      await fails(setShare(fyo, '5100', '10')),
      await fails(setShare(fyo, '6500', '10')),
      await fails(setShare(fyo, '6600', '10')),
      await fails(setShare(fyo, '6000', '10')),
      await fails(setShare(fyo, '6200', '150')),
      await fails(read(charity, 'get_form_990pf_excise_tax', { fiscalYear: '2026' })),
      await fails(read(fyo, 'get_form_990pf_excise_tax', { fiscalYear: '2019' })),
    ],
    [
      [
        'VALIDATION_ERROR',
        'account: Only an account under 6000 - Management and general can have part counted as an investment expense; 5100 - Program salaries and benefits is under 5000 - Program services. Nothing was changed.',
        'account',
      ],
      ['VALIDATION_ERROR', "account: 6500 - Investment management fees always counts in full; its part can't be set. Nothing was changed.", 'account'],
      ['VALIDATION_ERROR', "account: 6600 - Excise tax on investment income never counts; its part can't be set. Nothing was changed.", 'account'],
      ['VALIDATION_ERROR', 'account: 6000 - Management and general is a group; set the part on each account under it. Nothing was changed.', 'account'],
      ['VALIDATION_ERROR', "investmentShare: 150 isn't a percent from 0 to 100. Nothing was changed.", 'investmentShare'],
      [
        'BUSINESS_RULE_VIOLATION',
        "The excise tax is for a private foundation's year, and this company is a nonprofit for all of 2026, so there's nothing to figure.",
        'EXCISE_NOT_A_FOUNDATION_YEAR',
      ],
      [
        'VALIDATION_ERROR',
        'Pacioli figures the excise tax at 1.39%, the rate for tax years that begin after 2019-12-20. The 2019 year began 2019-01-01, so ask your US preparer about that year.',
        'EXCISE_RATE_NOT_ON_RECORD',
      ],
    ],
    'only under 6000, answering the account asked about; a group; over 100; a nonprofit; 2019'
  );
  t.end();
});

test('a year that is a foundation’s only in part is refused, with the day it stops', async (t) => {
  const fyo = await company('private-foundation');
  const today = await companyToday(fyo);
  const changed = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        organizationType: 'c-corp',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'no longer a foundation (synthetic)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number };
  const year = today.slice(0, 4);
  const before = new Date(`${today}T00:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 1);
  const until = before.toISOString().slice(0, 10);
  // On a year's first day the change takes the whole year (the clocks'
  // 01-01 run): then the year is a C corporation's.
  const expected = today.endsWith('-01-01')
    ? [
        'BUSINESS_RULE_VIOLATION',
        `The excise tax is for a private foundation's year, and this company is a C corporation for all of ${year}, so there's nothing to figure.`,
        'EXCISE_NOT_A_FOUNDATION_YEAR',
      ]
    : [
        'BUSINESS_RULE_VIOLATION',
        `In ${year} this company is a private foundation only until ${until}. Ask your US preparer about a part year.`,
        'EXCISE_PART_YEAR',
      ];
  t.deepEqual(
    [
      changed.status,
      await fails(read(fyo, 'get_form_990pf_excise_tax', { fiscalYear: year })),
    ],
    [200, expected],
    'foundation → C corporation today: the year up to yesterday only'
  );
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
