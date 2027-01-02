/**
 * Issue 232 (FP&A phase 1, round 1): get_finance_kpis on hand-computed
 * books. Synthetic companies (rule 9: names and figures made up).
 *
 * Every company posts the same quarter, scaled to its currency (× k):
 *
 *   m1-01  owners put in 10,000         Dr bank      / Cr capital   (financing in)
 *   m1-05  a loan of 5,000              Dr bank      / Cr loan      (financing in)
 *   m1-10  sales invoice 6,000          Dr debtors   / Cr sales     (no cash)
 *   m1-20  the customer pays 1,000      Dr bank      / Cr debtors   (operating in)
 *   m2-03  purchase invoice 800 (rent)  Dr rent      / Cr creditors (no cash)
 *   m2-15  500 paid to the supplier     Dr creditors / Cr bank      (operating out)
 *   m2-20  salaries 2,000               Dr salary    / Cr bank      (operating out)
 *   m3-05  equipment 3,000              Dr equipment / Cr bank      (investing out)
 *   m3-10  400 from bank to cash        Dr cash      / Cr bank      (transfer)
 *   m3-15  other income 300             Dr bank      / Cr other     (operating in)
 *   m3-20  1,000 of the loan repaid     Dr loan      / Cr bank      (financing out)
 *   m3-25  income tax 100               Dr tax       / Cr bank      (operating out)
 *
 * By hand (× k):
 *   m1: paid out 0; received operating 1,000, financing 15,000
 *       gross burn 0, net burn 0 − 1,000 = −1,000 (financing left out)
 *   m2: paid out operating 2,500; gross 2,500, net 2,500
 *   m3: paid out operating 100, investing 3,000, financing 1,000 = 4,100;
 *       received operating 300; net 3,800; transfer 400
 *   gross 6,600 (2,200 a month); net 5,300 (1,766.67 a month)
 *   cash at the end 10,000 + 5,000 + 1,000 − 500 − 2,000 − 3,000 + 300
 *       − 1,000 − 100 = 9,700 (bank 9,300, cash 400)
 *   runway 9,700 ÷ (5,300 ÷ 3) = 5.490566… → 5.5 months
 *   margin: revenue 6,000; costs rent 800 + salary 2,000 = 2,800 (other
 *       income and income tax left out); 3,200 ÷ 6,000 = 0.5333, 53.33 %
 *   working capital: bank 9,300 + cash 400 + debtors 5,000 = 14,700 −
 *       (creditors 300 + loan 4,000 = 4,300) = 10,400
 *   DSO 5,000 ÷ 6,000 × 90 days (Jan–Mar) = 75.0; DPO 300 ÷ 800 × 90 =
 *       33.75 → 33.8 (India, Apr–Jun = 91 days: 75.83 → 75.8, 34.125 → 34.1)
 */
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import { getFyo, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const kpis = async (fyo: Fyo, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, 'get_finance_kpis', input)).result as Any;

async function refusal(fyo: Fyo, input: Record<string, unknown>) {
  try {
    await kpis(fyo, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

async function newCompany(
  name: string,
  extra: Record<string, unknown>,
  dbPath = ':memory:'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Bank X',
    ...extra,
  } as Any);
  await setupInstance(dbPath, options, fyo);
  return fyo;
}

/** A leaf account by its name, or by its number ("131" → "131 - …"). */
async function account(fyo: Fyo, key: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false },
  })) as { name: string }[];
  const hit = rows.find(
    (r) => r.name === key || r.name.startsWith(`${key} - `)
  );
  if (!hit) throw new Error(`no account ${key}`);
  return hit.name;
}

