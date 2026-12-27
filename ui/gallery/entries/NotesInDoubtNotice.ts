import { h } from 'vue';
import type { NotesInDoubt } from '../../../agent-tools/viewTypes';
import NotesInDoubtNotice from '../../src/components/NotesInDoubtNotice.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const doubt = (count: number): NotesInDoubt => ({
  notes: Array.from({ length: count }, (_, i) => ({
    schemaName: 'SalesInvoice',
    note: `SINV-${1001 + i}`,
    party: `Sample Customer ${i + 1}`,
    state: 'toCorrect',
    words: '',
  })),
  note: '',
});
const notice = (count: number, list = false, lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(NotesInDoubtNotice, { doubt: doubt(count), list })
  );

export default defineEntry({
  id: 'notes-in-doubt-notice',
  title: 'A balance that may be wrong',
  group: 'Document',
  source: 'NotesInDoubtNotice.vue',
  about:
    'Above a party’s statement, and above the overdue list, while a credit or debit note from Frappe Books makes the balance doubtful (issue 413). Everybody who sees the balance sees it; only the owner has the way to the page that settles it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One note, at one balance',
      render: () => notice(1),
    },
    {
      id: 'list',
      kind: 'long',
      label: 'Several, above a list of balances',
      render: () => notice(6, true),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice(1, false, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    loading: 'It comes with the balance, which has its own loading state.',
    error: 'Where the balance can’t be read there is nothing to doubt.',
  },
});
