/**
 * Batch approval tools (Spike 04 / WP2.1).
 *
 * request_batch_approval asks for one approval covering many drafts (an
 * import's journal entries, a month's invoices). The approver decides the
 * batch on the approver surface (`yarn approvals approve APB-…`), from a
 * summary: counts, debit and credit per account, date range, and the batch
 * hash. submit_batch then posts every document of the approved batch through
 * the posting gate, in the order requested. Agents cannot approve.
 */
import type { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import {
  postingYearMove,
  YEAR_MOVE_AFTER,
  YEAR_MOVE_OF,
} from 'models/inventory/yearMoveEntries';
import {
  POSTABLE_SCHEMAS,
  approvalContent,
  listApprovalRecords,
  uncheckable,
  uncheckableWords,
} from '../approvals';
import {
  AGENT_APPROVAL_BATCH,
  BatchItem,
  BatchRecord,
  MAX_BATCH_DOCUMENTS,
  batchProblem,
  batchCheckOf,
  consumeApprovalRef,
  describeBatch,
  getBatch,
  getBatchItems,
  listBatches,
  batchPostingNotes,
  NOT_TRIED,
  POSTING_NOTES_LIMIT,
  SLOW_BATCH,
  requestBatchApproval,
  runInBatch,
  matchesOfPosted,
  postedByOther,
} from '../batches';
import { approverToken, assertApproverCompany } from '../approvals';
import { recordPricesPaid, SUBMIT_REFUSAL_CODES } from '../approvalEvents';
import { collectingPaid, groupPaid } from '../till/salePriced';
import type { PricePaid } from '../till/salePriced';
import {
  APPROVAL_WAITS,
  APPROVER_SIGN_IN_UNVERIFIED,
  forTillSession,
  isWayEnded,
  keepUnverifiedLapse,
  lapseNow,
  waitsForOwner,
  waitsWords,
  wayEndedWords,
} from '../signInEnd';
import {
  leftOutOf,
  leftOutNext,
  leftOutWords,
  nothingPosts,
  outdatedStop,
  sameGoodsLeftOut,
} from '../batchRest';
import { customerExemptNow } from '../exemptionMoved';
import { taxSetSince } from '../taxLeftOut';
import { invoicedBeforeField, leftLaterField } from '../fuelVat';
import { postedWithoutTax } from '../itemTaxNow';
import { recordSubmitRefusal } from '../lapse';
import { withdrawnError } from '../lastDecision';
import { WITHDRAWN } from '../withdrawals';
import { assertAnswersKnown, openInBatch } from '../asking/beside';
import { AgentToolError, fieldError, toAgentToolError } from '../errors';
import { loadDoc } from '../helpers';
import { batchPointsBack } from '../approvalPointsBack';
import { batchDepreciationsLeftOut } from '../depreciationLeftOut';
import { batchCashCosts } from '../notByBank';
import { batchWriteOffsOnto } from '../writeOffOnto';
import { batchCountAsPaid } from '../countsAsPaid';
import { batchOpensOnlyIn } from '../opensOnlyIn';
import { batchForeignPaidBefore } from '../foreignPaidBefore';
import { batchHeldTaxNotes } from '../heldTaxNotes';
import { vatCutInvoicedBeforeField } from '../vatCutInvoicedBefore';
import { batchPointsSpent } from '../pointsSpent';
import { withNotesShown } from '../notesShown';
import { batchPayrollMonths } from '../payroll/olderRules';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { submitChecked } from './invoices';

const documentRef = s.object({
  schemaName: s.enum(POSTABLE_SCHEMAS, 'Type of the draft.'),
  name: s.string({
    max: 200,
    description: 'Draft name, e.g. "JV-1001", "SINV-1001".',
  }),
});

const requestInput = s.object({
  ...writeFields,
  documents: s.array(documentRef, {
    min: 1,
    max: MAX_BATCH_DOCUMENTS,
    description: `Drafts to approve together, in the order submit_batch will post them (1-${MAX_BATCH_DOCUMENTS}).`,
  }),
});

export const requestBatchApprovalTool: WriteTool = {
  name: 'request_batch_approval',
  kind: 'write',
  description: `Ask an approver to approve posting many drafts at once (for example every journal entry of an import), each exactly as it is now. Creates a pending batch (APB-…) that records each draft's content hash; the approver sees a summary (document counts, debit and credit per account, date range) and the batch hash, and approves or rejects the whole batch. A batch with exactly the same drafts and content that is still open is returned instead (alreadyRequested: true). Except an approved batch of one draft that was ever rejected: asking again makes a new batch. Then don't post the draft under the older approval; wait for the new decision. Once the new batch is approved, call submit_batch with its id; don't ask again. Every document must be a draft. A stock draft that valuation would refuse at posting, counting the batch's earlier drafts as posted (#63), refuses the batch (BUSINESS_RULE_VIOLATION, its documents[i].name in \`issues\`). So does an invoice posting would refuse, with its coreCode there: DISCOUNT_ACCOUNT_MISSING, RETURN_PAST_INVOICE or INVOICE_SOURCE_GONE, as request_approval. Up to ${MAX_BATCH_DOCUMENTS} documents. Agents cannot approve; poll get_batch_approval, then call submit_batch. \`pointsSpent\` (issue 197; read live, not signed; a warning, never a refusal): each credit note of a sale whose earned points later sales used, judged in the order submit_batch posts, after the points the drafts before it earn, use or take back. Issues 245, 250 (read live, not signed, never a refusal), until it is decided: \`writeOffsOnto\`, payments whose write-off posts onto a cash, bank, customer’s or supplier’s account, and \`depreciationsLeftOut\`, months that leave out assets which need depreciation; each { schemaName, name } with request_approval’s \`writeOffOnto\` or \`depreciationLeftOut\` inside: tell the Human before they decide, and do what its \`note\` says. Issue 379: \`opensOnlyIn\` { needs, note }, as request_approval gives it, for all of the batch. Issue 420: \`countAsPaid\`, the payments and entries with request_approval’s \`countsAsPaid\`, the same way: tell the Human each \`note\`. Issue 432: \`foreignPaidBefores\`, the entries with its \`foreignPaidBefore\`, the same. Issue 420: \`heldTaxNotesIn\`, the payments and entries with its \`heldTaxNotes\`, the same. Task fa3 (#246; read live, not signed, never stale, never a refusal): \`fixedAssetWarningsIn\` { documents, names } counts the unposted drafts whose depreciation may be booked twice, and \`fixedAssetWarningsUnavailableIn\` those that couldn't be checked (never count them as free); read get_batch_approval with \`includeItems\` for each item's get_approval \`fixedAssetWarnings\` (a batch's own unposted drafts naming no asset are listed with \`inBatch\` true; they can't be matched until posted) or \`fixedAssetWarningsUnavailable\`. Repeat the current \`words\` to the owner and read get_batch_approval again immediately before any decision is made on the batch. On a payment with a write-off, \`overview.payment\` (also \`byType[].payment\` and an item's \`payment\`) is { paymentType, moved, writtenOff, settled }: \`total\` is the debt settled; say \`moved\`, never \`total\`, as what was received or paid. Issue 265: \`distributionSplits\`, the documents with get_approval's \`distributionSplit\`: tell the Human each \`note\` before asking for a decision, and never approve or post past it on your own (submit_batch posts them too). Issue 273: \`pointsBack\` lists each return of a sale paid with loyalty points in the batch, with get_approval's \`pointsBack\` (\`drafted\` and \`now\` too), worked out in the order submit_batch posts: the returns of a sale before it in the batch count as posted. Issue 288: every credit or debit note in the batch is worked out after the batch's earlier ones of the same invoice, so what is approved can be a cent apart from what the draft holds: tell the Human the approval's (get_batch_approval with includeItems: each item's \`total\`). Returns of one invoice that together bring back more than it has refuse the batch (RETURN_PAST_INVOICE). Issue 259: \`postingMayRefuse\` [{ schemaName, name, index, code?, message }] lists the documents posting may refuse, each tried on its own; a warning, read live and not signed, never a refusal: tell the Human before a decision. \`code\` ${NOT_TRIED}: trying that one failed, so nothing is known about it. \`postingNotesSkipped\`: more than ${POSTING_NOTES_LIMIT} documents (or, without \`above\`, the trial failed: \`message\` says it), so none was tried here and a missing list doesn't mean fine; approving tries them all, and is refused when one can't post. Above ${SLOW_BATCH} its \`message\` says that approving takes minutes: smaller batches are quicker. Ask for them in posting order, each approved and posted before the next, as a batch whose documents wait for another batch's drafts is refused when it is approved. Issue 359: where the company has approval rules, \`rulesApply\` lists those that apply (\`counted\`: the amount held against them; its \`why\` as request_approval gives it, for a document in another currency too) and \`whoCanApprove\` who can approve all of it: tell the owner who has to. When the company requires a second approver, \`whoCanApprove\` leaves out whoever made a document of it (they are in \`madeIt\`; nobody left: tell the owner to name someone else in the rule or turn the second approver off). A rule with \`together\` applies only because one document (the rule's \`of\`) is added up with those before it of the same party, bank account or item (\`together.by\` and \`together.of\`; \`documents\`, \`sum\`, within \`days\`; a document's \`why\` as \`counted.why\`): name them too. A document with \`state\` cancelled paid out and was cancelled since: it still counts, as its money went out. Never ask for the rules to be changed unless the owner says so. With nobody who can approve all of it, it is refused, naming who can approve which: ask in separate batches. Issue 384: \`returnNotes\` { schemaName, name, kind, invoice, returns?, words }[], one for a return: \`charged\` where its invoice's lines were changed and can't be put back (what was charged for these goods), \`sums\` where it takes all that is left and the returns together give back another amount, or where it makes up for a wrong return before it. Display only, never a refusal: tell the Human their words before they decide. Issue 383: the latest decision about a draft counts, so a rejection takes back every earlier approval of it, alone or in a batch; asking again then makes a new batch, with \`overruled\` { approval, by, words }. Never put a draft that was rejected into a batch unless the Human asks for it: the batch's page says that it was, and with \`needsPerson\` only a person can approve the batch.`,
  input: requestInput,
  async run(ctx, input: InferShape<typeof requestInput.shape>, call) {
    const { fyo } = ctx;
    const resumeId =
      call.reference?.schemaName === AGENT_APPROVAL_BATCH
        ? call.reference.name
        : null;
    const out = await requestBatchApproval(fyo, {
      documents: input.documents,
      agentId: input.agentId,
      reason: input.reason,
      key: call.key,
      resumeId,
      onCreate: (id) => call.attach(AGENT_APPROVAL_BATCH, id),
    });
    if (!out.created) await call.attach(AGENT_APPROVAL_BATCH, out.batch.id);
    const items = await getBatchItems(fyo, out.batch.id);
    return {
      result: {
        batch: {
          ...(await describeBatch(fyo, out.batch, {
            vatCuts: true,
            fixedAssetWarnings: true,
          })),
          // Issue 197: not signed.
          ...(await batchPointsSpent(fyo, items, out.batch.status)),
          // Issue 293: bills paid in cash; read live, not signed.
          ...(await batchCashCosts(fyo, items, out.batch.status)),
          // Issues 245, 250: likewise.
          ...(await batchWriteOffsOnto(fyo, items, out.batch.status)),
          ...(await batchCountAsPaid(fyo, items, out.batch.status)),
          ...(await batchOpensOnlyIn(fyo, items, out.batch.status)),
          ...(await batchForeignPaidBefore(fyo, items, out.batch.status)),
          ...(await batchHeldTaxNotes(fyo, out.items, out.batch.status)),
          ...(await batchDepreciationsLeftOut(fyo, items, out.batch.status)),
          ...(await batchPayrollMonths(fyo, items, out.batch.status)),
          // Issue 273: what each return of a points sale gives back.
          ...(await batchPointsBack(fyo, items, out.batch.status)),
          // Issue 259: what posting may refuse, tried one by one.
          ...(await batchPostingNotes(fyo, out.batch, items)),
        },
        alreadyRequested: !out.created,
        ...(out.overruled ? { overruled: out.overruled } : {}),
      },
      reference: { schemaName: AGENT_APPROVAL_BATCH, name: out.batch.id },
    };
  },
};

const getInput = s.object({
  id: s.string({ max: 50, description: 'Batch id, e.g. "APB-0001".' }),
  includeItems: s.optional(
    s.boolean(
      'List every document with its content hash and posted state (default false).'
    )
  ),
  checkCurrent: s.optional(
    s.boolean(
      'Check that each unposted draft still has the content requested (default false; slower on big batches).'
    )
  ),
});

export const getBatchApprovalTool: ReadTool = {
  name: 'get_batch_approval',
  kind: 'read',
  description:
    "One approval batch: status (pending, approved, rejected), effectiveStatus (adds stale, partly-posted, posted, invalid, lapsed, and unverifiable: approved with an approver key replaced since, so it posts nothing until a new batch is requested and approved), the summary the approver saw (counts, debit and credit per account, date range), the batch hash, the decision (with `signatureCheck`: valid, invalid, earlierKey or noKey), how many documents are posted, `cantPost` (with `checkCurrent`: the documents posting would refuse now, and why: goods gone, or left worth less than nothing; an invoice with a `code`: DISCOUNT_ACCOUNT_MISSING, RETURN_PAST_INVOICE or INVOICE_SOURCE_GONE), `submitRefusals` (submits of its drafts refused by a core or tool rule, with codes; `stillRefused` has the last one of each draft that is still not posted) and `lapsed` (one of its drafts was discarded after such a refusal, or its `code` says why, as in get_approval: APPROVER_REVOKED, APPROVER_BROWSER_ENDED, APPROVER_SIGN_IN_UNVERIFIED or APPROVER_CONFIRMATION_ENDED: the batch posts none of its other drafts, which need a new batch). `pointsSpent` (issue 197; read live, not signed; a warning, never a refusal): each credit note of a sale whose earned points later sales used, judged in the order submit_batch posts, after the points the drafts before it earn, use or take back. Each listed item (includeItems) carries the `taxChosen` of get_approval (issue 256; not signed): a tax Pacioli chose, to tell the Human. Issue 318: it carries `foreignLines` of get_approval too, every line, for a journal entry in another currency. Issue 378: and its `rateCheck`, `exchangeGain` and `exchangeLoss`: tell the Human each `warning` RATE_FAR_FROM_BOOKS with both rates; `counted.why` as request_approval gives it. Issues 245, 250 (read live, not signed, never a refusal), until it is decided: `writeOffsOnto`, payments whose write-off posts onto a cash, bank, customer’s or supplier’s account, and `depreciationsLeftOut`, months that leave out assets which need depreciation; each { schemaName, name } with request_approval’s `writeOffOnto` or `depreciationLeftOut` inside: tell the Human before they decide, and do what its `note` says. Issue 379: `opensOnlyIn` { needs, note }, as request_approval gives it, for all of the batch. Issue 420: `countAsPaid`, the payments and entries with request_approval’s `countsAsPaid`, the same way: tell the Human each `note`. Issue 432: `foreignPaidBefores`, the entries with its `foreignPaidBefore`, the same. Issue 420: `heldTaxNotesIn`, the payments and entries with its `heldTaxNotes`, the same. Task fa3 (#246; read live, not signed, never stale, never a refusal): `fixedAssetWarningsIn` { documents, names } counts the unposted drafts whose depreciation may be booked twice, and `fixedAssetWarningsUnavailableIn` those that could not be checked (never count them as free); each listed item (includeItems) carries the `fixedAssetWarnings` of get_approval (unposted drafts of the same batch naming no asset are listed with `inBatch` true) or `fixedAssetWarningsUnavailable`. Repeat the current `words` to the owner and read get_batch_approval again immediately before any decision is made on the batch. On a payment with a write-off, `overview.payment` (also `byType[].payment` and an item's `payment`) is { paymentType, moved, writtenOff, settled }: `total` is the debt settled; say `moved`, never `total`, as what was received or paid. Issue 265: `distributionSplits`, the documents with get_approval's `distributionSplit`: tell the Human each `note` before asking for a decision, and never approve or post past it on your own (submit_batch posts them too). Issue 407: `exemptionsMoved`, the sales with get_approval's `exemptionMoved`: tell the Human each `words`; with `needsPerson` on one, only a person can approve the batch. `taxesLeftOut` (with `checkCurrent`), the sales with get_approval's `taxLeftOut`: only a person can approve the batch (TAX_LEFT_OUT_NEEDS_PERSON). Issue 263: with `checkCurrent`, `staleBecause` \"posts only the money that moved\" is get_approval's `postsDifferently.moved`: request a new batch. `roundedApart` { difference }: `summary.balanced` is false by payments' rounding alone, which the server proved; it isn't a fault. Without it, a batch that doesn't balance must be explained before anyone approves. Issue 273: `pointsBack` lists each return of a sale paid with loyalty points in the batch, with get_approval's `pointsBack` (`drafted` and `now` too), worked out in the order submit_batch posts: the returns of a sale before it in the batch count as posted. Issue 288: a listed item's `total` (includeItems) is what is approved, and for a credit or debit note can be a cent apart from what the draft holds: tell the Human this one. `summary.returns` counts the returns in `summary.bySchema`, by document type; left out when there are none." +
    ` Issue 414: \`waitsForOwner\` { approver, since, why } when it was approved by an approver signed in with a password whom the owner has to confirm first (why \`tap\`: a new password the owner hasn't confirmed yet; \`noPassword\`: they have none now, after the owner's No or in a copy; \`peopleConfirmed\`: passkeys are on): it hasn't lapsed and posts nothing until then, and posting it is refused (APPROVAL_WAITS_FOR_OWNER). With \`tap\`: tell the owner once that Settings, Users shows how that person's sign-in stands and that it can be taken back there; don't ask for approval again or discard the draft, and never ask for, pass on or confirm a number on anybody's screen. With \`noPassword\`: tell the owner once that it posts after that person gets a new passphrase and is confirmed, or that taking it back on Settings, Users lets it be asked for again. With \`peopleConfirmed\` (they sign in with a password the owner's passkey hasn't confirmed as they are now): it hasn't lapsed, and it can be considered for posting after the owner confirms that person with their passkey ("Confirm with your passkey" on Settings, Users); the other posting checks still apply. Tell the owner once; don't ask for approval again or discard the batch. If it shouldn't post, the owner ends that person's browser there, or takes it back if it signed out.` +
    ` Issue 398: \`openedWith\` (a till session's batch that waits): about the cashier's sign-in it was opened with, as list_till_sessions has it: a note for the approver, no reason for a yes or a no from you.` +
    ` Issue 359: \`rulesApply\`, \`whoCanApprove\` and \`madeIt\` as request_batch_approval gives them. Issue 259: \`postingMayRefuse\` and \`postingNotesSkipped\` are request_batch_approval's, given with \`checkCurrent\` while the batch waits (leave it out when you only poll): what posting may refuse, tried now, or that more than ${POSTING_NOTES_LIMIT} documents weren't tried one by one. Tell the Human before a decision. \`notesShown\` (with \`checkCurrent\` while it waits): a mark of its notes; whoever approves with it is refused (NOTES_CHANGED) once the notes are others, and reads it again. It is no note itself: never tell the Human it, nor take an empty \`own\` as a sign that nothing stands beside it; tell the Human the notes. Issue 327: \`couponsShort\` (a till session's batch, with \`checkCurrent\`): a coupon has fewer uses left than the session's sales need, so posting would refuse one; tell the owner its \`message\`, and raise the limit only when they ask for it. Issue 325, a till session's batch, with \`checkCurrent\`: \`pricesPaid\` (what changed since its sales, from what to what, when, by which agent as its call named itself, and the sales: they post at the prices their customers paid), \`changedWhileOpen\` (rules made or changed while the till was open, with \`lessPaid\`, how much less the customers paid before tax than with the rule before; null for a rule made then: \`lessThanWithoutRule\` compares with no rule): tell the owner both before they decide. An item of \`notCurrent\` with \`noProof\` (\`noRecord\` or \`saleChanged\`) can't post: tell the owner what its message says, and change nothing until they ask. For a till session's batch, \`postingMayRefuse\` tells what posting does as if a person approves it; only then do these prices stand. Issue 384: \`returnNotes\` { schemaName, name, kind, invoice, returns?, words }[], one for a return: \`charged\` where its invoice's lines were changed and can't be put back (what was charged for these goods), \`sums\` where it takes all that is left and the returns together give back another amount, or where it makes up for a wrong return before it. Display only, never a refusal: tell the Human their words before they decide. Issue 319: \`billsWithPrepaidLines\` and \`invoicesWithDeferredLines\`, for lines on an account for costs or income in advance: each has schemaName, name and what get_approval has for one document (\`prepaidLines\`, \`deferredLines\`); \`returnedMonths\` the same way, for a return whose invoice or bill has months booked already, or with \`entry\` whose income or cost a linked journal entry's schedule goes on spreading (then \`first.words\` too, what to do before the approval); tell the Human the words. Issue 383: \`overruled\`: documents of an approved batch that were rejected later (\`by\`, \`reason\`, \`words\`; the first 20): its approval no longer counts for them. \`leftOut\` { count, documents, nothingPosts } is all that submit_batch leaves out for that (with includeItems, each has \`wontPost\`); with \`nothingPosts\` it posts nothing more. \`alsoHeld\` { entry, count }: that many more, not in \`count\`, stay out only because journal entry \`entry\` is left out; ask the Human whether they stand without it, and only then ask for them in a new batch. \`rejectedBefore\` { count, documents }: those of it that were rejected before this request, each with \`changed\`, \`as\` and \`undoes\` as get_approval's. Issue 268: \`withdrawn\`: a person withdrew this approval before it posted (who, when, why, \`then\` of each document, \`newRequest\`, \`mayDecide\`): nothing posts on it, tell the Human. \`afterWithdrawal\`: asked for after that, so only \`mayDecide\` or the owner can approve it. With \`money\` (there or in \`withdrawnNearby\`), its money may have left already (\`unknown\`), or did in another amount or to another payee (\`sentOther\`), or did as approved (\`sent\`, with \`on\`, \`dated\`, \`inBooks\`, \`otherDay\`, \`changed\`, \`earlier\` as get_approval's): tell the Human before they approve.`,
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const batch = await getBatch(ctx.fyo, input.id);
    if (!batch)
      throw fieldError(
        'id',
        `Approval batch "${input.id}" does not exist`,
        'NOT_FOUND'
      );
    const items = await getBatchItems(ctx.fyo, batch.id);
    return {
      ...(await describeBatch(ctx.fyo, batch, {
        vatCuts: true,
        items: input.includeItems,
        checkCurrent: input.checkCurrent,
        fixedAssetWarnings: true,
      })),
      ...(await batchPointsSpent(ctx.fyo, items, batch.status)),
      // Issue 293: bills paid in cash; read live, not signed.
      ...(await batchCashCosts(ctx.fyo, items, batch.status)),
      // Issues 245, 250: likewise.
      ...(await batchWriteOffsOnto(ctx.fyo, items, batch.status)),
      ...(await batchCountAsPaid(ctx.fyo, items, batch.status)),
      ...(await batchOpensOnlyIn(ctx.fyo, items, batch.status)),
      ...(await batchForeignPaidBefore(ctx.fyo, items, batch.status)),
      ...(await batchHeldTaxNotes(ctx.fyo, items, batch.status)),
      ...(await batchDepreciationsLeftOut(ctx.fyo, items, batch.status)),
      ...(await batchPayrollMonths(ctx.fyo, items, batch.status)),
      ...(await batchPointsBack(ctx.fyo, items, batch.status)),
      // Issue 259: tried again only when asked, as polling needn't.
      ...(input.checkCurrent
        ? await batchPostingNotes(ctx.fyo, batch, items)
        : {}),
      ...(input.checkCurrent ? await withNotesShown(ctx.fyo, batch.id) : {}),
    };
  },
};

