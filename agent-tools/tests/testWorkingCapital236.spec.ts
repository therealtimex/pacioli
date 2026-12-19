/**
 * Issue 236 round 2: our own timing with suppliers (get_payment_behaviour
 * side "payable", 4.9) and DIO / the cash conversion cycle in
 * get_finance_kpis (4.8). The spec's §9 checks 5 and 6.
 *
 * The books are the core's own documents, posted as the tools post them.
 * All names and figures are made up (rule 9).
 *
 * Company 1b (Vietnam TT133, VND), asOf 2027-01-11, key-figures window
 * Oct–Dec 2026 (92 days), the spec's 6.4 and 6.5 (correction M1):
 *   Sales: S1–S4 at VAT 10% (net 300, 300, 300, 280 → 1,298m) and S5
 *     82m untaxed: 1,380m invoiced. A 20m discount refunded by journal
 *     entry (Dr 5111): B02 line 01 1,262m, line 02 20m, line 10 1,242m.
 *     S1, S2, S5 paid and 98m of S3: receivables at 31 Dec 540m.
 *   Stock: 105m on 1561 at 2026-01-01; purchases into 1561 (net 885m);
 *     632 230m a month in the window: line 141 at 31 Dec 300m, line 11
 *     690m.
 *   Purchases (966m): P1–P11 net 60m at VAT 10% (66m each), P12 30m and
 *     P14 45m untaxed, P13 net 50m (55m), each paid 6 days before its due
 *     date (P13, P14 in January); open bills B1 55m due 01-12, B2 33m due
 *     01-15, B3 22m due 01-25. Payables at 31 Dec 210m.
 * Company JP (Japan, the standard chart): DIO from the accounts of type
 *   Stock and Cost of Goods Sold.
 * Company 152 (TT133): stock on 152 only; company 99 (TT99): on 1561.
 * Company edge (TT133): zero stock (Q1), negative stock (Q2), stock with
 *   no cost of sales (Q3); no revenue in Q2 and Q3.
 *
 * The dso, dpo and textbook blocks are pinned to a golden made on the
 * merge base c9b6df5e (fixtures/kpis236-golden.json): run this spec with
 * KPIS236_GOLDEN=write on that base to make it again.
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import { getFyo, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const AS_OF = '2027-01-11';
const M = 1_000_000;
const GOLDEN = path.join(__dirname, 'fixtures', 'kpis236-golden.json');

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const kpis = (fyo: Fyo, input: Record<string, unknown> = {}) =>
  read(fyo, 'get_finance_kpis', { asOf: AS_OF, ...input });
const payable = (fyo: Fyo, input: Record<string, unknown> = {}) =>
  read(fyo, 'get_payment_behaviour', {
    asOf: AS_OF,
    side: 'payable',
    ...input,
  });

async function refusal(p: Promise<unknown>): Promise<AgentToolError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}

/* ------------------------------------------------------------------ */
/* Building the books                                                  */
/* ------------------------------------------------------------------ */

async function newCompany(
  name: string,
  setup: Record<string, unknown>
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'Ngân hàng Thử',
    fiscalYearStart: '2026-01-01',
    ...setup,
  } as Any);
  await setupInstance(':memory:', options, fyo);
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  return fyo;
}

const VN = (type: 'tt133' | 'tt99') => ({
  country: 'Vietnam',
  currency: 'VND',
  organizationType: type,
});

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

async function party(
  fyo: Fyo,
  name: string,
  role: string,
  acc: string,
  extra: Any = {}
) {
  await fyo.doc
    .getNewDoc('Party', {
      name,
      role,
      defaultAccount: await account(fyo, acc),
      ...extra,
    })
    .sync();
}

async function item(fyo: Fyo, name: string, income: string, expense: string) {
  await fyo.doc
    .getNewDoc('Item', {
      name,
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: await account(fyo, income),
      expenseAccount: await account(fyo, expense),
    })
    .sync();
}

