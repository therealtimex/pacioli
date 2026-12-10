import { h } from 'vue';
import AccountingBookSheet from '../../src/components/AccountingBookSheet.vue';
import type { AccountingBook } from '../../src/lib/accountingBooks';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { S12_DIFFERS, S12_TIES, s12Long } from '../sample/accountingBooks';

const sheet = (book: AccountingBook) => h(AccountingBookSheet, { book });

export default defineEntry({
  id: 'accounting-book-sheet',
  title: 'Accounting book',
  group: 'Statements',
  source: 'AccountingBookSheet.vue',
  about:
    'One accounting book of Circular 133 (issue 108), S12-DNN here: its own columns, the Vietnamese headings with the reader’s words under them, the letters row, each party’s section with the form’s fixed rows (their words in the reader’s language under them), entries opening their documents, and the book’s self-check (an alert above the book when it doesn’t tie).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'S12-DNN, two customers, the book ties',
      render: () => sheet(S12_TIES),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'An entry’s document link, focused',
      render: () => sheet(S12_TIES),
      focus: '[data-test="book-doc"]',
    },
    {
      id: 'error',
      kind: 'error',
      label:
        'The self-check doesn’t tie: said above the book, and why under it',
      render: () => sheet(S12_DIFFERS),
    },
    {
      id: 'empty',
      kind: 'other',
      label:
        'Nothing in the book for the period: its checks only, no empty table (ui r147)',
      render: () => sheet({ ...S12_TIES, sections: [] }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken party name and large amounts (they wrap)',
      render: () => sheet(s12Long(LONG_WORD)),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to documents.',
    loading: 'Shown once the page has read the book, never on its own.',
  },
});
