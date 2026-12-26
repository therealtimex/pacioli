import { h } from 'vue';
import CitRowNotes from '../../src/components/CitRowNotes.vue';
import type { TaxLedgerRow } from '../../src/lib/pitReturn';
import { defineEntry } from '../types';

const row = (more: Partial<TaxLedgerRow>): TaxLedgerRow => ({
  schemaName: 'JournalEntry',
  name: 'JV-SAMPLE-1005',
  date: '2026-10-15',
  amount: '5000000',
  side: 'debit',
  ...more,
});
const back = (name: string) => ({
  name,
  date: '2026-10-20',
  amount: '1000000',
});
const show = (more: Partial<TaxLedgerRow>, choose?: 'here' | number) => () =>
  h('p', { class: 'text-sm' }, [
    'JV-SAMPLE-1005',
    h(CitRowNotes, {
      row: row(more),
      money: (v: string) => `${Number(v).toLocaleString('en-US')} VND`,
      choose,
    }),
  ]);
const asks = show({ reason: 'contractors' }, 'here');

export default defineEntry({
  id: 'cit-row-notes',
  title: 'CitRowNotes',
  group: 'Statements',
  source: 'CitRowNotes.vue',
  about:
    'After an entry in the ledger check of corporate tax: why it isn’t counted and what came back of it, each entry linked, and the way to the owner’s choice.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Money that came back',
      render: show({ takenBack: [back('JV-SAMPLE-1009')] }),
    },
    {
      id: 'asks',
      kind: 'other',
      label: 'The owner says whose tax it was, on this page',
      render: asks,
    },
    {
      id: 'asks-there',
      kind: 'other',
      label: 'The same, on the quarters page',
      render: show({ reason: 'contractors' }, 2026),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: 'a',
      render: asks,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Several accounts, and money back twice',
      render: show({
        reason: 'against',
        accounts: ['711 - Thu nhập khác', '3388 - Phải trả, phải nộp khác'],
        takenBack: [back('JV-SAMPLE-1009'), back('JV-SAMPLE-1010')],
      }),
    },
  ],
  notApplicable: {
    disabled: 'Read-only words.',
    loading: 'The page loads the check.',
    error: 'The page handles refusal before showing figures.',
  },
});
