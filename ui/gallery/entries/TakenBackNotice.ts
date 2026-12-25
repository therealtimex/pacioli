import { h } from 'vue';
import TakenBackNotice from '../../src/components/TakenBackNotice.vue';
import type { Batch } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

type LeftOut = NonNullable<Batch['leftOut']>;
const sale = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1002',
  why: 'overruled' as const,
  by: 'APR-1009',
};
const paid = {
  schemaName: 'Payment',
  name: 'PAY-1004',
  why: 'waitsFor' as const,
  on: 'SINV-1002',
};
/** Like one that a person rejected; approved by a Delegate. */
const again = { ...sale, name: 'SINV-1008', as: 'SINV-1002' };
const entry = { ...sale, schemaName: 'JournalEntry', name: 'JV-1003' };
const shown = (
  documents: LeftOut['documents'],
  more: Partial<LeftOut> = {},
  lang: 'en' | 'vi' | 'pl' = 'en'
) =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(TakenBackNotice, {
      batch: {
        leftOut: { count: documents.length, documents, ...more },
      } as Batch,
    })
  );

export default defineEntry({
  id: 'taken-back-notice',
  title: 'An approved batch of which something was taken back',
  group: 'Document',
  source: 'TakenBackNotice.vue',
  about:
    'Issue 383. On an approved batch when a later rejection took back some of it: which documents aren’t posted and why, and whether the others still are. With a journal entry among them, nothing of the batch posts. Display only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An invoice and its payment; the others post',
      render: () => shown([sale, paid]),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'A journal entry: nothing posts',
      render: () => shown([entry], { nothingPosts: true }),
    },
    {
      id: 'held',
      kind: 'other',
      label: 'A journal entry, and three others that stay out because of it',
      render: () =>
        shown([entry], {
          nothingPosts: true,
          alsoHeld: { entry: 'JV-1003', count: 3 },
        }),
    },
    {
      id: 'held-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        shown(
          [entry],
          { nothingPosts: true, alsoHeld: { entry: 'JV-1003', count: 3 } },
          'vi'
        ),
    },
    {
      id: 'held-pl',
      kind: 'other',
      label: 'The same, in Polish',
      render: () =>
        shown(
          [entry],
          { nothingPosts: true, alsoHeld: { entry: 'JV-1003', count: 3 } },
          'pl'
        ),
    },
    {
      id: 'again',
      kind: 'other',
      label: 'Like one that a person rejected',
      render: () => shown([again]),
    },
    {
      id: 'again-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => shown([again], {}, 'vi'),
    },
    {
      id: 'again-pl',
      kind: 'other',
      label: 'The same, in Polish',
      render: () => shown([again], {}, 'pl'),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'More than the page lists',
      render: () => shown([sale, paid], { count: 23 }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => shown([sale, paid], {}, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: () => shown([sale, paid], { nothingPosts: true }, 'pl'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name (wraps at 390)',
      render: () =>
        shown([
          { ...sale, name: LONG_WORD },
          { ...again, as: LONG_WORD },
        ]),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every link does.',
    disabled: 'Nothing here can be switched off.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
