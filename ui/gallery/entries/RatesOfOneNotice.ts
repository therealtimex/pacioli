import { h } from 'vue';
import RatesOfOneNotice from '../../src/components/RatesOfOneNotice.vue';
import { as, SIGNED_IN } from '../as';
import { MANY_AT_ONE, ONE_AT_ONE } from '../sample/ratesOfOne';
import { defineEntry } from '../types';

const show =
  (list = ONE_AT_ONE, lang?: 'vi' | 'pl') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(RatesOfOneNotice, { list, currency: 'VND' })
    );

export default defineEntry({
  id: 'rates-of-one-notice',
  title: 'Posted in another currency at a rate of 1',
  group: 'Document',
  source: 'RatesOfOneNotice.vue',
  about:
    'Month end: invoices and bills in another currency that were posted at an exchange rate of 1, still open or dated in the month. Right only for two currencies of the same value. It stops nothing.',
  states: [
    { id: 'default', kind: 'default', label: 'One bill', render: show() },
    {
      id: 'many',
      kind: 'long',
      label: 'Eight, one with nothing open',
      render: show(MANY_AT_ONE),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show(MANY_AT_ONE, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(MANY_AT_ONE, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
