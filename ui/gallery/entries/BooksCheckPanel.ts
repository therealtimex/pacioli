import { h } from 'vue';
import BooksCheckPanel from '../../src/components/BooksCheckPanel.vue';
import type { BooksCheckPage } from '../../src/lib/booksCheck';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';
import { BASICS } from './BasicsChanged';

/** Issue 361: Changes outside Pacioli, in Settings. */
const NEVER: BooksCheckPage = {
  state: 'never',
  since: null,
  documentsSince: null,
  acts: [],
  running: false,
  checkedAt: null,
  failedAt: null,
  lastClean: null,
  foundAt: null,
  count: 0,
  basics: 0,
  unnamed: false,
  documents: [],
  months: [],
  undated: false,
  other: [],
  end: { since: null, findings: [] },
  interrupted: false,
  seen: '0123456789abcdef',
  needs: '0.4.70',
  lockDate: null,
};
const CLEAN: BooksCheckPage = {
  ...NEVER,
  state: 'on',
  since: '2026-01-03T08:00:00.000Z',
  documentsSince: '2026-01-03T08:00:00.000Z',
  acts: [
    {
      what: 'on',
      at: '2026-01-03T08:00:00.000Z',
      by: 'Sam Lee (sample owner)',
      reason: 'From this year on (sample)',
      documents: 0,
      named: [],
    },
  ],
  checkedAt: '2026-03-09T08:12:00.000Z',
  lastClean: '2026-03-09T08:12:00.000Z',
};
const doc = (
  name: string,
  date: string,
  more: Partial<BooksCheckPage['documents'][number]> = {}
): BooksCheckPage['documents'][number] => ({
  schemaName: 'JournalEntry',
  name,
  date,
  first: date,
  what: ['changed'],
  rows: ['ledger'],
  since: '2026-03-10T08:05:00.000Z',
  without: '2026-03-09T08:12:00.000Z',
  closed: false,
  outOfBalance: null,
  approval: null,
  batch: null,
  ...more,
});
const FOUND: BooksCheckPage = {
  ...CLEAN,
  checkedAt: '2026-03-10T08:05:00.000Z',
  foundAt: '2026-03-10T08:05:00.000Z',
  count: 4,
  basics: 0,
  unnamed: true,
  lockDate: '2026-01-31',
  months: ['2026-01', '2026-02'],
  documents: [
    doc('PINV-1007', '2026-02-18', {
      schemaName: 'PurchaseInvoice',
      rows: ['document', 'lines', 'tax', 'ledger', 'stock'],
      outOfBalance: '1250000.00',
      approval: 'APR-0042',
    }),
    doc('JV-1012', '2026-02-02', {
      now: '2026-01-28',
      first: '2026-01-28',
      closed: true,
    }),
    doc('SINV-1003', '2026-01-20', {
      schemaName: 'SalesInvoice',
      what: ['backAgain'],
      closed: true,
      batch: 'APB-0007',
    }),
    doc('', '2026-01-12', {
      schemaName: null,
      name: null,
      what: ['added'],
      closed: true,
    }),
  ],
};
const OFF: BooksCheckPage = {
  ...CLEAN,
  state: 'off',
  since: null,
  documentsSince: null,
  checkedAt: null,
  lastClean: null,
  acts: [
    {
      what: 'off',
      at: '2026-03-20T09:30:00.000Z',
      by: 'Sam Lee (sample owner)',
      reason: 'Moving to another computer (sample)',
      documents: 0,
      named: [],
    },
    {
      what: 'again',
      at: '2026-03-12T10:00:00.000Z',
      by: 'Sam Lee (sample owner)',
      reason: 'The accountant’s repair of February (sample)',
      documents: 4,
      named: FOUND.documents,
    },
    ...CLEAN.acts,
  ],
};
const missing: BooksCheckPage['end']['findings'][number] = {
  kind: 'lastMissing',
  from: '2026-01-03T16:40:00.000Z',
  until: '2026-03-09T17:25:00.000Z',
  seen: '2026-03-10T08:05:00.000Z',
};
/** The file isn't the one that Pacioli wrote last. */
const ended = (
  of: BooksCheckPage,
  ...findings: BooksCheckPage['end']['findings']
): BooksCheckPage => ({
  ...of,
  foundAt: missing.seen,
  other: findings.map((f) => f.kind),
  end: { since: '2026-01-05T07:30:00.000Z', findings },
});
const page = (v: BooksCheckPage) => ({ booksCheck: v });
const panel = (
  answers: Answers,
  lang?: 'vi' | 'pl',
  then: Parameters<typeof steps>[0] = []
) =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    answered(answers, () => steps(then, () => h(BooksCheckPanel)))
  );
const shows = (v: BooksCheckPage, lang?: 'vi' | 'pl') =>
  panel({ booksCheck: page(v) }, lang);
const test = (name: string) => `[data-test="${name}"]`;

