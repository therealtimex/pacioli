import { h } from 'vue';
import type { VNodeChild } from 'vue';
import LaterYearRates from '../../src/components/LaterYearRates.vue';
import type { CantPost } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type Facts = NonNullable<CantPost['facts']>;
/** The entries with the rates, the newest first: one a month. */
const facts = (why: string, count: number, invoice = 'SINV-1001'): Facts => ({
  why,
  invoice,
  date: '2026-12-20',
  rates: Array.from({ length: count }, (_, i) => ({
    name: `JV-${1060 + count - i}`,
    date: `2027-${String(count - i).padStart(2, '0')}-28`,
  })),
});
/**
 * As the Vietnamese sample company's owner sees it, in the row of CantPostNow
 * that it is always in: that one breaks long words.
 */
const shown = (f: Facts, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h('div', { class: 'break-words' }, h(LaterYearRates, { facts: f }))
  );

export default defineEntry({
  id: 'later-year-rates',
  title: 'Rates of a later year on the invoice',
  group: 'Document',
  source: 'LaterYearRates.vue',
  about:
    'Why a payment dated before exchange rates of a later financial year can’t be posted, and what to do (issue 453). Shown in “Can’t be posted now”.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'What to cancel, in this order, and what then',
      render: shown(facts('laterYearRates', 2)),
    },
    {
      id: 'twelve',
      kind: 'other',
      label: 'More than two entries: folded',
      render: shown(facts('laterYearRates', 12)),
    },
    {
      id: 'closed',
      kind: 'other',
      label: 'That year is closed: cancel nothing',
      render: shown(facts('laterYearClosed', 2)),
    },
    {
      id: 'paid',
      kind: 'other',
      label: 'Paid after those rates: cancel nothing',
      render: shown(facts('laterYearPaid', 2)),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Vietnamese, and an invoice with a long number',
      alone: true,
      render: shown(facts('laterYearRates', 2, LONG_WORD), 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its links and its fold use the shared focus style.',
    disabled: 'Nothing that can be disabled.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
