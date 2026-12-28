import type { ForeignPaidBefore } from '../../src/lib/view';

/** Issue 432: agent-tools/foreignPaidBefore.ts. Made-up figures. */
export const PAYS_TOO_MUCH: ForeignPaidBefore = {
  tooMuch: [
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1002',
      currency: 'USD',
      payments: ['PAY-1001'],
      left: '204.71',
      more: '51.93',
      note: '',
    },
  ],
  leftOut: [],
};
export const ONLY_A_ROUNDING: ForeignPaidBefore = {
  tooMuch: [],
  rounding: [
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1002',
      currency: 'USD',
      payments: ['PAY-1001'],
      amount: '-112',
      unit: '0.01',
      note: '',
    },
  ],
  leftOut: [],
};
/** Rates of 31 December 2026 at 25,500, invoices at 25,000. */
export const RATES_WITH_OLD_PAYMENTS: ForeignPaidBefore = {
  tooMuch: [],
  first: [
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1002',
      party: 'Sample Customer',
      currency: 'USD',
      payments: ['PAY-1001'],
      owed: '204.71',
      gain: '102355',
      note: '',
    },
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1003',
      party: 'Sample Supplier',
      currency: 'USD',
      payments: ['PAY-1006', 'PAY-1007'],
      owed: '192.69',
      gain: '6311',
      right: '-96345',
      on: '2026-12-31',
      earlier: {
        dates: ['2026-11-30'],
        gain: '-102656',
        counted: '256.64',
        paid: 'before',
      },
      note: '',
    },
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1004',
      party: 'Sample Customer',
      currency: 'USD',
      payments: ['PAY-1004'],
      owed: '0.00',
      gain: '-128320',
      right: '0',
      on: '2026-12-31',
      earlier: {
        dates: ['2026-11-30'],
        gain: '128320',
        counted: '320.80',
        paid: 'after',
      },
      note: '',
    },
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1006',
      party: 'Sample Customer',
      currency: 'USD',
      payments: ['PAY-1008'],
      owed: '0.00',
      gain: '-40000',
      right: '0',
      on: '2026-12-31',
      earlier: {
        dates: ['2025-12-31'],
        gain: '40000',
        counted: '100.00',
        paid: 'before',
        years: { booked: '2025', now: '2026' },
      },
      note: '',
    },
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1007',
      party: 'Sample Customer',
      currency: 'USD',
      payments: ['PAY-1009'],
      cancelled: true,
      owed: '256.64',
      gain: '128320',
      note: '',
    },
  ],
  byHand: {
    entries: [
      {
        name: 'JV-1010',
        date: '2026-11-30',
        when: 'before',
        invoices: [{ schemaName: 'SalesInvoice', name: 'SINV-1002' }],
      },
    ],
    note: '',
  },
  leftOut: [
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1005',
      party: 'Sample Customer',
      currency: 'USD',
      payments: ['PAY-1009'],
      owed: '256.64',
      bookValue: '6416000',
      note: '',
    },
  ],
};
