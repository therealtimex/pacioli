import { h } from 'vue';
import PointsCorrection from '../../src/components/PointsCorrection.vue';
import type { ForeignSale } from '../../src/lib/lists';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 290: one sale of a customer's foreign sales. Made-up figures. */
const SALE: ForeignSale = {
  party: 'Sample Buyer',
  invoice: 'SINV-1001',
  currency: 'VND',
  total: '762000',
  booksTotal: '30.00',
  points: 1524000,
  byRule: 30,
  difference: 1523970,
  used: 0,
  correction: {
    points: -1523970,
    entries: [{ invoice: 'SINV-1001', points: -1523970 }],
    lastDay: '2027-06-27',
  },
};
const LONG: ForeignSale = {
  ...SALE,
  points: 1016000,
  byRule: 20,
  returned: true,
  difference: 1015980,
  used: 599980,
  correction: {
    points: -416000,
    entries: [
      { invoice: 'SINV-1001', points: -923990 },
      { invoice: 'SINV-1002', points: 253995 },
      { invoice: 'SINV-1003', points: 253995 },
    ],
    lastDay: '2027-06-27',
  },
};
const NONE: ForeignSale = {
  ...SALE,
  currency: 'EUR',
  total: '900.00',
  booksTotal: '1080.00',
  points: 0,
  byRule: 1080,
  reason: 'EARNED_NONE',
  difference: null,
  correction: {
    points: 1080,
    entries: [{ invoice: 'SINV-1001', points: 1080 }],
    lastDay: '2020-01-01',
  },
};
const dialog = (sale: ForeignSale, lang?: 'vi') =>
  as({ ...SIGNED_IN.owner, lang }, () => h(PointsCorrection, { sale }));

export default defineEntry({
  id: 'points-correction',
  title: 'Loyalty points: the owner corrects a sale',
  group: 'Lists',
  source: 'PointsCorrection.vue',
  about:
    'Issue 290: the owner corrects the points of one sale in another currency to the program’s rule: the points now, the correction and what is left, then a reason. No number to type. Opened from the sale’s entry on the customer’s points page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Too many points, none used',
      alone: true,
      render: () => dialog(SALE),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'It earned none: the owner says its currency was why; expired',
      alone: true,
      render: () => dialog(NONE),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Some were used, and two returns take part',
      alone: true,
      render: () => dialog(LONG),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: () => dialog(LONG, 'vi'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the reason',
      focus: '#points-correct-reason',
      alone: true,
      render: () => dialog(SALE),
    },
  ],
  notApplicable: {
    disabled:
      'Correct points stays enabled: a missing reason or tick is said at its field.',
    loading:
      'It draws from the page’s own answer: the page shows the wait, and the button its own while sending.',
    error:
      'A refusal comes from the server: it is said in the dialog’s alert (ui/tests/testForeignPoints290).',
  },
});