const listInput = s.object({
  status: s.optional(s.enum(['pending', 'approved', 'rejected'] as const)),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 50.' })),
});

export const listBatchApprovalsTool: ReadTool = {
  name: 'list_batch_approvals',
  kind: 'read',
  description:
    'Approval batches, newest first, with their summary, decision and how many documents are posted.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const batches = await listBatches(ctx.fyo, {
      status: input.status,
      limit: input.limit ?? 50,
    });
    const out = [];
    for (const b of batches) out.push(await describeBatch(ctx.fyo, b));
    return { count: out.length, batches: out };
  },
};

const submitInput = s.object({
  ...writeFields,
  batchId: s.string({
    max: 50,
    description: 'Approved batch id, e.g. "APB-0001".',
  }),
  limit: s.optional(
    s.int({
      min: 1,
      max: MAX_BATCH_DOCUMENTS,
      description:
        'Post at most this many documents in this call (default: all).',
    })
  ),
  toldReplies: s.optional(
    s.array(s.int({ min: 1, max: 1_000_000 }), {
      max: 200,
      description:
        'After ANSWER_SINCE_APPROVAL: the numbers of the answers the Human (never a Delegate) has heard word for word, and after hearing them said to post as approved. The answer itself, even one that says to post, is not that word. Never one that you haven\'t told them. One with onlyOwner in list_questions, or not there any more: you don\'t have its words, so tell the owner its number, and they read it on the page “People your agent may ask” before they say whether to post.',
    })
  ),
});

