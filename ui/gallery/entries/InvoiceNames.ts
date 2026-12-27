import { h } from 'vue';
import InvoiceNames from '../../src/components/InvoiceNames.vue';
import { defineEntry } from '../types';

const show = (count: number) => () =>
  h(InvoiceNames, {
    invoices: Array.from({ length: count }, (_, k) => ({
      schemaName: 'SalesInvoice',
      name: `SINV-${1051 + k}`,
      date: '2026-10-05',
      party: 'Tan Bakery (sample)',
    })),
  });

export default defineEntry({
  id: 'invoice-names',
  title: 'The invoices of a notice, folded',
  group: 'Document',
  source: 'InvoiceNames.vue',
  about:
    'The invoices a notice is about: five links, then a control that shows them all with date and party, and hides them again (issue 133).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'More than five',
      render: show(54),
    },
    { id: 'few', kind: 'other', label: 'Five or fewer', render: show(3) },
  ],
  notApplicable: {
    long: 'Its links wrap; the list of all opens below.',
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It is part of a notice, never on its own.',
    error: 'It is part of a notice, never on its own.',
  },
});
