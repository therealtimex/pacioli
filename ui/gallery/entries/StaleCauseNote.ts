import { h } from 'vue';
import type { VNodeChild } from 'vue';
import StaleCauseNote from '../../src/components/StaleCauseNote.vue';
import type { StaleCause } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

type Props = InstanceType<typeof StaleCauseNote>['$props'];
const DATES = { signed: '2026-12-28', now: '2027-01-04' };
const ITEMS: {
  schemaName: string;
  name: string;
  cause: StaleCause;
  dates?: typeof DATES;
}[] = [
  {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1004',
    cause: 'ASKED_BEFORE_NUMBERS',
  },
  { schemaName: 'JournalEntry', name: 'JV-1002', cause: 'ACCOUNT_RATE_MOVED' },
  {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1007',
    cause: 'DATE_CHANGED',
    dates: DATES,
  },
];
const BUYER = {
  customer: 'Example Buyer',
  before: { certificate: 'EX-1' },
  now: null,
  sale: { certificate: 'EX-1' },
};
/** A bill in USD that Frappe Books recorded a payment on (issue 432). */
const LEFT = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-1003',
  currency: 'USD',
  before: '256.64',
  now: '204.64',
  pays: '256.64',
  by: ['PAY-1006'],
};
/** The Vietnamese sample company's approval, as its owner sees it. */
const vn = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(StaleCauseNote, p));

export default defineEntry({
  id: 'stale-cause-note',
  title: 'Approvals: why a request no longer covers its document',
  group: 'Document',
  source: 'StaleCauseNote.vue',
  about:
    'Why a request no longer covers a document that nobody edited, where the server can prove it: Pacioli was updated since the request, or the exchange rate of an account moved. For one document on its approval, for several on their batch, with what happens next. Nothing shows when somebody edited the document: the page then lists the changes.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Asked for before an update',
      render: vn({ cause: 'ASKED_BEFORE_NUMBERS' }),
    },
    {
      id: 'numbers',
      kind: 'other',
      label: 'Before an update, or the number came later',
      render: vn({ cause: 'NUMBERS_NOT_COVERED' }),
    },
    {
      id: 'rate',
      kind: 'other',
      label: 'The account’s rate moved',
      render: vn({ cause: 'ACCOUNT_RATE_MOVED' }),
    },
    {
      id: 'less-left-counted',
      kind: 'other',
      label: 'Less is left: a payment of Frappe Books counts now',
      render: vn({ cause: 'LESS_LEFT_COUNTED', left: LEFT }),
    },
    {
      id: 'less-left-posted',
      kind: 'other',
      label: 'Less is left: another payment was posted since',
      render: vn({
        cause: 'LESS_LEFT_POSTED',
        left: {
          ...LEFT,
          before: '204.64',
          now: '100.00',
          pays: '104.64',
          by: ['JV-1013'],
        },
      }),
    },
    {
      id: 'left-counted-anew',
      kind: 'other',
      label: 'What it settles in the books changed',
      render: vn({ cause: 'LEFT_COUNTED_ANEW', left: LEFT }),
    },
    {
      id: 'rest-counted-since',
      kind: 'other',
      label: 'Goods went back since the approval',
      render: vn({
        cause: 'REST_COUNTED_SINCE',
        rest: {
          by: ['PREC-1004'],
          goods: [{ item: 'Tea box', units: 9 }],
          needs: '0.4.90',
          isSame: true,
        },
      }),
    },
    {
      id: 'shipped-after-cut',
      kind: 'other',
      label: 'Shipments since: 8% VAT had ended for some goods',
      render: vn({ cause: 'SHIPPED_AFTER_CUT' }),
    },
    {
      id: 'date-changed',
      kind: 'other',
      label: 'The date on the invoice was changed',
      render: vn({ cause: 'DATE_CHANGED', dates: DATES }),
    },
    {
      id: 'date-new',
      kind: 'other',
      label: 'Asked for before the date was covered',
      render: vn({
        cause: 'ASKED_BEFORE_DATE',
        dates: { signed: null, now: DATES.now },
      }),
    },
    {
      id: 'goods-batch-new',
      kind: 'other',
      label: 'Asked for before the batch of the goods was covered',
      render: vn({ cause: 'ASKED_BEFORE_GOODS_BATCH' }),
    },
    {
      id: 'origin-new',
      kind: 'other',
      label: 'Asked for before the goods document was covered',
      render: vn({ cause: 'ASKED_BEFORE_ORIGIN' }),
    },
    {
      id: 'remittance-new',
      kind: 'other',
      label: 'Asked for before a remittance’s year was covered',
      render: vn({ cause: 'ASKED_BEFORE_REMITTANCE' }),
    },
    {
      id: 'goods-batch-changed',
      kind: 'other',
      label: 'The batch of the goods was changed after the request',
      render: vn({ cause: 'GOODS_BATCH_CHANGED' }),
    },
    {
      id: 'exemption-new',
      kind: 'other',
      label: 'The request doesn’t cover the customer’s exemption',
      render: vn({
        cause: 'EXEMPTION_NOT_COVERED',
        exemption: { signed: null, now: { certificate: 'EX-1' } },
      }),
    },
    {
      id: 'exemption-changed',
      kind: 'other',
      label: 'Another certificate',
      render: vn({
        cause: 'EXEMPTION_CHANGED',
        exemption: {
          signed: { certificate: null },
          now: { certificate: 'EX-1' },
        },
      }),
    },
    {
      id: 'customer-changed',
      kind: 'other',
      label: 'The customer’s own exemption was taken away after the request',
      render: vn({ cause: 'CUSTOMER_EXEMPTION_CHANGED', customer: BUYER }),
    },
    {
      id: 'asked-again',
      kind: 'other',
      label: 'Asked for again since: the newer request counts',
      render: vn({
        cause: 'EXEMPTION_ASKED_AGAIN',
        customer: { ...BUYER, newerRequest: 'APR-1070' },
      }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: three of its documents',
      render: vn({ items: ITEMS }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A batch with 25 of them: 20 are named',
      render: vn({
        items: Array.from({ length: 25 }, (_, i) => ({
          ...ITEMS[1],
          name: `JV-${1001 + i}`,
        })),
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: a batch',
      alone: true,
      render: vn({ items: ITEMS }, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Words only: the page has the buttons.',
    disabled: 'Words only.',
    loading: 'Shown with the approval or batch, never on its own.',
    error: 'It is itself the notice; the page shows its own errors.',
  },
});