async function submitted(fyo: Fyo, schema: string, values: Any, items?: Any[]) {
  const doc = fyo.doc.getNewDoc(schema, values);
  for (const i of items ?? []) await doc.append('items', i);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

const je = (
  fyo: Fyo,
  date: string,
  lines: [string, number, number, string?][],
  entryType = 'Journal Entry'
) =>
  submitted(fyo, 'JournalEntry', {
    entryType,
    date: dateFromISO(date),
    userRemark: 'synthetic',
    accounts: lines.map(([acc, debit, credit, party]) => ({
      account: acc,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(party ? { party } : {}),
    })),
  });

interface Chart {
  bank: string;
  cash: string;
  debtors: string;
  creditors: string;
  sales: string;
  other: string;
  rent: string;
  salary: string;
  equipment: string;
  loan: string;
  capital: string;
  /** The chart's income-tax expense account; else one is made (type Tax). */
  tax?: string;
}

/** The quarter in the header, in `months` (YYYY-MM), × k. */
async function postQuarter(
  fyo: Fyo,
  chart: Chart,
  months: string[],
  k: number
) {
  const a: Record<string, string> = {};
  for (const [key, v] of Object.entries(chart)) a[key] = await account(fyo, v);
  if (!chart.tax) {
    // The core takes it; the tools refuse type Tax on an expense account
    // (accountTypeRoots), so only books from before that rule hold one.
    const [{ parentAccount }] = (await fyo.db.getAllRaw('Account', {
      fields: ['parentAccount'],
      filters: { name: a.salary },
    })) as Any[];
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Income Tax Expense',
        rootType: 'Expense',
        parentAccount,
        accountType: 'Tax',
        isGroup: false,
      })
      .sync();
    a.tax = 'Income Tax Expense';
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KPI Customer',
      role: 'Customer',
      defaultAccount: a.debtors,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KPI Supplier',
      role: 'Supplier',
      defaultAccount: a.creditors,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'KPI Service',
      rate: fyo.pesa(1),
      for: 'Both',
      incomeAccount: a.sales,
      expenseAccount: a.rent,
    })
    .sync();
  const [m1, m2, m3] = months;
  await je(fyo, `${m1}-01`, [
    [a.bank, 10000 * k, 0],
    [a.capital, 0, 10000 * k],
  ]);
  await je(fyo, `${m1}-05`, [
    [a.bank, 5000 * k, 0],
    [a.loan, 0, 5000 * k],
  ]);
  await submitted(
    fyo,
    'SalesInvoice',
    { party: 'KPI Customer', date: dateFromISO(`${m1}-10`) },
    [{ item: 'KPI Service', quantity: 1, rate: fyo.pesa(6000 * k) }]
  );
  await je(fyo, `${m1}-20`, [
    [a.bank, 1000 * k, 0],
    [a.debtors, 0, 1000 * k, 'KPI Customer'],
  ]);
  await submitted(
    fyo,
    'PurchaseInvoice',
    { party: 'KPI Supplier', date: dateFromISO(`${m2}-03`) },
    [{ item: 'KPI Service', quantity: 1, rate: fyo.pesa(800 * k) }]
  );
  await je(fyo, `${m2}-15`, [
    [a.creditors, 500 * k, 0, 'KPI Supplier'],
    [a.bank, 0, 500 * k],
  ]);
  await je(fyo, `${m2}-20`, [
    [a.salary, 2000 * k, 0],
    [a.bank, 0, 2000 * k],
  ]);
  await je(fyo, `${m3}-05`, [
    [a.equipment, 3000 * k, 0],
    [a.bank, 0, 3000 * k],
  ]);
  await je(fyo, `${m3}-10`, [
    [a.cash, 400 * k, 0],
    [a.bank, 0, 400 * k],
  ]);
  await je(fyo, `${m3}-15`, [
    [a.bank, 300 * k, 0],
    [a.other, 0, 300 * k],
  ]);
  await je(fyo, `${m3}-20`, [
    [a.loan, 1000 * k, 0],
    [a.bank, 0, 1000 * k],
  ]);
  await je(fyo, `${m3}-25`, [
    [a.tax, 100 * k, 0],
    [a.bank, 0, 100 * k],
  ]);
  return a;
}

/** n × k as the tool prints it (two places at least). */
const amt = (n: number, k: number) => {
  const v = Math.round(n * k * 100) / 100;
  return Number.isInteger(v) ? `${v}.00` : v.toFixed(2);
};

const STANDARD: Chart = {
  bank: 'Bank X',
  cash: 'Cash',
  debtors: 'Debtors',
  creditors: 'Creditors',
  sales: 'Sales',
  other: 'Discounts',
  rent: 'Office Rent',
  salary: 'Salary',
  equipment: 'Office Equipments',
  loan: 'Secured Loans',
  capital: 'Capital Stock',
};

interface Case {
  key: string;
  setup: Record<string, unknown>;
  chart: Chart;
  months: string[];
  asOf: string;
  k: number;
  days: number;
  dso: [string, string];
  dpo: [string, string];
  margin: string;
  capital: string;
}

