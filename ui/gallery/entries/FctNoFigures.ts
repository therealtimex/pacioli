import { h } from 'vue';
import FctNoFigures from '../../src/components/FctNoFigures.vue';
import type { FctUnlinked } from '../../src/lib/fctReturn';
import { LONG_WORD } from '../demo';
import {
  apart,
  apartTwo,
  LINK_ENTRIES,
  LOST,
  unrecorded,
} from '../fctReturnSample';
import { defineEntry } from '../types';

const show = (of: FctUnlinked) => () =>
  h(FctNoFigures, {
    of,
    due: 'The form and the tax for this payment are both due by 2026-08-24.',
  });

export default defineEntry({
  id: 'fct-no-figures',
  title: 'Contractor tax return: a payment without figures yet',
  group: 'Statements',
  source: 'FctNoFigures.vue',
  about:
    'On one payment’s contractor tax return (issue 109), when the price includes the taxes and the books don’t say which tax is this payment’s: when it is due, the entries involved, then the accountant, then how to see the figures here.',
  states: [
    {
      id: 'linkable',
      kind: 'other',
      label:
        'Two entries can be linked: step 2 leads to the question; one shared entry can’t',
      render: () =>
        h(FctNoFigures, {
          of: apartTwo,
          due: 'The form and the tax for this payment are both due by 2026-08-24.',
          owner: true,
          offered: LINK_ENTRIES,
        }),
    },
    {
      id: 'linkable-approver',
      kind: 'other',
      label: 'The same, for an approver who isn’t the owner',
      render: () =>
        h(FctNoFigures, {
          of: apartTwo,
          due: 'The form and the tax for this payment are both due by 2026-08-24.',
          owner: false,
          offered: LINK_ENTRIES,
        }),
    },
    {
      id: 'stale',
      kind: 'other',
      label: 'A saved link no longer holds: said first, with why',
      render: () =>
        h(FctNoFigures, {
          // JV-1019 was cancelled: no longer among the tax entries.
          of: {
            ...apartTwo,
            withholdings: apartTwo.withholdings.filter(
              (w) => w.name !== 'JV-1019'
            ),
          },
          due: 'The form and the tax for this payment are both due by 2026-08-24.',
          owner: true,
          offered: LINK_ENTRIES.slice(1),
          stale: LOST.taxLinks!.stale,
        }),
    },
    {
      id: 'default',
      kind: 'default',
      label: 'The tax is in an entry of its own',
      render: show(apart),
    },
    {
      id: 'unrecorded',
      kind: 'other',
      label: 'No tax recorded this month, and the books are closed',
      render: show(unrecorded),
    },
    {
      id: 'by-month',
      kind: 'other',
      label: 'The company declares by month: nothing to ask or cancel',
      render: () =>
        h(FctNoFigures, {
          of: apart,
          due: 'The company declares by month, so this payment goes on the return for August 2026, due by 2026-09-21.',
          month: { period: '2026-08', name: 'August 2026' },
        }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the payment',
      focus: '[data-test=fct-no-figures] a',
      render: show(apart),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: show({ ...apart, party: `${LONG_WORD} (sample)` }),
    },
  ],
  notApplicable: {
    disabled: 'Links only.',
    loading: 'It comes with the return.',
    error: 'It comes with the return.',
  },
});
