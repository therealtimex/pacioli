import { h } from 'vue';
import CoopCharterCard from '../../src/components/CoopCharterCard.vue';
import { COOP, EMPTY, RULES } from '../sample/cooperative';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'coop-charter-card',
  title: 'Cooperative charter',
  group: 'Setup',
  source: 'CoopCharterCard.vue',
  about:
    'task k113 (issue 113 C7): a Vietnamese cooperative’s charter in Settings: the rules in force (funds, the share paid out by use, how income from others is paid out, how use is measured, the lowest share of business with members), the changes with Withdraw on the latest, and the owner’s form for the whole set from a day.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Rules in force, two changes',
      render: () => h(CoopCharterCard, { cooperative: COOP, owner: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Record a change',
      focus: '[data-test=coop-charter-open]',
      render: () => h(CoopCharterCard, { cooperative: COOP, owner: true }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No rules yet',
      render: () => h(CoopCharterCard, { cooperative: EMPTY, owner: true }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Not the owner: no forms',
      render: () => h(CoopCharterCard, { cooperative: COOP, owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long fund name and account',
      render: () =>
        h(CoopCharterCard, {
          cooperative: {
            ...COOP,
            charter: {
              ...COOP.charter,
              inForce: {
                ...RULES,
                funds: [
                  {
                    ...RULES.funds[0],
                    name: `${LONG_WORD} ${LONG_WORD}`,
                    account: `418-01 - ${LONG_WORD}`,
                  },
                ],
                decidedBy: LONG_WORD,
              },
            },
          },
          owner: true,
        }),
    },
  ],
  notApplicable: {
    loading:
      'Shown once Settings has loaded; the page shows a skeleton until then.',
    error:
      'A refused write is the form’s alert, shown once the owner sends it.',
  },
});
