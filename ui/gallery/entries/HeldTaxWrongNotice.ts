import { h } from 'vue';
import HeldTaxWrongNotice from '../../src/components/HeldTaxWrongNotice.vue';
import { as, SIGNED_IN } from '../as';
import { HELD_WRONG } from '../sample/heldTaxWrong';
import { defineEntry } from '../types';

const show = (lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(HeldTaxWrongNotice, { list: HELD_WRONG, currency: 'VND' })
  );

export default defineEntry({
  id: 'held-tax-wrong-notice',
  title: 'VAT held until payment that payments moved wrongly',
  group: 'Document',
  source: 'HeldTaxWrongNotice.vue',
  about:
    'In Vietnam: invoices paid in full before the update, whose payments moved another amount than the VAT that was held for them. Month end names each one with the right amount and the entry an accountant can make, then says once what to do.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
