import { h } from 'vue';
import RestrictionCard from '../../src/components/RestrictionCard.vue';
import type { DonorRestriction } from '../../src/lib/restrictions';
import { LONG_SENTENCE, LONG_WORD } from '../demo';
import { defineEntry } from '../types';

/** Synthetic: a festival society's grant for next year's festival (#90). */
export const GRANT: DonorRestriction = {
  name: 'Next year’s festival',
  purpose: 'Stage, sound and artists for the 2027 festival',
  kind: 'Purpose',
  availableFrom: null,
  donor: 'Riverside Arts Foundation',
  disabled: false,
  contributed: '5000.00',
  released: '1200.00',
  other: '0.00',
  left: '3800.00',
  due: false,
  pendingReleases: { count: 1, amount: '400.00' },
  entries: [
    {
      entry: 'JV-2001',
      date: '2026-03-02',
      kind: 'contribution',
      amount: '5000.00',
    },
    {
      entry: 'JV-2007',
      date: '2026-10-15',
      kind: 'release',
      amount: '1200.00',
    },
  ],
};
const PLEDGE: DonorRestriction = {
  ...GRANT,
  name: 'Lantern parade 2027',
  purpose: 'For use in 2027',
  kind: 'Time',
  availableFrom: '2026-12-01',
  donor: null,
  contributed: '750.00',
  released: '0.00',
  left: '750.00',
  due: true,
  pendingReleases: { count: 0, amount: '0.00' },
  entries: [],
};

const card = (r: DonorRestriction) =>
  h(RestrictionCard, { restriction: r, currency: 'USD' });

export default defineEntry({
  id: 'restriction-card',
  title: 'Donor restriction',
  group: 'Statements',
  source: 'RestrictionCard.vue',
  about:
    'One donor restriction (#90): its purpose or time, received, released, other and left, a due time restriction, the releases waiting for approval, and Release when something is left.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A purpose restriction, a release waiting',
      render: () => card(GRANT),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Release',
      focus: '[data-test=restriction-release]',
      render: () => card(GRANT),
    },
    {
      id: 'due',
      kind: 'other',
      label: 'A time restriction, due, no donor named',
      render: () => card(PLEDGE),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Retired, or fully released: no Release',
      render: () =>
        card({
          ...GRANT,
          disabled: true,
          released: '5000.00',
          left: '0.00',
          pendingReleases: { count: 0, amount: '0.00' },
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and purpose, large figures',
      render: () =>
        card({
          ...GRANT,
          name: `${LONG_WORD} ${LONG_WORD}`,
          purpose: LONG_SENTENCE,
          donor: LONG_WORD,
          contributed: '123456789012.00',
          released: '98765432109.99',
          left: '24691356902.01',
        }),
    },
  ],
  notApplicable: {
    loading:
      'shown once the restrictions have loaded; the page shows a skeleton until then',
    error:
      'no error of its own: a refused read is the page’s alert, a refused release the form’s',
  },
});