const Q1 = ['2026-01', '2026-02', '2026-03'];
const VN = {
  country: 'Vietnam',
  currency: 'VND',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
};
const CASES: Case[] = [
  {
    key: 'US',
    setup: { country: 'United States', fiscalYearStart: '2026-01-01' },
    chart: STANDARD,
    months: Q1,
    asOf: '2026-04-15',
    k: 1,
    days: 90,
    dso: ['75.0', '75.000000'],
    dpo: ['33.8', '33.750000'],
    margin: 'chart',
    capital: 'chart',
  },
  {
    key: 'JP',
    setup: { country: 'Japan', fiscalYearStart: '2026-01-01' },
    chart: STANDARD,
    months: Q1,
    asOf: '2026-03-31',
    k: 100,
    days: 90,
    dso: ['75.0', '75.000000'],
    dpo: ['33.8', '33.750000'],
    margin: 'chart',
    capital: 'chart',
  },
  {
    key: 'SG',
    setup: { country: 'Singapore', fiscalYearStart: '2026-01-01' },
    chart: {
      bank: 'Bank X',
      cash: 'Petty Cash',
      debtors: 'Debtors',
      creditors: 'Creditors',
      sales: 'Sales Income',
      other: 'Other Income',
      rent: 'Rental-Premises',
      salary: 'Salary-Executive',
      equipment: 'Equipment-Office',
      loan: 'Secured Loans',
      capital: 'Share Capital',
    },
    months: Q1,
    asOf: '2026-04-29',
    k: 1,
    days: 90,
    dso: ['75.0', '75.000000'],
    dpo: ['33.8', '33.750000'],
    margin: 'chart',
    capital: 'chart',
  },
  {
    key: 'IN',
    setup: { country: 'India', fiscalYearStart: '2026-04-01' },
    chart: { ...STANDARD, capital: 'Shareholders Funds' },
    months: ['2026-04', '2026-05', '2026-06'],
    asOf: '2026-07-10',
    k: 1,
    days: 91,
    dso: ['75.8', '75.833333'],
    dpo: ['34.1', '34.125000'],
    margin: 'chart',
    capital: 'chart',
  },
  {
    key: 'VN TT133',
    setup: { ...VN, organizationType: 'tt133' },
    chart: {
      bank: '1121',
      cash: '1111',
      debtors: '131',
      creditors: '331',
      sales: '5113',
      other: '711',
      rent: '6422',
      salary: '6421',
      equipment: '2111',
      loan: '3411',
      capital: '4111',
      tax: '821',
    },
    months: Q1,
    asOf: '2026-03-31',
    k: 1000,
    days: 90,
    dso: ['75.0', '75.000000'],
    dpo: ['33.8', '33.750000'],
    margin: 'VN-B02-DNN',
    capital: 'VN-B01b-DNN',
  },
  {
    key: 'VN TT99',
    setup: { ...VN, organizationType: 'tt99' },
    chart: {
      bank: '1121',
      cash: '1111',
      debtors: '131',
      creditors: '331',
      sales: '5113',
      other: '711',
      rent: '6427',
      salary: '6421',
      equipment: '211',
      loan: '3411',
      capital: '41111',
      tax: '82111',
    },
    months: Q1,
    asOf: '2026-03-31',
    k: 1000,
    days: 90,
    dso: ['75.0', '75.000000'],
    dpo: ['33.8', '33.750000'],
    margin: 'VN-B02-DN',
    capital: 'VN-B01-DN',
  },
];

/** Closed in the cleanup test, whatever fails before it. */
const opened: Fyo[] = [];
const books = new Map<string, Fyo>();

for (const c of CASES) {
  test(`${c.key}: the quarter by hand`, async (t) => {
    const fyo = await newCompany(`KPI ${c.key}`, c.setup);
    opened.push(fyo);
    books.set(c.key, fyo);
    const a = await postQuarter(fyo, c.chart, c.months, c.k);
    const k = c.k;
    const r = await kpis(fyo, { asOf: c.asOf });
    const [m1, , m3] = c.months;
    t.deepEqual(
      [r.window.months, r.window.fromDate, r.window.periods[2].fromDate],
      [3, `${m1}-01`, `${m3}-01`],
      `the window: three whole months ${m1}..${m3} (asOf ${c.asOf})`
    );
    t.equal(r.window.days, c.days, `${c.days} days`);
    t.deepEqual(
      r.burn.months.map((m: Any) => [m.grossBurn, m.netBurn]),
      [
        [amt(0, k), amt(-1000, k)],
        [amt(2500, k), amt(2500, k)],
        [amt(4100, k), amt(3800, k)],
      ],
      'gross and net burn per month'
    );
    t.deepEqual(
      [r.burn.grossBurn, r.burn.netBurn, r.burn.financingInflows],
      [
        { total: amt(6600, k), averagePerMonth: amt(2200, k) },
        { total: amt(5300, k), averagePerMonth: amt(5300 / 3, k) },
        amt(15000, k),
      ],
      "totals; the 15,000 of owners' money and loan left out of net burn, and given"
    );
    t.deepEqual(
      r.burn.months[0].received,
      {
        operating: amt(1000, k),
        investing: amt(0, k),
        financing: amt(15000, k),
        unclassified: amt(0, k),
      },
      'm1: received, by section'
    );
    t.deepEqual(
      r.burn.months[2].paidOut,
      {
        operating: amt(100, k),
        investing: amt(3000, k),
        financing: amt(1000, k),
        unclassified: amt(0, k),
      },
      'm3: paid out, by section'
    );
    t.equal(
      r.burn.months[2].transfersBetweenCashAccounts,
      amt(400, k),
      'm3: the 400 moved from bank to cash is a transfer, no burn'
    );
    t.ok(
      r.burn.months.every(
        (m: Any) => m.ties && m.cashMoved === m.cashAccountsMovement
      ),
      `each month ties to the cash accounts' movement (${r.burn.months
        .map((m: Any) => m.cashMoved)
        .join(', ')})`
    );
    t.deepEqual(
      [r.runway.status, r.runway.months, r.runway.exact, r.runway.closingCash],
      ['burning', '5.5', '5.490566', amt(9700, k)],
      'runway 9,700 ÷ (5,300 ÷ 3) = 5.490566 → 5.5 months'
    );
    t.deepEqual(
      [
        r.operatingMargin.method,
        r.operatingMargin.value,
        r.operatingMargin.percent,
        r.operatingMargin.exact,
        r.operatingMargin.revenue,
        r.operatingMargin.operatingProfit,
      ],
      [c.margin, '0.5333', '53.33', '0.533333', amt(6000, k), amt(3200, k)],
      `operating margin 3,200 ÷ 6,000 (${c.margin})`
    );
    if (c.margin === 'chart') {
      t.deepEqual(
        r.operatingMargin.leftOut
          .map((x: Any) => `${x.account} ${x.amount}`)
          .sort(),
        [`${a.other} ${amt(300, k)}`, `${a.tax} ${amt(100, k)}`].sort(),
        'other income and income tax left out, by name'
      );
      t.equal(
        r.operatingMargin.operatingCosts,
        amt(2800, k),
        'costs: rent and salaries'
      );
    }
    t.deepEqual(
      [
        r.workingCapital.method,
        r.workingCapital.value,
        r.workingCapital.currentAssets?.total,
        r.workingCapital.currentLiabilities?.total,
      ],
      [c.capital, amt(10400, k), amt(14700, k), amt(4300, k)],
      `working capital 14,700 − 4,300 (${c.capital})`
    );
    t.deepEqual(
      [r.dso.days, r.dso.exact, r.dso.receivables, r.dso.sales, r.dso.invoices],
      [...c.dso, amt(5000, k), amt(6000, k), 1],
      `DSO 5,000 ÷ 6,000 × ${c.days}`
    );
    t.deepEqual(
      [
        r.dpo.days,
        r.dpo.exact,
        r.dpo.payables,
        r.dpo.purchases,
        r.dpo.invoices,
      ],
      [...c.dpo, amt(300, k), amt(800, k), 1],
      `DPO 300 ÷ 800 × ${c.days}`
    );
    t.ok(
      /financing inflows/.test(r.burn.formula.netBurn) &&
        r.burn.formula.netBurn.includes(
          'net burn − financing inflows = the fall in cash'
        ),
      'the output says financing inflows are left out'
    );
    t.ok(
      /bought on credit/.test(r.basis.sections),
      'the output says how a credit purchase paid later reads'
    );
  });
}

