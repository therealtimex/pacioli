import { h } from 'vue';
import RejectedInBatch from '../../src/components/RejectedInBatch.vue';
import type { Batch } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type Rejected = NonNullable<Batch['rejectedBefore']>;
const one = (n: number, more = {}): Rejected['documents'][number] => ({
  schemaName: 'SalesInvoice',
  name: `SINV-100${n}`,
  id: `APR-100${n}`,
  at: `2026-12-1${n}T03:20:00.000Z`,
  by: 'Demo Approver',
  byKind: 'human',
  reason: 'The customer has to agree first.',
  asked: 'The March delivery.',
  changed: {},
  ...more,
});
const two = [
  one(1, { as: 'SINV-0990' }),
  one(2, {
    changed: { date: { was: '2026-12-01', now: '2026-12-10' } },
  }),
];
const shown = (
  documents: Rejected['documents'],
  lang: 'en' | 'vi' | 'pl' = 'en',
  count = documents.length
) =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(RejectedInBatch, { rejected: { count, documents } })
  );

export default defineEntry({
  id: 'rejected-in-batch',
  title: 'Documents of a batch that were rejected before',
  group: 'Document',
  source: 'RejectedInBatch.vue',
  about:
    'Issue 383. On a batch: which of its documents were rejected before, by whom, when and why, and what changed since; those that are as they were then come first. The name jumps to the document in the batch. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One like a rejected one, one corrected',
      render: () => shown(two),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'More than the page lists',
      render: () => shown(two, 'en', 23),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => shown(two, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: () => shown(two, 'pl', 23),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word (wraps at 390)',
      render: () => shown([one(1, { reason: LONG_WORD, as: LONG_WORD })]),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every link does.',
    disabled: 'Nothing here can be switched off.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
