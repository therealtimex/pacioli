import { h } from 'vue';
import AccountingBookList from '../../src/components/AccountingBookList.vue';
import type { BookSummary } from '../../src/lib/accountingBooks';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  BOOK_LIST,
  BOOK_LIST_ONE_NOT_APPLYING,
} from '../sample/accountingBooks';

const list = (books: BookSummary[]) =>
  h(AccountingBookList, {
    books,
    query: { from: '2026-01-01', to: '2026-12-31' },
  });

export default defineEntry({
  id: 'accounting-book-list',
  title: 'Accounting books: the list',
  group: 'Statements',
  source: 'AccountingBookList.vue',
  about:
    'Circular 133’s seven accounting books (issue 108), as the server lists them: each by its form code and Vietnamese name, the name in the reader’s language, and one line saying what it is; a book that doesn’t apply is shown, not opened.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The seven books',
      render: () => list(BOOK_LIST),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'A book’s link, focused',
      render: () => list(BOOK_LIST),
      focus: '[data-test="book-open"]',
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A book that doesn’t apply to the company (not a link)',
      render: () => list(BOOK_LIST_ONE_NOT_APPLYING),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken book name (it wraps)',
      render: () =>
        list(
          BOOK_LIST.map((b, i) =>
            i ? b : { ...b, name: { local: LONG_WORD, en: LONG_WORD } }
          )
        ),
    },
  ],
  notApplicable: {
    loading: 'The page shows its skeleton until the list is read, never this.',
    error: 'The page says the view’s refusal above where the list would be.',
  },
});
