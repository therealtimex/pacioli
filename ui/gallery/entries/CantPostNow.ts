import { h } from 'vue';
import type { VNodeChild } from 'vue';
import CantPostNow from '../../src/components/CantPostNow.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const ONE = [
  {
    schemaName: 'PurchaseReceipt',
    name: 'PREC-1002',
    returnAgainst: 'PREC-1001',
    message:
      'Row 1: PREC-1001 has 2 of Green tea left to return (5 returned); the rest has been issued or returned already.',
  },
];
const TWO = [
  ...ONE,
  {
    schemaName: 'Shipment',
    name: 'SHPM-1006',
    message:
      "5 of Black tea out of Shop on 2026-12-14: only 0 there then aren't already used by later outflows, by their record (Shipment SHPM-1009); 5 short.",
  },
];
const ENTRY = [
  {
    schemaName: 'JournalEntry',
    name: 'JV-1002',
    message: 'The server’s words, in English.',
    code: 'EXCHANGE_RATE_REQUIRED',
    facts: {
      why: 'moreThanBalance',
      account: '1122 - USD (sample)',
      currency: 'USD',
      amount: '60.00',
      available: '20.00',
    },
  },
];
/** Issue 253: a supplier's bill with a discount, and its receipt's prices. */
const bill = (why: string, currency: string) => [
  {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1003',
    message: 'The server’s words, in English.',
    code: 'INVOICE_SOURCE_GONE',
    facts: { why, receipt: 'PREC-1001', item: 'Trà xanh', currency },
  },
];
/** Issue 453: a payment approved before the rates of a later year came. */
const laterYear = (why: string, count: number) => [
  {
    schemaName: 'JournalEntry',
    name: 'JV-1002',
    message: 'The server’s words, in English.',
    code: 'FOREIGN_PAYMENT_BEFORE_RATES',
    facts: {
      why,
      invoice: 'SINV-1001',
      date: '2026-12-20',
      rates: Array.from({ length: count }, (_, i) => ({
        name: `JV-${1060 + count - i}`,
        date: `2027-${String(count - i).padStart(2, '0')}-28`,
      })),
    },
  },
];
const PENDING = { status: 'pending', effectiveStatus: 'pending' };
const APPROVED = { status: 'approved', effectiveStatus: 'approved' };
type Props = InstanceType<typeof CantPostNow>['$props'];
/** The Vietnamese sample company's approval, as its owner sees it. */
const vn = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(CantPostNow, p));

export default defineEntry({
  id: 'cant-post-now',
  title: 'Approvals: posting would be refused now',
  group: 'Document',
  source: 'CantPostNow.vue',
  about:
    'The documents of a request that posting would refuse now, as the goods went elsewhere since: each with the server’s reason, and what to do, as one reason in the page’s stop (ApprovalStop). Read each time, so it goes once they can post again. While it waits, Approve isn’t offered; Reject is. Approved: what still posts before it, and the way out. A till session’s batch has its own way out. Nothing shows for a lapsed, rejected or posted request.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One return to a supplier, waiting',
      render: vn({ record: PENDING, items: ONE }),
    },
    {
      id: 'approved',
      kind: 'other',
      label: 'The same, approved and not posted',
      render: vn({ record: APPROVED, items: ONE }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch, waiting: two of its documents',
      render: vn({ record: PENDING, items: TWO, batch: true }),
    },
    {
      id: 'batch-approved',
      kind: 'other',
      label: 'A batch, approved: what posts before it',
      render: vn({ record: APPROVED, items: ONE, batch: true, before: 3 }),
    },
    {
      id: 'till',
      kind: 'other',
      label: 'A till session’s batch, waiting',
      render: vn({ record: PENDING, items: [TWO[1]], batch: true, till: true }),
    },
    {
      id: 'entry',
      kind: 'other',
      label: 'An entry in another currency, waiting: the page’s own words',
      render: vn({ record: PENDING, items: ENTRY }),
    },
    {
      id: 'bill-part',
      kind: 'other',
      label:
        'Issue 253: a bill with a discount for a part of its goods receipt',
      render: vn({ record: PENDING, items: bill('severalPricesPart', 'VND') }),
    },
    {
      id: 'bill-currency',
      kind: 'other',
      label: 'The same in dollars',
      render: vn({
        record: PENDING,
        items: bill('severalPricesCurrency', 'USD'),
      }),
    },
    {
      id: 'bill-part-vi',
      kind: 'other',
      label: 'The first one in Vietnamese',
      alone: true,
      render: vn(
        { record: PENDING, items: bill('severalPricesPart', 'VND') },
        'vi'
      ),
    },
    {
      id: 'later-year-rates',
      kind: 'other',
      label: 'Issue 453: rates of a later year stand on the invoice',
      render: vn({ record: APPROVED, items: laterYear('laterYearRates', 2) }),
    },
    {
      id: 'later-year-twelve',
      kind: 'other',
      label: 'The same with twelve: folded',
      render: vn({ record: APPROVED, items: laterYear('laterYearRates', 12) }),
    },
    {
      id: 'later-year-twelve-vi',
      kind: 'other',
      label: 'The same in Vietnamese',
      alone: true,
      render: vn(
        { record: APPROVED, items: laterYear('laterYearRates', 12) },
        'vi'
      ),
    },
    {
      id: 'later-year-closed',
      kind: 'other',
      label: 'That year is closed: cancel nothing',
      render: vn({ record: APPROVED, items: laterYear('laterYearClosed', 12) }),
    },
    {
      id: 'later-year-paid',
      kind: 'other',
      label: 'Paid after those rates: cancel nothing',
      render: vn({ record: APPROVED, items: laterYear('laterYearPaid', 2) }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A goods name with one unbroken word',
      render: vn({
        record: PENDING,
        items: [{ ...ONE[0], message: `Row 1: 2 of ${LONG_WORD} left.` }],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: a batch, approved',
      alone: true,
      render: vn(
        { record: APPROVED, items: ONE, batch: true, before: 3 },
        'vi'
      ),
    },
  ],
  notApplicable: {
    focus: 'Words only: Reject and Post are the page’s.',
    disabled: 'Words only: the page withholds Approve, as ApprovalStop shows.',
    loading: 'Shown with the approval or batch, never on its own.',
    error: 'It is itself the warning; the page shows its own errors.',
  },
});
