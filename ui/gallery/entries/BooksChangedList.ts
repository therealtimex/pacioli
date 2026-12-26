import { h } from 'vue';
import BooksChangedList from '../../src/components/BooksChangedList.vue';
import type { ChangedOutside } from '../../src/lib/booksCheck';
import { as, SIGNED_IN, steps } from '../as';
import { defineEntry } from '../types';

const doc = (
  name: string | null,
  date: string,
  more: Partial<ChangedOutside> = {}
): ChangedOutside => ({
  schemaName: name ? 'JournalEntry' : null,
  name,
  date,
  first: date,
  what: ['changed'],
  rows: ['ledger'],
  since: '2026-03-10T08:05:00.000Z',
  ...more,
});
const DOCUMENTS = [
  doc('JV-1012', '2026-02-02', { now: '2026-01-28', first: '2026-01-28' }),
  doc('JV-1009', '2026-02-01', { now: '', first: '' }),
  doc('SINV-1003', '2026-01-20', {
    schemaName: 'SalesInvoice',
    what: ['missing'],
    rows: ['ledger', 'stock'],
  }),
  doc(null, '2026-01-12', { what: ['added'] }),
];
const list = (count: number, open: boolean, lang?: 'vi' | 'pl') =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    steps(open ? ['[data-test="books-changed-list"] summary'] : [], () =>
      h(BooksChangedList, { documents: DOCUMENTS, count })
    )
  );

export default defineEntry({
  id: 'books-changed-list',
  title: 'Which documents were changed outside Pacioli',
  group: 'Setup',
  source: 'BooksChangedList.vue',
  about:
    'Issue 361. Under a closing that went over open changes, under what the owner accepted, and in the notice for whoever may only look: each document with its dates, what was found and when.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Closed at first',
      render: () => list(4, false),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Open: one moved, one without a date, one that names no document',
      render: () => list(4, true),
    },
    {
      id: 'many',
      kind: 'long',
      label: 'More than are listed, in Vietnamese',
      render: () => list(60, true, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its summary and links take focus as everywhere.',
    disabled: 'It only shows.',
    loading: 'It is drawn with its documents.',
    error: 'It reads nothing itself.',
  },
});
