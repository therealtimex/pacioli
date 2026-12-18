import { h } from 'vue';
import PointsSpentCard from '../../src/components/PointsSpentCard.vue';
import { defineEntry } from '../types';

const ONE = { sale: 'SINV-1003', points: 90, value: '0.90' };
const card = (
  extra: Record<string, unknown> = {},
  props: Record<string, unknown> = {}
) =>
  h(PointsSpentCard, {
    spent: { sale: 'SINV-1001', done: false, usedOn: [ONE], ...extra } as never,
    currency: 'USD',
    ...props,
  });

export default defineEntry({
  id: 'points-spent-card',
  title: 'Loyalty points later sales have used',
  group: 'Document',
  source: 'PointsSpentCard.vue',
  about:
    'A sale is cancelled, or its goods come back, after later sales used the points it gave (issue 197): which sales, how many points and what they were worth. A warning on the approval and in a batch; said plainly on the document’s own page once it has happened. It never stops an approval.',
  notApplicable: {
    focus: 'Words only: nothing in it takes focus.',
    disabled: 'Words only: it warns and never stops an approval.',
    loading: 'Shown with the approval, batch or document, never on its own.',
    error: 'It is itself the warning; the page shows its own errors.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Asked to cancel the sale',
      render: () => card({}, { cancels: true }),
    },
    {
      id: 'return',
      kind: 'default',
      label: 'Goods come back, two later sales, one value not known',
      render: () =>
        card({
          usedOn: [ONE, { sale: 'SINV-1004', points: 1, value: null }],
        }),
    },
    {
      id: 'batch',
      kind: 'default',
      label: 'In a batch: judged in the order it posts',
      render: () => card({}, { batch: true }),
    },
    {
      id: 'page',
      kind: 'default',
      label: 'On the cancelled sale’s own page',
      render: () => card({ done: true }, { cancels: true, page: true }),
    },
    {
      id: 'page-return',
      kind: 'default',
      label: 'On the posted credit note’s own page',
      render: () => card({ done: true }, { page: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A large amount in a long list',
      render: () =>
        card(
          {
            usedOn: Array.from({ length: 6 }, (_, i) => ({
              sale: `SINV-100${i + 3}`,
              points: 123456789,
              value: '1234567890.00',
            })),
          },
          { cancels: true }
        ),
    },
  ],
});
