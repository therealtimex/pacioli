import { h } from 'vue';
import KeepsCostNote from '../../src/components/KeepsCostNote.vue';
import type { KeepsCostRow } from '../../src/lib/view';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const SHIPMENT: KeepsCostRow = {
  schemaName: 'Shipment',
  name: 'SHPM-1002',
  date: '2026-03-05',
  cost: '400.00',
  why: 'INVOICED',
  invoices: ['SINV-1004'],
};
const note = (
  rows: Partial<KeepsCostRow>[],
  props: Record<string, unknown> = {}
) =>
  h(KeepsCostNote, {
    rows: rows.map((r) => ({ ...SHIPMENT, ...r })),
    schemaName: 'PurchaseReceipt',
    name: 'PREC-1003',
    currency: 'USD',
    ...props,
  });
const till = (i: number): Partial<KeepsCostRow> => ({
  name: `SHPM-${1010 + i}`,
  cost: '40.00',
  why: 'TILL_SALE',
});

export default defineEntry({
  id: 'keeps-cost-note',
  title: 'Later documents that keep their cost',
  group: 'Document',
  source: 'KeepsCostNote.vue',
  about:
    'A request to cancel a stock document, when later documents keep a cost that counted it (issue 281): which ones, what they cost, why they stay, and that a journal entry isn’t the way to correct it. It never stops an approval.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One invoiced shipment',
      render: () => note([{}]),
    },
    {
      id: 'reasons',
      kind: 'other',
      label: 'Each reason',
      render: () =>
        note([
          {
            schemaName: 'StockMovement',
            name: 'SMOV-1010',
            why: 'USED_BY',
            by: 'Shipment SHPM-1002',
          },
          {},
          {
            name: 'SHPM-1005',
            why: 'CAME_THROUGH',
            by: 'StockMovement SMOV-1010',
          },
          { name: 'SHPM-1006', why: 'RETURNED' },
          { name: 'SHPM-1007', why: 'CLOSED', lockDate: '2026-02-28' },
          {
            name: 'SHPM-1008',
            why: 'BILL_STANDS',
            by: 'PurchaseInvoice PINV-1004',
          },
        ]),
    },
    {
      id: 'went-out',
      kind: 'other',
      label: 'The cancelled document took goods out',
      render: () =>
        note([{ cost: '700.00', why: 'GOODS_WENT_OUT' }], {
          schemaName: 'Shipment',
          name: 'SHPM-1001',
        }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Till sales, more than are listed',
      render: () =>
        note(
          Array.from({ length: 100 }, (_, i) => till(i)),
          { count: 240 }
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long numbers (wraps at 390)',
      render: () =>
        note([
          { name: LONG_WORD, cost: '1234567890.00', invoices: [LONG_WORD] },
        ]),
    },
  ],
  notApplicable: {
    focus: 'Its one button is the base Button, which shows focus.',
    disabled: 'It warns and never stops an approval.',
    loading: 'Shown with the approval, never on its own.',
    error: 'It is itself the warning; the page shows its own errors.',
  },
});