test('US: a month that brings in more than it pays out is "notBurning", never a number', async (t) => {
  const fyo = books.get('US')!;
  const r = await kpis(fyo, { asOf: '2026-01-31', months: 1 });
  t.deepEqual(
    [r.burn.netBurn.total, r.runway.status, r.runway.months, r.runway.exact],
    ['-1000.00', 'notBurning', null, null],
    'January: net burn −1,000; not burning'
  );
  const feb = await kpis(fyo, { asOf: '2026-02-28', months: 1 });
  t.deepEqual(
    [feb.runway.status, feb.runway.months, feb.runway.closingCash],
    ['burning', '5.4', '13500.00'],
    'February alone: 13,500 ÷ 2,500 = 5.4 months'
  );
});

test("US: too few months: the books start after the window's first day", async (t) => {
  const fyo = books.get('US')!;
  const e = await refusal(fyo, { asOf: '2026-02-28', months: 3 });
  t.equal(e.code, 'BUSINESS_RULE_VIOLATION');
  t.deepEqual(
    [
      e.details?.sourceCode,
      e.details?.booksStart,
      e.details?.wholeMonths,
      e.details?.windowStart,
    ],
    ['TOO_FEW_MONTHS', '2026-01-01', 2, '2025-12-01'],
    `refused by name: ${e.message}`
  );
});

test('US: a revaluation of cash is no cash moved: it ties, and burns nothing', async (t) => {
  const fyo = books.get('US')!;
  await je(
    fyo,
    '2026-03-31',
    [
      ['Bank X', 50, 0],
      ['Exchange Gain/Loss', 0, 50],
    ],
    'Exchange Rate Revaluation'
  );
  const r = await kpis(fyo, { asOf: '2026-03-31' });
  const m3 = r.burn.months[2];
  t.deepEqual(
    [
      m3.revaluationOfCash,
      m3.cashMoved,
      m3.cashAccountsMovement,
      m3.ties,
      m3.netBurn,
      m3.received.operating,
    ],
    ['50.00', '-3800.00', '-3750.00', true, '3800.00', '300.00'],
    'March: −3,800 moved + 50 revalued = −3,750 on the cash accounts; net burn still 3,800'
  );
  t.deepEqual(
    [r.runway.closingCash, r.runway.exact],
    ['9750.00', '5.518868'],
    'the cash at the end counts it: 9,750 ÷ (5,300 ÷ 3) = 5.518868'
  );
});

test('US: a window wholly before the first entry is refused by name (TOO_FEW_MONTHS), not answered with zeros', async (t) => {
  const fyo = books.get('US')!;
  const e = await refusal(fyo, { asOf: '2025-11-30', months: 2 });
  t.deepEqual(
    [
      e.code,
      e.details?.sourceCode,
      e.details?.booksStart,
      e.details?.wholeMonths,
      e.details?.windowStart,
      e.details?.windowEnd,
      e.details?.beforeTheBooks,
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'TOO_FEW_MONTHS',
      '2026-01-01',
      0,
      '2025-10-01',
      '2025-11-30',
      true,
    ],
    e.message
  );
  t.ok(
    /after the whole window/.test(e.message),
    'it says the window is wholly before the books'
  );
  const edge = await refusal(fyo, { asOf: '2025-12-31', months: 1 });
  t.deepEqual(
    [edge.details?.sourceCode, edge.details?.beforeTheBooks],
    ['TOO_FEW_MONTHS', true],
    'December 2025, the month before the books: refused too'
  );
});

