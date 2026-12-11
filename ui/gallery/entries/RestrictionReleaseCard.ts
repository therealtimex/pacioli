import { h } from 'vue';
import RestrictionReleaseCard from '../../src/components/RestrictionReleaseCard.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const RELEASE = {
  restriction: "Children's stage program (sample)",
  amount: '1000.00',
  date: '2026-08-31',
  leftNow: '3000.00',
  leftAfter: '2000.00',
  otherPending: { count: 0, amount: '0.00', moreThanLeftAfter: false },
};
const card = (extra: Record<string, unknown> = {}) =>
  h(RestrictionReleaseCard, {
    release: { ...RELEASE, ...extra },
    currency: 'USD',
  });

export default defineEntry({
  id: 'restriction-release-card',
  title: 'A release, on its approval page',
  group: 'Document',
  source: 'RestrictionReleaseCard.vue',
  about:
    "A donor restriction's release (#90) says what it does: what is left now and after, the move between the classes of net assets, the other releases waiting, and when together they come to more than is left.",
  states: [
    { id: 'default', kind: 'default', label: 'Alone', render: () => card() },
    {
      id: 'others',
      kind: 'default',
      label: 'Two others waiting',
      render: () =>
        card({
          otherPending: {
            count: 2,
            amount: '800.00',
            moreThanLeftAfter: false,
          },
        }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Together more than is left after',
      render: () =>
        card({
          otherPending: {
            count: 1,
            amount: '2500.00',
            moreThanLeftAfter: true,
          },
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long restriction name',
      render: () => card({ restriction: `${LONG_WORD} ${LONG_WORD}` }),
    },
  ],
  notApplicable: {
    focus: 'nothing in it takes focus',
    disabled: 'it only reads; nothing to switch off',
    loading: 'it comes with the approval, read once',
  },
});