export default defineEntry({
  id: 'books-check-panel',
  title: 'Changes outside Pacioli',
  group: 'Setup',
  source: 'BooksCheckPanel.vue',
  about:
    'Issue 361, the owner’s only: what the last check found that Pacioli didn’t write, and the owner’s acts on the record of documents and ledger rows. The result comes first, with what it doesn’t show beside it; then the documents, what to do, what isn’t noticed at all, and what the owner did before. “Not known” and “not finished” are never said as “nothing found”. Turning on says that the company must not be opened with an older version afterwards and asks for a copy of the data folder first. Accepting names the documents once more, puts nothing back, and is refused when something else was found meanwhile.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Never turned on',
      render: () => shows(NEVER),
    },
    {
      id: 'turn-on',
      kind: 'other',
      label: 'Turning it on: what it does',
      alone: true,
      render: () =>
        panel({ booksCheck: page(NEVER) }, undefined, [
          test('books-check-turn-on'),
        ]),
    },
    {
      id: 'clean',
      kind: 'other',
      label: 'Nothing found, and what that doesn’t show',
      render: () => shows(CLEAN),
    },
    {
      id: 'offer',
      kind: 'other',
      label: 'On since before v0.4.70: the documents are offered',
      render: () => shows({ ...CLEAN, documentsSince: null }),
    },
    {
      id: 'add-documents',
      kind: 'other',
      label: 'Adding the documents: what it does, on a disk with little room',
      alone: true,
      render: () =>
        panel(
          {
            booksCheck: page({
              ...CLEAN,
              documentsSince: null,
              space: { more: 58_000_000, free: 120_000_000 },
            }),
          },
          undefined,
          [test('books-check-add-documents')]
        ),
    },
    {
      id: 'not-yet',
      kind: 'other',
      label: 'On, not compared yet, and the first check runs',
      render: () =>
        shows({ ...CLEAN, checkedAt: null, lastClean: null, running: true }),
    },
    {
      id: 'failed',
      kind: 'other',
      label: 'The last check didn’t end',
      render: () => shows({ ...CLEAN, failedAt: '2026-03-10T08:05:00.000Z' }),
    },
    {
      id: 'found',
      kind: 'long',
      label:
        'Four findings, one moved into a closed month, one that names no document',
      render: () => shows(FOUND),
    },
    {
      id: 'basics',
      kind: 'other',
      label: 'An account, a tax rate, a supplier and a setting, and one entry',
      render: () =>
        shows({
          ...FOUND,
          count: 5,
          basics: 4,
          unnamed: false,
          undated: true,
          documents: [...BASICS, FOUND.documents[0]],
        }),
    },
    {
      id: 'one-part',
      kind: 'other',
      label: 'Only the invoice was changed, and what a payment pays',
      render: () =>
        shows({
          ...FOUND,
          count: 2,
          unnamed: false,
          documents: [
            { ...FOUND.documents[0], rows: ['tax'], outOfBalance: null },
            doc('PAY-1009', '2026-02-20', {
              schemaName: 'Payment',
              what: ['changed', 'missing'],
              rows: ['document', 'lines'],
            }),
          ],
        }),
    },
    {
      id: 'accept',
      kind: 'other',
      label: 'Accepting them: named once more',
      alone: true,
      render: () =>
        panel({ booksCheck: page(FOUND) }, undefined, [
          test('books-check-again'),
        ]),
    },
    {
      id: 'found-more',
      kind: 'other',
      label: 'Refused: something else was found meanwhile',
      render: () =>
        panel(
          {
            booksCheck: page(FOUND),
            booksCheckAct: refused(409, 'CONFLICT', 'Something was found.', {
              reason: 'FOUND_MORE',
            }),
          },
          undefined,
          [
            test('books-check-again'),
            ['#books-check-reason', 'Explained (sample)'],
            test('books-check-send'),
          ]
        ),
    },
    {
      id: 'renamed',
      kind: 'other',
      label: 'Sixty documents of one account, in Vietnamese',
      render: () =>
        shows(
          { ...FOUND, count: 60, account: '6422 - Chi phí quản lý (mẫu)' },
          'vi'
        ),
    },
    {
      id: 'record',
      kind: 'other',
      label: 'The record itself was taken out, in Polish',
      render: () =>
        shows(
          {
            ...FOUND,
            count: 0,
            unnamed: false,
            documents: [],
            other: ['recordGone'],
          },
          'pl'
        ),
    },
    {
      id: 'older',
      kind: 'other',
      label: 'An older company file in its place: the steps, accepting last',
      render: () => shows(ended(CLEAN, missing)),
    },
    {
      id: 'other-way',
      kind: 'other',
      label: 'Perhaps an older file, perhaps changed rows, in Vietnamese',
      render: () => shows(ended(CLEAN, { ...missing, kind: 'otherWay' }), 'vi'),
    },
    {
      id: 'before-record',
      kind: 'other',
      label: 'A file from before the record was on, in Polish',
      render: () =>
        shows(
          ended(NEVER, { ...missing, kind: 'beforeRecord', from: null }),
          'pl'
        ),
    },
    {
      id: 'accept-file',
      kind: 'other',
      label: 'Accepting such a file while the record is off',
      alone: true,
      render: () =>
        panel(
          {
            booksCheck: page(
              ended(NEVER, { ...missing, kind: 'beforeRecord', from: null })
            ),
          },
          undefined,
          [test('books-check-accept')]
        ),
    },
    {
      id: 'back',
      kind: 'other',
      label: 'The newer file is there again, and a note that can’t be read',
      render: () =>
        shows(
          ended(
            CLEAN,
            { ...missing, back: '2026-03-10T10:15:00.000Z' },
            {
              kind: 'noteUnreadable',
              from: null,
              until: null,
              seen: missing.seen,
            }
          )
        ),
    },
    {
      id: 'off',
      kind: 'other',
      label: 'Turned off, with what was done before',
      render: () => shows(OFF),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading',
      render: () => panel({ booksCheck: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'It can’t be read',
      render: () =>
        panel({ booksCheck: refused(500, 'INTERNAL', 'Not read (sample).') }),
    },
  ],
  notApplicable: {
    focus: 'Its buttons and links take focus as everywhere.',
    disabled: 'Compare now is, while a check runs: see “not compared yet”.',
  },
});
