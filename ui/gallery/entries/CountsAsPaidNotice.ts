import { h } from 'vue';
import CountsAsPaidNotice from '../../src/components/CountsAsPaidNotice.vue';
import type { CountsAsPaid } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import {
  COUNT_MANY,
  COUNTS_AS_PAID,
  COUNTS_WITH_TAX,
} from '../sample/countsAsPaid';
import { defineEntry } from '../types';

const show =
  (
    documents: {
      schemaName?: string;
      name?: string;
      countsAsPaid: CountsAsPaid;
    }[],
    lang?: 'vi' | 'pl'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(CountsAsPaidNotice, { documents })
    );

export default defineEntry({
  id: 'counts-as-paid-notice',
  title: 'An invoice that counts as paid in full',
  group: 'Document',
  source: 'CountsAsPaidNotice.vue',
  about:
    'An invoice of an old company file is open by less than the bank can move, and the nearest whole amount pays it in full (issue 420). A plain fact above the decision on an approval or a batch, and on the draft’s own page.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One payment',
      render: show([{ countsAsPaid: COUNTS_AS_PAID }]),
    },
    {
      id: 'tax',
      kind: 'long',
      label: 'An entry without money that moves tax too',
      render: show([{ countsAsPaid: COUNTS_WITH_TAX }]),
    },
    {
      id: 'batch',
      kind: 'long',
      label: 'A batch',
      render: show(COUNT_MANY),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show([{ countsAsPaid: COUNTS_WITH_TAX }], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show([{ countsAsPaid: COUNTS_WITH_TAX }], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
