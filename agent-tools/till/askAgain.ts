/**
 * Task lp1 (Refs #182): whose session it is, when someone else asking for its
 * approval again would have made the new batch too.
 *
 * A session's drafts keep the name of
 * whoever closed it, and whoever asks again made the new batch with them
 * (batches.ts batchDrafter). Said before the button is pressed, whenever
 * something is left to ask for; the request still decides.
 */
import type { Fyo } from 'fyo';
import {
  expectedPerMethod,
  sessionDocuments,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { firstDrafter } from '../approvals';
import {
  heldDocuments,
  heldPointsReturns,
  heldTaxSales,
  inOrder,
  paidFor,
} from './heldPointsReturn';

export async function mustAskAgain(
  fyo: Fyo,
  s: {
    name: string;
    status: string;
    closedBy: string | null;
    closingTotal: unknown;
    closingEntry: string | null;
    cashOut: boolean;
  }
): Promise<string | null> {
  // Issue 199: in a cashier's session too, where an approver who asks is
  // recorded beside the cashier (batches.ts cashiersOtherMakers).
  if (s.closingTotal == null) return null;
  if (!['closingRequested', 'rejected', 'approved'].includes(s.status))
    return null;
  let drafter = s.closedBy;
  let left = false;
  const held = await heldPointsReturns(fyo, s.name);
  // What goes with them when they are discarded isn't left for the batch.
  const sales = await heldTaxSales(fyo, s.name);
  const gone = await heldDocuments(fyo, s.name, inOrder(held, sales));
  for (const d of await sessionDocuments(fyo, s.name)) {
    if (d.submitted || d.cancelled || d.name === s.closingEntry) continue;
    if (gone.has(d.name)) continue;
    left = true;
    drafter = drafter || (await firstDrafter(fyo, d.schemaName, d.name));
    if (drafter) break;
  }
  // Without a closing entry the drafts alone are asked for; with nothing left
  // but that entry, only a difference or a cash-out is.
  if (!drafter || left || s.cashOut) return drafter;
  const [cash] = await expectedPerMethod(fyo, s.name);
  if (!cash) return drafter;
  // A return that can't post is discarded first; what it paid back in cash
  // is then expected in the drawer again.
  let expected = cash.expected;
  const inCash = (invoice: string) =>
    paidFor(
      fyo,
      s.name,
      invoice,
      (method) => !method || method === cash.method
    );
  for (const h of held) expected = expected.add(await inCash(h.invoice));
  // Issue 261: and what such a sale took in isn't expected any more.
  for (const h of sales) expected = expected.sub(await inCash(h.invoice));
  return fyo.pesa(s.closingTotal as string).eq(expected) ? null : drafter;
}
