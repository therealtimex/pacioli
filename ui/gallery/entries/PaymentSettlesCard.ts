import { h } from 'vue';
import PaymentSettlesCard from '../../src/components/PaymentSettlesCard.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const row = (o: Record<string, unknown> = {}) => ({
  schemaName: 'SalesInvoice',
  name: 'SINV-1001',
  party: 'Blue Door Café',
  date: '2026-06-01',
  grandTotal: '500.00',
  currency: 'USD',
  status: 'Submitted' as const,
  paymentPosted: false,
  outstandingNow: '500.00',
  thisPayment: '200.00',
  outstandingAfter: '300.00',
  overpayment: null,
  ...o,
});

export default defineEntry({
  id: 'payment-settles-card',
  title: 'Payment settles',
  group: 'Document',
  source: 'PaymentSettlesCard.vue',
  about:
    'A payment approval’s invoices (#70 S2-5): each linked, with what it owes now, this payment, and what it owes after (read live, not signed).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Part of one invoice',
      render: () => h(PaymentSettlesCard, { settles: [row()] }),
    },
    {
      id: 'written-off',
      kind: 'other',
      label: 'Issue 245: a payment with a write-off says "Settled"',
      render: () =>
        h(PaymentSettlesCard, { settles: [row()], writtenOff: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the invoice link',
      render: () => h(PaymentSettlesCard, { settles: [row()] }),
      focus: '[data-test="settles-invoice"]',
    },
    {
      id: 'over-approved',
      kind: 'other',
      label: 'Approved, but more than is owed now: it can’t post',
      render: () =>
        h(PaymentSettlesCard, {
          approved: true,
          settles: [
            row({
              outstandingNow: '150.00',
              outstandingAfter: '-50.00',
              overpayment: '50.00',
            }),
          ],
        }),
    },
    {
      id: 'over',
      kind: 'other',
      label: 'Two invoices, one overpaid',
      render: () =>
        h(PaymentSettlesCard, {
          settles: [
            row(),
            row({
              name: 'SINV-1002',
              outstandingNow: '50.00',
              thisPayment: '80.00',
              outstandingAfter: '0.00',
              overpayment: '30.00',
            }),
          ],
        }),
    },
    {
      id: 'refund',
      kind: 'other',
      label: 'Issue 317: the rest of a credit note, refunded in part before',
      render: () =>
        h(PaymentSettlesCard, {
          settles: [
            row({
              name: 'SINV-1010',
              isReturn: true,
              outstandingNow: '300.00',
              thisPayment: '300.00',
              outstandingAfter: '0.00',
              refundedBefore: [
                {
                  schemaName: 'Payment',
                  name: 'PAY-1007',
                  date: '2026-06-12',
                  amount: '200.00',
                  tiedBy: 'JV-1012',
                },
              ],
            }),
          ],
        }),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'An invoice not posted yet',
      render: () =>
        h(PaymentSettlesCard, {
          settles: [
            row({
              status: 'Draft',
              outstandingNow: null,
              outstandingAfter: null,
            }),
          ],
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name, large figures',
      render: () =>
        h(PaymentSettlesCard, {
          settles: [
            row({
              party: LONG_WORD,
              outstandingNow: '123456789.00',
              thisPayment: '23456789.00',
              outstandingAfter: '100000000.00',
            }),
          ],
        }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
