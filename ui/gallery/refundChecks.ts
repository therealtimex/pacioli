/** Issue 317: refunds to check, as the server gives them; synthetic. */
import type { RefundCheck } from '../src/lib/refunds';

export const other = (
  o: Partial<RefundCheck['others'][number]> = {}
): RefundCheck['others'][number] => ({
  schemaName: 'Payment',
  name: 'PAY-1007',
  date: '2026-06-12',
  amount: '200.00',
  left: null,
  state: 'posted',
  tie: false,
  note: null,
  ...o,
});

export const check = (o: Partial<RefundCheck> = {}): RefundCheck => ({
  kind: 'refund',
  sales: true,
  party: 'Blue Door Café',
  account: 'Debtors',
  noteType: 'SalesInvoice',
  note: 'SINV-1010',
  amount: '200.00',
  strong: true,
  owed: '0.00',
  notesOwe: '200.00',
  others: [other()],
  notes: [],
  tie: null,
  restMayBeTax: null,
  toCheck: true,
  ...o,
});

/** Ties PAY-1007 to the note: no money moves. */
export const tieCheck = (o: Partial<RefundCheck> = {}): RefundCheck =>
  check({
    kind: 'tie',
    strong: false,
    others: [],
    toCheck: false,
    tie: {
      schemaName: 'Payment',
      name: 'PAY-1007',
      date: '2026-06-12',
      unexplained: null,
      heldTax: null,
    },
    ...o,
  });
