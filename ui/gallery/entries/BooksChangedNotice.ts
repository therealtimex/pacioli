import { h } from 'vue';
import BooksChangedNotice from '../../src/components/BooksChangedNotice.vue';
import type { BooksCheckView, ChangedOutside } from '../../src/lib/booksCheck';
import { as, SIGNED_IN } from '../as';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

const doc = (
  name: string,
  date: string,
  more: Partial<ChangedOutside> = {}
): ChangedOutside => ({
  schemaName: 'JournalEntry',
  name,
  date,
  first: date,
  what: ['changed'],
  rows: ['ledger'],
  since: '2026-03-10T08:05:00.000Z',
  ...more,
});
const FOUND: BooksCheckView = {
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
  running: false,
  checkedAt: '2026-03-10T08:05:00.000Z',
  failedAt: null,
  lastClean: '2026-03-09T08:12:00.000Z',
  foundAt: '2026-03-10T08:05:00.000Z',
  count: 3,
  basics: 0,
  unnamed: false,
  documents: [
    doc('PINV-1007', '2026-02-18'),
    doc('JV-1012', '2026-02-02', { now: '2026-01-28', first: '2026-01-28' }),
    doc('SINV-1003', '2026-01-20', { what: ['backAgain'] }),
  ],
  months: ['2026-01', '2026-02'],
  undated: false,
  other: [],
  end: { since: null, findings: [] },
  interrupted: false,
  seen: '0123456789abcdef',
};
const OFF: BooksCheckView = {
  ...FOUND,
  state: 'off',
  acts: [
    {
      what: 'off',
      at: '2026-03-01T09:30:00.000Z',
      by: 'Sam Lee (sample owner)',
      reason: 'Moving to another computer (sample)',
      documents: 0,
      named: [],
    },
    ...FOUND.acts,
  ],
  count: 0,
  documents: [],
  months: [],
};
const notice = (
  view: BooksCheckView,
  {
    who = 'owner',
    lang,
    ...props
  }: {
    who?: 'owner' | 'viewer';
    lang?: 'vi' | 'pl';
    home?: boolean;
    upTo?: string;
  } = {}
) =>
  as({ ...SIGNED_IN[who], lang }, () =>
    answered({ booksChanged: { booksCheck: view } }, () =>
      h(BooksChangedNotice, props)
    )
  );

export default defineEntry({
  id: 'books-changed-notice',
  title: 'Something was changed outside Pacioli',
  group: 'Setup',
  source: 'BooksChangedNotice.vue',
  about:
    'Issue 361. On Home, on Month end, the returns and the statements while a change that Pacioli didn’t make is open: how many documents, their months and when it was last compared. A return or a statement names only what is dated by its last day. It goes when the owner accepts the change on the page Changes outside Pacioli, not when they open it. On Home it also says that the record was turned off, since when, by whom and why. It says nothing in a company without any of it, nor where the read fails.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On Home: three documents',
      render: () => notice(FOUND, { home: true }),
    },
    {
      id: 'until',
      kind: 'other',
      label: 'On a return for January: only what concerns it',
      render: () => notice(FOUND, { upTo: '2026-01-31' }),
    },
    {
      id: 'record',
      kind: 'other',
      label: 'The record itself was taken out',
      render: () =>
        notice(
          {
            ...FOUND,
            count: 0,
            documents: [],
            months: [],
            other: ['recordGone'],
          },
          { home: true }
        ),
    },
    {
      id: 'older',
      kind: 'other',
      label: 'An older company file in its place: on every return',
      render: () =>
        notice(
          {
            ...FOUND,
            count: 0,
            documents: [],
            months: [],
            other: ['lastMissing'],
            end: {
              since: '2026-01-05T07:30:00.000Z',
              findings: [
                {
                  kind: 'lastMissing',
                  from: '2026-01-03T16:40:00.000Z',
                  until: '2026-03-09T17:25:00.000Z',
                  seen: '2026-03-10T08:05:00.000Z',
                },
              ],
            },
          },
          { upTo: '2025-12-31' }
        ),
    },
    {
      id: 'back',
      kind: 'other',
      label: 'The newer company file is there again: what may be missing now',
      render: () =>
        notice(
          {
            ...FOUND,
            count: 0,
            documents: [],
            months: [],
            other: ['lastMissing'],
            end: {
              since: '2026-01-05T07:30:00.000Z',
              findings: [
                {
                  kind: 'lastMissing',
                  from: '2026-01-03T16:40:00.000Z',
                  until: '2026-03-09T17:25:00.000Z',
                  seen: '2026-03-10T08:05:00.000Z',
                  back: '2026-03-10T10:15:00.000Z',
                },
              ],
            },
          },
          { home: true }
        ),
    },
    {
      id: 'off',
      kind: 'other',
      label: 'On Home: the owner turned the record off',
      render: () => notice(OFF, { home: true }),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'For somebody who may only look: the list too',
      render: () => notice(FOUND, { who: 'viewer' }),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice(FOUND, { home: true, lang: 'vi' }),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    long: 'The last twelve months; the page lists the documents.',
    loading:
      'Until the answer is there it shows nothing: the page doesn’t wait.',
    error: 'Where the read fails it shows nothing.',
  },
});
