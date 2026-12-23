import { h } from 'vue';
import RefundCheckAbove from '../../src/components/RefundCheckAbove.vue';
import { LONG_WORD } from '../demo';
import { check, tieCheck } from '../refundChecks';
import { defineEntry } from '../types';

const one = { name: 'PAY-1011', refundChecks: [check()] };
const many = Array.from({ length: 12 }, (_, i) => ({
  name: `PAY-${1011 + i}`,
  refundChecks: [check({ party: `Customer ${i + 1}` })],
}));

export default defineEntry({
  id: 'refund-check-above',
  title: 'Refund check, above the decision',
  group: 'Document',
  source: 'RefundCheckAbove.vue',
  about:
    'Directly above the decision (issue 317): that there is a refund to check, with a jump to it. In a batch, one jump for each document, in a list of bounded height.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An approval',
      render: () => h(RefundCheckAbove, { documents: [one] }),
    },
    {
      id: 'batch-one',
      kind: 'other',
      label: 'A batch with one refund to check',
      render: () =>
        h(RefundCheckAbove, {
          documents: [one, { name: 'JV-1001', refundChecks: [tieCheck()] }],
          batch: true,
        }),
    },
    {
      id: 'batch-many',
      kind: 'other',
      label: 'A batch with twelve',
      render: () => h(RefundCheckAbove, { documents: many, batch: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the jump',
      render: () => h(RefundCheckAbove, { documents: [one] }),
      focus: '[data-test="refund-above-jump"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name',
      render: () =>
        h(RefundCheckAbove, {
          documents: [
            { name: 'PAY-1011', refundChecks: [check({ party: LONG_WORD })] },
          ],
          batch: true,
        }),
    },
  ],
  notApplicable: {
    disabled: 'The jump always works.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
