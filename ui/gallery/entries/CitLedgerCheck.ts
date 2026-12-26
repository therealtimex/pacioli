import { h } from 'vue';
import CitLedgerCheck from '../../src/components/CitLedgerCheck.vue';
import { CIT_USD_LEDGER } from '../sample/citVnd';
import { defineEntry } from '../types';
const render = () =>
  h(CitLedgerCheck, { ledger: CIT_USD_LEDGER, currency: 'USD' });
const row = (name: string, amount: string, side: 'debit' | 'credit') => ({
  schemaName: 'JournalEntry',
  name,
  date: '2026-10-15',
  amount,
  side,
});
/** Issue 400: what isn't counted, with why, and a payment that came back. */
const leftOut = {
  ...CIT_USD_LEDGER,
  ties: false,
  payments: CIT_USD_LEDGER.payments.map((p) => ({
    ...p,
    takenBack: [{ name: 'JV-SAMPLE-1009', date: '2026-04-20', amount: '100' }],
  })),
  differences: [
    { ...row('JV-SAMPLE-1005', '40', 'debit'), reason: 'contractors' },
    {
      ...row('JV-SAMPLE-1006', '20', 'debit'),
      reason: 'against',
      accounts: ['711 - Thu nhập khác'],
      part: true,
    },
    { ...row('JV-SAMPLE-1007', '100', 'debit'), reason: 'opening' },
    { ...row('JV-SAMPLE-1008', '30', 'credit'), reason: 'notSetAside' },
  ],
};
export default defineEntry({
  id: 'cit-ledger-check',
  title: 'CitLedgerCheck',
  group: 'Statements',
  source: 'CitLedgerCheck.vue',
  about:
    'Document-based VND CIT preview with the books-currency check kept separate.',
  states: [
    { id: 'default', kind: 'default', label: 'USD books', render },
    {
      id: 'left-out',
      kind: 'other',
      label: 'Entries that aren’t counted, with the reason',
      render: () =>
        h(CitLedgerCheck, { ledger: leftOut, currency: 'USD', choose: 'here' }),
    },
    { id: 'focus', kind: 'focus', label: 'Keyboard focus', focus: 'a', render },
    {
      id: 'long',
      kind: 'long',
      label: 'Source details and linked documents',
      render,
    },
  ],
  notApplicable: {
    disabled: 'Read-only figures.',
    loading: 'The page loads the preview.',
    error: 'The page handles refusal before showing figures.',
  },
});
