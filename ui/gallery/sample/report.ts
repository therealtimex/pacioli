/**
 * G3 S9: the Report Screen's sample data (ui/gallery/screens/
 * ReportPage.vue), for the Vietnamese sample company (VND). Synthetic only;
 * pure data, typed with the views' own types, so the Screen draws them
 * with the app's own helpers (lib/statements plRows, plColumns).
 *
 * The profit and loss is the year to date that Home charts (sample/home.ts
 * VN_YEAR: income 7,367,125,000, expenses 5,425,152,000), against the
 * same dates of 2025. The general ledger is 420 postings of the year.
 */
import type { GeneralLedgerLine } from '../../../agent-tools/viewTypes';
import type { ProfitAndLoss, StatementAccount } from '../../src/lib/statements';
import { DECIDED_VN } from './decided';
import { VN_PARTIES } from './company';

const YEAR = { from: '2026-01-01', to: '2026-12-12' };
const PRIOR = { from: '2025-01-01', to: '2025-12-12' };

/** An account's line: its figure for the range and, if asked, last year's. */
function line(
  account: string,
  o: {
    level: number;
    group?: boolean;
    parent?: string | null;
    root: 'Income' | 'Expense';
    now: string;
    prior: string;
  }
): StatementAccount {
  return {
    account,
    parentAccount: o.parent ?? null,
    rootType: o.root,
    accountType: null,
    accountNumber: account.split(' · ')[0],
    level: o.level,
    isGroup: Boolean(o.group),
    amounts: [o.now],
    total: o.now,
    comparative: { amounts: [o.prior], total: o.prior },
  };
}
const sum = (now: string, prior: string) => ({
  amounts: [now],
  total: now,
  comparative: { amounts: [prior], total: prior },
});

const REVENUE = '511 · Revenue from sales and services';
const MANAGEMENT = '642 · Business management expenses';
const INCOME: StatementAccount[] = [
  line(REVENUE, {
    level: 0,
    group: true,
    root: 'Income',
    now: '7367125000',
    prior: '6614250000',
  }),
  line('5111 · Sales of goods', {
    level: 1,
    parent: REVENUE,
    root: 'Income',
    now: '6512480000',
    prior: '5902310000',
  }),
  line('5113 · Sales of services', {
    level: 1,
    parent: REVENUE,
    root: 'Income',
    now: '854645000',
    prior: '711940000',
  }),
];
const EXPENSE: StatementAccount[] = [
  line('632 · Cost of goods sold', {
    level: 0,
    root: 'Expense',
    now: '4318760000',
    prior: '3981450000',
  }),
  line(MANAGEMENT, {
    level: 0,
    group: true,
    root: 'Expense',
    now: '1106392000',
    prior: '1051185000',
  }),
  line('6421 · Selling expenses', {
    level: 1,
    parent: MANAGEMENT,
    root: 'Expense',
    now: '486230000',
    prior: '452880000',
  }),
  line('6422 · Administrative expenses', {
    level: 1,
    parent: MANAGEMENT,
    root: 'Expense',
    now: '620162000',
    prior: '598305000',
  }),
];

const comparative = {
  compare: 'previousYear',
  fromDate: PRIOR.from,
  toDate: PRIOR.to,
  periods: [
    {
      label: `${PRIOR.from}..${PRIOR.to}`,
      fromDate: PRIOR.from,
      toDate: PRIOR.to,
      ledger: { from: PRIOR.from, to: PRIOR.to },
    },
  ],
  ledger: { from: PRIOR.from, to: PRIOR.to },
};

/** The year to date, with last year's same dates. */
export const VN_PL_COMPARED: ProfitAndLoss = {
  fromDate: YEAR.from,
  toDate: YEAR.to,
  periodicity: 'none',
  currency: 'VND',
  periods: [
    {
      label: `${YEAR.from}..${YEAR.to}`,
      fromDate: YEAR.from,
      toDate: YEAR.to,
      ledger: { from: YEAR.from, to: YEAR.to },
    },
  ],
  ledger: { from: YEAR.from, to: YEAR.to },
  comparative,
  income: { accounts: INCOME, total: sum('7367125000', '6614250000') },
  expense: { accounts: EXPENSE, total: sum('5425152000', '5032635000') },
  netProfit: sum('1941973000', '1581615000'),
};

/** The year to date alone (no comparison). */
export const VN_PL: ProfitAndLoss = { ...VN_PL_COMPARED, comparative: null };

/** A long account name, as a company's own sub-account can be. */
export const LONG_ACCOUNT =
  '64228 · Chi phí dịch vụ mua ngoài cho bộ phận quản lý doanh nghiệp tại chi nhánh Thủ Đức (sample)';
