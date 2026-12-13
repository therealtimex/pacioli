import { h } from 'vue';
import { LONG_WORD } from '../demo';
import type { VNodeChild } from 'vue';
import OrderConfirmCard from '../../src/components/OrderConfirmCard.vue';
import { as, SIGNED_IN } from '../as';
import { approval } from '../sample/approvals';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

const ITEMS = [
  {
    item: 'Cà phê nhân Robusta',
    description: 'Hàng vụ mới, độ ẩm dưới 12.5%',
    quantity: 650,
    unit: 'kg',
    rate: '50056',
    tax: 'VAT 10% (sample)',
    amount: '32536400',
    costCenter: 'Cửa hàng Quận 1 (sample)',
  },
  {
    item: 'Bao đay 60 kg',
    quantity: 11,
    unit: 'cái',
    rate: '45000',
    tax: 'VAT 10% (sample)',
    amount: '495000',
  },
];
const ORDER = {
  party: VN_PARTIES.supplier,
  date: '2026-12-10',
  expectedDate: '2026-12-18',
  currency: 'VND',
  items: ITEMS,
  taxes: [{ account: '1331', rate: '10', amount: '3303140' }],
  netTotal: '33031400',
  grandTotal: '36334540',
  companyTotal: '36334540',
};
const confirm = (document: Record<string, unknown>) =>
  approval({
    id: 'APR-1071',
    schemaName: 'PurchaseOrder',
    name: 'PO-0034',
    action: 'confirm',
    snapshot: { action: 'confirm', document },
  });
const card =
  (
    document: Record<string, unknown>,
    threshold: string | null | undefined,
    lang?: 'vi'
  ) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(OrderConfirmCard, {
        approval: confirm(document),
        threshold,
        companyCurrency: 'VND',
      })
    );

export default defineEntry({
  id: 'order-confirm-card',
  title: 'Approvals: confirming an order',
  group: 'Document',
  source: 'OrderConfirmCard.vue',
  about:
    'A confirm approval’s card: the order as signed, never the live draft. The party and dates, each line as entered (quantity, unit, rate, tax, amount, its cost centre), net, the tax rows and the total; then the total in the company’s currency against the sign-off threshold. Confirming posts nothing, and it says so.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Under the sign-off threshold',
      render: card(ORDER, '50000000'),
    },
    {
      id: 'above',
      kind: 'other',
      label: 'Above the sign-off threshold',
      render: card(ORDER, '30000000'),
    },
    {
      id: 'no-threshold',
      kind: 'other',
      label: 'No sign-off threshold set',
      render: card(ORDER, null),
    },
    {
      id: 'foreign',
      kind: 'other',
      label:
        'In USD at the order’s own rate: the VND total against the threshold',
      render: card(
        {
          ...ORDER,
          party: 'Highland Green Beans Co. (sample)',
          currency: 'USD',
          exchangeRate: '25410',
          items: [
            {
              item: 'Arabica green beans, washed',
              quantity: 300,
              unit: 'kg',
              rate: '6.80',
              amount: '2040.00',
            },
          ],
          taxes: [],
          netTotal: '2040.00',
          grandTotal: '2040.00',
          companyTotal: '51836400',
        },
        '50000000'
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long item name with one word longer than the line: it wraps, the table stays in its box (cards below 640 px)',
      render: card(
        {
          ...ORDER,
          items: [
            {
              ...ITEMS[0],
              item: `Cà phê nhân Arabica Cầu Đất chế biến ướt, sàng 18 ${LONG_WORD}`,
            },
            ITEMS[1],
          ],
        },
        '50000000'
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card(ORDER, '50000000', 'vi'),
    },
  ],
  notApplicable: {
    focus: 'What is signed: nothing to act on (the decision is the page’s).',
    disabled: 'What is signed: nothing to act on.',
    loading: 'Shown with the approval, never on its own.',
    error: 'The approval page shows its own errors.',
  },
});
