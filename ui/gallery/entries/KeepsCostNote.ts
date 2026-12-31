import { h } from 'vue';
import KeepsCostNote from '../../src/components/KeepsCostNote.vue';
import type { KeepsCostRow } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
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
const MISTAKE = { schemaName: 'Shipment', name: 'SHPM-1001' };
const wentOut = (
  name: string,
  went: KeepsCostRow['went'],
  cost: string,
  costWithout?: string,
  off?: string
): Partial<KeepsCostRow> => ({
  schemaName: name.startsWith('SMOV') ? 'StockMovement' : 'Shipment',
  name,
  why: 'GOODS_WENT_OUT',
  went,
  cost,
  ...(off ? { costWithout, off } : {}),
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
        note([wentOut('SHPM-1002', 'SOLD', '700.00', '820.00', '-120.00')], {
          ...MISTAKE,
          off: { sold: '-120.00' },
        }),
    },
    {
      id: 'folded',
      kind: 'other',
      label: 'The same below a warning of its own (issue 440): one press away',
      render: () =>
        note([wentOut('SHPM-1002', 'SOLD', '700.00', '820.00', '-120.00')], {
          ...MISTAKE,
          off: { sold: '-120.00' },
          folds: true,
        }),
    },
    {
      id: 'went-out-each',
      kind: 'other',
      label: 'The same: each kind of document, an amount that isn’t known',
      render: () =>
        note(
          [
            wentOut('SHPM-1002', 'SOLD', '700.00', '640.00', '60.00'),
            wentOut('SHPM-1003', 'SOLD', '700.00', '700.00', '0.00'),
            wentOut('SMOV-1001', 'USED', '70.00', '64.00', '6.00'),
            wentOut('SMOV-1002', 'MOVED', '70.00', '64.00', '6.00'),
            wentOut('SMOV-1003', 'MADE', '70.00', '64.00', '6.00'),
          ],
          MISTAKE
        ),
    },
    {
      id: 'went-out-unknown',
      kind: 'other',
      label: 'The same: Pacioli can’t say the amount, a year that is over',
      render: () =>
        note([wentOut('SHPM-1002', 'SOLD', '700.00')], {
          ...MISTAKE,
          off: { earlier: [{ year: '2025' }] },
        }),
    },
    {
      id: 'went-out-earlier',
      kind: 'other',
      label: 'The same: sales and goods used, some of a year that is over',
      render: () =>
        note(
          [
            wentOut('SHPM-1002', 'SOLD', '700.00', '820.00', '-120.00'),
            wentOut('SMOV-1001', 'USED', '70.00', '82.00', '-12.00'),
          ],
          {
            ...MISTAKE,
            off: {
              sold: '-120.00',
              used: '-12.00',
              earlier: [{ year: '2025', sold: '-120.00', used: '-12.00' }],
            },
          }
        ),
    },
    ...(['vi', 'pl'] as const).map((lang) => ({
      id: `went-out-${lang}`,
      kind: 'other' as const,
      label: `The same, some of a year that is over, ${lang}`,
      render: () =>
        as({ ...SIGNED_IN.owner, lang }, () =>
          note(
            [
              wentOut('SHPM-1002', 'SOLD', '700.00', '820.00', '-120.00'),
              wentOut('SHPM-1003', 'SOLD', '700.00', '640.00', '60.00'),
            ],
            {
              ...MISTAKE,
              off: {
                sold: '-60.00',
                earlier: [{ year: '2025', sold: '-120.00' }],
              },
            }
          )
        ),
    })),
    ...(['en', 'vi', 'pl'] as const).map((lang) => ({
      id: `done-${lang}`,
      kind: 'other' as const,
      label: `After the cancel, ${lang}`,
      render: () =>
        as({ ...SIGNED_IN.owner, lang }, () =>
          note([wentOut('SHPM-1002', 'SOLD', '700.00', '820.00', '-120.00')], {
            ...MISTAKE,
            off: { sold: '-120.00' },
            cancelledAt: '2026-12-30T08:00:00.000Z',
          })
        ),
    })),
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
