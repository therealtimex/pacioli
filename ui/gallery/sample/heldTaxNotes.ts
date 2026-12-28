import type { HeldTaxNotes } from '../../src/lib/view';

/** Issue 420: agent-tools/heldTaxNotes.ts. Made-up accounts and amounts. */
export const MOVES_BACK: HeldTaxNotes = {
  back: [
    { amount: '166.65', from: 'IGST', to: 'CGST' },
    { amount: '166.65', from: 'IGST', to: 'SGST' },
  ],
  invoices: [{ schemaName: 'SalesInvoice', name: 'SINV-1013' }],
  date: '2026-12-28',
  unknown: [],
  note: '',
};
export const CANT_TELL: HeldTaxNotes = {
  back: [],
  invoices: [],
  date: '2026-12-28',
  unknown: [
    { schemaName: 'SalesInvoice', name: 'SINV-1005', payments: ['PAY-1003'] },
  ],
  note: '',
};
export const HELD_TAX_MANY = Array.from({ length: 8 }, (_, k) => ({
  schemaName: k % 2 ? 'JournalEntry' : 'Payment',
  name: `${k % 2 ? 'JV' : 'PAY'}-${1200 + k}`,
  heldTaxNotes: k % 3 ? MOVES_BACK : CANT_TELL,
}));
