import { h } from 'vue';
import CoopMembersRegister from '../../src/components/CoopMembersRegister.vue';
import type { CoopRegister } from '../../src/lib/cooperative';
import { COOP, EMPTY } from '../sample/cooperative';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const ACCOUNT = '4111-01 - Vốn góp của thành viên';
const view = (register: CoopRegister, owner: boolean) =>
  h(CoopMembersRegister, {
    register,
    asOf: COOP.asOf,
    currency: 'VND',
    membersCapitalAccount: ACCOUNT,
    owner,
  });

/** 24 synthetic members: the filter (from 21) and "Show all" (over 12). */
const MANY: CoopRegister = {
  ...COOP.members,
  members: Array.from({ length: 24 }, (_, i) => ({
    ...COOP.members.members[i % 2],
    party: `Thành viên mẫu ${String(i + 1).padStart(2, '0')}`,
    capital: '2000000.00',
    capitalPercent: '4.17%',
  })),
  capitalContributed: '48000000.00',
  changes: Array.from({ length: 15 }, (_, i) => ({
    ...COOP.members.changes[2],
    change: `AA-${String(100 + i)}`,
    party: `Thành viên mẫu ${String(i + 1).padStart(2, '0')}`,
  })),
};

export default defineEntry({
  id: 'coop-members-register',
  title: 'Cooperative members',
  group: 'Setup',
  source: 'CoopMembersRegister.vue',
  about:
    'task k113 (issue 113 C7; Product/UX S2-1, Q2): a Vietnamese cooperative’s members register on its own page under Lists: each member’s kind, since when, capital and share; capital contributed in the table’s foot; who left; the changes, the latest 12 then Show all, with Withdraw on each member’s latest; Admit above the table, Change kind and Record leaving under the row. A name filter from 21 members.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two members, one left',
      render: () => view(COOP.members, true),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Admit a member',
      focus: '[data-test=coop-members-admit]',
      render: () => view(COOP.members, true),
    },
    {
      id: 'many',
      kind: 'other',
      label: '24 members: the filter, 15 changes: Show all',
      render: () => view(MANY, true),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No members yet',
      render: () => view(EMPTY.members, true),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A viewer: the facts only, no buttons',
      render: () => view(COOP.members, false),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long member name, large capital',
      render: () =>
        view(
          {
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
          true
        ),
    },
  ],
  notApplicable: {
    loading:
      'Shown once the register has loaded; the page shows a skeleton until then.',
    error:
      'A refused withdrawal is its form’s alert; a refused change, the member form’s.',
  },
});
