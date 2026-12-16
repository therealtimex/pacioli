/**
 * Task lp1 (Refs #182): who must ask for a closed session's approval again.
 *
 * A batch has one drafter (batches.ts batchDrafter). On a till without
 * cashier sign-ins that is whoever closed the session: its drafts keep that
 * name. A closing entry is drafted again at each request, in the asker's
 * name, so when there is one (the count is over or short, or cash is taken
 * out) anyone else is refused. Said before the button is pressed; the request
 * still decides.
 */
import type { Fyo } from 'fyo';
import {
  expectedPerMethod,
  sessionDocuments,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { firstDrafter } from '../approvals';
import { heldPointsReturns } from './heldPointsReturn';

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
  for (const d of await sessionDocuments(fyo, s.name)) {
    if (d.submitted || d.cancelled || d.name === s.closingEntry) continue;
    if (held.some((h) => h.invoice === d.name)) continue;
    drafter = await firstDrafter(fyo, d.schemaName, d.name);
    if (drafter) break;
  }
  if (!drafter) return null;
  // A return that can't post is discarded first; the count is short by it.
  if (held.length || s.cashOut) return drafter;
  const [cash] = await expectedPerMethod(fyo, s.name);
  const counted = fyo.pesa(s.closingTotal as string);
  return cash && counted.eq(cash.expected) ? null : drafter;
}
