import type { CountsAsPaid } from '../../src/lib/view';

/** Issue 420: agent-tools/countsAsPaid.ts. Made-up accounts and amounts. */
export const COUNTS_AS_PAID: CountsAsPaid = {
  invoices: ['SINV-1016'],
  amount: '0.00275',
  more: false,
  account: 'Rounded Off',
  tax: [],
  date: '2026-12-28',
  earlierMonth: false,
  needs: '0.4.77',
  note: '',
};
export const COUNTS_WITH_TAX: CountsAsPaid = {
  ...COUNTS_AS_PAID,
  tax: [
    { amount: '8.68', from: 'IGST', to: 'CGST', back: true },
    { amount: '8.68', from: 'IGST', to: 'SGST', back: true },
  ],
  earlierMonth: true,
  needs: null,
};
export const COUNT_MANY = Array.from({ length: 8 }, (_, k) => ({
  schemaName: k % 2 ? 'JournalEntry' : 'Payment',
  name: `${k % 2 ? 'JV' : 'PAY'}-${1200 + k}`,
  countsAsPaid: {
    ...(k === 1 ? COUNTS_WITH_TAX : COUNTS_AS_PAID),
    ...(k % 2 ? { needs: null } : {}),
    invoices: k ? [`SINV-${1016 + k}`] : ['SINV-1016', 'SINV-1030'],
    more: k === 3,
  },
}));
