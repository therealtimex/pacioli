import { h } from 'vue';
import CountsAsPaidLine from '../../src/components/CountsAsPaidLine.vue';
import type { CountsAsPaid } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { COUNTS_AS_PAID, COUNTS_WITH_TAX } from '../sample/countsAsPaid';
import { defineEntry } from '../types';

const show = (countsAsPaid: CountsAsPaid, name?: string) => () =>
  as(SIGNED_IN.vnOwner, () =>
    h(CountsAsPaidLine, { countsAsPaid, name, schemaName: 'JournalEntry' })
  );

export default defineEntry({
  id: 'counts-as-paid-line',
  title: 'One invoice that counts as paid in full',
  group: 'Document',
  source: 'CountsAsPaidLine.vue',
  about:
    'One payment or entry of the notice that an invoice counts as paid in full (issue 420): the rest that is rounding, and each tax that an entry without money moves too.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One payment',
      render: show(COUNTS_AS_PAID),
    },
    {
      id: 'tax',
      kind: 'long',
      label: 'One of a batch that moves tax too',
      render: show(COUNTS_WITH_TAX, 'JV-1201'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
