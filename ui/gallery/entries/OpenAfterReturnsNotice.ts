import { h } from 'vue';
import OpenAfterReturnsNotice from '../../src/components/OpenAfterReturnsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { OPEN_AFTER_RETURNS } from '../sample/openAfterReturns';
import { defineEntry } from '../types';

const show = (lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(OpenAfterReturnsNotice, { list: OPEN_AFTER_RETURNS, currency: 'VND' })
  );

export default defineEntry({
  id: 'open-after-returns-notice',
  title: 'An amount left after goods went back to the supplier',
  group: 'Document',
  source: 'OpenAfterReturnsNotice.vue',
  about:
    'Receipts that have the same goods at several prices, some of which went back to the supplier. All is billed and credited, and an amount is still open on goods received, not yet invoiced. Month end names each receipt with its amount, then says once what to do.',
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
