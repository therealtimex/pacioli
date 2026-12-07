import { h } from 'vue';
import PaymentsCredits from '../../src/components/PaymentsCredits.vue';
import { settlementsOf } from '../../src/lib/settlements';
import { LONG_WORD } from '../demo';
import {
  CREDIT_NOTE,
  FOREIGN_INVOICE,
  INVOICE,
  UNPAID_INVOICE,
} from '../sample/document';
import { defineEntry } from '../types';

const card = (doc: object) => {
  const s = settlementsOf(doc as Record<string, unknown>, 'USD');
  return s
    ? h(PaymentsCredits, { s, schemaName: 'SalesInvoice' })
    : h('p', 'No settlements in the sample');
};

export default defineEntry({
  id: 'payments-credits',
  title: 'Payments and credits',
  group: 'Document',
  source: 'PaymentsCredits.vue',
  about:
    'An invoice’s payments and credits (#69): each posted row, Still owed with the due date and days overdue, and each draft waiting to settle it with a link to review its approval.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Part paid, a payment waiting',
      render: () => card(INVOICE),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Review the payment',
      render: () => card(INVOICE),
      focus: '[data-test="doc-waiting-review"]',
    },
    {
      id: 'no-tie',
      kind: 'error',
      label: 'The rows don’t add up to Still owed',
      render: () => card({ ...INVOICE, owedTies: false }),
    },
    {
      id: 'unpaid',
      kind: 'other',
      label: 'Nothing paid yet',
      render: () => card(UNPAID_INVOICE),
    },
    {
      id: 'foreign',
      kind: 'other',
      label: 'Foreign, doesn’t tie, a draft not sent yet',
      render: () => card(FOREIGN_INVOICE),
    },
    {
      id: 'credit-note',
      kind: 'other',
      label: 'A credit note',
      render: () => card(CREDIT_NOTE),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long text',
      render: () =>
        card({
          ...INVOICE,
          settlements: INVOICE.settlements.map((r) => ({
            ...r,
            method: r.method ? LONG_WORD : null,
          })),
        }),
    },
  ],
  notApplicable: {
    disabled: 'read only: nothing in it can be turned off',
    loading:
      'drawn only once the document view has loaded; the page shows a Skeleton until then',
  },
});
