import { h } from 'vue';
import { LONG_WORD } from '../demo';
import type { VNodeChild } from 'vue';
import StockLinksCard from '../../src/components/StockLinksCard.vue';
import type { StockLinks } from '../../src/lib/stock';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const ROBUSTA = 'Cà phê nhân Robusta (kg)';
const ARABICA = 'Cà phê nhân Arabica Cầu Đất (kg)';
const PART: StockLinks = {
  madeFrom: { schemaName: 'PurchaseOrder', name: 'PO-0031', status: null },
  stockTransfers: [
    { schemaName: 'PurchaseReceipt', name: 'PREC-0207', status: 'Submitted' },
    { schemaName: 'PurchaseReceipt', name: 'PREC-0211', status: 'Draft' },
  ],
  invoices: [],
  notTransferred: [
    { item: ROBUSTA, quantity: 150, costCenter: 'Cửa hàng Quận 1 (sample)' },
    { item: ARABICA, quantity: 40 },
  ],
};
const card =
  (links: StockLinks, schemaName = 'PurchaseInvoice', lang?: 'vi') =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(StockLinksCard, { links, schemaName })
    );

export default defineEntry({
  id: 'stock-links-card',
  title: 'Document: receipts and shipments',
  group: 'Document',
  source: 'StockLinksCard.vue',
  about:
    'On an invoice’s page, its links to receipts or shipments: what it was made from, what was made from it (with status), and, once posted, what isn’t received or shipped yet, per item in the stock unit with its cost centre and project.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A purchase invoice, part received: two receipts, what is still to come',
      render: card(PART),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the order it was made from',
      focus: '[data-test=links-made-from] a',
      render: card(PART),
    },
    {
      id: 'all-received',
      kind: 'other',
      label: 'All received',
      render: card({ ...PART, notTransferred: [] }),
    },
    {
      id: 'sales',
      kind: 'other',
      label: 'A sales invoice made from a shipment: not posted yet',
      render: card(
        {
          madeFrom: { schemaName: 'Shipment', name: 'SHP-0118', status: null },
          stockTransfers: [],
          invoices: [],
          notTransferred: null,
        },
        'SalesInvoice'
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long item name with one word longer than the line, a large quantity: it wraps',
      render: card({
        ...PART,
        notTransferred: [
          {
            item: `Cà phê nhân Arabica Cầu Đất chế biến ướt (kg) ${LONG_WORD}`,
            quantity: 1234567.5,
          },
        ],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card(PART, 'PurchaseInvoice', 'vi'),
    },
  ],
  notApplicable: {
    disabled: 'Links only.',
    loading: 'Shown with its document, never on its own.',
    error: 'The document page shows its own errors.',
  },
});