async function submitted(fyo: Fyo, schema: string, values: Any, items?: Any[]) {
  const doc = fyo.doc.getNewDoc(schema, values);
  for (const i of items ?? []) await doc.append('items', i);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/** A posted invoice of one line, `amount` before tax. */
const invoice = (
  fyo: Fyo,
  schema: 'SalesInvoice' | 'PurchaseInvoice',
  p: string,
  date: string,
  due: string,
  itemName: string,
  amount: number,
  tax?: string,
  extra: Any = {}
) =>
  submitted(
    fyo,
    schema,
    { party: p, date: dateFromISO(date), dueDate: dateFromISO(due), ...extra },
    [
      {
        item: itemName,
        quantity: 1,
        rate: fyo.pesa(amount),
        ...(tax ? { tax } : {}),
      },
    ]
  );

/** A posted payment of whole invoices: Receive into, or Pay out of, 1111. */
async function pay(
  fyo: Fyo,
  type: 'Receive' | 'Pay',
  p: string,
  date: string,
  rows: [string, number][],
  accounts: { cash: string; control: string } = {
    cash: '1111',
    control: type === 'Receive' ? '131' : '331',
  }
) {
  const bank = await account(fyo, accounts.cash);
  const control = await account(fyo, accounts.control);
  const total = rows.reduce((a, [, x]) => a + x, 0);
  const doc = fyo.doc.getNewDoc('Payment', {
    party: p,
    date: dateFromISO(date),
    paymentType: type,
    paymentMethod: 'Cash',
    account: type === 'Receive' ? control : bank,
    paymentAccount: type === 'Receive' ? bank : control,
    amount: fyo.pesa(total),
  });
  for (const [name, amount] of rows)
    await doc.append('for', {
      referenceType: type === 'Receive' ? 'SalesInvoice' : 'PurchaseInvoice',
      referenceName: name,
      amount: fyo.pesa(amount),
    });
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

async function je(fyo: Fyo, date: string, lines: [string, number, number][]) {
  const accounts = [];
  for (const [key, debit, credit] of lines)
    accounts.push({
      account: await account(fyo, key),
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    });
  return submitted(fyo, 'JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(date),
    userRemark: 'synthetic',
    accounts,
  });
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Company 1b, the spec's 6.4 and 6.5. */
async function companyOneB() {
  const fyo = await newCompany('Công ty 1b', VN('tt133'));
  await item(fyo, 'Hàng 1b', '5111', '1561');
  await party(fyo, 'Khách 1b', 'Customer', '131');
  await party(fyo, 'NCC 1b', 'Supplier', '331');
  await party(fyo, 'NCC Khác', 'Supplier', '331');
  await je(fyo, '2026-01-01', [
    ['1111', 5000 * M, 0],
    ['1561', 105 * M, 0],
    ['4111', 0, 5105 * M],
  ]);
  const names: Record<string, string> = {};
  // Sales.
  const sale = async (k: string, date: string, net: number, tax?: string) =>
    (names[k] = await invoice(
      fyo,
      'SalesInvoice',
      'Khách 1b',
      date,
      addDays(date, 30),
      'Hàng 1b',
      net * M,
      tax
    ));
  await sale('S1', '2026-10-05', 300, 'VAT-10-OUT');
  await sale('S2', '2026-10-20', 300, 'VAT-10-OUT');
  await sale('S3', '2026-11-10', 300, 'VAT-10-OUT');
  await sale('S4', '2026-12-05', 280, 'VAT-10-OUT');
  await sale('S5', '2026-11-20', 82);
  await pay(fyo, 'Receive', 'Khách 1b', '2026-11-04', [[names.S1, 330 * M]]);
  await pay(fyo, 'Receive', 'Khách 1b', '2026-11-19', [[names.S2, 330 * M]]);
  await pay(fyo, 'Receive', 'Khách 1b', '2026-12-10', [[names.S3, 98 * M]]);
  await pay(fyo, 'Receive', 'Khách 1b', '2026-12-20', [[names.S5, 82 * M]]);
  // A discount refunded, not made by an invoice: B02 line 02.
  await je(fyo, '2026-12-20', [
    ['5111', 20 * M, 0],
    ['1111', 0, 20 * M],
  ]);
  // Purchases, each paid 6 days before its due date (due = date + 30).
  const buy = async (k: string, date: string, net: number, tax?: string) =>
    (names[k] = await invoice(
      fyo,
      'PurchaseInvoice',
      'NCC 1b',
      date,
      addDays(date, 30),
      'Hàng 1b',
      net * M,
      tax
    ));
  for (let k = 1; k <= 11; k++) {
    const date = addDays('2026-10-01', 5 * (k - 1));
    await buy(`P${k}`, date, 60, 'VAT-10-IN');
    await pay(fyo, 'Pay', 'NCC 1b', addDays(date, 24), [
      [names[`P${k}`], 66 * M],
    ]);
  }
  await buy('P12', '2026-11-28', 30);
  await pay(fyo, 'Pay', 'NCC 1b', '2026-12-22', [[names.P12, 30 * M]]);
  // Open on 31 Dec, paid early in January.
  await buy('P13', '2026-12-16', 50, 'VAT-10-IN');
  await buy('P14', '2026-12-17', 45);
  await pay(fyo, 'Pay', 'NCC 1b', '2027-01-09', [[names.P13, 55 * M]]);
  await pay(fyo, 'Pay', 'NCC 1b', '2027-01-10', [[names.P14, 45 * M]]);
  // Open bills: two due within 7 days of asOf, one after.
  names.B1 = await invoice(
    fyo,
    'PurchaseInvoice',
    'NCC Khác',
    '2026-12-13',
    '2027-01-12',
    'Hàng 1b',
    50 * M,
    'VAT-10-IN'
  );
  names.B2 = await invoice(
    fyo,
    'PurchaseInvoice',
    'NCC 1b',
    '2026-12-16',
    '2027-01-15',
    'Hàng 1b',
    30 * M,
    'VAT-10-IN'
  );
  names.B3 = await invoice(
    fyo,
    'PurchaseInvoice',
    'NCC 1b',
    '2026-12-26',
    '2027-01-25',
    'Hàng 1b',
    20 * M,
    'VAT-10-IN'
  );
  // Cost of sales.
  for (const d of ['2026-10-31', '2026-11-30', '2026-12-31'])
    await je(fyo, d, [
      ['632', 230 * M, 0],
      ['1561', 0, 230 * M],
    ]);
  return { fyo, names };
}

/** The standard chart: stock and cost of sales by account type. */
async function companyJP() {
  const fyo = await newCompany('JP Trading', {
    country: 'Japan',
    bankName: 'Bank X',
  });
  await item(fyo, 'KPI Goods', 'Sales', 'Office Rent');
  await party(fyo, 'JP Customer', 'Customer', 'Debtors');
  await party(fyo, 'JP Supplier', 'Supplier', 'Creditors');
  await je(fyo, '2026-01-01', [
    ['Bank X', 1_000_000, 0],
    ['Capital Stock', 0, 1_000_000],
  ]);
  await je(fyo, '2026-10-01', [
    ['Stock In Hand', 138_000, 0],
    ['Capital Stock', 0, 138_000],
  ]);
  // A liability, never stock.
  await je(fyo, '2026-10-15', [
    ['Office Rent', 5_000, 0],
    ['Stock Received But Not Billed', 0, 5_000],
  ]);
  await invoice(
    fyo,
    'SalesInvoice',
    'JP Customer',
    '2026-10-10',
    '2026-11-09',
    'KPI Goods',
    18_400
  );
  await invoice(
    fyo,
    'PurchaseInvoice',
    'JP Supplier',
    '2026-11-10',
    '2026-12-10',
    'KPI Goods',
    9_200
  );
  await je(fyo, '2026-12-31', [
    ['Cost of Goods Sold', 92_000, 0],
    ['Stock In Hand', 0, 92_000],
  ]);
  // After the key-figures window (Oct–Dec), so the golden is untouched
  // (verifier v44 S4-1..3): a bill paid on its due date (PL 0.0), one due
  // exactly on asOf, and one in USD.
  const jpPay = { cash: 'Cash', control: 'Creditors' };
  const onTime = await invoice(
    fyo,
    'PurchaseInvoice',
    'JP Supplier',
    '2027-01-01',
    '2027-01-05',
    'KPI Goods',
    500
  );
  await pay(fyo, 'Pay', 'JP Supplier', '2027-01-05', [[onTime, 500]], jpPay);
  jpNames.dueAsOf = await invoice(
    fyo,
    'PurchaseInvoice',
    'JP Supplier',
    '2027-01-02',
    '2027-01-11',
    'KPI Goods',
    1_100
  );
  await party(fyo, 'JP USD Supplier', 'Supplier', 'Creditors', {
    currency: 'USD',
  });
  // Due past the 13 weeks from asOf (REVISE v46 S4-1): a behaviour-timed
  // receipt beyond the horizon.
  jpNames.far = await invoice(
    fyo,
    'SalesInvoice',
    'JP Customer',
    '2027-01-04',
    '2027-06-30',
    'KPI Goods',
    700
  );
  jpNames.usd = await invoice(
    fyo,
    'PurchaseInvoice',
    'JP USD Supplier',
    '2027-01-03',
    '2027-01-12',
    'KPI Goods',
    10,
    undefined,
    { currency: 'USD', exchangeRate: 150 }
  );
  return fyo;
}

/** Stock on 152 only (TT133), or on 1561 (TT99). */
async function companyStock(
  type: 'tt133' | 'tt99',
  stockAccount: string,
  capital: string,
  daysEarly: number
) {
  const fyo = await newCompany(`Công ty kho ${type}`, VN(type));
  await je(fyo, '2026-01-01', [
    ['1111', 500 * M, 0],
    [capital, 0, 500 * M],
  ]);
  // Before the key-figures window (Oct–Dec), so dpo and the golden are
  // untouched: one bill paid exactly 5 days early (4.9's boundary), and one
  // overdue and unpaid (never in billsDue).
  await item(fyo, 'Dịch vụ kho', '5113', '6422');
  await party(fyo, 'NCC Đúng Năm', 'Supplier', '331');
  const early = await invoice(
    fyo,
    'PurchaseInvoice',
    'NCC Đúng Năm',
    '2026-08-01',
    '2026-08-31',
    'Dịch vụ kho',
    4 * M
  );
  await pay(fyo, 'Pay', 'NCC Đúng Năm', addDays('2026-08-31', -daysEarly), [
    [early, 4 * M],
  ]);
  await invoice(
    fyo,
    'PurchaseInvoice',
    'NCC Đúng Năm',
    '2026-08-05',
    '2026-09-04',
    'Dịch vụ kho',
    3 * M
  );
  await je(fyo, '2026-10-01', [
    [stockAccount, 138 * M, 0],
    [capital, 0, 138 * M],
  ]);
  await je(fyo, '2026-12-31', [
    ['632', 92 * M, 0],
    [stockAccount, 0, 92 * M],
  ]);
  return fyo;
}

/** Q1 zero stock, Q2 negative stock, Q3 stock without cost of sales. */
async function companyEdge() {
  const fyo = await newCompany('Công ty biên', VN('tt133'));
  await item(fyo, 'Dịch vụ biên', '5113', '6422');
  await party(fyo, 'Khách biên', 'Customer', '131');
  await je(fyo, '2026-01-01', [
    ['1121', 500 * M, 0],
    ['4111', 0, 500 * M],
  ]);
  await invoice(
    fyo,
    'SalesInvoice',
    'Khách biên',
    '2026-01-10',
    '2026-02-09',
    'Dịch vụ biên',
    90 * M
  );
  await je(fyo, '2026-04-15', [
    ['632', 5 * M, 0],
    ['1561', 0, 5 * M],
  ]);
  await je(fyo, '2026-07-10', [
    ['1561', 20 * M, 0],
    ['4111', 0, 20 * M],
  ]);
  return fyo;
}

const jpNames: Record<string, string> = {};
let oneB: Fyo;
let n1b: Record<string, string>;
let jp: Fyo;
let s152: Fyo;
let s99: Fyo;
let edge: Fyo;

test('build the books', async (t) => {
  ({ fyo: oneB, names: n1b } = await companyOneB());
  jp = await companyJP();
  s152 = await companyStock('tt133', '152', '4111', 5);
  s99 = await companyStock('tt99', '1561', '41111', 4);
  edge = await companyEdge();
  t.pass('five companies');
});

/* ------------------------------------------------------------------ */
/* The existing blocks are unchanged (a golden from the merge base)    */
/* ------------------------------------------------------------------ */

const CALLS: [string, () => Fyo, Record<string, unknown>][] = [
  ['1b', () => oneB, {}],
  ['JP', () => jp, {}],
  ['152', () => s152, {}],
  ['99', () => s99, {}],
  ['edge Q1', () => edge, { asOf: '2026-03-31' }],
  ['edge Q2', () => edge, { asOf: '2026-06-30' }],
  ['edge Q3', () => edge, { asOf: '2026-09-30' }],
];

test('dso, dpo and textbook are byte for byte as on the merge base', async (t) => {
  const now: Record<string, unknown> = {};
  for (const [key, fyo, input] of CALLS) {
    const out = await kpis(fyo(), input);
    now[key] = { dso: out.dso, dpo: out.dpo, textbook: out.textbook };
  }
  if (process.env.KPIS236_GOLDEN === 'write') {
    fs.writeFileSync(GOLDEN, `${JSON.stringify(now, null, 2)}\n`);
    t.pass(`golden written: ${GOLDEN}`);
    return;
  }
  if (!fs.existsSync(GOLDEN)) {
    t.fail(`no golden at ${GOLDEN}: make it on the merge base`);
    return;
  }
  const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
  t.equal(
    JSON.stringify(now),
    JSON.stringify(golden),
    "the three blocks, on all seven calls, equal the merge base's bytes"
  );
});

/* ------------------------------------------------------------------ */
/* Check 5: the cash conversion cycle (6.4)                            */
/* ------------------------------------------------------------------ */

test('check 5: company 1b, invoiced and textbook bases', async (t) => {
  const out = await kpis(oneB, { fasterCollectionDays: 10 });
  t.deepEqual(
    [out.window.days, out.dso.receivables, out.dso.sales, out.dpo.payables],
    [92, '540000000.00', '1380000000.00', '210000000.00'],
    'the inputs: 92 days, receivables 540m, sales 1,380m, payables 210m'
  );
  t.deepEqual(
    [
      out.dpo.purchases,
      out.textbook.revenue,
      out.dio.stock,
      out.dio.costOfSales,
    ],
    ['966000000.00', '1242000000.00', '300000000.00', '690000000.00'],
    'purchases 966m, net revenue 1,242m (B02 line 10), stock 300m (B01 line 141), cost of sales 690m (B02 line 11)'
  );
  t.deepEqual(
    [out.dso.days, out.dio.days, out.dpo.days, out.ccc.days],
    ['36.0', '40.0', '20.0', '56.0'],
    'invoiced basis: DSO 36.0, DIO 40.0, DPO 20.0, CCC 56.0'
  );
  t.deepEqual(
    [
      out.textbookRatios.dso.days,
      out.dio.days,
      out.textbookRatios.dpo.days,
      out.textbookRatios.ccc.days,
    ],
    ['40.0', '40.0', '28.0', '52.0'],
    'textbook basis: 40.0 / 40.0 / 28.0 → 52.0'
  );
  t.deepEqual(
    [out.dailySales.amount, out.cashFreedIllustration.amount],
    ['15000000.00', '150000000.00'],
    'daily sales 15m; collecting 10 days faster frees about 150m'
  );
  t.ok(
    out.dio.formula.includes('line 141') && out.dio.formula.includes('line 11'),
    `DIO says where it reads: ${out.dio.formula}`
  );
  t.ok(
    /VAT\/GST/.test(out.textbookRatios.note),
    'the textbook note says receivables and payables include VAT/GST'
  );
  t.equal(
    out.cashFreedIllustration.label,
    'an illustration from the average day of the window, not a forecast',
    'labelled an illustration'
  );
  const plain = await kpis(oneB);
  t.notOk(
    'cashFreedIllustration' in plain,
    'without fasterCollectionDays there is no illustration'
  );
});

test('check 5: DIO by account type elsewhere; never Stock Received But Not Billed', async (t) => {
  const out = await kpis(jp, { fasterCollectionDays: 5 });
  t.deepEqual(
    out.dio.accounts,
    [{ account: 'Stock In Hand', balance: '46000.00' }],
    'the stock is the Stock-type leaf only (Stock Received But Not Billed holds 5,000 and is left out)'
  );
  t.deepEqual(
    [
      out.dso.days,
      out.dio.days,
      out.dpo.days,
      out.ccc.days,
      out.textbookRatios.dso.days,
      out.textbookRatios.dpo.days,
      out.textbookRatios.ccc.days,
    ],
    ['92.0', '46.0', '92.0', '46.0', '92.0', '9.2', '128.8'],
    'DSO 92.0, DIO 46.0, DPO 92.0, CCC 46.0; textbook 92.0 / 9.2 → 128.8'
  );
  t.deepEqual(
    [out.dailySales.amount, out.cashFreedIllustration.amount],
    ['200.00', '1000.00'],
    'daily sales 200; 5 days faster frees about 1,000'
  );
});

test('check 5: Vietnam stock on 152 only, and on TT99', async (t) => {
  for (const [key, fyo, form] of [
    ['TT133, 152', s152, 'VN-B01b-DNN'],
    ['TT99, 1561', s99, 'VN-B01-DN'],
  ] as const) {
    const out = await kpis(fyo);
    t.deepEqual(
      [out.dio.stock, out.dio.costOfSales, out.dio.days, out.dio.exact],
      ['46000000.00', '92000000.00', '46.0', '46.000000'],
      `${key}: DIO 46.0 from ${form} line 141 (the Stock type is only on 156)`
    );
    t.ok(out.dio.formula.startsWith(`${form} line 141`), `${key}: ${form}`);
    t.deepEqual(
      [out.ccc.days, out.ccc.reason],
      [null, 'NO_SALES'],
      `${key}: no sales, so DSO and the CCC are null with DSO's reason`
    );
  }
});

test('check 5: zero stock, negative stock, stock without cost of sales, no revenue', async (t) => {
  const q1 = await kpis(edge, { asOf: '2026-03-31' });
  t.deepEqual(
    [q1.dio.days, q1.dio.exact, q1.dio.reason, q1.dio.stock],
    ['0.0', '0.000000', 'NO_STOCK', '0.00'],
    'Q1, no stock: DIO 0, NO_STOCK'
  );
  t.deepEqual(
    [q1.ccc.days, q1.ccc.reason, q1.textbookRatios.dso.days],
    [null, 'NO_PURCHASES', '90.0'],
    "Q1: no purchases, so the CCC is null with DPO's reason; the textbook DSO is 90.0"
  );
  const q2 = await kpis(edge, { asOf: '2026-06-30' });
  t.deepEqual(
    [q2.dio.days, q2.dio.reason, q2.dio.stock],
    [null, 'NEGATIVE_STOCK', '-5000000.00'],
    'Q2, stock below 0: DIO null, NEGATIVE_STOCK'
  );
  t.deepEqual(
    [q2.textbookRatios.dso.days, q2.textbookRatios.dso.reason],
    [null, 'NO_REVENUE'],
    'Q2, net revenue 0: textbook DSO null, NO_REVENUE'
  );
  t.deepEqual(
    [q2.textbookRatios.ccc.days, q2.textbookRatios.ccc.reason],
    [null, 'NO_REVENUE'],
    "Q2: the textbook CCC is null with its first null part's reason"
  );
  const q3 = await kpis(edge, { asOf: '2026-09-30' });
  t.deepEqual(
    [q3.dio.days, q3.dio.reason, q3.dio.stock, q3.dio.costOfSales],
    [null, 'NO_COST_OF_SALES', '15000000.00', '0.00'],
    'Q3, stock 15m and no cost of sales: DIO null, NO_COST_OF_SALES'
  );
  t.deepEqual(
    [q3.textbookRatios.dpo.days, q3.textbookRatios.dpo.reason],
    [null, 'NO_COST_OF_SALES'],
    'Q3: textbook DPO null, NO_COST_OF_SALES'
  );
});

/* ------------------------------------------------------------------ */
/* Check 6: our timing with suppliers (6.5)                            */
/* ------------------------------------------------------------------ */

test('check 6: company 1b pays 6 days early; the illustration and the bills due', async (t) => {
  const out = await payable(oneB);
  t.deepEqual(
    [out.side, out.company.paidLateDays, out.company.exact, out.company.n],
    ['payable', '-6.0', '-6.000000', 14],
    'our paid-late days −6.0, n 14'
  );
  t.equal(
    out.company.says,
    'we pay 6.0 days before the due date (n 14)',
    'said in words'
  );
  t.deepEqual(
    [
      out.illustration.window,
      out.illustration.purchases,
      out.illustration.dailyPurchases,
      out.illustration.paidEarlyDays,
      out.illustration.amount,
    ],
    [
      { fromDate: '2026-10-01', toDate: '2026-12-31', days: 92 },
      '966000000.00',
      '10500000.00',
      '6.0',
      '63000000.00',
    ],
    'over the key-figures window: daily purchases 10.5m × 6 days ≈ 63m with suppliers'
  );
  t.deepEqual(
    out.billsDue.items.map((b: Any) => [
      b.invoice,
      b.party,
      b.dueDate,
      b.payBy,
      b.outstanding,
    ]),
    [
      [n1b.B1, 'NCC Khác', '2027-01-12', '2027-01-12', '55000000.00'],
      [n1b.B2, 'NCC 1b', '2027-01-15', '2027-01-15', '33000000.00'],
    ],
    'bills due in 2027-01-11..01-17, by due date, pay by = due date; B3 (01-25) is later'
  );
  t.deepEqual(
    [
      out.billsDue.fromDate,
      out.billsDue.toDate,
      out.billsDue.count,
      out.billsDue.total,
    ],
    ['2027-01-11', '2027-01-17', 2, '88000000.00'],
    'the span and its total'
  );
  const fourteen = await payable(oneB, { horizonDays: 14 });
  const fifteen = await payable(oneB, { horizonDays: 15 });
  t.deepEqual(
    [fourteen.billsDue.count, fifteen.billsDue.count],
    [2, 3],
    'horizonDays 14 ends 01-24 (B3 out); 15 ends 01-25 (B3 in)'
  );
  t.ok(
    /never suggests paying a supplier late/.test(out.basis.never),
    'it says it never suggests paying late'
  );
});

test('check 6: one supplier, its events; a later payer gets no illustration', async (t) => {
  const out = await payable(oneB, { party: 'NCC 1b' });
  t.equal(out.events.length, 14, 'NCC 1b: fourteen events');
  t.ok(
    out.events.every((e: Any) => e.days === -6 && e.schemaName === 'Payment'),
    'each paid 6 days before its due date'
  );
  t.deepEqual(
    out.suppliers.map((s: Any) => [s.party, s.paidLateDays, s.n]),
    [['NCC 1b', '-6.0', 14]],
    'only that supplier'
  );
  t.deepEqual(
    out.billsDue.items.map((b: Any) => [b.invoice, b.party]),
    [[n1b.B2, 'NCC 1b']],
    "with a party, its bills only: B2, not NCC Khác's B1 (lead, v44 S4-4)"
  );
  const other = await payable(oneB, { party: 'NCC Khác' });
  t.deepEqual(
    [
      other.billsDue.items.map((b: Any) => b.invoice),
      other.company.n,
      other.suppliers.map((s: Any) => [s.party, s.n]),
    ],
    [[n1b.B1], 14, [['NCC Khác', 0]]],
    "NCC Khác: its B1 only; the company's figure stays the company's (n 14)"
  );
  const none = await payable(edge);
  t.deepEqual(
    [none.company.paidLateDays, none.company.n, none.illustration],
    [null, 0, null],
    'no payment of ours: no figure, no illustration'
  );
  t.equal(
    none.company.says,
    'no payment of ours to a supplier in the lookback window',
    'said so'
  );
});

test('check 6: paid on the due date; a bill due on asOf; a bill in USD (verifier v44 S4-1..3)', async (t) => {
  const out = await payable(jp);
  t.deepEqual(
    [out.company.paidLateDays, out.company.says, out.illustration],
    ['0.0', 'we pay on the due date (n 1)', null],
    'PL 0.0: "we pay on the due date", no illustration'
  );
  t.deepEqual(
    out.billsDue.items.map((b: Any) => [
      b.invoice,
      b.dueDate,
      b.outstanding,
      b.foreign ?? null,
    ]),
    [
      [jpNames.dueAsOf, '2027-01-11', '1100.00', null],
      [
        jpNames.usd,
        '2027-01-12',
        '1500.00',
        { currency: 'USD', amount: '10.00' },
      ],
    ],
    'a bill due exactly on asOf is due (not overdue); the USD bill gives its own amount beside the company-currency one'
  );
});

test('check 6: paying exactly 5 days early gives the illustration; an overdue bill is not due', async (t) => {
  const out = await payable(s152);
  t.deepEqual(
    [out.company.paidLateDays, out.company.n],
    ['-5.0', 1],
    'one bill paid 5 days before its due date'
  );
  t.deepEqual(
    [
      out.illustration?.paidEarlyDays,
      out.illustration?.purchases,
      out.illustration?.amount,
    ],
    ['5.0', '0.00', '0.00'],
    'PL ≤ −5 (exactly −5): the illustration is given (no purchases in the window, so 0)'
  );
  t.deepEqual(
    [out.billsDue.count, out.billsDue.items],
    [0, []],
    'the bill overdue since 2026-09-04 is not among the bills due in the next 7 days'
  );
});

test('check 6: paying 4 days early gives no illustration', async (t) => {
  const out = await payable(s99);
  t.deepEqual(
    [out.company.paidLateDays, out.company.n, out.illustration],
    ['-4.0', 1, null],
    'PL −4.0 is above −5: no illustration'
  );
});

test('check 4: with basis none, behaviour timing places every receipt as due-date timing', async (t) => {
  const input = { asOf: '2026-11-01', horizon: '13weeks' };
  const due = await read(jp, 'get_cash_forecast', input);
  const beh = await read(jp, 'get_cash_forecast', {
    ...input,
    timing: 'behaviour',
  });
  const item = (beh.rows as Any[])
    .flatMap((r) => r.receipts.items)
    .find((i: Any) => i.referenceType === 'SalesInvoice');
  t.deepEqual(
    [item?.expected, item?.dueDate, item?.delay],
    ['2026-11-09', '2026-11-09', { days: 0, basis: 'none', n: 0 }],
    'no cash events: D 0, basis none, expected on the due date'
  );
  const strip = (out: Any) =>
    JSON.parse(
      JSON.stringify({ ...out, timing: undefined, assumptions: undefined }),
      (k, v) => (k === 'dueDate' || k === 'delay' ? undefined : v)
    );
  t.deepEqual(
    strip(beh),
    strip(due),
    'apart from timing, the assumption and the item fields, the same answer'
  );
  // At asOf, the sale due 2027-06-30 is past the 13 weeks (REVISE v46 S4-1).
  const at = { asOf: AS_OF, horizon: '13weeks' };
  const dueNow = await read(jp, 'get_cash_forecast', at);
  const behNow = await read(jp, 'get_cash_forecast', {
    ...at,
    timing: 'behaviour',
  });
  const far = (behNow.beyondHorizon.items as Any[]).find(
    (i) => i.referenceName === jpNames.far
  );
  t.deepEqual(
    [far?.expected, far?.dueDate, far?.delay, far?.amount],
    ['2027-06-30', '2027-06-30', { days: 0, basis: 'none', n: 0 }, '700.00'],
    'beyond the horizon: the behaviour-timed receipt is listed there, with its due date and delay'
  );
  t.deepEqual(
    strip(behNow),
    strip(dueNow),
    'at asOf too, apart from timing, the assumption and the item fields, the same answer'
  );
});

test('refusals: a customer on side payable; horizonDays on side receivable', async (t) => {
  const customer = await refusal(payable(oneB, { party: 'Khách 1b' }));
  t.equal(customer.code, 'VALIDATION_ERROR', 'a customer on side payable');
  const supplier = await refusal(
    read(oneB, 'get_payment_behaviour', { asOf: AS_OF, party: 'NCC 1b' })
  );
  t.ok(
    supplier.code === 'VALIDATION_ERROR' &&
      supplier.message.includes('side "payable"'),
    `a supplier on side receivable points to side payable: ${supplier.message}`
  );
  const horizon = await refusal(
    read(oneB, 'get_payment_behaviour', { asOf: AS_OF, horizonDays: 7 })
  );
  t.equal(horizon.code, 'VALIDATION_ERROR', 'horizonDays on side receivable');
  const unknown = await refusal(payable(oneB, { party: 'Không Có' }));
  t.equal(unknown.code, 'NOT_FOUND', 'an unknown party');
  for (const n of [0, 366]) {
    const e = await refusal(kpis(oneB, { fasterCollectionDays: n }));
    t.equal(e.code, 'VALIDATION_ERROR', `fasterCollectionDays ${n}`);
  }
});

test('read-only and deterministic', async (t) => {
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const [name, schema] of Object.entries(oneB.schemaMap)) {
      if (!schema || schema.isSingle || schema.isAbstract) continue;
      try {
        out[name] = (
          (await oneB.db.getAllRaw(name, { fields: ['name'] })) as unknown[]
        ).length;
      } catch {
        continue;
      }
    }
    return out;
  };
  const before = await counts();
  const a = JSON.stringify(await payable(oneB, { party: 'NCC 1b' }));
  const b = JSON.stringify(await payable(oneB, { party: 'NCC 1b' }));
  const c = JSON.stringify(await kpis(oneB, { fasterCollectionDays: 10 }));
  const d = JSON.stringify(await kpis(oneB, { fasterCollectionDays: 10 }));
  t.ok(a === b && c === d, 'the same call twice gives the same bytes');
  t.deepEqual(await counts(), before, 'every table holds the same rows');
});

test('check 6: with no fiscal year, the illustration says NO_FISCAL_YEAR (verifier v44 S4-3)', async (t) => {
  const [row] = (await s152.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'fiscalYearStart' },
  })) as { name: string }[];
  await s152.db.delete('SingleValue', row.name);
  const out = await payable(s152);
  t.deepEqual(
    [out.company.paidLateDays, out.illustration],
    ['-5.0', { amount: null, reason: 'NO_FISCAL_YEAR' }],
    'we pay 5 days early, but the key-figures window has no year to be read in'
  );
});

test('teardown', async (t) => {
  for (const fyo of [oneB, jp, s152, s99, edge]) await fyo?.close();
  void getFyo;
  t.pass('closed');
});
