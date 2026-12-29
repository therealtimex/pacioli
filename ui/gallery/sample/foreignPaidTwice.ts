import type { ForeignPaidTwiceList } from '../../src/lib/periodClose';

/** Issue 432: agent-tools/foreignPaidTwice.ts. Made-up figures. */
export const A_LITTLE_TOO_MUCH: ForeignPaidTwiceList = {
  count: 1,
  invoices: [
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1009',
      party: 'Sample Supplier',
      currency: 'USD',
      total: '100000.00',
      payments: ['PAY-1010'],
      old: '50000.00',
      entries: ['JV-1016'],
      paid: '54900.00',
      tooMuch: '4900.00',
      exact: false,
      rates: { invoice: '25000', needed: '27716' },
    },
  ],
};
/** Month end's. */
export const PAID_TWICE: ForeignPaidTwiceList = {
  count: 3,
  invoices: [
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1003',
      party: 'Sample Supplier',
      currency: 'USD',
      total: '256.64',
      payments: ['PAY-1006'],
      old: '256.64',
      entries: ['JV-1012'],
      paid: '256.64',
      tooMuch: '256.64',
      exact: true,
    },
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1002',
      party: 'Sample Customer',
      currency: 'USD',
      total: '256.64',
      payments: ['PAY-1001'],
      old: '51.93',
      entries: ['JV-1013'],
      paid: '256.64',
      tooMuch: '51.93',
      exact: false,
    },
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1009',
      party: 'Sample Customer',
      currency: 'USD',
      total: '192.48',
      sentBack: '64.16',
      payments: ['PAY-1008'],
      old: '128.32',
      entries: ['JV-1015'],
      paid: '92.48',
      tooMuch: '28.32',
      exact: false,
      rates: { invoice: '25000', needed: '32080' },
    },
  ],
};
