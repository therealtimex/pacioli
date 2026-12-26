/**
 * Issue 381: synthetic bills with a passenger car over 1.6 billion đồng, as
 * the vat-return view gives them (agent-tools/carLimitPage.ts).
 */
import type {
  CarLimitBill,
  CarLimitPage,
  CarOnBill,
} from '../../src/lib/carLimit';

export const CAR_PERIOD = '2026-08';
const line = {
  line: 'row-1',
  item: 'Sedan, 5 seats',
  quantity: 1,
  net: '2000000000.00',
  vat: '200000000.00',
  rate: 10,
};
const bill: CarLimitBill = {
  bill: 'PINV-1031',
  period: CAR_PERIOD,
  here: true,
  lines: [line],
  severalLines: false,
  notes: null,
  ended: false,
  credit: '260000000.00',
  owed: false,
  later: [],
  unsaid37: null,
  car: null,
};
const answered: CarOnBill = {
  amount: '40000000.00',
  counts: [
    {
      period: CAR_PERIOD,
      line: '25',
      amount: '40000000.00',
      enteredIn: null,
    },
  ],
  open: null,
  cars: [
    {
      line: 'row-1',
      price: '2000000000.00',
      left: null,
      answer: 'limited',
    },
  ],
  askAgain: false,
  ended: null,
  filed: false,
  notes: null,
  answeredBy: 'Sample Owner',
  answeredAt: '2026-09-02T03:00:00.000Z',
};
const page = (...bills: CarLimitBill[]): CarLimitPage => ({ bills });
const with37 = (enteredIn: string | null): CarOnBill => ({
  ...answered,
  counts: [{ period: '2026-10', line: '37', amount: '40000000.00', enteredIn }],
});
const LATER = ['2026-09', '2026-10', '2026-11'];

export const CAR_ASKED = page(bill);
/** The period is over, the return can be filed; two cars, and a note. */
export const CAR_SEVERAL = page({
  ...bill,
  ended: true,
  later: LATER,
  severalLines: true,
  notes: '100000000.00',
  lines: [
    { ...line, quantity: 2, net: '4200000000.00', vat: '420000000.00' },
    {
      ...line,
      line: 'row-2',
      item: 'Pickup truck with a long name, for the sample warehouse',
      net: '1700000000.00',
      vat: '170000000.00',
    },
  ],
});
export const CAR_ENDED = page({ ...bill, ended: true, later: LATER });
export const CAR_ANSWERED = page({ ...bill, car: answered });
/** Filed with VAT to pay: more is due for its own month. */
export const CAR_LATE = page({
  ...bill,
  ended: true,
  car: {
    ...answered,
    filed: true,
    counts: [{ ...answered.counts[0], late: true }],
  },
});
/** Answered before the return was filed; the period is over now. */
export const CAR_OVER = page({
  ...bill,
  ended: true,
  later: LATER,
  car: answered,
});
export const CAR_NO_LIMIT = page({
  ...bill,
  car: {
    ...answered,
    amount: '0.00',
    counts: [],
    cars: [{ ...answered.cars[0], answer: 'transportTourismHotel' }],
  },
});
export const CAR_AGAIN = page({
  ...bill,
  car: { ...answered, askAgain: true },
});
export const CAR_IN_37 = page({
  ...bill,
  ended: true,
  later: LATER,
  car: with37(null),
});
/** The return with [37] can be filed by now, and nobody said if it has it. */
export const CAR_37_UNSAID = page({
  ...bill,
  ended: true,
  later: [...LATER, '2026-12'],
  unsaid37: { period: '2026-10', amount: '40000000.00' },
  car: with37(null),
});
/** On a later return than the one of [37]. */
export const CAR_37_BEFORE = page({
  ...bill,
  here: false,
  lines: [],
  ended: true,
  later: LATER,
  car: with37(null),
});
export const CAR_37_ENTERED = page({
  ...bill,
  ended: true,
  later: LATER,
  car: with37('2026-10'),
});
/** Two amounts, in [37] of two returns. */
export const CAR_37_TWICE = page({
  ...bill,
  ended: true,
  later: LATER,
  car: {
    ...with37('2026-10'),
    amount: '60000000.00',
    counts: [
      ...with37('2026-10').counts,
      {
        period: '2026-11',
        line: '37',
        amount: '20000000.00',
        enteredIn: '2026-11',
      },
    ],
  },
});
export const CAR_SPLIT = page({
  ...bill,
  ended: true,
  later: LATER,
  car: { ...answered, counts: [], open: '40000000.00' },
});
/** On the return of a debit note of a later period. */
export const CAR_NOTE = page({
  ...bill,
  here: false,
  lines: [],
  ended: true,
  later: LATER,
  car: {
    ...answered,
    notes: {
      documents: [
        { note: 'PINV-1077', net: '200000000.00', vat: '20000000.00' },
      ],
      left: null,
      back: '0.00',
      most: '20000000.00',
    },
  },
});
export const CAR_OWED = page({ ...bill, owed: true });