type Stop = {
  schemaName: string;
  name: string;
  code: string;
  error: string;
  details: unknown;
  /** Issue 407: what the batch no longer covers, for a known cause. */
  outdated?: { schemaName: string; name: string; staleCause?: string }[];
};

export const submitBatchTool: WriteTool = {
  name: 'submit_batch',
  kind: 'write',
  description:
    'Post the drafts of an approved batch, in the order they were requested, each through the posting gate exactly like submit_document (also APPROVAL_RULES_NOT_MET, with its `booksRate`). Documents already posted from this batch are skipped, so calling again continues where an earlier call stopped: after one that ended with stoppedAt or at its limit, with a new idempotencyKey. It stops at the first document the core or the gate refuses (for example one edited after the request, APPROVAL_STALE) and reports it in stoppedAt; everything before it stays posted. Issue 407: where Pacioli knows why the approval no longer covers it (`staleCause`), `stoppedAt.outdated` names it and the others of the batch that it can tell now, each with its cause: tell the Human why, and ask for each by itself with request_approval. Once approved, submit_batch goes on with them and the others; if another has changed too, it stops there and says so. `postedElsewhere`: posted as well, but under another approval (`approvalId`). It is in the books: don\'t ask for it or post it again. Use limit to post a large batch in parts (entries that belong together, as draft_late_bill_entries makes them, post whole, also past the limit). A large batch can take minutes. If a call gets no answer it may still be running: send the same idempotencyKey and input again (it waits behind the first and gets its answer), or read get_batch_approval, which also waits until the batch ends. Use a new key only once you know that the first call has ended. Issue 383: a rejection takes back every earlier approval of a draft. It looks for such drafts before it posts anything: an invoice, a payment or a goods document is left out with those that name it, and the others post (`notPosted`, `notPostedWords`); tell the Human. With a journal entry left out nothing of the batch posts (APPROVAL_REJECTED, `reason` JOURNAL_ENTRY_TAKEN_BACK), as entries can belong together: ask the Human whether the others stand without it, and only then for them in a new batch. Issue 407, United States: `customersExemptNow` and `usualTaxesSince` as submit_document says of one; tell the Human each `message`. ANSWER_SINCE_APPROVAL (issue 310): somebody answered a question about a document of the batch, and whoever approved it wasn\'t shown the answer; or they were, and the owner has since taken back that it belongs there (`takenBack`). Nothing was posted and the approval stays valid. Tell the Human, also when a Delegate approved it, what the answer says, word for word, and wait. Pass its number in `toldReplies`, with a new idempotencyKey, only after they have said, after hearing it, to post as approved. If they don\'t, or they want the draft changed, don\'t post. It stops the whole batch before anything posts. With `approvalStale` on the documents, and no `toldReplies` in `details`, no document left in the batch is as it was approved, so that approval can\'t post any of them: tell the Human the answer, and ask for approval again.',
  input: submitInput,
  async run(ctx, input: InferShape<typeof submitInput.shape>, call) {
    const batch = await getBatch(ctx.fyo, input.batchId);
    if (batch?.draftedBy) {
      // #11: a batch requested from the approval UI is posted there.
      throw new AgentToolError(
        'FORBIDDEN',
        `Approval batch ${batch.id} was requested from the approval UI by ${batch.draftedBy}, for drafts a person made there; it is posted from the UI. An agent cannot post it. Nothing was posted.`,
        { field: 'batchId', batchId: batch.id }
      );
    }
    const result = await postApprovedBatch(
      ctx.fyo,
      input,
      { agentId: input.agentId, key: call.key },
      async (documents) => {
        // Issue 310: an answer that whoever approved the batch wasn't shown.
        await assertAnswersKnown(
          ctx.fyo,
          documents,
          input.toldReplies,
          openInBatch(ctx.fyo, batch!.id, documents)
        );
        await call.attach(AGENT_APPROVAL_BATCH, input.batchId);
      }
    );
    return {
      result,
      reference: { schemaName: AGENT_APPROVAL_BATCH, name: result.batchId },
    };
  },
};

