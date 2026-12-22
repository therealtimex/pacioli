import { h } from 'vue';
import MemberAgreementNotice from '../../src/components/MemberAgreementNotice.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const PARTY = 'Thành viên A (sample)';
const note = (
  props: Partial<InstanceType<typeof MemberAgreementNotice>['$props']>
) =>
  h(MemberAgreementNotice, {
    party: PARTY,
    date: '2026-05-10',
    agreement: null,
    ...props,
  });

export default defineEntry({
  id: 'member-agreement-notice',
  title: 'A sale to a member, and the agreement it counts under',
  group: 'Document',
  source: 'MemberAgreementNotice.vue',
  about:
    'Issue 265: a cooperative’s sale to a member counts as business with members only under a written agreement. Whoever approves the sale sees the agreement that covers its day, or that none is recorded. A journal entry’s income for members follows the same rule, and may not say who it is from. Approve stays.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'None recorded for that day',
      render: () => note({}),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'In a batch: the sale it is about',
      render: () => note({ name: 'SINV-1001' }),
    },
    {
      id: 'agreement',
      kind: 'other',
      label: 'An agreement that still stands',
      render: () => note({ agreement: { began: '2026-01-01', ended: null } }),
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'An agreement with a last day',
      render: () =>
        note({ agreement: { began: '2026-01-01', ended: '2026-12-31' } }),
    },
    {
      id: 'returned',
      kind: 'other',
      label: 'A credit note, and none recorded for its sale’s day',
      render: () => note({ original: 'SINV-1001' }),
    },
    {
      id: 'nothing',
      kind: 'other',
      label: 'The owner said nothing is in writing that year',
      render: () => note({ nothingIn: '2026' }),
    },
    {
      id: 'income',
      kind: 'other',
      label: 'A journal entry’s income, under an agreement',
      render: () =>
        note({
          income: 'party',
          agreement: { began: '2026-01-01', ended: null },
        }),
    },
    {
      id: 'nobody',
      kind: 'other',
      label: 'A journal entry’s income that names no member',
      render: () => note({ income: 'nobody', party: '' }),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'A journal entry’s income with several parties, in a batch',
      render: () =>
        note({
          income: 'several',
          party: `${PARTY}, Khách X (sample)`,
          name: 'JV-1001',
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: () => note({ party: LONG_WORD, name: 'SINV-1001' }),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes the focus.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the approval, never on its own.',
    error: 'It comes with the approval, never on its own.',
  },
});
