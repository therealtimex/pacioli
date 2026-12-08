import { h } from 'vue';
import RestrictionRelease from '../../src/components/RestrictionRelease.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { GRANT } from './RestrictionCard';

const form = (extra: Record<string, unknown> = {}) =>
  h(RestrictionRelease, {
    restriction: GRANT,
    currency: 'USD',
    date: '2026-12-08',
    // The gallery has no server: a save answers as the core would.
    send: async () => ({ draft: { name: 'JV-2010', amount: '400.00' } }),
    ...extra,
  });

export default defineEntry({
  id: 'restriction-release',
  title: 'Release a donor restriction',
  group: 'Statements',
  source: 'RestrictionRelease.vue',
  about:
    'A release of a donor restriction (#90), saved as a draft that waits for approval; never posted from here. Blank amount: all that is left.',
  states: [
    { id: 'default', kind: 'default', label: 'Empty', render: () => form() },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the amount',
      focus: 'input[inputmode=decimal]',
      render: () => form(),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'More than is left, and no reason',
      render: () =>
        form({
          initialIssues: [
            {
              field: 'amount',
              key: 'restrictions.refusal.RESTRICTION_EXCEEDED',
              params: {
                amount: '4000.00',
                restriction: GRANT.name,
                date: '2026-12-08',
                left: '3800.00',
              },
            },
            { field: 'reason', key: 'restrictions.release.needReason' },
          ],
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long restriction name',
      render: () =>
        form({ restriction: { ...GRANT, name: `${LONG_WORD} ${LONG_WORD}` } }),
    },
  ],
  notApplicable: {
    disabled:
      'offered only while something is left and the restriction is not retired',
    loading:
      'while saving, its fields are disabled and Save shows Saving…, too brief to show',
  },
});
