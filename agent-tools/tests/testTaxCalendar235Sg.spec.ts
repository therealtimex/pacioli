/**
 * Issue 235 round 2: Singapore's tax calendar (spec 02 §5.3, the §7.3
 * worked example; acceptance checks 5, 6 and 10, the SG parts). A
 * synthetic private company on the SG chart, books in SGD, quarterly GST
 * aligned to a 31 December year end; rule 9: every name and amount made up.
 *
 * - GST: get_gst_f5_return's Box 8 by quarter, due a month after the
 *   quarter (2027-01-31, a Sunday: onWeekend, not moved); the running
 *   quarter so far.
 * - CPF, both shares: December's 7,400 by the pay-by day, 2027-01-14
 *   (the legal day 2026-12-31 in the note); unpaid, not overdue.
 * - CIT: Income Tax Payable's balance, all YAs, estimated and undated
 *   until a Notice of Assessment or GIRO plan is stated.
 * - Held GST is in no obligation until the customer pays.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { setTaxFilingFrequency } from '../taxFilingFrequency';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const CUSTOMER = 'Example Customer Pte. Ltd. (synthetic)';
const SUPPLIER = 'Example Supplier Pte. Ltd. (synthetic)';
const ITEM = 'Example Service 235 (synthetic)';
const BANK = 'Example Bank SG';
const HELD = 'GST-Held 235 (synthetic)';
let expense = '';

async function invoice(
  kind: 'sales' | 'purchase',
  date: string,
  rate: number,
  tax: string
) {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? CUSTOMER : SUPPLIER,
      date: parseCalendarDate(date),
      items: [{ item: ITEM, rate: fyo.pesa(rate), quantity: 1, tax }],
    } as DocValueMap
  ) as Any;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}
async function journal(date: string, rows: [string, number, number][]) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: rows.map(([account, debit, credit]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    })),
  } as DocValueMap);
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}
const cal = async (asOf: string, extra: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, 'get_tax_calendar', {
      asOf,
      horizon: '13weeks',
      gstPeriodMonths: 3,
      ...extra,
    })
  ).result as Any;
const find = (r: Any, id: string) =>
  [...r.obligations, ...r.credits, ...r.unknown].find((o: Any) => o.id === id);
const row = (o: Any) =>
  o && [o.amount, o.basis, o.date.used, o.date.basis, o.status, o.layer];
const tie = (r: Any, q: string) => r.ties.find((t: Any) => t.queue === q);

test('setup: an SG company, GST-registered, quarterly GST', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Example Trading 235 Pte. Ltd. (synthetic)',
    bankName: BANK,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: 'M91234567X' } as DocValueMap);
  for (const [name, role] of [
    [CUSTOMER, 'Customer'],
    [SUPPLIER, 'Supplier'],
  ])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: HELD,
      parentAccount: (await fyo.getValue(
        ModelNameEnum.Account,
        'GST-Output',
        'parentAccount'
      )) as string,
      rootType: 'Liability',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Held 9 235',
      details: [{ account: HELD, payment_account: 'GST-Output', rate: 9 }],
    })
    .sync();
  expense = 'Legal and Professional Fees';
  await journal('2026-01-02', [
    [BANK, 300_000, 0],
    ['Share Capital', 0, 300_000],
  ]);
  // Q3 2026: GST 900, paid in October.
  await invoice('sales', '2026-08-10', 10_000, 'SR');
  await journal('2026-10-30', [
    ['GST-Output', 900, 0],
    [BANK, 0, 900],
  ]);
  // Q4 2026: 27,000 − 9,500.
  await invoice('sales', '2026-11-10', 300_000, 'SR');
  await invoice('purchase', '2026-11-12', 105_555.56, 'TX');
  // Q1 2027 so far: 3,100 − 1,250.
  await invoice('sales', '2027-01-05', 34_444.44, 'SR');
  await invoice('purchase', '2027-01-06', 13_888.89, 'TX');
  // CPF: November paid 14 December; December's both shares not yet.
  await journal('2026-11-30', [
    [expense, 3_400, 0],
    ['Payroll Payable', 4_000, 0],
    ['Accr-CPF', 0, 7_400],
  ]);
  await journal('2026-12-14', [
    ['Accr-CPF', 7_400, 0],
    [BANK, 0, 7_400],
  ]);
  await journal('2026-12-31', [
    [expense, 3_400, 0],
    ['Payroll Payable', 4_000, 0],
    ['Accr-CPF', 0, 7_400],
  ]);
  // CIT provided at the year end.
  await journal('2026-12-31', [
    [expense, 22_000, 0],
    ['Income Tax Payable', 0, 22_000],
  ]);
  t.end();
});

test('§7.3 at 2027-01-12: GST, CPF, CIT and the ECI date', async (t) => {
  const r = await cal('2027-01-12');
  t.equal(r.country, 'sg', 'the SG engine');
  const q4 = find(r, 'sg-gst-2026-10');
  t.deepEqual(
    [...row(q4), q4.date.onWeekend],
    ['17500.00', 'owed', '2027-01-31', 'rule', 'unpaid', 1, true],
    'GST Q4 2026: Box 8 27,000 − 9,500, due 31 January (a Sunday, not moved)'
  );
  t.deepEqual(
    row(find(r, 'sg-gst-2027-01')),
    ['1850.00', 'accruing', '2027-04-30', 'rule', 'unpaid', 1],
    'GST Q1 2027 so far: 3,100 − 1,250'
  );
  t.equal(find(r, 'sg-gst-2026-07')?.status, 'paid', 'Q3 2026 paid in October');
  const dec = find(r, 'sg-cpf-2026-12');
  t.deepEqual(
    [...row(dec), dec.date.lawDay],
    ['7400.00', 'owed', '2027-01-14', 'rule', 'unpaid', 2, '2026-12-31'],
    'CPF December: both shares, pay-by 14 January, the legal day in the note'
  );
  t.match(dec.date.note, /2026-12-31/, 'the legal day in words');
  t.equal(find(r, 'sg-cpf-2026-11')?.status, 'paid', 'CPF November paid');
  const cit = find(r, 'sg-cit');
  t.deepEqual(
    [...row(cit), cit.label, cit.fact],
    [
      '22000.00',
      'estimated',
      null,
      'none',
      'unpaid',
      3,
      'CIT, balance, all YAs',
      'the Notice of Assessment date, or a GIRO plan (sgCit)',
    ],
    'CIT: the balance, all YAs, undated with the fact'
  );
  t.deepEqual(
    r.filingDates.map((f: Any) => [f.form, f.due]),
    [
      ['ECI', '2027-03-31'],
      ['Form C-S/C', '2027-11-30'],
    ],
    'ECI by 31 March; Form C-S/C on 30 November of YA 2027'
  );
  t.ok(
    ['sg-gst', 'sg-cpf'].every((q) => tie(r, q)?.ties),
    `GST and CPF tie: ${JSON.stringify(r.ties)}`
  );
  t.deepEqual(
    r.unknown.map((o: Any) => o.id),
    [],
    'nothing unknown'
  );
  const sp = r.spendable;
  t.deepEqual(
    [
      sp.cash,
      sp.layers.map((l: Any) => l.amount),
      sp.spendable,
      sp.dueWithin30.amount,
    ],
    ['291700.00', ['19350.00', '7400.00', '22000.00'], '242950.00', '24900.00'],
    'layers 19,350 / 7,400 / 22,000 (check 8); due within 30: GST Q4 + CPF'
  );
  t.end();
});

test('stated facts: a Notice of Assessment dates CIT; no GST period: unknown', async (t) => {
  const r = await cal('2027-01-12', {
    gstPeriodMonths: undefined,
    sgCit: { noticeDate: '2027-01-20' },
  });
  t.deepEqual(
    [find(r, 'sg-cit')?.date.used, find(r, 'sg-cit')?.date.basis],
    ['2027-02-20', 'stated'],
    'CIT due a month after the notice'
  );
  t.deepEqual(
    r.unknown.map((o: Any) => [o.id, o.code]),
    [['sg-gst', 'GST_PERIOD_UNKNOWN']],
    'GST unknown without its period'
  );
  const g = await cal('2027-01-12', {
    sgCit: {
      giro: [
        { date: '2027-01-06', amount: '2000' },
        { date: '2027-01-12', amount: '2000' },
        { date: '2027-02-06', amount: '2000' },
      ],
    },
  });
  t.deepEqual(
    g.obligations
      .filter((o: Any) => o.kind === 'CIT')
      .map((o: Any) => [o.amount, o.date.used]),
    [
      ['2000.00', '2027-01-12'],
      ['2000.00', '2027-02-06'],
    ],
    'GIRO: the instalments from asOf on, one on asOf included'
  );
  t.end();
});

let held: Any;
test('held GST: in no obligation until paid, then the payment quarter’s (check 5, 6, SG)', async (t) => {
  held = await invoice('sales', '2027-01-15', 1_000, 'Held 9 235');
  let r = await cal('2027-01-16');
  t.equal(
    find(r, 'sg-gst-2027-01')?.amount,
    '1850.00',
    'Q1 so far unchanged by the held sale'
  );
  t.deepEqual(
    r.held.map((h: Any) => [
      h.account,
      h.held,
      h.inReturn,
      h.documents.map((d: Any) => d.name),
    ]),
    [[HELD, '90.00', false, [held.name]]],
    'held, listed'
  );
  const p = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: CUSTOMER,
    date: parseCalendarDate('2027-01-18'),
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: held.account,
    paymentAccount: BANK,
    amount: fyo.pesa(1090),
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: held.name,
        amount: fyo.pesa(1090),
      },
    ],
  } as Any) as Any;
  await p.sync();
  await p.submit();
  // January's CPF: its pay-by day, 14 February 2027, is a Sunday.
  await journal('2027-01-19', [
    [expense, 100, 0],
    ['Accr-CPF', 0, 100],
  ]);
  r = await cal('2027-01-20');
  t.deepEqual(
    [find(r, 'sg-cpf-2027-01')?.date.used, find(r, 'sg-cpf-2027-01')?.basis],
    ['2027-02-15', 'accruing'],
    'CPF January so far: pay-by moved past Sunday 14 February to Monday'
  );
  const q1 = find(r, 'sg-gst-2027-01');
  t.deepEqual(
    [q1?.amount, q1?.heldReleased, q1?.paid],
    ['1940.00', '90.00', '0.00'],
    'released into Q1 (Box 8 counts it once); the customer’s payment paid none of it'
  );
  t.deepEqual(r.held, [], 'nothing held');
  t.ok(tie(r, 'sg-gst').ties, 'GST ties');
  t.end();
});

test('a September to August year: GST quarters on its year, ECI past (verifier r2 V3, V6)', async (t) => {
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const was = [s.fiscalYearStart, s.fiscalYearEnd];
  await s.setAndSync({
    fiscalYearStart: '2025-09-01',
    fiscalYearEnd: '2026-08-31',
  } as DocValueMap);
  try {
    const r = await cal('2027-01-12');
    t.deepEqual(
      r.obligations
        .filter((o: Any) => o.kind === 'GST')
        .map((o: Any) => [o.id, ...row(o)]),
      [
        ['sg-gst-2026-06', '900.00', 'owed', '2026-09-30', 'rule', 'paid', 1],
        [
          'sg-gst-2026-09',
          '17500.00',
          'owed',
          '2026-12-31',
          'rule',
          'overdue',
          1,
        ],
        [
          'sg-gst-2026-12',
          '1850.00',
          'accruing',
          '2027-03-31',
          'rule',
          'unpaid',
          1,
        ],
      ],
      'quarters ending with the year (August): Jun–Aug, Sep–Nov, Dec–Feb'
    );
    t.deepEqual(
      r.filingDates.map((f: Any) => [f.form, f.due]),
      [['Form C-S/C', '2027-11-30']],
      'the year ended 31 August 2026: ECI was due 30 November, past, not listed'
    );
  } finally {
    await s.setAndSync({
      fiscalYearStart: was[0],
      fiscalYearEnd: was[1],
    } as DocValueMap);
  }
  t.end();
});

test('CPF due on a Saturday moves to Monday (verifier r2 V4)', async (t) => {
  // October 2026: 14 November is a Saturday; paid Monday 16 November.
  await journal('2026-10-31', [
    [expense, 3_400, 0],
    ['Payroll Payable', 4_000, 0],
    ['Accr-CPF', 0, 7_400],
  ]);
  await journal('2026-11-16', [
    ['Accr-CPF', 7_400, 0],
    [BANK, 0, 7_400],
  ]);
  const oct = find(await cal('2027-01-12'), 'sg-cpf-2026-10');
  t.deepEqual(
    [oct?.date.used, oct?.date.lawDay, oct?.date.onWeekend, oct?.status],
    ['2026-11-16', '2026-10-31', false, 'paid'],
    'pay-by Monday 16 November (moved past Saturday and Sunday: the day used is no weekend), paid on it'
  );
  t.end();
});

test('round 4: the owner’s saved GST period, lined up with the year end', async (t) => {
  const who = {
    approverId: 'Owner (synthetic)',
    approverKind: 'human' as const,
    reason: 'synthetic: the GST accounting period',
  };
  const gst = (r: Any) =>
    r.obligations
      .filter((o: Any) => o.kind === 'GST')
      .map((o: Any) => [o.id, o.amount, o.date.used, o.status]);
  let refused: Any = null;
  try {
    await setTaxFilingFrequency(
      fyo,
      { stretches: [{ from: '2026-02', months: 3 }] },
      who
    );
  } catch (e) {
    refused = e;
  }
  t.deepEqual(
    [
      refused?.details?.field,
      /ending in December: they start in 2026-01 or 2026-04/.test(
        String(refused?.message)
      ),
    ],
    ['taxFilingFrequency.stretches[0].from', true],
    'a quarter not lined up with the December year end: refused, naming it'
  );
  const saved = await setTaxFilingFrequency(
    fyo,
    { stretches: [{ from: '2026-01', months: 3 }] },
    who
  );
  t.match(saved.words, /GST is filed 3-month periods from 2026-01/);
  const r = await cal('2027-01-12', { gstPeriodMonths: undefined });
  t.deepEqual(
    [r.choices.gstPeriodMonths.from, r.choices.gstPeriodMonths.words],
    ['saved', '3-month periods from 2026-01'],
    'saved, from the GST F5 page'
  );
  t.deepEqual(gst(r), gst(await cal('2027-01-12')), 'as 3 passed in the call');
  t.equal(
    (await cal('2027-01-12', { gstPeriodMonths: 1 })).choices.gstPeriodMonths
      .from,
    'argument',
    'a period passed in the call wins'
  );
  await setTaxFilingFrequency(fyo, { stretches: [] }, who);
  t.deepEqual(
    (await cal('2027-01-12', { gstPeriodMonths: undefined })).unknown.map(
      (o: Any) => o.id
    ),
    ['sg-gst'],
    'cleared: unknown again'
  );
  t.end();
});

test('round 4 (verifier r4 X12, X13, X8): saved later than the window; the view’s year end; a March year end', async (t) => {
  const who = {
    approverId: 'Owner (synthetic)',
    approverKind: 'human' as const,
    reason: 'synthetic: the GST accounting period',
  };
  const TOKEN = 'test-approver-token-235-r4-sg-view-0123456';
  const was = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const view = async () =>
    (
      (await handleViewRequest(
        {
          method: 'GET',
          route: 'tax-filing' as Any,
          query: {},
          headers: { authorization: `Bearer ${TOKEN}` },
        },
        { getFyo: () => fyo }
      )) as { status: number; payload: Any }
    ).payload.taxFiling;
  const refusal = async (from: string, months: number) => {
    try {
      await setTaxFilingFrequency(fyo, { stretches: [{ from, months }] }, who);
      return null;
    } catch (e) {
      return String((e as Any).message);
    }
  };
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const fy = [s.fiscalYearStart, s.fiscalYearEnd];
  try {
    // X12: saved from a month after the window's start.
    await setTaxFilingFrequency(
      fyo,
      { stretches: [{ from: '2026-07', months: 3 }] },
      who
    );
    const r = await cal('2027-01-12', { gstPeriodMonths: undefined });
    t.ok(
      r.assumptions.includes(
        'The GST accounting period is saved from 2026-07: GST before it is in the opening item, undated.'
      ),
      'GST before the saved period is in the opening item, and the answer says so'
    );
    // X13: the card lines periods up with the view's year end.
    t.deepEqual(
      [(await view()).choice, (await view()).fyEndMonth],
      ['gstPeriod', 12],
      'the view: GST, a December year end'
    );
    // X8: a year ending 31 March; six-month periods are April–September
    // and October–March.
    await s.setAndSync({
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
    } as DocValueMap);
    t.equal((await view()).fyEndMonth, 3, 'the view: a March year end');
    t.match(
      String(await refusal('2026-07', 6)),
      /ending in March: they start in 2026-04 or 2026-10/,
      'six months from July: refused, naming April and October'
    );
    t.equal(
      await refusal('2026-10', 6),
      null,
      'six months from October: saved'
    );
  } finally {
    await s.setAndSync({
      fiscalYearStart: fy[0],
      fiscalYearEnd: fy[1],
    } as DocValueMap);
    await setTaxFilingFrequency(fyo, { stretches: [] }, who);
    process.env.PACIOLI_APPROVER_TOKEN = was;
  }
  t.end();
});

test('GST paid from a USD account: a payment, with a gain or a loss (#393)', async (t) => {
  const USD = 'Example Bank USD';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: USD,
      parentAccount: (await fyo.getValue(
        ModelNameEnum.Account,
        BANK,
        'parentAccount'
      )) as string,
      rootType: 'Asset',
      accountType: 'Bank',
      currency: 'USD',
      isGroup: false,
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  const was = [s.exchangeGainAccount, s.exchangeLossAccount];
  await s.setAndSync({
    exchangeGainAccount: was[0] || 'Sales Income',
    exchangeLossAccount: was[1] || expense,
  } as DocValueMap);
  /** The account's dollars at a rate, against one line in SGD. */
  const dollars = async (
    date: string,
    side: 'Debit' | 'Credit',
    amount: number,
    rate: number,
    against: string,
    more: [string, number][] = []
  ) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate(date),
      accounts: [
        {
          account: USD,
          currency: 'USD',
          exchangeRate: rate,
          [`foreign${side}`]: amount,
        },
        {
          account: against,
          [side === 'Debit' ? 'credit' : 'debit']: fyo.pesa(
            amount * rate - more.reduce((n, [, x]) => n + x, 0)
          ),
        },
        ...more.map(([account, x]) => ({ account, debit: fyo.pesa(x) })),
      ],
    } as DocValueMap) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const before = find(await cal('2027-01-25'), 'sg-gst-2026-10');
  t.equal(before.unpaid, '17500.00');
  await dollars('2027-01-20', 'Debit', 20_000, 1.35, BANK);
  const paid: string[] = [];
  // 4,000 dollars each: less than they cost, and more.
  for (const [rate, differs] of [
    [1.25, 'a loss'],
    [1.45, 'a gain'],
  ] as [number, string][]) {
    const doc = await dollars(
      '2027-01-22',
      'Credit',
      4_000,
      rate,
      'GST-Output'
    );
    t.ok(
      doc.accounts.some((l: Any) => l.isExchangeDifference),
      differs
    );
    paid.push(doc.name as string);
  }
  let o = find(await cal('2027-01-25'), 'sg-gst-2026-10');
  t.deepEqual(
    [o.payments.map((x: Any) => [x.name, x.amount]), o.corrected ?? null],
    [
      [
        [paid[0], '5000.00'],
        [paid[1], '5800.00'],
      ],
      null,
    ],
    'what GST-Output was debited, as payments'
  );
  t.equal(o.unpaid, '6700.00');
  // With a fee on the account of the loss, it is a correction as before.
  const loss = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'exchangeLossAccount'
  )) as string;
  const fee = await dollars('2027-01-23', 'Credit', 1_000, 1.25, 'GST-Output', [
    [loss, 10],
  ]);
  o = find(await cal('2027-01-25'), 'sg-gst-2026-10');
  t.deepEqual(
    [o.payments.length, o.corrections.map((x: Any) => [x.name, x.amount])],
    [2, [[fee.name, '1240.00']]]
  );
  t.end();
});

test('Accr-CPF renamed: CPF unknown, ACCOUNT_NOT_IN_CHART (check 8)', async (t) => {
  await fyo.db.rename(
    ModelNameEnum.Account,
    'Accr-CPF',
    'CPF Accrued (renamed)'
  );
  const r = await cal('2027-01-20');
  t.deepEqual(
    r.unknown.map((o: Any) => [o.id, o.code, o.layer]),
    [['sg-cpf', 'ACCOUNT_NOT_IN_CHART', 2]],
    'CPF unknown, with the reason'
  );
  t.notOk(
    r.obligations.some((o: Any) => o.kind === 'CPF'),
    'no CPF figure stands in'
  );
  t.end();
});

test('teardown', async () => {
  await closeTestFyo(fyo, __filename);
});
