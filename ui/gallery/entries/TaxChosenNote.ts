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
    'Issues 256 and 261: on an invoice drafted from a receipt, a shipment or an order, a line whose item has the other side’s tax, or another tax than the order: which template Pacioli used, and what to check it against. On the approval, in a batch and on the draft’s own page. Not part of what is signed.',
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
      id: 'order-differs',
      kind: 'other',
      label: 'The order’s tax, not the item’s; and an 8% that had ended',
      render: () =>
        note([
          {
            ...line,
            itemTax: 'VAT-10-IN',
            tax: 'VAT-8-IN',
            from: 'orderDiffers',
            order: 'PO-1001',
            orderTax: 'VAT-8-IN',
          },
          {
            ...line,
            line: 2,
            row: 'row-2',
            itemTax: 'VAT-10-IN',
            from: 'itemCutEnded',
            order: 'PO-1001',
            orderTax: 'VAT-8-IN',
            cut: {
              through: '2026-12-31',
              day: '2027-01-05',
              received: '2027-01-04',
              early: 5,
              units: 10,
            },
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
