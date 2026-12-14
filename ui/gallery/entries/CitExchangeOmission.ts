import { h } from 'vue';
import CitExchangeOmission from '../../src/components/CitExchangeOmission.vue';
import { CIT_VND_SOURCE } from '../sample/citVnd';
import { defineEntry } from '../types';
const render = () =>
  h(CitExchangeOmission, { rows: CIT_VND_SOURCE.excluded, currency: 'USD' });
export default defineEntry({
  id: 'cit-exchange-omission',
  title: 'CitExchangeOmission',
  group: 'Statements',
  source: 'CitExchangeOmission.vue',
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