/** Thrown to take back a set of which one stopped; never leaves this file. */
class SetStopped extends Error {}

/** Issue 301: each unposted item that belongs to a set, with its set. */
async function yearMoveSets(
  fyo: Fyo,
  items: BatchItem[]
): Promise<Map<string, BatchItem[]>> {
  const rows = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['name', 'date', YEAR_MOVE_OF, YEAR_MOVE_AFTER],
    filters: { [YEAR_MOVE_OF]: ['!=', ''] },
  })) as Record<string, string | null>[];
  const out = new Map<string, BatchItem[]>();
  if (!rows.length) return out;
  const byName = new Map(rows.map((r) => [r.name, r]));
  const sets = new Map<string, BatchItem[]>();
  for (const x of items) {
    const row =
      x.schemaName === 'JournalEntry' && !x.consumedAt && byName.get(x.name);
    if (!row) continue;
    const of = row[YEAR_MOVE_OF]!;
    sets.set(of, [...(sets.get(of) ?? []), x]);
  }
  // The first entry before those that follow it, whatever the batch's order.
  const later = (x: BatchItem) =>
    byName.get(x.name)![YEAR_MOVE_AFTER] ? 1 : 0;
  for (const set of sets.values()) {
    set.sort((a, b) => later(a) - later(b));
    for (const x of set) out.set(x.id, set);
  }
  return out;
}

