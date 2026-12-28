import type { ForeignPaidTwiceList } from '../../src/lib/periodClose';

/** Issue 432: agent-tools/foreignPaidTwice.ts. Made-up figures. */
export const PAID_TWICE: ForeignPaidTwiceList = {
  count: 2,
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
  ],
};
