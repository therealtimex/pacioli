/**
 * #76 S4-3: one rule for a document's status colour, so every page that
 * shows one says it the same way (Product/UX's owner-UI review of v0.4.0):
 * - Draft: a neutral outline (nothing has happened yet);
 * - Posted: green;
 * - Cancelled: red, as a rejected approval is (StatusBadge);
 * - Closed (an order): neutral; Confirmed (an order, under way): blue.
 * Anything else is neutral. Approvals keep their own (StatusBadge: waiting
 * amber, posted green, rejected red, not used neutral). Only the Badge's
 * own variants: no new colour.
 */
export type DocumentTone = 'outline' | 'success' | 'danger' | 'info' | 'default';

export function documentTone(status: string | null | undefined): DocumentTone {
  switch ((status ?? '').toLowerCase()) {
    case 'draft':
      return 'outline';
    case 'posted':
      return 'success';
    case 'cancelled':
      return 'danger';
    case 'confirmed':
      return 'info';
    default:
      return 'default';
  }
}

/**
 * #76 v2 (Product/UX S4 4): a confirmed order's progress ("To deliver",
 * "To bill", …) in one colour on the Orders list and on the order's page:
 * blue while under way, green once completed.
 */
export function orderStateTone(state: string | null | undefined): DocumentTone {
  return state === 'completed' ? 'success' : 'info';
}
