import { h } from 'vue';
import CoopMembersCard from '../../src/components/CoopMembersCard.vue';
import { COOP, EMPTY } from '../sample/cooperative';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

export default defineEntry({
  id: 'coop-members-card',
  title: 'Cooperative members',
  group: 'Setup',
  source: 'CoopMembersCard.vue',
  about:
    'task k113 (issue 113 C7): a Vietnamese cooperative’s members in Settings: each member’s kind, since when, capital and share; who left; capital contributed; the changes with Withdraw on each member’s latest; Admit, Change kind and Record leaving for the owner.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two members, one left',
      render: () => h(CoopMembersCard, { cooperative: COOP, owner: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Admit a member',
      focus: '[data-test=coop-members-admit]',
      render: () => h(CoopMembersCard, { cooperative: COOP, owner: true }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No members yet',
      render: () => h(CoopMembersCard, { cooperative: EMPTY, owner: true }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Not the owner: no forms',
      render: () => h(CoopMembersCard, { cooperative: COOP, owner: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long member name, large capital',
      render: () =>
        h(CoopMembersCard, {
          cooperative: {
            ...COOP,
            members: {
              ...COOP.members,
              members: [
                {
                  ...COOP.members.members[0],
                  party: LONG_WORD,
                  capital: '123456789012.00',
                  capitalPercent: '99.99%',
                },
              ],
              left: [
                {
                  party: LONG_WORD,
                  lastDay: '2026-06-30',
                  words: '',
                  capital: '98765432109.00',
                  capitalPercent: '0.01%',
                },
              ],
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
