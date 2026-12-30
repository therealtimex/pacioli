import { h } from 'vue';
import type { WaitingSettlementView } from '../../../agent-tools/viewTypes';
import PaymentForm from '../../src/components/PaymentForm.vue';
import { defineEntry } from '../types';

const BOTH = { enablePartialPayment: true, writeOffAccount: 'Write Off' };
const WAITING: WaitingSettlementView[] = [
  {
    ...{ kind: 'payment', schemaName: 'Payment', name: 'PAY-1008' },
    ...{ date: '2026-12-28', amount: '300.00', method: 'Cash' },
    approval: null,
  } as WaitingSettlementView,
  {
    ...{ kind: 'creditNote', schemaName: 'SalesInvoice', name: 'SINV-1009' },
    ...{ date: '2026-12-29', amount: '50.00', method: null, approval: null },
  } as WaitingSettlementView,
];
const form = (more: object = {}, start: object = {}) =>
  h(PaymentForm, {
    invoice: {
      ...{ schemaName: 'SalesInvoice', name: 'SINV-1001' },
      party: 'Sample Café',
    },
    ...{ open: '1000.00', currency: 'USD', today: '2026-12-30' },
    accounts: ['Bank Account', 'Cash In Hand'],
    methods: [
      { name: 'Cash', type: 'Cash', account: 'Cash In Hand' },
      { name: 'Transfer', type: 'Bank', account: 'Bank Account' },
    ],
    settings: BOTH,
    waiting: [],
    start: {
      ...{ money: '971', paymentMethod: 'Cash', cashAccount: 'Cash In Hand' },
      ...start,
    },
    ...more,
  });

export default defineEntry({
  id: 'payment-form',
  title: 'Payment form',
  group: 'Document',
  source: 'PaymentForm.vue',
  about:
    'A person drafts the money received or paid on one posted invoice (issue 253): the money that moved, whether a part that is left is still to come or is written off, and what the draft will do.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A part received, the rest still to come',
      render: () => form(),
    },
    {
      id: 'write-off',
      kind: 'other',
      label: 'The rest written off, through the bank',
      render: () =>
        form(
          {},
          {
            ...{ rest: 'writeoff', paymentMethod: 'Transfer' },
            ...{ cashAccount: 'Bank Account', referenceId: 'FT-2041' },
            clearanceDate: '2026-12-30',
          }
        ),
    },
    {
      id: 'full',
      kind: 'other',
      label: 'All of it: nothing is asked about a rest',
      render: () => form({}, { money: '1000' }),
    },
    {
      id: 'paid',
      kind: 'other',
      label: 'Money paid, on a supplier’s bill',
      render: () =>
        form({
          invoice: {
            ...{ schemaName: 'PurchaseInvoice', name: 'PINV-1001' },
            party: 'Sample Supplies',
          },
        }),
    },
    {
      id: 'waiting',
      kind: 'other',
      label: 'A payment and a credit note are waiting already',
      render: () => form({ waiting: WAITING }),
    },
    {
      id: 'waiting-another',
      kind: 'other',
      label: 'They wait, and a further payment is entered',
      render: () => form({ waiting: WAITING, startAnother: true }),
    },
    {
      id: 'waiting-since',
      kind: 'error',
      label: 'One came while the form was filled in',
      render: () =>
        form({ waiting: WAITING, startAnother: true, cameSince: true }),
    },
    {
      id: 'no-part',
      kind: 'other',
      label: 'Payments of a part are off',
      render: () =>
        form({ settings: { ...BOTH, enablePartialPayment: false } }),
    },
    {
      id: 'no-write-off',
      kind: 'other',
      label: 'No write-off account is set',
      render: () => form({ settings: { ...BOTH, writeOffAccount: null } }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'Neither choice for the rest: it can’t be saved',
      render: () =>
        form({
          settings: { enablePartialPayment: false, writeOffAccount: null },
        }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The invoice changed before it was saved',
      render: () => form({ open: '990.00', openBefore: '1000.00' }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: () => form({ saving: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the money',
      render: () => form({}, { money: '' }),
      focus: '#pay-money',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long customer name, and long accounts',
      render: () =>
        form({
          invoice: {
            ...{ schemaName: 'SalesInvoice', name: 'SINV-1001' },
            party:
              'Sample Trading and Agricultural Equipment Company Limited, Western Branch',
          },
          accounts: [
            'Cash In Hand',
            'Current account for customers of the western branch',
          ],
        }),
    },
  ],
});