/**
 * Post the drafts of an approved batch in order, each through the posting
 * gate: submit_batch, and (#11) the approver surface's post route for a
 * batch drafted in the approval UI, which calls it under runAsApprover.
 * `beforePosting` runs once the batch is checked, before the first posting,
 * with the documents that are left to post.
 */
export async function postApprovedBatch(
  fyo: Fyo,
  input: { batchId: string; limit?: number },
  by: { agentId: string; key: string },
  beforePosting: (left: BatchItem[]) => Promise<void> = () =>
    Promise.resolve()
) {
  const batch = await getBatch(fyo, input.batchId);
  if (!batch)
    throw fieldError(
      'batchId',
      `Approval batch "${input.batchId}" does not exist`,
      'NOT_FOUND'
    );
  if (batch.status !== 'approved') {
    throw new AgentToolError(
      batch.status === 'pending' ? 'APPROVAL_PENDING' : 'APPROVAL_REJECTED',
      batch.status === 'pending'
        ? `Approval batch ${batch.id} is still pending; wait for the approver's decision. Nothing was posted.`
        : `Approval batch ${batch.id} was rejected by ${
            batch.approverId ?? 'the approver'
          }: ${batch.decisionReason ?? 'no reason given'}. Nothing was posted.`,
      { field: 'batchId', batchId: batch.id, status: batch.status }
    );
  }
  // Lead's discard rule: a lapsed batch posts nothing. #95 S3-1: nor one
  // decided with a named approver's sign-in revoked since (as a revoke
  // lapse, recorded or not).
  // Issue 365: nor with one that the owner's key didn't sign.
  const lapse = await lapseNow(fyo, batch);
  if (lapse?.code === APPROVER_SIGN_IN_UNVERIFIED) {
    const [of] = await getBatchItems(fyo, batch.id);
    if (of) await keepUnverifiedLapse(fyo, batch, of);
    // Issue 192: of a till session, its page says what can be done.
    const words = String(lapse.message);
    throw new AgentToolError(
      'APPROVAL_REQUIRED',
      batch.till ? forTillSession(words) : words,
      {
        field: 'batchId',
        batchId: batch.id,
        lapsed: true,
        lapseCode: lapse.code,
      }
    );
  }
  // Issue 268: a person withdrew it; it says who may decide now.
  if (lapse?.code === WITHDRAWN) {
    const [of] = await getBatchItems(fyo, batch.id);
    throw await withdrawnError(
      fyo,
      { schemaName: 'Approval batch', name: batch.id, action: 'submit' },
      batch.id,
      {
        field: 'batchId',
        batchId: batch.id,
        ...(of ? { schemaName: of.schemaName, documentName: of.name } : {}),
      }
    );
  }
  if (isWayEnded(lapse?.code)) {
    const [of] = await getBatchItems(fyo, batch.id);
    if (of) await keepUnverifiedLapse(fyo, batch, of);
  }
  if (lapse) {
    throw new AgentToolError(
      'APPROVAL_REQUIRED',
      // #95: a named approver revoked before it posted, or a discard.
      lapse.code === 'APPROVER_REVOKED'
        ? `Approval batch ${batch.id} lapsed: the named approver who approved it was revoked before it posted (APPROVER_REVOKED); it posts nothing. Request a new batch: another approver decides it. Nothing was posted.`
        : isWayEnded(lapse.code)
        ? `Approval batch ${batch.id} lapsed: ${wayEndedWords([
            lapse.code,
          ])}; it posts nothing. Ask the owner to look at its documents first, and request a new batch only when they say it is right. Nothing was posted.`
        : `Approval batch ${batch.id} lapsed when ${lapse.schemaName} ${
            lapse.name
          } was discarded after ${
            lapse.code === 'APPROVER_KEY_REPLACED'
              ? 'the approver key was replaced'
              : 'a refused submit'
          } (${String(
            lapse.code
          )}); it posts nothing. Request a new batch for its other drafts. Nothing was posted.`,
      {
        field: 'batchId',
        batchId: batch.id,
        lapsed: true,
        ...(lapse.code === 'APPROVER_REVOKED' || isWayEnded(lapse.code)
          ? { lapseCode: lapse.code }
          : {}),
      }
    );
  }
  const waits = await waitsForOwner(fyo, batch);
  if (waits)
    throw new AgentToolError(
      APPROVAL_WAITS,
      `Approval batch ${batch.id} posts nothing yet: ${waitsWords(
        waits
      )}. Nothing was posted.`,
      { field: 'batchId', batchId: batch.id, waitsForOwner: waits }
    );
  const items = await getBatchItems(fyo, batch.id);
  // Lead r42: verified with this company's token only (refused otherwise).
  assertApproverCompany(fyo);
  const token = approverToken();
  const check = token ? await batchCheckOf(fyo, token, batch) : null;
  const integrity = await batchProblem(batch, items);
  // #87 (lead r164): decided with a key today's can't check. Refused as
  // before (the gate is unchanged), in words that say why and to ask again.
  if (check && uncheckable(check) && !integrity) {
    throw new AgentToolError(
      'APPROVAL_INVALID',
      `Approval batch ${batch.id} ${uncheckableWords(
        check
      )}. Nothing was posted. It needs approving again: ${
        batch.till
          ? `the cashier requests till session ${batch.till.session}'s batch again (closing)`
          : 'request a new batch (request_batch_approval) for its drafts'
      }, and an approver approves that one.`,
      { field: 'batchId', batchId: batch.id, signature: check }
    );
  }
  // Issue 199: replaced by a newer request: what it hasn't posted is the
  // newer one's.
  if (batch.supersededBy && items.some((i) => !i.consumedAt))
    throw new AgentToolError(
      'CONFLICT',
      `Approval batch ${batch.id} was replaced by ${batch.supersededBy} and posts nothing any more. Nothing was posted; that one is the one to approve and post.`,
      {
        field: 'batchId',
        batchId: batch.id,
        reason: 'SUPERSEDED',
        supersededBy: batch.supersededBy,
      }
    );
  const problem =
    (check !== 'valid' ? 'its decision signature does not verify' : null) ??
    integrity;
  if (problem) {
    throw new AgentToolError(
      'APPROVAL_INVALID',
      `Approval batch ${batch.id} cannot be used: ${problem}. Nothing was posted; request a new batch.`,
      { field: 'batchId', batchId: batch.id }
    );
  }

  const left = await leftOutOf(fyo, batch, items);
  const none = nothingPosts(batch, left);
  if (none) throw none;
  const leftOut = left.out;

  await beforePosting(
    items.filter((i) => !i.consumedAt && !leftOut.has(i.id))
  );
  const posted: { schemaName: string; name: string }[] = [];
  const postedElsewhere: {
    schemaName: string;
    name: string;
    approvalId: string | null;
  }[] = [];
  let alreadyPosted = 0;
  // Issue 325: what posted at the price the customers paid.
  const paid: PricePaid[] = [];
  let stoppedAt: Stop | null = null;

  /** Posts one, or says why the batch stops there; what it wrote is kept. */
  type Stopped = {
    stop: Stop;
    refused?: { doc: Doc; error: unknown };
    /** Issue 301: the rest of its set, refused with it. */
    others?: BatchItem[];
  };
  const postOne = async (item: BatchItem): Promise<Stopped | null> => {
    let doc: Doc;
    try {
      doc = await loadDoc(fyo, item.schemaName, item.name, 'name');
    } catch (error) {
      return { stop: stop(item, error) };
    }

    if (doc.submitted && !doc.cancelled) {
      // Posted already: by this batch in an interrupted call (no single
      // approval was used for it), or on another approval.
      const matches = await matchesOfPosted(fyo, doc, 'submit');
      const single = (
        await listApprovalRecords(fyo, {
          schemaName: item.schemaName,
          name: item.name,
          action: 'submit',
        })
      ).find(
        (a) =>
          a.consumedAt && matches(a, approvalContent(doc, 'submit'))
      );
      const other = single?.id ?? (await postedByOther(fyo, item));
      if (!other && matches(item, approvalContent(doc, 'submit'))) {
        await consumeApprovalRef(fyo, item.id, by);
        posted.push({ schemaName: item.schemaName, name: item.name });
      } else {
        postedElsewhere.push({
          schemaName: item.schemaName,
          name: item.name,
          approvalId: other,
        });
      }
      return null;
    }

    let ref: string | null;
    try {
      ref = await runInBatch(batch.id, () =>
        collectingPaid(paid, () => submitChecked(fyo, doc))
      );
    } catch (error) {
      return { stop: stop(item, error), refused: { doc, error } };
    }
    if (!ref) {
      return {
        stop: stop(
          item,
          new AgentToolError(
            'EXECUTION_ERROR',
            `${item.schemaName} ${item.name}: submit() returned without an approval from the posting gate. Investigate before continuing.`
          )
        ),
      };
    }
    await consumeApprovalRef(fyo, ref, by);
    if (ref === item.id)
      posted.push({ schemaName: item.schemaName, name: item.name });
    else
      postedElsewhere.push({
        schemaName: item.schemaName,
        name: item.name,
        approvalId: ref,
      });
    return null;
  };

  /** Issue 301: entries that belong together, in one transaction. */
  const postSet = async (set: BatchItem[]): Promise<Stopped | null> => {
    const names = set.map((x) => x.name);
    const before = [posted.length, postedElsewhere.length];
    const at: { stopped: Stopped | null } = { stopped: null };
    try {
      await postingYearMove(fyo, names, async () => {
        for (const x of set) {
          at.stopped = await postOne(x);
          if (at.stopped) throw new SetStopped();
        }
      });
      return null;
    } catch (error) {
      posted.length = before[0];
      postedElsewhere.length = before[1];
      const { stop: why, refused } = at.stopped ?? {
        stop: stop(set[0], error),
        refused: { error },
      };
      // What it wrote is taken back, so the draft is read again.
      const doc = await loadDoc(fyo, why.schemaName, why.name, 'name');
      const discard = SUBMIT_REFUSAL_CODES.includes(why.code)
        ? ` If they are not to post, discard them in this order: ${[...names]
            .reverse()
            .join(', ')}.`
        : '';
      return {
        stop: {
          ...why,
          error:
            names.length > 1
              ? `${why.error} That refused ${why.name}, and ${names.join(
                  ' and '
                )} post together: none did.${discard}`
              : why.error,
        },
        ...(refused ? { refused: { doc, error: refused.error } } : {}),
        others: set.filter((x) => x.name !== why.name),
      };
    }
  };

  const sets = await yearMoveSets(fyo, items);
  const done = new Set<string>();
  for (const item of items) {
    if (item.consumedAt) {
      alreadyPosted++;
      continue;
    }
    // Issue 383: the others have their own yes; the gate would refuse this one.
    if (done.has(item.id) || leftOut.has(item.id)) continue;
    if (input.limit && posted.length >= input.limit) break;

    const set = sets.get(item.id);
    for (const x of set ?? []) done.add(x.id);
    const stopped = set ? await postSet(set) : await postOne(item);
    if (!stopped) continue;
    stoppedAt = stopped.stop;
    stoppedAt.error += sameGoodsLeftOut(left, items, stoppedAt);
    // Issue 407: which documents stop it, and that the others needn't wait.
    const outdated = await outdatedStop(fyo, batch, stoppedAt);
    if (outdated) {
      stoppedAt.error += outdated.words;
      stoppedAt.outdated = outdated.outdated;
    }
    // Lead's discard rule: a core or tool refusal under the batch is
    // recorded on it, so the draft can be discarded (lapse.ts).
    if (stopped.refused) {
      const { doc, error } = stopped.refused;
      const caller = { agentId: by.agentId, key: by.key, batch: batch.id };
      await recordSubmitRefusal(fyo, doc, error, caller);
      // Issue 301: a set is refused whole, so each of its drafts can be
      // discarded, the later one first.
      for (const x of stopped.others ?? []) {
        const other = await loadDoc(fyo, x.schemaName, x.name, 'name');
        const e = toAgentToolError(error);
        await recordSubmitRefusal(
          fyo,
          other,
          new AgentToolError(
            e.code,
            `${x.name} posts together with ${stoppedAt.name}, which was refused: ${e.message}`,
            e.details
          ),
          caller
        );
      }
    }
    break;
  }

  const pricesPaid = groupPaid(fyo, paid);
  if (pricesPaid.length)
    await recordPricesPaid(fyo, batch, 'POSTED', pricesPaid, by);

  // Issue 407: as submit_document says it of one.
  const exemptNow: { name: string; taxes: string[]; message: string }[] =
    [];
  const taxesSince: { name: string; message: string }[] = [];
  const noTaxes: { name: string; message: string }[] = [];
  const leftLater: { name: string; message: string }[] = [];
  const before: { name: string; message: string }[] = [];
  const cutBefore: { name: string; message: string }[] = [];
  for (const d of posted) {
    if (d.schemaName === ModelNameEnum.Shipment) {
      const shipment = await loadDoc(fyo, d.schemaName, d.name, 'name');
      const { fuelInvoicedBefore: its } = await invoicedBeforeField(shipment);
      // A sale of this same batch is told by its own name.
      if (its?.invoices.some((i) => !posted.some((p) => p.name === i.name)))
        before.push({ name: d.name, ...its });
      const { vatCutInvoicedBefore: at8 } = await vatCutInvoicedBeforeField(
        shipment
      );
      if (at8) cutBefore.push({ name: d.name, ...at8 });
    }
    const isSale = d.schemaName === ModelNameEnum.SalesInvoice;
    if (!isSale && d.schemaName !== ModelNameEnum.PurchaseInvoice) continue;
    const doc = await loadDoc(fyo, d.schemaName, d.name, 'name');
    const { postedWithoutTax: bare } = await postedWithoutTax(doc);
    if (bare) noTaxes.push({ name: d.name, ...bare });
    if (isSale) {
      const { fuelLeftLater: later } = await leftLaterField(doc);
      if (later) leftLater.push({ name: d.name, ...later });
      const { customerExemptNow: said } = await customerExemptNow(doc);
      if (said) exemptNow.push({ name: d.name, ...said });
      const { usualTaxSince: since } = await taxSetSince(doc, batch.id);
      if (since) taxesSince.push({ name: d.name, ...since });
    }
  }

  // Remaining: drafts of this batch not posted yet (an item whose
  // document was posted on another approval stays unconsumed but is done).
  let remaining = 0;
  for (const i of await getBatchItems(fyo, batch.id)) {
    if (i.consumedAt) continue;
    const row = (await fyo.db.exists(i.schemaName, i.name))
      ? ((await fyo.db.get(i.schemaName, i.name, ['submitted'])) as {
          submitted?: unknown;
        })
      : null;
    if (!row?.submitted) remaining++;
  }
  return {
    batchId: batch.id,
    posted: posted.length,
    alreadyPosted,
    postedElsewhere,
    remaining,
    complete: remaining === 0,
    stoppedAt,
    ...(leftOut.size
      ? {
          notPosted: [...leftOut.values()],
          notPostedWords: `${leftOutWords([
            ...leftOut.values(),
          ])}: not posted. ${leftOutNext([...leftOut.values()])}`,
        }
      : {}),
    documents: posted,
    ...(pricesPaid.length ? { pricesPaid } : {}),
    ...(exemptNow.length ? { customersExemptNow: exemptNow } : {}),
    ...(noTaxes.length ? { postedWithoutTax: noTaxes } : {}),
    ...(leftLater.length ? { fuelLeftLater: leftLater } : {}),
    ...(before.length ? { fuelInvoicedBefore: before } : {}),
    ...(cutBefore.length ? { vatCutInvoicedBefore: cutBefore } : {}),
    ...(taxesSince.length ? { usualTaxesSince: taxesSince } : {}),
  };
}

function stop(
  item: { schemaName: string; name: string },
  error: unknown
): Stop {
  const e = toAgentToolError(error);
  return {
    schemaName: item.schemaName,
    name: item.name,
    code: e.code,
    error: e.message,
    details: e.details ?? null,
  };
}