export const VN_PL_LONG: ProfitAndLoss = {
  ...VN_PL,
  expense: {
    ...VN_PL.expense,
    accounts: EXPENSE.map((a) =>
      a.account === '6422 · Administrative expenses'
        ? { ...a, account: LONG_ACCOUNT }
        : a
    ),
  },
};

/* The general ledger ------------------------------------------------- */

const RECEIVABLE = '131 · Receivable from customers';
const SALES = '5111 · Sales of goods';
const OUTPUT_VAT = '33311 · Output VAT';
const BANK = '1121 · Bank account (sample)';
const GOODS = '156 · Goods for sale';
const INPUT_VAT = '1331 · Input VAT';
const PAYABLE = '331 · Payable to suppliers';
/** The accounts the ledger's filter offers. */
export const GL_ACCOUNTS = [
  RECEIVABLE,
  BANK,
  GOODS,
  INPUT_VAT,
  PAYABLE,
  OUTPUT_VAT,
  SALES,
];

const CUSTOMERS = [
  ...new Set(
    DECIDED_VN.filter((r) => r.docType === 'Sales invoice').map((r) => r.party)
  ),
];
const SUPPLIERS = [
  VN_PARTIES.supplier,
  'Công ty TNHH Bao Bì Lục Bình (sample)',
];

const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** The nth day of 2026 (0 = 1 January) as a date. */
function dayOf(n: number): string {
  let m = 0;
  let d = Math.min(n, 345);
  while (d >= DAYS_IN[m]) d -= DAYS_IN[m++];
  return `2026-${String(m + 1).padStart(2, '0')}-${String(d + 1).padStart(
    2,
    '0'
  )}`;
}

type Posting = Omit<GeneralLedgerLine, 'balance' | 'label'>;
const CYCLES = 42;
const postings: (Posting & { order: number })[] = [];
for (let k = 0; k < CYCLES; k++) {
  const base = Math.floor((k * 346) / CYCLES);
  const customer = CUSTOMERS[k % CUSTOMERS.length];
  const supplier = SUPPLIERS[k % SUPPLIERS.length];
  const net = (((k * 7919) % 40000) + 2000) * 1000;
  const vat = net / 10;
  const bought = (((k * 6151) % 30000) + 1500) * 1000;
  const inVat = bought / 10;
  const sinv = `SINV-${1346 + k}`;
  const pinv = `PINV-${1158 + k}`;
  const docs: [
    number,
    string,
    string,
    [string, string | null, number, number][],
    string | null
  ][] = [
    [
      base,
      'SalesInvoice',
      sinv,
      [
        [RECEIVABLE, customer, net + vat, 0],
        [SALES, null, 0, net],
        [OUTPUT_VAT, null, 0, vat],
      ],
      null,
    ],
    [
      base + 1,
      'PurchaseInvoice',
      pinv,
      [
        [GOODS, null, bought, 0],
        [INPUT_VAT, null, inVat, 0],
        [PAYABLE, supplier, 0, bought + inVat],
      ],
      null,
    ],
    [
      base + 3,
      'Payment',
      `PAY-${1310 + 2 * k}`,
      [
        [BANK, null, net + vat, 0],
        [RECEIVABLE, customer, 0, net + vat],
      ],
      `${sinv} (sample transfer)`,
    ],
    [
      base + 5,
      'Payment',
      `PAY-${1311 + 2 * k}`,
      [
        [PAYABLE, supplier, bought + inVat, 0],
        [BANK, null, 0, bought + inVat],
      ],
      null,
    ],
  ];
  for (const [day, referenceType, referenceName, rows, remark] of docs)
    rows.forEach(([account, party, debit, credit], i) =>
      postings.push({
        order: day * 10000 + postings.length,
        date: dayOf(day),
        account,
        party,
        referenceType,
        referenceName,
        remark: i === 0 ? remark : null,
        debit: String(debit),
        credit: String(credit),
      })
    );
}

/**
 * The year's postings by date, each with the running balance after it
 * (debit positive), as the view gives them: brought forward from the
 * opening balance, 0 here.
 */
export const VN_GL_LINES: GeneralLedgerLine[] = (() => {
  let balance = 0;
  return [...postings]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...p }) => {
      void _order;
      balance += Number(p.debit) - Number(p.credit);
      return { ...p, label: p.account, balance: String(balance) };
    });
})();
export const GL_PERIOD = YEAR;
/** A ledger line as the view gives it (for the Screen's props). */
export type SampleGlLine = GeneralLedgerLine;
