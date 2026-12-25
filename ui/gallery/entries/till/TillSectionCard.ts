import { h } from 'vue';
import TillSectionCard from '../../../src/components/till/TillSectionCard.vue';
import { SECTION, USD_NOTES } from '../../sample/till';
import { defineEntry } from '../../types';
import { LONG_WORD } from '../../demo';

export default defineEntry({
  id: 'till-section-card',
  title: 'Till session summary',
  group: 'Till',
  source: 'till/TillSectionCard.vue',
  about:
    'A closed till session on its approval and the batch page (#73): sales and returns, each method, the cash expected and counted, over or short and where it is booked. The page passes the till’s notes (ui r140), so a count by note reads as one.',
  states: [
    {
      id: 'short',
      kind: 'default',
      label: 'On the approval: 0.05 short',
      render: () =>
        h(TillSectionCard, {
          section: SECTION,
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'preview-opening',
      kind: 'other',
      label: 'Before the request, with the opening against the last close',
      render: () =>
        h(TillSectionCard, {
          section: SECTION,
          source: 'preview',
          opening: true,
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'even',
      kind: 'other',
      label: 'Even: counted what was expected',
      render: () =>
        h(TillSectionCard, {
          section: {
            ...SECTION,
            closingCount: [
              ...SECTION.closingCount.filter((c) => c.denomination !== '0.25'),
              { denomination: '0.25', count: 1 },
              { denomination: '0.05', count: 1 },
            ],
            closingTotal: '254.30',
            difference: '0.00',
            overShort: null,
          },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'cash-out-left',
      kind: 'other',
      label:
        'Issue 375: the cash taken out entered on its own, asked for twice with another amount',
      render: () =>
        h(TillSectionCard, {
          section: {
            ...SECTION,
            cashOutLeft: {
              account: 'Owner’s drawings',
              amount: '120.00',
              entry: 'JV-1002',
            },
            cashOutBefore: [
              {
                account: 'Owner’s drawings',
                amount: '150.00',
                at: '2026-06-30T17:05:00.000Z',
              },
              {
                account: 'Petty cash',
                amount: '120.00',
                at: '2026-06-30T17:20:00.000Z',
              },
            ],
          },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'points-back',
      kind: 'other',
      label:
        'Points used and given back (issue 201): a sale paid partly with points, and a return of one',
      render: () =>
        h(TillSectionCard, {
          section: {
            ...SECTION,
            loyaltyRedeemed: { points: 10, amount: '9.09' },
            loyaltyReturned: { points: 5, amount: '4.55' },
          },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'points-return',
      kind: 'other',
      label: 'Short because a return of a sale paid with points was paid back',
      render: () =>
        h(TillSectionCard, {
          section: {
            ...SECTION,
            pointsReturns: [
              {
                invoice: 'SINV-1005',
                returnAgainst: 'SINV-1002',
                paidBack: '0.05',
                tooMuch: '0.01',
                inCash: '0.05',
              },
            ],
          },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'points-return-counted',
      kind: 'other',
      label:
        'Figures from before a return of a sale paid with points was discarded',
      render: () =>
        h(TillSectionCard, {
          section: {
            ...SECTION,
            pointsReturns: [
              {
                invoice: 'SINV-1005',
                returnAgainst: 'SINV-1002',
                paidBack: '0.05',
                tooMuch: '0.01',
                inCash: '0.05',
                stillCounted: true,
              },
            ],
          },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Figures that don’t add up: said, not hidden',
      render: () =>
        h(TillSectionCard, {
          section: { ...SECTION, expectedCash: '260.00' },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long till and cashier name',
      render: () =>
        h(TillSectionCard, {
          section: { ...SECTION, till: LONG_WORD, cashier: LONG_WORD },
          source: 'stored',
          denominations: USD_NOTES,
        }),
    },
  ],
  notApplicable: {
    focus: 'it is read; nothing in it takes focus',
    disabled: 'it is read, not used',
    loading: 'shown with its approval, which loads first',
  },
});
