import { h } from 'vue';
import TaxChosenNote from '../../src/components/TaxChosenNote.vue';
import type { TaxChosen } from '../../src/lib/view';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const line: TaxChosen = {
  line: 1,
  row: 'row-1',
  item: 'Green tea',
  itemTax: 'VAT-10-OUT',
  tax: 'VAT-10-IN',
  from: 'counterpart',
  note: '',
};
const note = (chosen: TaxChosen[], schemaName = 'PurchaseInvoice') =>
  h(TaxChosenNote, { chosen, schemaName });

export default defineEntry({
  id: 'tax-chosen-note',
  title: 'A tax Pacioli chose',
  group: 'Document',
  source: 'TaxChosenNote.vue',
  about:
    'Issue 256: on an invoice drafted from a receipt or a shipment, a line whose item has the other side’s tax: which template Pacioli used instead, and what to check it against. On the approval, in a batch and on the draft’s own page. Not part of what is signed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A bill',
      render: () => note([line]),
    },
    {
      id: 'sale',
      kind: 'other',
      label: 'A sale',
      render: () =>
        note(
          [{ ...line, itemTax: 'VAT-10-IN', tax: 'VAT-10-OUT' }],
          'SalesInvoice'
        ),
    },
    {
      id: 'order',
      kind: 'other',
      label: 'From orders: the order’s tax, and its counterpart',
      render: () =>
        note([
          {
            ...line,
            tax: 'VAT-8-IN',
            from: 'order',
            order: 'PO-1001',
            orderTax: 'VAT-8-IN',
          },
          {
            ...line,
            line: 2,
            row: 'row-2',
            tax: 'VAT-8-IN',
            from: 'orderCounterpart',
            order: 'PO-1001',
            orderTax: 'VAT-8-OUT',
          },
        ]),
    },
    {
      id: 'ten',
      kind: 'other',
      label: 'A bill with ten such lines',
      render: () =>
        note(
          Array.from({ length: 10 }, (_, i) => ({
            ...line,
            line: i + 1,
            row: `row-${i + 1}`,
            item: `Green tea, box ${i + 1}`,
          }))
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name (wraps at 390)',
      render: () => note([{ ...line, item: LONG_WORD }]),
    },
  ],
  notApplicable: {
    focus: 'Lines of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error:
      'No record, or one that can’t be read, shows no note; the page shows its own errors.',
  },
});
