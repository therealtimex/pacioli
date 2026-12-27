import { h } from 'vue';
import type { NoteOnList } from '../../../agent-tools/viewTypes';
import NoteTotalsNotice from '../../src/components/NoteTotalsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

const note = (state: NoteOnList['state'], i: number): NoteOnList => ({
  schemaName: 'SalesInvoice',
  note: `SINV-10${i}`,
  invoice: `SINV-9${i}`,
  party: 'Sample Customer',
  date: '2025-12-01',
  currency: 'INR',
  state,
  paper: '100.00',
  right: '118.00',
  difference: '18.00',
  change: state === 'mended' ? 'more' : null,
  invoiceShort: null,
  account: 'Rounded Off',
  balanceOff: state === 'toCorrect' ? '218.00' : null,
  raisesBalance: state === 'toCorrect',
  words: '',
  left: null,
  clearedBefore: [],
  entry: null,
});
const notice = (state: NoteOnList['state'], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered(
      {
        noteTotals: () => ({ notes: [note(state, 1), note(state, 2)] }),
      },
      () => h(NoteTotalsNotice)
    )
  );

export default defineEntry({
  id: 'note-totals-notice',
  title: 'Notes from Frappe Books with a wrong total',
  group: 'Document',
  source: 'NoteTotalsNotice.vue',
  about:
    'On the owner’s Home while a credit or debit note from Frappe Books has a wrong total that nobody answered yet (issue 413), with the way to the page. It reads the list by itself: with none, and where the read fails, it shows nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Balances may be wrong',
      render: () => notice('toCorrect'),
    },
    {
      id: 'mended',
      kind: 'other',
      label: 'Put right when the file was opened',
      render: () => notice('mended'),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice('toCorrect', 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    long: 'One count and one sentence; the page lists the notes.',
    loading: 'Until the list is there it shows nothing: the page doesn’t wait.',
    error: 'Where the read fails it shows nothing.',
  },
});
