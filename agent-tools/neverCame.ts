/**
 * Issue 473: the goods return of a debit note, when the supplier billed more
 * than came in. The note can be for goods that never came: those don't go back,
 * and the return has them too. Told by what Month end counts
 * (models/inventory/waitingNotes.ts). Nobody can tell from the documents, so
 * the Human is asked, and nothing is refused.
 */
import type { Fyo } from 'fyo';
import { EVERY_DAY } from 'models/inventory/receiptBilling';
import { waitingNotes } from 'models/inventory/waitingNotes';

export interface MaybeNeverCame {
  code: 'MAYBE_NEVER_CAME';
  /** Of the note's units: as many can be for goods that never came. */
  goods: { item: string; units: number; never: number }[];
  message: string;
}

/** Of posted debit note `note`, whose goods returns `drafts` were drafted. */
export async function maybeNeverCame(
  fyo: Fyo,
  note: string,
  drafts: string[]
): Promise<MaybeNeverCame[]> {
  if (!drafts.length) return [];
  const { notes, hidden = [] } = await waitingNotes(fyo, EVERY_DAY);
  const goods = [...notes, ...hidden]
    .filter((n) => n.name === note)
    .flatMap((n) => n.goods)
    .flatMap(({ item, units, never }) =>
      never ? [{ item, units, never }] : []
    );
  if (!goods.length) return [];
  const list = goods.map((g) => `${g.never} of ${g.item}`).join(', ');
  const its = drafts.join(' and ');
  const message = `The supplier billed more than came in, so up to ${list} on ${note} may never have come. Nothing goes back for those, and this return can't be made smaller. Before you ask approval, ask the Human whether all goods of ${note} came in and went back. All did: go on. None came: discard ${its} (discard_draft) and draft no return for ${note}: if they were never entered into stock either, there is nothing to send back, and the bill and the debit note have to be checked separately. Only some never came: discard ${its}, then ask to cancel ${note} (request_approval, action "cancel"), and enter two debit notes in its place (create_draft_credit_note), one for the goods that never came and one for those that went back. Draft the goods return for the second one only. Is ${note} on a tax return that was filed, or is its month closed? Then cancel nothing before the accountant has agreed.`;
  return [{ code: 'MAYBE_NEVER_CAME', goods, message }];
}
