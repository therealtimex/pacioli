import type { CashCost, NotByBank, NotByBankRow } from '../../src/lib/view';

/** Issue 293: agent-tools/notByBank.ts. Made-up bills and amounts. */
const row = (n: number, more: Partial<NotByBankRow> = {}): NotByBankRow => ({
  bill: `PINV-${1050 + n}`,
  party: 'Công ty Mẫu An Bình',
  taxId: '0109990009',
  invoiceNumber: String(120 + n),
  day: '2026-08-05',
  dueDate: '2026-09-15',
  total: '5500000',
  amount: '5500000',
  vat: '500000',
  cost: '5000000',
  reason: 'paidInCash',
  on: '2026-09-10',
  paidBy: [{ schemaName: 'Payment', name: `PAY-${1100 + n}` }],
  ...more,
});
const none = { rows: [], total: '0' };

export const NOT_BY_BANK: NotByBank = {
  from: '2026-09-01',
  to: '2026-09-30',
  off: {
    rows: [
      row(1),
      row(2, { reason: 'pastDue', on: '2026-09-15', paidBy: [] }),
      row(3, { invoiceNumber: null, method: 'Transfer' }),
    ],
    total: '1500000',
  },
  back: {
    rows: [row(4, { reason: 'paidByBankLater', on: '2026-09-20' })],
    total: '500000',
  },
  toCheck: [
    row(5, {
      reason: 'otherAccount',
      account: '3388 - Phải trả, phải nộp khác',
    }),
    row(6, { reason: 'debitNote', amount: '4400000', vat: '400000' }),
    row(7, {
      reason: 'noDueDate',
      dueDate: null,
      on: '2026-09-02',
      paidBy: [],
    }),
  ],
  note: '',
};
/** The running month: what a bank payment still saves, and sent-back goods. */
export const IN_TIME: NotByBank = {
  ...NOT_BY_BANK,
  off: { rows: [row(1)], total: '500000' },
  toCheck: [
    row(8, {
      reason: 'offTwicePastDue',
      on: '2026-09-12',
      amount: '2200000',
      vat: '200000',
      paidBy: [{ schemaName: 'PurchaseInvoice', name: 'PINV-1090' }],
    }),
  ],
  inTime: {
    rows: [
      row(2, {
        reason: 'pastDue',
        dueDate: '2026-09-10',
        on: '2026-09-10',
        payBy: '2026-09-30',
        paidBy: [],
        drafts: [
          {
            schemaName: 'Payment',
            name: 'PAY-1190',
            kind: 'bank',
            amount: '5500000',
            date: '2026-09-16',
          },
        ],
        drafted: true,
      }),
      row(3, {
        reason: 'dueSoon',
        dueDate: '2026-09-25',
        on: '2026-09-25',
        payBy: '2026-09-25',
        paidBy: [],
        maybePaid: true,
      }),
      row(4, {
        reason: 'dueSoon',
        dueDate: '2026-10-02',
        on: '2026-10-02',
        payBy: '2026-10-02',
        paidBy: [],
        drafts: [
          {
            schemaName: 'Payment',
            name: 'PAY-1191',
            kind: 'cash',
            amount: '5500000',
            date: '2026-09-16',
          },
        ],
      }),
    ],
    late: 1,
    soon: 1,
    total: '1000000',
    payBy: '2026-09-30',
  },
};
/** Issue 298: the supplier was named as a foreign contractor too late. */
export const CONTRACTOR_NOW: NotByBank = {
  ...NOT_BY_BANK,
  off: {
    rows: [
      row(2, {
        reason: 'pastDue',
        on: '2026-09-15',
        paidBy: [],
        deductedIn: '2026-08',
      }),
    ],
    total: '500000',
  },
  back: none,
  toCheck: [],
};
/** A month with many bills. */
export const NOT_BY_BANK_MANY: NotByBank = {
  ...NOT_BY_BANK,
  off: {
    rows: Array.from({ length: 48 }, (_, k) => row(k + 10)),
    total: '24000000',
  },
};
export const CASH_YEAR: NotByBank = {
  from: '2026-01-01',
  to: '2026-12-31',
  off: { rows: [row(1), row(3)], total: '10000000' },
  back: none,
  toCheck: [NOT_BY_BANK.toCheck[0]],
  namesNoBill: [
    {
      party: 'Công ty Mẫu An Bình',
      amount: '5500000',
      on: '2026-08-20',
      paidBy: [
        { schemaName: 'JournalEntry', name: 'JV-1201' },
        { schemaName: 'Payment', name: 'PAY-1202' },
      ],
    },
  ],
  note: '',
};
export const CASH_YEAR_BEFORE: NotByBank = {
  from: '2025-01-01',
  to: '2025-12-31',
  off: {
    rows: [row(0, { day: '2025-12-20', dueDate: null, on: '2025-12-21' })],
    total: '5000000',
  },
  back: none,
  toCheck: [],
  note: '',
};
export const NOT_IN_DONG: NotByBank = {
  from: '',
  to: '',
  off: none,
  back: none,
  toCheck: [],
  unread: 'currency',
  note: '',
};

