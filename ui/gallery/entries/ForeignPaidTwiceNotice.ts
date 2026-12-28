import { h } from 'vue';
import ForeignPaidTwiceNotice from '../../src/components/ForeignPaidTwiceNotice.vue';
import { as, SIGNED_IN } from '../as';
import { A_LITTLE_TOO_MUCH, PAID_TWICE } from '../sample/foreignPaidTwice';
import { defineEntry } from '../types';

const show =
  (lang?: 'vi' | 'pl', list = PAID_TWICE, onInvoice = false) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(ForeignPaidTwiceNotice, { list, onInvoice })
    );

export default defineEntry({
  id: 'foreign-paid-twice-notice',
  title: 'Foreign invoices that may have been paid twice',
  group: 'Document',
  source: 'ForeignPaidTwiceNotice.vue',
  about:
    'Month end: invoices in another currency that Frappe Books recorded a payment on and that were then paid in Pacioli too, for more than they come to (issue 432). It says what to check, and stops nothing.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    {
      id: 'on-invoice',
      kind: 'other',
      label: 'On the invoice’s own page',
      render: show(
        undefined,
        { count: 1, invoices: [PAID_TWICE.invoices[1]] },
        true
      ),
    },
    {
      id: 'little',
      kind: 'other',
      label: 'There, a little too much: only a note',
      render: show(undefined, A_LITTLE_TOO_MUCH, true),
    },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
