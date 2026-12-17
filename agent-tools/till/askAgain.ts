/**
 * Task lp1 (Refs #182): whose session it is, when someone else asking for its
 * approval again would have made the new batch too.
 *
 * On a till without cashier sign-ins a session's drafts keep the name of
 * whoever closed it. Its closing entry is drafted again at each request, in
 * the asker's name, so when there is one (the count is over or short, or
 * cash is taken out) both made the batch (batches.ts batchDrafter). Said
 * before the button is pressed; the request still decides.
 */
import type { Fyo } from 'fyo';
import {
  expectedPerMethod,
  sessionDocuments,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { firstDrafter } from '../approvals';
import { heldDocuments, heldPointsReturns, paidFor } from './heldPointsReturn';

export async function mustAskAgain(
  fyo: Fyo,
  s: {
    name: string;
    status: string;
    cashierLogin: string | null;
    closingTotal: unknown;
    closingEntry: string | null;
    cashOut: boolean;
  }
): Promise<string | null> {
  // A cashier's session's batch is drafted by that cashier, whoever asks.
  if (s.cashierLogin || s.closingTotal == null) return null;
  if (!['closingRequested', 'rejected', 'approved'].includes(s.status))
    return null;
  let drafter: string | null = null;
  const held = await heldPointsReturns(fyo, s.name);
  // What goes with them when they are discarded isn't left for the batch.
  const gone = await heldDocuments(fyo, s.name, held);
  for (const d of await sessionDocuments(fyo, s.name)) {
    if (d.submitted || d.cancelled || d.name === s.closingEntry) continue;
    if (gone.has(d.name)) continue;
    drafter = await firstDrafter(fyo, d.schemaName, d.name);
    if (drafter) break;
  }
  if (!drafter) return null;
  if (s.cashOut) return drafter;
  const [cash] = await expectedPerMethod(fyo, s.name);
  if (!cash) return drafter;
  // A return that can't post is discarded first; what it paid back in cash
  // is then expected in the drawer again.
  let expected = cash.expected;
  for (const h of held)
    expected = expected.add(
      await paidFor(
        fyo,
        s.name,
        h.invoice,
        (method) => !method || method === cash.method
      )
    );
  return fyo.pesa(s.closingTotal as string).eq(expected) ? null : drafter;
}
