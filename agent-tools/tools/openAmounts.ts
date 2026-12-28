/** Issue 416: open amounts from Frappe Books (../openAmountsList.ts). */
import { openAmountsToLookAt } from '../openAmountsList';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';

const input = s.object({
  party: s.optional(
    s.string({
      max: 200,
      description: 'Only the invoices and bills of this party.',
    })
  ),
});

export const getOpenAmountsTool: ReadTool = {
  name: 'get_open_amounts',
  kind: 'read',
  description:
    'Issue 416: the invoices and bills from Frappe Books that showed another amount open than is owed, until the owner has answered each; empty for every other company. `shown`: what Frappe Books showed; `open`: what is open now. `state`: `putRight` (corrected when the file was opened, nothing is asked), `paidTooLittle` (it showed nothing open, and something is owed), `paidTooMuch` (more is recorded as paid than it asks for, by `over`), or `unclear` (nothing was changed; `owed` is what its payments, notes and entries leave). `asks`: whether `recorded` or `other` really came in or went out: show the Human `settledBy` and have them compare it with the bank or cash. Before that, ask nobody for the money, pay nothing and refund nothing. Tell the Human the `words`. `onAccount.entry` stands on account for exactly the open amount: when the Human says it was for this invoice, use create_draft_settlement; never guess. `withoutParty`: entries of that amount that name nobody; ask the Human, and leave the correction to their accountant. `waiting`: payments drafted at another amount than is open now: ask the Human whether that amount really moved, and offer to draft it again only if not. `settling` (only when there is one): the draft for exactly the open amount that fits what the owner said. The invoice is settled once it is posted, so nothing is asked: draft nothing else for it, and ask the Human to decide it. `otherDrafts` (only when there are any): drafts for that amount that were rejected, do the opposite of what the owner said, let the amount go though the owner has not said so, or are one too many: do what `words` says of each. Only the owner answers one, in Pacioli. It reads only.',
  input,
  async run({ fyo }, { party }: InferShape<typeof input.shape>) {
    return { invoices: await openAmountsToLookAt(fyo, { party }) };
  },
};
