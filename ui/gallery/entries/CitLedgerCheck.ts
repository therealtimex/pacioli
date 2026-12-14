import { h } from 'vue';
import CitLedgerCheck from '../../src/components/CitLedgerCheck.vue';
import { CIT_USD_LEDGER } from '../sample/citVnd';
import { defineEntry } from '../types';
const render = () =>
  h(CitLedgerCheck, { ledger: CIT_USD_LEDGER, currency: 'USD' });
export default defineEntry({
  id: 'cit-ledger-check',
  title: 'CitLedgerCheck',
  group: 'Statements',
  source: 'CitLedgerCheck.vue',
  about:
    'Document-based VND CIT preview with the books-currency check kept separate.',
  states: [
    { id: 'default', kind: 'default', label: 'USD books', render },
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