test('no fiscal year set: refused by name', async (t) => {
  const fyo = await newCompany('KPI No Year', {
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  });
  opened.push(fyo);
  const [row] = (await fyo.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'fiscalYearStart' },
  })) as { name: string }[];
  await fyo.db.delete('SingleValue', row.name);
  const e = await refusal(fyo, { asOf: '2026-03-31' });
  t.deepEqual(
    [e.code, e.details?.sourceCode],
    ['BUSINESS_RULE_VIOLATION', 'NO_FISCAL_YEAR'],
    e.message
  );
});

test('burning with no cash left: "noCash"; no revenue, sales or purchases: null with the reason', async (t) => {
  const fyo = await newCompany('KPI Dry', {
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  });
  opened.push(fyo);
  const bank = await account(fyo, 'Bank X');
  // The books start with an opening balance: no movement, no inflow.
  await je(
    fyo,
    '2026-01-01',
    [
      [bank, 50, 0],
      [await account(fyo, 'Opening Balance Equity'), 0, 50],
    ],
    'Opening Entry'
  );
  await je(fyo, '2026-01-01', [
    [bank, 100, 0],
    [await account(fyo, 'Capital Stock'), 0, 100],
  ]);
  await je(fyo, '2026-01-25', [
    [await account(fyo, 'Salary'), 300, 0],
    [bank, 0, 300],
  ]);
  const r = await kpis(fyo, { asOf: '2026-01-31', months: 1 });
  t.deepEqual(
    [
      r.burn.netBurn.total,
      r.runway.status,
      r.runway.months,
      r.runway.closingCash,
    ],
    ['300.00', 'noCash', '0.0', '-150.00'],
    'net burn 300 (the 100 put in is financing), cash 50 + 100 − 300 = −150: noCash'
  );
  t.deepEqual(
    [
      r.burn.financingInflows,
      r.burn.months[0].cashMoved,
      r.burn.months[0].ties,
    ],
    ['100.00', '-200.00', true],
    'the opening balance of 50 is neither an inflow nor a movement'
  );
  t.deepEqual(
    [r.operatingMargin.value, r.operatingMargin.reason],
    [null, 'NO_REVENUE'],
    'no revenue: no margin'
  );
  t.deepEqual(
    [r.dso.days, r.dso.reason],
    [null, 'NO_SALES'],
    'no sales: no DSO'
  );
  t.deepEqual(
    [r.dpo.days, r.dpo.reason],
    [null, 'NO_PURCHASES'],
    'no purchases: no DPO'
  );
});

for (const org of ['nonprofit', 'hoa']) {
  test(`US ${org}: no current groups, so working capital is refused by name`, async (t) => {
    const fyo = await newCompany(`KPI ${org}`, {
      country: 'United States',
      organizationType: org,
      fiscalYearStart: '2026-01-01',
    });
    opened.push(fyo);
    // By name, so every platform picks the same; never the restricted
    // net assets, which need a restriction on the line.
    const [cash] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Bank', isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
    const [net] = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Equity', isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    ).filter((r) => !/with donor restrictions/i.test(String(r.name)));
    await je(fyo, '2026-01-01', [
      [cash.name, 500, 0],
      [net.name, 0, 500],
    ]);
    const r = await kpis(fyo, { asOf: '2026-01-31', months: 1 });
    t.deepEqual(
      [r.workingCapital.value, r.workingCapital.reason],
      [null, 'NO_CURRENT_GROUPS'],
      String(r.workingCapital.note)
    );
  });
}

/* ------------------------------------------------------------------ */
/* 232a addendum: an entry pays out only the cash it moved               */
/* ------------------------------------------------------------------ */

/** Each month: net burn − financing inflows = the fall in cash. */
const pinned = (r: Any) =>
  r.burn.months.every(
    (m: Any) =>
      Number(m.netBurn) - Number(m.financingInflows) === -Number(m.cashMoved) &&
      m.ties
  );

