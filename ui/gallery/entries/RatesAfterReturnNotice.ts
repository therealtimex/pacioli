import { h } from 'vue';
import RatesAfterReturnNotice from '../../src/components/RatesAfterReturnNotice.vue';
import { as, SIGNED_IN } from '../as';
import { RATES_AFTER_RETURN } from '../sample/ratesAfterReturn';
import { defineEntry } from '../types';

const show =
  (lang?: 'vi' | 'pl', list = RATES_AFTER_RETURN) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(RatesAfterReturnNotice, { list })
    );

export default defineEntry({
  id: 'rates-after-return-notice',
  title: 'A VND rate changed after a VAT return was recorded',
  group: 'Document',
  source: 'RatesAfterReturnNotice.vue',
  about:
    'Month end: which recorded VAT return to open, or what two returns both have (issue 470). It stops nothing.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    {
      id: 'one',
      kind: 'other',
      label: 'Only one',
      render: show(undefined, RATES_AFTER_RETURN.slice(0, 1)),
    },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
