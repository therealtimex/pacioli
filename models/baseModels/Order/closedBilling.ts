/**
 * Pacioli (issue 458's neighbour, v0.4.91): a closed order can still be
 * invoiced for what was delivered. Closing says that nothing more is to come;
 * the bill for what came is often later. Per order line, in the stock unit,
 * by posted documents only (finance-architect's two numbers):
 *
 * - **At most** (the refusal, at the request and at posting): delivered less
 *   invoiced, with no return and no note taken off. A supplier may bill goods
 *   that went back before his bill, with a credit note for them. A note frees
 *   nothing: one for a lower price has units on it too.
 * - **Offered** (a draft without quantities): less what went back, too; a note
 *   counts as far as goods came back; and less what is in drafts.
 *
 * A line with no delivery side (a service) shows nothing that was delivered:
 * nothing of it is taken from a closed order.
 */
import type { OrderLineProgress } from './orderProgress';

const q = (n: number) => Math.round(n * 1e9) / 1e9;

/** Delivered and invoiced, without returns and notes taken off. */
export const closedLine = (p: OrderLineProgress) => ({
  delivered: q(p.delivered + p.deliveryReturned),
  invoiced: q(p.billed + p.billingReturned),
});

/** What may still be invoiced, drafts not counted. */
export function mostOnClosed(p: OrderLineProgress): number {
  if (!p.deliveryTracked) return 0;
  const { delivered, invoiced } = closedLine(p);
  return q(Math.max(0, Math.min(delivered - invoiced, p.ordered - p.billed)));
}

/** What a draft takes by itself, other drafts taken off. */
export function offeredOnClosed(p: OrderLineProgress): number {
  const { delivered, invoiced } = closedLine(p);
  const back = p.deliveryReturned;
  return q(
    Math.max(
      0,
      Math.min(
        mostOnClosed(p),
        delivered - back - invoiced + Math.min(p.billingReturned, back)
      ) - p.billingDrafts
    )
  );
}