test("the verifier's quarter (232a probe): a write-off, withholding, a loan net of its fee, equipment partly on a loan, a cancelled and a draft invoice, a credit note", async (t) => {
  const fyo = await newCompany('KPI Probe', {
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  });
  opened.push(fyo);
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Probe Customer',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Probe Service',
      rate: fyo.pesa(1),
      for: 'Both',
      incomeAccount: 'Sales',
      expenseAccount: 'Office Rent',
    })
    .sync();
  const sale = (date: string, quantity: number, rate: number) =>
    submitted(
      fyo,
      'SalesInvoice',
      { party: 'Probe Customer', date: dateFromISO(date) },
      [{ item: 'Probe Service', quantity, rate: fyo.pesa(rate) }]
    );
  await je(fyo, '2026-01-01', [
    ['Bank X', 20000, 0],
    ['Capital Stock', 0, 20000],
  ]);
  await sale('2026-01-10', 1, 5000);
  const c = await sale('2026-01-12', 1, 2000);
  await (await fyo.doc.getDoc('SalesInvoice', c)).cancel();
  // Never submitted: no sale (verifier's N2).
  const draft = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Probe Customer',
    date: dateFromISO('2026-02-02'),
  });
  await draft.append('items', {
    item: 'Probe Service',
    quantity: 1,
    rate: fyo.pesa(900),
  });
  await draft.sync();
  await je(fyo, '2026-01-20', [
    ['Bank X', 4750, 0],
    ['Office Rent', 250, 0],
    ['Debtors', 0, 5000, 'Probe Customer'],
  ]);
  await je(fyo, '2026-02-15', [
    ['Salary', 3000, 0],
    ['Bank X', 0, 2400],
    ['Payroll Payable', 0, 600],
  ]);
  await je(fyo, '2026-02-27', [
    ['Bank X', 9900, 0],
    ['Office Rent', 100, 0],
    ['Secured Loans', 0, 10000],
  ]);
  const g = await je(fyo, '2026-03-05', [
    ['Office Equipments', 6000, 0],
    ['Unsecured Loans', 0, 4000],
    ['Bank X', 0, 2000],
  ]);
  const i = await sale('2026-03-08', 3, 1000);
  const ret = (await (
    (await fyo.doc.getDoc('SalesInvoice', i)) as Any
  ).getReturnDoc()) as Any;
  ret.date = dateFromISO('2026-03-09');
  ret.items[0].quantity = -1;
  ret.returnReason = 'synthetic probe return';
  await ret.sync();
  await ret.submit();

  const r = await kpis(fyo, { asOf: '2026-03-31' });
  t.deepEqual(
    r.burn.months.map((m: Any) => [
      m.grossBurn,
      m.netBurn,
      m.financingInflows,
      m.cashMoved,
    ]),
    [
      ['0.00', '-4750.00', '20000.00', '24750.00'],
      ['2400.00', '2400.00', '9900.00', '7500.00'],
      ['2000.00', '2000.00', '0.00', '-2000.00'],
    ],
    'Feb: the loan is 9,900 in (its 100 fee set off, no cash); Mar: 2,000 paid for the equipment, not 6,000'
  );
  t.ok(
    pinned(r),
    'each month: net burn − financing inflows = the fall in cash'
  );
  t.deepEqual(
    r.burn.months[2].nonCash.map((x: Any) => [
      x.referenceName,
      x.amount,
      x.financing,
      x.cashMoved,
      x.label,
    ]),
    [
      [
        g,
        '4000.00',
        '4000.00',
        '-2000.00',
        "bought on a loan or with the owners' money, no cash moved",
      ],
    ],
    'the 4,000 on the loan is a part, by name'
  );
  t.equal(
    r.burn.months[2].paidOut.investing,
    '2000.00',
    'investing paid out: the 2,000 from the bank'
  );
  t.deepEqual(
    r.burn.months[1].nonCash.map((x: Any) => [x.amount, x.financing, x.label]),
    [['100.00', '0.00', 'set off within the entry, no cash moved']],
    "Feb: the loan's fee, set off"
  );
  t.deepEqual(
    [
      r.burn.grossBurn.total,
      r.burn.netBurn.total,
      r.burn.financingInflows,
      r.burn.nonCash,
      r.runway.status,
      r.runway.closingCash,
    ],
    ['4400.00', '-350.00', '29900.00', '4100.00', 'notBurning', '30250.00'],
    'the quarter: gross 4,400, net −350 (not burning), cash 30,250'
  );
  t.deepEqual(
    [r.dso.sales, r.dso.invoices, r.dso.receivables, r.dso.days],
    ['7000.00', 3, '2000.00', '25.7'],
    'DSO: 5,000 + 3,000 − 1,000; the cancelled 2,000 and the draft 900 are no sales'
  );
  t.deepEqual(
    [r.operatingMargin.value, r.operatingMargin.revenue],
    ['0.5214', '7000.00'],
    'margin (7,000 − 3,350) ÷ 7,000'
  );
});

test('purchases: a cancelled and a draft purchase invoice are no purchases', async (t) => {
  const fyo = books.get('US')!;
  const bill = (date: string) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'KPI Supplier',
      date: dateFromISO(date),
    });
    return doc;
  };
  const cancelled = bill('2026-03-12');
  await cancelled.append('items', {
    item: 'KPI Service',
    quantity: 1,
    rate: fyo.pesa(700),
  });
  await cancelled.sync();
  await cancelled.submit();
  await cancelled.cancel();
  const draft = bill('2026-03-13');
  await draft.append('items', {
    item: 'KPI Service',
    quantity: 1,
    rate: fyo.pesa(400),
  });
  await draft.sync();
  const r = await kpis(fyo, { asOf: '2026-03-31' });
  t.deepEqual(
    [r.dpo.purchases, r.dpo.invoices, r.dpo.days],
    ['800.00', 1, '33.8'],
    'still the one posted 800'
  );
});