export const CASH_COST: CashCost = {
  bills: [
    {
      bill: 'PINV-1051',
      party: 'Công ty Mẫu An Bình',
      day: '2026-08-05',
      invoiceNumber: '121',
      total: '4400000',
      amount: '4400000',
      vat: '400000',
      cost: '4000000',
      sameDay: ['PINV-1052'],
    },
  ],
  vat: '400000',
  cost: '4000000',
  household: false,
  paidBefore: false,
  note: '',
};
export const CASH_COST_PART: CashCost = {
  ...CASH_COST,
  bills: [{ ...CASH_COST.bills[0], sameDay: [], check: 'olderRule' }],
  vat: null,
  cost: null,
  paidBefore: true,
};
export const CASH_COST_HOUSEHOLD: CashCost = {
  ...CASH_COST,
  bills: [{ ...CASH_COST.bills[0], vat: null, cost: '4400000' }],
  vat: null,
  cost: '4400000',
  household: true,
  paidBefore: true,
};
/** A batch that pays many bills. */
export const CASH_COSTS_MANY: CashCost[] = Array.from(
  { length: 12 },
  (_, k) => ({
    ...CASH_COST,
    bills: [{ ...CASH_COST.bills[0], bill: `PINV-${1070 + k}`, sameDay: [] }],
  })
);

/** Part 2: bills that go by an answer, and what the form is opened with. */
export const ANSWERED: NotByBank = {
  ...NOT_BY_BANK,
  answered: [
    {
      bill: 'PINV-1061',
      party: 'Công ty Mẫu An Bình',
      invoiceNumber: '131',
      day: '2026-08-05',
      total: '11000000',
      about: 'payment',
      answer: 'setOffGoods',
      countsFrom: '2026-09-08',
      papers: 'Biên bản đối chiếu công nợ 07/2026',
      payment: { schemaName: 'JournalEntry', name: 'JV-1201' },
      amount: '11000000',
      by: 'Lan Mẫu',
      kind: 'human',
      at: '2026-09-15T03:00:00.000Z',
    },
    {
      bill: 'PINV-1062',
      party: 'Công ty Mẫu An Bình',
      invoiceNumber: null,
      day: '2026-08-12',
      total: '6600000',
      about: 'dueDate',
      answer: 'agreed',
      dueDate: '2026-09-11',
      papers: 'Hợp đồng 12/2026, điều 4',
      by: 'Trợ lý Mẫu',
      kind: 'delegate',
      at: '2026-09-15T04:00:00.000Z',
    },
    {
      bill: 'PINV-1063',
      party: 'Công ty Mẫu An Bình',
      invoiceNumber: null,
      day: '2026-08-05',
      total: '3300000',
      about: 'restInCash',
      answer: 'setOffGoods',
      payment: { schemaName: 'Payment', name: 'PAY-1203' },
      amount: '3300000',
      paidOn: '2026-09-05',
      settled: ['PINV-1061'],
      by: 'Lan Mẫu',
      kind: 'human',
      at: '2026-09-15T03:00:00.000Z',
    },
  ],
};
export const ASK_PAID = NOT_BY_BANK.toCheck[0];
export const ASK_DUE = NOT_BY_BANK.toCheck[2];
