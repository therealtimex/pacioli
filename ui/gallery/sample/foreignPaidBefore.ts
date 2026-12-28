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
export const LEFT_OUT_OF_RATES: ForeignPaidBefore = {
  tooMuch: [],
  leftOut: [
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-1002',
      party: 'Sample Customer',
      currency: 'USD',
      payments: ['PAY-1001'],
      owed: '204.71',
      bookValue: '5117750',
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
      bookValue: '4913595',
      gain: '31940',
      countedBefore: {
        dates: ['2026-11-30'],
        tooMuchGain: '-31975',
        paid: 'before',
        payments: ['PAY-1006', 'PAY-1007'],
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
      bookValue: '128320',
      countedBefore: {
        dates: ['2026-11-30'],
        tooMuchGain: '128320',
        paid: 'after',
        payments: ['PAY-1004'],
      },
      note: '',
    },
  ],
};
