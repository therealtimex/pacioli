import { h } from 'vue';
import AccountingBookSheet from '../../src/components/AccountingBookSheet.vue';
import type { AccountingBook } from '../../src/lib/accountingBooks';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  S12_DIFFERS,
  S12_TIES,
  S13_FOREIGN,
  S2B_DNSN,
  S2B_DNSN_TT132,
  s12Long,
} from '../sample/accountingBooks';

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
      id: 'micro',
      kind: 'other',
      label:
        'A micro-enterprise’s S2b-DNSN (Circular 58/2026, costs by kind), group 4, 2027 (ui r149, issue 116)',
      render: () => sheet(S2B_DNSN),
    },
    {
      id: 'micro-tt132',
      kind: 'other',
      label:
        'The same book over a fiscal year still on Circular 132 (began before 1 July 2026): the figures, with its note above (ui r149)',
      render: () => sheet(S2B_DNSN_TT132),
    },
    {
      id: 'foreign',
      kind: 'other',
      label:
        'S13-DNN (issue 204): debts in USD, each row in USD and in đồng with its rate; an advance read from the bank line, a revaluation in đồng only, and a party whose rows keep no USD (named by the checks)',
      render: () => sheet(S13_FOREIGN),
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
