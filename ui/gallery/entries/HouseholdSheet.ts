import { h } from 'vue';
import HouseholdSheet from '../../src/components/HouseholdSheet.vue';
import type { HouseholdView } from '../../src/lib/household';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';
import {
  HOUSEHOLD_CROSSED,
  HOUSEHOLD_NEAR,
  HOUSEHOLD_NO_YEAR,
  HOUSEHOLD_S2A,
} from '../sample/household';

const sheet = (view: HouseholdView) => h(HouseholdSheet, { h: view });

/** A long, unbroken description and large amounts (they wrap). */
const LONG: HouseholdView = {
  ...HOUSEHOLD_CROSSED,
  cash: { ...HOUSEHOLD_CROSSED.cash, in: '987654321098765.00' },
  book: {
    ...HOUSEHOLD_CROSSED.book,
    sections: [
      {
        ...HOUSEHOLD_CROSSED.book.sections[0],
        rows: [
          {
            kind: 'entry',
            cells: {
              postingDate: '2026-11-20',
              description: `Bán hàng ${LONG_WORD}`,
              amount: '987654321098765.00',
            },
          },
          ...HOUSEHOLD_CROSSED.book.sections[0].rows,
        ],
      },
    ],
  },
};

/**
 * Task ga9 (Product/UX ga9 answer 1 §6): S2a with invoice numbers and
 * amounts in the billions, the widest a household's book row gets: cards
 * below 480 px, a table from 480 px, nothing split or scrolled sideways.
 */
let invoice = 1000;
const INVOICED: HouseholdView = {
  ...HOUSEHOLD_S2A,
  book: {
    ...HOUSEHOLD_S2A.book,
    sections: HOUSEHOLD_S2A.book.sections.map((s) => ({
      ...s,
      rows: s.rows.map((r) =>
        r.kind === 'entry'
          ? {
              ...r,
              cells: {
                ...r.cells,
                voucherNo: `SINV-${++invoice}`,
                amount: '1234567890.00',
              },
            }
          : r
      ),
    })),
  },
};

/**
 * Task ga9 (Product/UX ga9 answer 3): a voucher number wider than any card
 * (65 characters, synthetic). Below 480 px, and in the measured cards from
 * 480 px, only it wraps inside its card; every number that fits stays whole.
 */
const LONG_VOUCHER: HouseholdView = {
  ...INVOICED,
  book: {
    ...INVOICED.book,
    sections: INVOICED.book.sections.map((s, i) =>
      i === 0
        ? {
            ...s,
            rows: s.rows.map((r, j) =>
              j === s.rows.findIndex((x) => x.kind === 'entry')
                ? {
                    ...r,
                    cells: {
                      ...r.cells,
                      voucherNo: `SINV-${'0123456789'.repeat(6)}`,
                    },
                  }
                : r
            ),
          }
        : s
    ),
  },
};

export default defineEntry({
  id: 'household-sheet',
  title: 'Household business page',
  group: 'Statements',
  source: 'HouseholdSheet.vue',
  about:
    'A Vietnamese household business’s page (issue 112): money in and out, the revenue for the year against the 1-billion threshold (Decree 141/2026) with its status and Pacioli’s 80% warning, the e-invoice duty in words once over it, the tax status, and the tax status’s revenue book (S1a-HKD or S2a-HKD; with none, the revenue lines and why).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Near the threshold (80%), not subject to tax',
      render: () => sheet(HOUSEHOLD_NEAR),
    },
    {
      id: 'crossed',
      kind: 'other',
      label:
        'Over the threshold since 15 November: the duty in words; no tax status set',
      render: () => sheet(HOUSEHOLD_CROSSED),
    },
    {
      id: 's2a',
      kind: 'other',
      label:
        '% of revenue from 15 November: S2a-HKD by business line, no sector group chosen yet, the change said',
      render: () => sheet(HOUSEHOLD_S2A),
    },
    {
      id: 'invoiced',
      kind: 'other',
      label:
        'S2a with invoice numbers and amounts in the billions: cards below 480 px, a table from 480 px (task ga9)',
      render: () => sheet(INVOICED),
    },
    {
      id: 'invoiced-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => sheet(INVOICED)),
    },
    {
      id: 'long-voucher',
      kind: 'long',
      label:
        'A voucher number wider than its card: only it wraps, inside the card; the others stay whole (task ga9)',
      render: () => sheet(LONG_VOUCHER),
    },
    {
      id: 'long-voucher-vi',
      kind: 'long',
      label: 'The same in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => sheet(LONG_VOUCHER)),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'A year the threshold table lacks; no revenue in the period',
      render: () => sheet(HOUSEHOLD_NO_YEAR),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken description and large amounts (they wrap)',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    focus:
      'Nothing to focus but the page’s PDF button, which is the page’s, not the sheet’s.',
    disabled: 'Nothing to act on.',
    loading: 'Shown once the page has read the view, never on its own.',
    error:
      'The page says what is wrong above the sheet; a book that does not tie shows its difference in the sheet.',
  },
});
