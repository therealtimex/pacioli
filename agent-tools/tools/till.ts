/**
 * #21: agents read till sessions (lead team-250d18e0): the list and one
 * session with its sales, totals, the batch's section and the tie. Nothing
 * that opens, sells, closes or posts: those are the till's routes, on the
 * approver token (pos decision 3).
 */
import { InferShape, s } from '../spec';
import { tillSessionView, tillSessionsView } from '../till/tillViews';
import { ReadTool } from '../types';

const listInput = s.object({
  status: s.optional(
    s.enum(
      [
        'open',
        'closingRequested',
        'approved',
        'posted',
        'rejected',
        'closed',
      ] as const,
      'Only sessions in this state.'
    )
  ),
  till: s.optional(s.string({ max: 140, description: 'Only this till.' })),
});

export const listTillSessionsTool: ReadTool = {
  name: 'list_till_sessions',
  kind: 'read',
  description:
    "#21: the till sessions, newest first: till, cashier, status (open, closingRequested, approved, posted, rejected, closed: nothing to post), opened and closed, the count of sales kept (returns and discarded ones apart), their total, the session's batch, and whether the ledger ties (once posted). `openedWith` (issue 398, only while a cashier's session isn't posted): what is worth knowing about the sign-in it was opened with, `why`: none or earlierKey (made before the owner's key signed it, or signed with an earlier key: usual for an old sign-in), changed, unknown or revokedBefore (the approver should look at every sale). Tell the approver as a note; it doesn't mean the sales are wrong, so advise neither yes nor no because of it. `needsRequest: true` (issue 408): approved, but its batch can't post as it is, so approval is asked for again on the session's page; get_batch_approval with checkCurrent: true says why. Read-only: agents don't sell, open or close a till.",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    return tillSessionsView(ctx.fyo, input);
  },
};

const getInput = s.object({
  name: s.string({ max: 140, description: 'The session, e.g. "TILL-0001".' }),
});

export const getTillSessionTool: ReadTool = {
  name: 'get_till_session',
  kind: 'read',
  description:
    "#21: one till session: the counts, every sale (with its payments and shipment, returns, and discarded sales with who and why), expected cash per method while open, the batch's till section once requested, and the tie once posted. `salesWithoutRecord`: how many of its sales are from before Pacioli 0.4.59 and had a price rule, a coupon or points, without a record of their price; a change of a price rule, coupon or loyalty program can stop such a session until it is posted. Read-only.",
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    return tillSessionView(ctx.fyo, input.name);
  },
};
