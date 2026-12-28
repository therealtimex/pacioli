import type { ForeignPaidBefore } from '../../src/lib/view';
import type { PeriodCloseCheck } from '../../src/lib/periodClose';

/** Posted at a rate of 1 (agent-tools/ratesOfOne.ts). Made-up figures. */
type List = NonNullable<PeriodCloseCheck['ratesOfOne']>;
const bill = (n: number, owed = '2450129.00'): List['documents'][number] => ({
  schemaName: 'PurchaseInvoice',
  name: `PINV-${1007 + n}`,
  party: 'Sample Supplier',
  date: `2026-08-${String(3 + n).padStart(2, '0')}`,
  currency: 'USD',
  total: '2450129.00',
  owed,
});
export const ONE_AT_ONE: List = { count: 1, documents: [bill(0)] };
export const MANY_AT_ONE: List = {
  count: 8,
  documents: [bill(0), bill(1, '0'), ...[2, 3, 4, 5, 6, 7].map((n) => bill(n))],
};
export const LEFT_OUT_AT_ONE: ForeignPaidBefore = {
  tooMuch: [],
  leftOut: [
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1007',
      party: 'Sample Supplier',
      currency: 'USD',
      payments: [],
      atOne: true,
      owed: '2450129.00',
      bookValue: '2450129',
      note: '',
    },
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-1003',
      party: 'Sample Supplier',
      currency: 'USD',
      payments: [],
      atOne: true,
      booked: { dates: ['2025-12-31'], gain: '-63700903871' },
      owed: '2450129.00',
      bookValue: '63703354000',
      note: '',
    },
  ],
};
