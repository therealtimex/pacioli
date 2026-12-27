import { h } from 'vue';
import CompanyFileGroup from '../../src/components/CompanyFileGroup.vue';
import type { CompanyFileView } from '../../src/lib/companyCopy';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 376: "This company file", in Settings. */
const BOOKS: CompanyFileView = {
  companyCopy: null,
  mark: null,
  passkeys: false,
  booksNeedNewKeys: false,
  wasCopy: null,
  leaves: null,
};
const COPY: CompanyFileView = {
  companyCopy: { id: '7bd2', name: 'Test copy', documents: 'read' },
  mark: {
    id: '7bd2',
    name: 'Test copy',
    reason: 'To try the year-end entries (sample)',
    by: 'Sam Lee (sample owner)',
    at: '2026-12-24T08:05:00.000Z',
    documents: 'read',
  },
  passkeys: false,
  booksNeedNewKeys: false,
  wasCopy: null,
  leaves: {
    posted: 12,
    lastDate: '2026-12-23',
    onTheirWay: 2,
    einvoicing: true,
  },
};
const WAITS: CompanyFileView = {
  ...COPY,
  companyCopy: { ...COPY.companyCopy!, waitsFor: 'keys' },
  mark: { ...COPY.mark!, documents: 'try' },
};
const doc = (schemaName: string, name: string, date: string, how = {}) => ({
  schemaName,
  name,
  date,
  posted: true,
  cancelled: false,
  ...how,
});
const WAS: CompanyFileView = {
  ...BOOKS,
  wasCopy: {
    until: '2026-12-24T08:05:00.000Z',
    count: 62,
    documents: [
      doc('SalesInvoice', 'SINV-1042', '2026-12-23'),
      doc('Payment', 'PAY-1017', '2026-12-22', {
        posted: false,
        cancelled: true,
      }),
      doc('JournalEntry', 'JV-1008', '2026-12-20', { cancelled: true }),
      ...Array.from({ length: 59 }, (_, i) =>
        doc('SalesInvoice', `SINV-${1041 - i}`, '2026-12-19')
      ),
    ],
    onHome: true,
  },
};
const open = (undecided: 'copyInBooksPlace' | 'placeUnreadable') => ({
  ...COPY,
  companyCopy: { ...COPY.companyCopy!, undecided },
});
const UNMARKED: CompanyFileView = {
  ...BOOKS,
  companyCopy: {
    id: null,
    name: null,
    documents: 'read',
    undecided: 'booksInCopyPlace',
    before: { id: '7bd2', name: 'Test copy' },
  },
};
const B = (x: string) => `[data-test=company-file-${x}]`;
const REASON: [string, string] = ['#company-file-reason', 'A trial (sample)'];
const group =
  (
    view: CompanyFileView,
    act: (string | [string, string])[] = [],
    o: { a?: Answers; lang?: 'vi' | 'pl' } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered({ companyFile: view, ...o.a }, () =>
        steps(act, () => h(CompanyFileGroup))
      )
    );

export default defineEntry({
  id: 'company-file-group',
  title: 'Settings: this company file',
  group: 'Setup',
  source: 'CompanyFileGroup.vue',
  about:
    'Whether this company file is the books or a copy (issue 376), the owner’s to say. A copy sends nothing; it is read only, or documents can be tried in it once it has keys of its own, made here and shown once. A file that doesn’t fit its place comes first in Settings, with both answers and none recommended. Every act needs a reason and is recorded.',
  states: [
    { id: 'default', kind: 'default', label: 'A copy', render: group(COPY) },
    { id: 'books', kind: 'other', label: 'The books', render: group(BOOKS) },
    {
      id: 'was-copy',
      kind: 'other',
      label: 'The books, a copy before: what was posted then',
      render: group(WAS),
    },
    {
      id: 'was-copy-vietnamese',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: group(WAS, [], { lang: 'vi' }),
    },
    {
      id: 'waits-keys',
      kind: 'other',
      label: 'To try documents, new keys are the next step',
      render: group(WAITS),
    },
    {
      id: 'decide',
      kind: 'other',
      label: 'A copy where the books were',
      render: group(open('copyInBooksPlace')),
    },
    {
      id: 'decide-unmarked',
      kind: 'other',
      label: 'An unmarked file where a copy was',
      render: group(UNMARKED),
    },
    {
      id: 'unreadable',
      kind: 'other',
      label: 'The note can’t be read: no choice',
      render: group(open('placeUnreadable')),
    },
    {
      id: 'mark',
      kind: 'other',
      label: 'Marking the file',
      alone: true,
      render: group(BOOKS, [B('mark')]),
    },
    {
      id: 'mark-passkeys',
      kind: 'disabled',
      label: 'Marking it with passkeys: read only alone',
      alone: true,
      render: group({ ...BOOKS, passkeys: true }, [B('mark')]),
    },
    {
      id: 'unmark',
      kind: 'other',
      label: 'Taking the mark off: what is left',
      alone: true,
      render: group(COPY, [B('books')]),
    },
    {
      id: 'keys',
      kind: 'other',
      label: 'The new keys, shown once',
      alone: true,
      render: group(WAITS, [B('new-keys'), REASON, B('send')], {
        a: {
          newCopyKeys: {
            ...WAITS,
            companyCopy: { ...COPY.companyCopy!, documents: 'try' },
            approverToken: 'sample-owner-key-0001',
            agentToken: 'sample-agent-key-0001',
          },
        },
      }),
    },
    {
      id: 'older-books',
      kind: 'other',
      label: 'Older books where a copy was: e-invoices on their way are held',
      alone: true,
      render: group(
        {
          ...UNMARKED,
          leaves: {
            posted: 0,
            lastDate: null,
            onTheirWay: 2,
            einvoicing: true,
          },
        },
        [B('books')]
      ),
    },
    {
      id: 'books-keys-before',
      kind: 'other',
      label: 'Made the books: a copy knows the keys',
      alone: true,
      render: group({ ...UNMARKED, booksNeedNewKeys: true }, [B('books')]),
    },
    {
      id: 'books-keys',
      kind: 'other',
      label: 'The books’ new keys, shown once',
      alone: true,
      render: group(
        { ...COPY, booksNeedNewKeys: true },
        [B('books'), REASON, B('send')],
        {
          a: {
            companyFileAct: {
              ...BOOKS,
              approverToken: 'sample-owner-key-0002',
              agentToken: 'sample-agent-key-0002',
            },
          },
        }
      ),
    },
    {
      id: 'books-by-hand',
      kind: 'disabled',
      label: 'With passkeys, the keys are replaced by hand first',
      render: group({ ...UNMARKED, passkeys: true, booksNeedNewKeys: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Mark as a copy, focused',
      focus: B('mark'),
      render: group(BOOKS),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading',
      render: group(BOOKS, [], { a: { companyFile: WAITING } }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It couldn’t be read',
      render: group(BOOKS, [], {
        a: { companyFile: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and reason, in Polish',
      render: group(
        {
          ...COPY,
          mark: {
            ...COPY.mark!,
            name: 'KopiaKsiągDoPróbnegoZamknięciaRokuObrotowego2026ZWariantemB1',
            reason: 'Próba zamknięcia roku '.repeat(12).trim(),
          },
        },
        [],
        { lang: 'pl' }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, the owner decides',
      render: group(UNMARKED, [], { lang: 'vi' }),
    },
  ],
});
