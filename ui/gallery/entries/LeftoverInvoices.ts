import { h } from 'vue';
import LeftoverInvoices from '../../src/components/LeftoverInvoices.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { LEFTOVER_SALES } from '../sample/householdTax';

const notice = (invoices: string[]) =>
  h(LeftoverInvoices, {
    words: LEFTOVER_SALES.words.en,
    schemaName: 'SalesInvoice',
    invoices,
  });

export default defineEntry({
  id: 'leftover-invoices',
  title: 'Invoices with a discount that was never charged',
  group: 'Document',
  source: 'LeftoverInvoices.vue',
  about:
    'On the VAT invoice lists, and on a household’s tax and return, before the figures (issue 388): invoices from Frappe Books whose total is right, but not their sums at each VAT rate or line of business. No figure is changed; each invoice opens.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A few invoices',
      render: () => notice(LEFTOVER_SALES.invoices),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Many: the links wrap',
      render: () =>
        notice(Array.from({ length: 24 }, (_, i) => `SINV-${1004 + i * 7}`)),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken name (it wraps)',
      render: () => notice([LONG_WORD]),
    },
  ],
  notApplicable: {
    focus: 'Only links, which the browser marks.',
    disabled: 'Nothing to act on.',
    loading: 'Shown once the page has read its figures.',
    error: 'The page says its own errors.',
  },
});