test('an entry paying out in two sections, part set off: the asset takes the set-off first', async (t) => {
  const fyo = await newCompany('KPI Order', {
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  });
  opened.push(fyo);
  await fyo.doc
    .getNewDoc('Party', {
      name: 'O Customer',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await je(fyo, '2026-01-01', [
    ['Bank X', 20000, 0],
    ['Debtors', 2000, 0, 'O Customer'],
    ['Capital Stock', 0, 22000],
  ]);
  // Equipment 6,000 and 1,000 of the loan repaid; 2,000 set off against
  // what the customer owes, 5,000 from the bank.
  await je(fyo, '2026-02-10', [
    ['Office Equipments', 6000, 0],
    ['Secured Loans', 1000, 0],
    ['Debtors', 0, 2000, 'O Customer'],
    ['Bank X', 0, 5000],
  ]);
  const r = await kpis(fyo, { asOf: '2026-02-28', months: 1 });
  const m = r.burn.months[0];
  t.deepEqual(
    [
      m.paidOut.investing,
      m.paidOut.financing,
      m.paidOut.operating,
      m.grossBurn,
    ],
    ['4000.00', '1000.00', '0.00', '5000.00'],
    'investing 6,000 − 2,000 set off = 4,000; the loan repaid, 1,000, is cash'
  );
  t.deepEqual(
    m.nonCash.map((x: Any) => [x.amount, x.financing, x.label]),
    [['2000.00', '0.00', 'set off within the entry, no cash moved']],
    'the 2,000 set off, by name'
  );
  t.ok(pinned(r), 'net burn − financing inflows = the fall in cash');

  // The inflow side (verifier's O5): equipment sold 5,000 and a new loan
  // 3,000 come in, 1,000 of expense paid out of them; 7,000 reaches the
  // bank. The expense is set off against the sale first, so the loan is
  // received in full.
  await je(fyo, '2026-03-10', [
    ['Bank X', 7000, 0],
    ['Office Rent', 1000, 0],
    ['Office Equipments', 0, 5000],
    ['Secured Loans', 0, 3000],
  ]);
  const q = await kpis(fyo, { asOf: '2026-03-31', months: 1 });
  const n = q.burn.months[0];
  t.deepEqual(
    [
      n.received.investing,
      n.received.financing,
      n.received.operating,
      n.financingInflows,
      n.netBurn,
      n.cashMoved,
    ],
    ['4000.00', '3000.00', '0.00', '3000.00', '-4000.00', '7000.00'],
    'investing 5,000 − 1,000 set off = 4,000 received; the loan 3,000 in full'
  );
  t.deepEqual(
    n.nonCash.map((x: Any) => [x.amount, x.financing, x.kind]),
    [['1000.00', '0.00', 'receivedPartlyWithoutCash']],
    'the 1,000 set off on the way in'
  );
  t.ok(pinned(q), 'the pin on the inflow side');
});

/** A small deterministic generator (no Math.random in tests). */
function lcg(seed: number) {
  let x = seed;
  return (n: number) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    // The high bits: an LCG's low bits cycle.
    return Math.floor(x / 65536) % n;
  };
}

test('random entries: each entry pays out only what left the bank; net burn − financing inflows = the fall in cash', async (t) => {
  const fyo = await newCompany('KPI Random', {
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  });
  opened.push(fyo);
  await fyo.doc
    .getNewDoc('Party', {
      name: 'R Customer',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await je(fyo, '2026-01-01', [
    ['Bank X', 50000, 0],
    ['Capital Stock', 0, 50000],
  ]);
  const rnd = lcg(232);
  // Each month holds every kind once, then two drawn; April no new loan,
  // so a month with no financing inflow is always there.
  const kinds = (month: string, n: number) => {
    const count = month === '2026-04' ? 7 : 8;
    return n < count ? n : rnd(count);
  };
  const amount = () => 100 * (2 + rnd(40));
  // Per month: [cash out, non-cash] by hand, as the entries are made.
  const expected: Record<string, { out: number; nonCash: number }> = {};
  for (const month of ['2026-02', '2026-03', '2026-04']) {
    const e = (expected[month] = { out: 0, nonCash: 0 });
    for (let n = 0; n < 10; n++) {
      const day = `${month}-${String(1 + rnd(27)).padStart(2, '0')}`;
      const a = amount();
      const b =
        100 * (1 + rnd(a / 100 - 0.5 > 1 ? Math.floor(a / 100) - 1 : 1));
      const part = Math.min(b, a - 100);
      switch (kinds(month, n)) {
        case 0:
          await je(fyo, day, [
            ['Salary', a, 0],
            ['Bank X', 0, a],
          ]);
          e.out += a;
          break;
        case 1:
          await je(fyo, day, [
            ['Bank X', a, 0],
            ['Sales', 0, a],
          ]);
          break;
        case 2: // equipment partly on a loan
          await je(fyo, day, [
            ['Office Equipments', a + part, 0],
            ['Secured Loans', 0, part],
            ['Bank X', 0, a],
          ]);
          e.out += a;
          e.nonCash += part;
          break;
        case 3:
          await je(fyo, day, [
            ['Secured Loans', a, 0],
            ['Bank X', 0, a],
          ]);
          e.out += a;
          break;
        case 4: // equipment sold, part of the proceeds straight to the loan
          await je(fyo, day, [
            ['Bank X', a, 0],
            ['Secured Loans', part, 0],
            ['Office Equipments', 0, a + part],
          ]);
          e.nonCash += part;
          break;
        case 5: // a receipt less a bank fee
          await je(fyo, day, [
            ['Bank X', a, 0],
            ['Office Rent', part, 0],
            ['Debtors', 0, a + part, 'R Customer'],
          ]);
          break;
        case 6:
          await je(fyo, day, [
            ['Cash', a, 0],
            ['Bank X', 0, a],
          ]);
          break;
        default:
          // a new loan
          await je(fyo, day, [
            ['Bank X', a, 0],
            ['Unsecured Loans', 0, a],
          ]);
      }
    }
  }
  const r = await kpis(fyo, { asOf: '2026-04-30' });
  t.ok(
    pinned(r),
    'every month: net burn − financing inflows = the fall in cash'
  );
  t.deepEqual(
    r.burn.months.map((m: Any) => [
      Number(m.grossBurn),
      m.nonCash.reduce((a: number, x: Any) => a + Number(x.amount), 0),
    ]),
    ['2026-02', '2026-03', '2026-04'].map((m) => [
      expected[m].out,
      expected[m].nonCash,
    ]),
    `gross burn = the cash that left, non-cash parts as made (${JSON.stringify(
      expected
    )})`
  );
  const noLoans = r.burn.months.filter(
    (m: Any) => m.financingInflows === '0.00'
  );
  t.ok(
    Object.values(expected).every((m) => m.nonCash > 0) &&
      noLoans.length === 1 &&
      noLoans[0].fromDate === '2026-04-01',
    'the entries cover non-cash parts every month, and new loans'
  );
  t.ok(
    noLoans.every((m: Any) => Number(m.netBurn) === -Number(m.cashMoved)),
    `with no financing inflows, net burn = the fall in cash (${noLoans.length} month(s))`
  );

  // 232a S4-3: a window with later entries but none in it says so; a
  // window after the last entry is refused by name.
  await je(fyo, '2026-07-10', [
    ['Salary', 100, 0],
    ['Bank X', 0, 100],
  ]);
  const gap = await kpis(fyo, { asOf: '2026-06-30', months: 2 });
  t.deepEqual(
    [gap.window.entries, gap.window.lastEntryDate, gap.runway.status],
    [0, '2026-07-10', 'notBurning'],
    String(gap.window.note)
  );
  t.ok(/nothing is posted in the window/.test(gap.window.note), 'it says so');
  const e = await refusal(fyo, { asOf: '2026-09-30', months: 1 });
  t.deepEqual(
    [
      e.code,
      e.details?.sourceCode,
      e.details?.lastEntryDate,
      e.details?.windowStart,
    ],
    ['BUSINESS_RULE_VIOLATION', 'AFTER_LAST_ENTRY', '2026-07-10', '2026-09-01'],
    e.message
  );
});

test('cleanup: the companies', async () => {
  for (const f of opened) await f.close();
});

/* ------------------------------------------------------------------ */
/* Read-only, over HTTP: both paths, nothing written                    */
/* ------------------------------------------------------------------ */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kpis232-'));
const dbPath = path.join(tmp, 'kpis.books.db');
const TOKEN = 'kpi-232-agent-token';
let server: RunningServer | undefined;

const sha = () =>
  ['', '-wal']
    .map((x) => dbPath + x)
    .filter((f) => fs.existsSync(f))
    .map(
      (f) =>
        `${path.basename(f)}:${createHash('sha256')
          .update(fs.readFileSync(f))
          .digest('hex')}`
    )
    .join(' ');

test('read-only: the route and its /finance/kpis alias write nothing', async (t) => {
  const fyo = await newCompany(
    'KPI Read Only',
    { country: 'United States', fiscalYearStart: '2026-01-01' },
    dbPath
  );
  await postQuarter(fyo, STANDARD, Q1, 1);
  await fyo.close();
  // Set here, not at import: tape loads all spec files before running any.
  process.env.PACIOLI_AGENT_TOOL_TOKEN = TOKEN;
  // newCompany is used only when the file is not there; it is.
  server = await startServer({
    port: 0,
    dbPath,
    newCompany: {
      companyName: 'KPI Read Only',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any,
  });
  const live = getFyo();
  const tables = [
    'AccountingLedgerEntry',
    'JournalEntry',
    'AgentToolCall',
    'AuditRecord',
    'AgentApproval',
  ];
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const name of tables) out[name] = await live.db.count(name);
    return out;
  };
  const before = { files: sha(), rows: await counts() };
  const call = async (route: string) => {
    const res = await fetch(`${server!.url}${route}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({ asOf: '2026-03-31' }),
    });
    return { status: res.status, body: (await res.json()) as Any };
  };
  const named = await call('/api/agent-tools/get_finance_kpis');
  const alias = await call('/api/agent-tools/finance/kpis');
  t.deepEqual([named.status, alias.status], [200, 200], 'both paths answer');
  t.deepEqual(alias.body, named.body, 'the alias is the same tool');
  t.equal(
    (named.body.result ?? named.body).runway?.exact,
    '5.490566',
    'the figures, over HTTP'
  );
  t.deepEqual(
    await counts(),
    before.rows,
    `no rows added (${JSON.stringify(before.rows)})`
  );
  t.equal(
    sha(),
    before.files,
    'the database and its WAL are byte for byte the same'
  );
});

test('cleanup: the server', async () => {
  await server?.close();
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fs.rmSync(tmp, { recursive: true, force: true });
});
