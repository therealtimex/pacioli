/**
 * The server's posting gate (Spike 03 / WP2.2), on the approval store.
 *
 * The core (models/posting/gate.ts) asks the gate registered on its Fyo
 * before it writes a document as submitted or cancelled, with the content it
 * is about to write. This gate is the only approval check in the server:
 * submit_document and cancel_document call `doc.submit()` / `doc.cancel()`
 * and the core asks here. There is no second check in the tools.
 *
 * It allows a posting only when the approval store holds an approval that is
 * - for this document and this action (`submit` or `cancel`),
 * - `approved`, with a decision signature that verifies against the approver
 *   token and a snapshot that hashes to its contentHash,
 * - for exactly the content being written (for `cancel`, the content is
 *   `{ action: 'cancel', document: <posting content> }`).
 * For a submit, an unconsumed item of an approved batch (agent-tools/
 * batches.ts) allows it too, when the batch's signature verifies, its items
 * still hash to its batch hash and the item's content hash is the one being
 * written.
 * The decision's `ref` is the approval id (or the batch item id); the tools
 * mark it consumed after the core has posted (`approvalRefFor`).
 *
 * Refused, whatever approvals exist:
 * - Derived postings (`derivedFrom` set: an invoice's automatic payment or
 *   stock transfer, or a payment the core cancels with its invoice). Each
 *   posting needs its own approval. To keep the core from writing half of
 *   such a chain, the parent is refused up front too: a submit whose content
 *   has `makeAutoPayment` or `makeAutoStockTransfer` on, and the cancel of an
 *   invoice that still has posted payments.
 * - Document types the approval store does not cover (any posting type
 *   outside POSTABLE_SCHEMAS; since #18 the stock documents are covered).
 * - Issue 359: everything while the company's approval rules can't be
 *   trusted; and a document that a rule covers, unless somebody in the list
 *   of each such rule decided it, under the rules in force or the versions
 *   before them (agent-tools/ruleJudgement.ts).
 *
 * Where no gate is registered (the desktop app), the core refuses every
 * posting while AccountingSettings.requirePostingApproval is on (fail closed).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  postingAllowedBy,
  PostingDecision,
  PostingGate,
  PostingRefusedError,
  PostingRequest,
  SIGN_OFF_NOT_REQUIRED,
} from 'models/posting/gate';
import { lapseOf, recordApprovalEvent } from './approvalEvents';
import {
  APPROVER_SIGN_IN_UNVERIFIED,
  APPROVAL_WAITS,
  WaitsForOwner,
  waitsWords,
  wayEndedWords,
  UnverifiedLapse,
  forTillSession,
} from './signInEnd';
import {
  ApprovalAction,
  POSTABLE_SCHEMAS,
  approvalContentOf,
  contentHashOf,
  findCurrentApproval,
  listApprovalRecords,
  markConsumed,
  livePaymentsError,
  livePaymentsOf,
  tillSessionDocumentError,
  uncheckableWords,
  directionCorrectedSentence,
  ruleMayAskSignOff,
} from './approvals';
import type {
  DirectionCorrected,
  RefusedByRules,
  SignatureCheck,
} from './approvals';
import { currentSubmittingBatch, findBatchItemFor, getBatch } from './batches';
import { AgentToolError } from './errors';
import { stopError } from './approvalStops';
import { coversMoreNow, StaleWhy, whyFields, whyWords } from './staleCause';
import { einvoiceMovedWords } from './einvoiceApproval';
import { postingOf, postsDifferentlyError as stale } from './postingPreview';
import type { PostingLine } from './postingPreview';
import { canPutBack, wayBack } from './linesPutBack';
import { returnsMovedSentence, returnsMovedSince } from './returnsMoved';
import { judge, refusalUnder, rulesInForce } from './ruleJudgement';
import type { ReturnsMoved } from './returnsMoved';

export const APPROVALS_GATE_ID = 'agent-approvals';

/**
 * The full AgentToolError (with details such as approvalId) behind the last
 * refusal of each document instance, so a tool can show the agent the same
 * error it would have raised itself. The core only carries code and message.
 */
const refusals = new WeakMap<Doc, AgentToolError>();

/**
 * Issue 360: the last refusal of a company's gate, for a caller that never
 * sees the document that was asked about (confirm_order).
 */
const lastRefusal = new WeakMap<Fyo, AgentToolError>();

function deny(request: PostingRequest, error: AgentToolError): PostingDecision {
  refusals.set(request.doc, error);
  lastRefusal.set(request.doc.fyo, error);
  return { allow: false, code: error.code, message: error.message };
}

function refused(
  request: PostingRequest,
  message: string,
  details: Record<string, unknown> = {}
) {
  return deny(
    request,
    new AgentToolError('POSTING_REFUSED', message, {
      field: 'name',
      schemaName: request.schemaName,
      documentName: request.name,
      action: request.action,
      ...details,
    })
  );
}

interface RulesNow {
  /** Whether a rule applies, so that somebody has to decide it. */
  asked: () => Promise<boolean>;
  /** Why the rules in force don't let this decision post. */
  refuses?: RefusedByRules;
}

/**
 * Issue 359: the approval rules on what is about to be written. Throws while
 * they can't be trusted.
 */
async function judgeNow(
  fyo: Fyo,
  request: PostingRequest,
  posting: () => Promise<PostingLine[]>
): Promise<RulesNow> {
  const inForce = await rulesInForce(fyo);
  if (!inForce) return { asked: () => Promise.resolve(false) };
  const { schemaName, name, action } = request;
  const document = {
    schemaName,
    name,
    action,
    content: approvalContentOf(request.content, action),
    posting,
  };
  return {
    asked: async () =>
      (await judge(fyo, inForce, [{ ...document, asked: null }]))[0].applies
        .length > 0,
    refuses: (decision, asked) =>
      refusalUnder(fyo, inForce, [{ ...document, asked }], decision),
  };
}

/**
 * #53 (lead r52): a purchase order's `confirm`. Only a PurchaseOrder; allowed
 * by a current, approved, verifying `confirm` approval of the same origin
 * (#11), not lapsed (cancelled or deleted order, or one requested before
 * this order was made). When the threshold doesn't require one
 * (`request.required` false), the confirm is allowed either way, naming a
 * current approval if there is one (D4).
 */
async function confirmDecision(
  request: PostingRequest,
  fyo: Fyo
): Promise<PostingDecision> {
  if (request.schemaName !== 'PurchaseOrder') {
    return refused(
      request,
      `${request.schemaName} ${request.name}: only a purchase order is confirmed with an approval. Nothing was confirmed.`
    );
  }
  let rules: RulesNow;
  try {
    // A confirm posts nothing: no posting is stored, compared or counted.
    rules = await judgeNow(fyo, request, () => Promise.resolve([]));
  } catch (error) {
    // Whatever the threshold says: the rules may ask for a sign-off.
    if (!(error instanceof AgentToolError)) throw error;
    return deny(request, error);
  }
  try {
    const approval = await findCurrentApproval(fyo, {
      schemaName: request.schemaName,
      name: request.name,
      action: 'confirm',
      currentContent: approvalContentOf(request.content, 'confirm'),
      postingNow: () => Promise.resolve([]),
      refusedByRules: rules.refuses,
    });
    return { allow: true, ref: approval.id };
  } catch (error) {
    if (!(error instanceof AgentToolError)) throw error;
    if (!request.required && !(await rules.asked()))
      return { allow: true, ref: SIGN_OFF_NOT_REQUIRED };
    // Issue 383: confirm_order doesn't have the document, which `refusalFor`
    // asks for, so the rejection that counts goes with the answer.
    const { reason, approved, overruledBy } = error.details ?? {};
    return {
      ...deny(request, error),
      ...(overruledBy ? { details: { reason, approved, overruledBy } } : {}),
    } as PostingDecision;
  }
}

export const approvalsPostingGate: PostingGate = {
  id: APPROVALS_GATE_ID,
  /** Issue 384. */
  async canPutLinesBack(invoice) {
    return canPutBack((await wayBack(invoice as Invoice)).why);
  },
  /** #53: the confirm happened (same transaction): the approval is used. */
  async confirmed(fyo, ref, by) {
    await markConsumed(fyo, ref, by);
  },
  /**
   * #53: an order cancelled or deleted (same transaction): each of its
   * open confirm approvals (pending or approved, unused, not lapsed) lapses.
   */
  async orderClosed(fyo, order, how) {
    const approvals = await listApprovalRecords(fyo, {
      schemaName: order.schemaName,
      name: order.name,
      action: 'confirm',
    });
    for (const a of approvals) {
      if (a.consumedAt || !(a.status === 'pending' || a.status === 'approved'))
        continue;
      if (await lapseOf(fyo, a.id)) continue;
      await recordApprovalEvent(fyo, {
        approval: a.id,
        kind: 'lapsed',
        schemaName: order.schemaName,
        name: order.name,
        code: how === 'cancelled' ? 'ORDER_CANCELLED' : 'ORDER_DELETED',
        message: `${order.schemaName} ${order.name} was ${how}; its confirm approval lapsed.`,
        agentId: null,
        callKey: null,
      });
    }
  },
  /** Issue 359: an approval rule asks for it, or can't be trusted. */
  signOffAsked: ruleMayAskSignOff,
  async check(request: PostingRequest, fyo: Fyo): Promise<PostingDecision> {
    refusals.delete(request.doc);
    const label = `${request.schemaName} ${request.name}`;
    const action: ApprovalAction = request.action;
    // #53: a purchase order's confirm posts nothing; its own rules.
    if (action === 'confirm') return confirmDecision(request, fyo);

    if (request.derivedFrom) {
      const parent = request.derivedFrom;
      return refused(
        request,
        `${label} would be ${
          action === 'submit' ? 'posted' : 'cancelled'
        } automatically as part of ${parent.schemaName} ${
          parent.name
        }. Derived postings are not accepted: each document is posted and cancelled on its own approval. Nothing was posted.`,
        {
          derivedFrom: {
            schemaName: parent.schemaName,
            name: parent.name,
            action: parent.action,
          },
        }
      );
    }

    if (!(POSTABLE_SCHEMAS as readonly string[]).includes(request.schemaName)) {
      return refused(
        request,
        `${label}: approvals cover ${POSTABLE_SCHEMAS.join(', ')} only, so a ${
          request.schemaName
        } cannot be ${
          action === 'submit' ? 'posted' : 'cancelled'
        } on this server. Nothing was posted.`
      );
    }

    if (action === 'submit') {
      const content = request.content as {
        makeAutoPayment?: unknown;
        makeAutoStockTransfer?: unknown;
      };
      const auto = ['makeAutoPayment', 'makeAutoStockTransfer'].filter(
        (f) => content[f as keyof typeof content]
      );
      if (auto.length) {
        return refused(
          request,
          `${label} has ${auto.join(
            ' and '
          )} on, which would post another document automatically without its own approval. Turn it off (draft payments with create_draft_payment). Nothing was posted.`,
          { fields: auto }
        );
      }
    } else {
      const payments = await livePaymentsOf(fyo, request.doc);
      if (payments.length) {
        return deny(
          request,
          livePaymentsError(request.schemaName, request.name, payments)
        );
      }
    }

    const currentContent = approvalContentOf(request.content, action);
    const currentHash =
      action === 'submit' ? request.contentHash : contentHashOf(currentContent);
    // Lead r13 item 1: what it posts, worked out once however many approvals
    // and rules are held against it.
    let posting: Promise<PostingLine[]> | null = null;
    const postingNow = () => (posting ??= postingOf(request.doc));
    let refusedByRules: RulesNow['refuses'];
    try {
      refusedByRules = (await judgeNow(fyo, request, postingNow)).refuses;
    } catch (error) {
      if (!(error instanceof AgentToolError)) throw error;
      return deny(request, error);
    }

    // #21 (lead r11 C1): a till session's document posts only through its
    // session's current batch: no single approval (even one granted before
    // this check), no other batch.
    const session = request.doc.tillSession as string | undefined;
    // n1: nor cancelled on its own (a posted till sale is corrected by a
    // return in a session); no cancel approval of one can exist.
    if (action === 'cancel' && session) {
      return deny(
        request,
        tillSessionDocumentError(request.schemaName, request.name, session)
      );
    }
    if (action === 'submit' && session) {
      const current = (await fyo.getValue('TillSession', session, 'batch')) as
        | string
        | null
        | undefined;
      let batch: Awaited<ReturnType<typeof findBatchItemFor>> | null = null;
      if (current) {
        try {
          batch = await findBatchItemFor(fyo, {
            schemaName: request.schemaName,
            name: request.name,
            currentContent,
            postingNow,
            refusedByRules,
            batchId: current,
          });
        } catch (batchError) {
          if (batchError instanceof AgentToolError)
            return deny(request, batchError);
          throw batchError;
        }
      }
      if (batch?.item) return { allow: true, ref: batch.item.id };
      if (batch?.overruled) return deny(request, batch.overruled);
      if (batch?.rulesNotMet) return deny(request, batch.rulesNotMet);
      if (batch?.postsDifferently[0]) {
        return deny(
          request,
          postsDifferentlyError(request, batch.postsDifferently)
        );
      }
      // Issue 365: approved with a sign-in the owner's key didn't sign. The
      // owner acts first, then the session is asked for again.
      const [unverified] = batch?.unverified ?? [];
      if (batch && unverified) {
        return deny(
          request,
          new AgentToolError(
            'APPROVAL_REQUIRED',
            `${request.schemaName} ${
              request.name
            } (till session ${session}) is in batch ${unverified.id}. ${forTillSession(
              String(unverified.words)
            )}`,
            {
              field: 'name',
              schemaName: request.schemaName,
              documentName: request.name,
              batchIds: batch.lapsed,
              lapsed: true,
              lapseCode: APPROVER_SIGN_IN_UNVERIFIED,
            }
          )
        );
      }
      // Lead's discard rule (agent-dev): a lapsed session batch posts
      // nothing; for a till the cashier requests it again.
      if (batch?.lapsed.length) {
        return deny(
          request,
          new AgentToolError(
            'APPROVAL_REQUIRED',
            `${request.schemaName} ${
              request.name
            } (till session ${session}) is in batch ${batch.lapsed.join(
              ', '
            )}, which lapsed ${batchLapseWhy(
              batch
            )}; it posts nothing. The cashier requests till session ${session}'s batch again (closing). Nothing was posted.`,
            {
              field: 'name',
              schemaName: request.schemaName,
              documentName: request.name,
              batchIds: batch.lapsed,
              lapsed: true,
            }
          )
        );
      }
      if (
        batch &&
        (batch.pending.length ||
          batch.waiting.length ||
          batch.stale.length ||
          batch.invalid.length ||
          batch.uncheckable.length)
      ) {
        // Its batch is pending, stale or doesn't verify: say which.
        return deny(
          request,
          batchRefusal(
            new AgentToolError(
              'APPROVAL_REQUIRED',
              `${request.schemaName} ${request.name} (till session ${session}) is posted with its session's batch ${String(
                current
              )}. Nothing was posted.`,
              {
                field: 'name',
                schemaName: request.schemaName,
                documentName: request.name,
              }
            ),
            batch,
            currentHash,
            session
          )
        );
      }
      return deny(
        request,
        tillSessionDocumentError(request.schemaName, request.name, session)
      );
    }
    try {
      const approval = await findCurrentApproval(fyo, {
        schemaName: request.schemaName,
        name: request.name,
        action,
        currentContent,
        // Lead r13 item 1: a single approval signs what it posts, too.
        postingNow,
        refusedByRules,
        doc: request.doc,
      });
      return { allow: true, ref: approval.id };
    } catch (error) {
      if (!(error instanceof AgentToolError)) throw error;
      if (action !== 'submit' || error.code === 'SECOND_APPROVER_REQUIRED') {
        return deny(request, error);
      }

      // No single approval allows it: an approved batch may (Spike 04).
      let batch: Awaited<ReturnType<typeof findBatchItemFor>>;
      try {
        batch = await findBatchItemFor(fyo, {
          schemaName: request.schemaName,
          name: request.name,
          currentContent,
          postingNow,
          refusedByRules,
        });
      } catch (batchError) {
        // #11: a self-approved batch while a second approver is required.
        if (batchError instanceof AgentToolError)
          return deny(request, batchError);
        throw batchError;
      }
      if (batch.item) return { allow: true, ref: batch.item.id };
      // Issue 383: a later no counts; unless it was asked for again since.
      if (batch.overruled && !batch.pending.length)
        return deny(request, batch.overruled);
      // Issue 359: unless a newer batch waits, which is named below.
      if (batch.rulesNotMet && !batch.pending.length)
        return deny(request, batch.rulesNotMet);
      // #21 (lead r11 item 7): what is approved is what posts, to the
      // account. An approved batch whose preview this document no longer
      // posts (findBatchItemFor, postingNow) is refused, naming the first
      // differing account.
      if (batch.postsDifferently[0]) {
        return deny(
          request,
          postsDifferentlyError(
            request,
            batch.postsDifferently,
            await returnsMovedInBatch(fyo, request.doc, batch.postsDifferently)
          )
        );
      }
      // verify r139 S4: under submit_batch, the words name the batch being
      // submitted, read again with only its items; outside it, the
      // document's batches as before.
      const submittingBatch = currentSubmittingBatch();
      if (submittingBatch) {
        try {
          batch = await findBatchItemFor(fyo, {
            schemaName: request.schemaName,
            name: request.name,
            currentContent,
            postingNow,
            refusedByRules,
            batchId: submittingBatch,
          });
        } catch (batchError) {
          if (batchError instanceof AgentToolError)
            return deny(request, batchError);
          throw batchError;
        }
      }
      return deny(
        request,
        batchRefusal(
          // Issue 383: taken back, and asked for again in a batch that waits.
          error.details?.overruledBy && batch.pending.length
            ? new AgentToolError('APPROVAL_REQUIRED', error.message, {
                field: 'name',
                schemaName: request.schemaName,
                documentName: request.name,
              })
            : error,
          batch,
          currentHash,
          null,
          await returnsMovedInBatch(fyo, request.doc, batch.unedited)
        )
      );
    }
  },
};

/** Issue 273: the other returns that moved since the first of `found` was asked for. */
async function returnsMovedInBatch(
  fyo: Fyo,
  doc: Doc,
  found: { batchId: string }[]
): Promise<ReturnsMoved | null> {
  const batch = found[0] && (await getBatch(fyo, found[0].batchId));
  return batch ? await returnsMovedSince(doc, batch.requestedAt) : null;
}

/**
 * #21 (lead r11 item 7): what is approved is what posts, to the account. An
 * approved batch whose preview the document no longer posts is refused,
 * naming the first differing account. For a till batch the cashier
 * requests the session's batch again (C4). The message is shared with
 * single approvals (postingPreview.ts, lead r13 item 1).
 */
function postsDifferentlyError(
  request: { schemaName: string; name: string; doc: unknown },
  postsDifferently: {
    batchId: string;
    difference: {
      account: string;
      party: string | null;
      approved: string;
      now: string;
    };
  }[],
  returnsMoved: ReturnsMoved | null = null
): AgentToolError {
  return stale({
    schemaName: request.schemaName,
    name: request.name,
    batchIds: postsDifferently.map((p) => p.batchId),
    difference: postsDifferently[0].difference,
    till: ((request.doc as Doc).tillSession as string | undefined) ?? null,
    because: returnsMovedSentence(returnsMoved),
  });
}

/**
 * The refusal when neither a single approval nor a batch allows a submit:
 * the single-approval error, unless a batch explains it better (pending,
 * or approved but not verifying).
 */
function batchRefusal(
  error: AgentToolError,
  batch: {
    pending: string[];
    invalid: string[];
    uncheckable?: { batchId: string; check: SignatureCheck }[];
    stale: string[];
    lapsed: string[];
    approverRevoked?: string[];
    wayEnded?: { id: string; code: string }[];
    waiting?: { id: string; waits: WaitsForOwner }[];
    unverified?: UnverifiedLapse[];
    keyReplaced?: string[];
    unedited?: {
      batchId: string;
      difference: {
        account: string;
        party: string | null;
        approved: string;
        now: string;
      } | null;
      einvoiceMoved?: string[];
      directionCorrected?: DirectionCorrected | null;
      why?: StaleWhy | null;
      also?: string;
    }[];
    redated?: { batchId: string; why: StaleWhy }[];
    remarked?: Awaited<ReturnType<typeof findBatchItemFor>>['remarked'];
  },
  currentHash: string,
  /** #87: the till session, when it's a till document (its own batch). */
  till: string | null = null,
  /** Issue 273: the other return that changed what this one gives back. */
  returnsMoved: ReturnsMoved | null = null
): AgentToolError {
  const details = error.details ?? {};
  const label = `${String(details.schemaName)} ${String(details.documentName)}`;
  if (error.code !== 'APPROVAL_REQUIRED') return error;
  if (batch.pending.length) {
    return new AgentToolError(
      'APPROVAL_PENDING',
      `${label} is in approval batch ${batch.pending.join(
        ', '
      )}, which is still pending; wait for the approver's decision. Nothing was posted.`,
      { ...details, batchIds: batch.pending }
    );
  }
  const [waiting] = batch.waiting ?? [];
  if (waiting)
    return new AgentToolError(
      APPROVAL_WAITS,
      `${label} is in approval batch ${
        waiting.id
      }, which posts nothing yet: ${waitsWords(
        waiting.waits
      )}. Nothing was posted.`,
      { ...details, batchIds: [waiting.id], waitsForOwner: waiting.waits }
    );
  if (batch.invalid.length) {
    return new AgentToolError(
      'APPROVAL_INVALID',
      `${label} is in approval batch ${batch.invalid.join(
        ', '
      )}, marked approved, but its decision signature or its documents do not verify under the key it names (written outside the approver surface, or changed since). Nothing was posted; request a new batch.`,
      { ...details, batchIds: batch.invalid, currentContentHash: currentHash }
    );
  }
  // #87 (lead r164): approved under a key today's can't check. The gate is
  // unchanged (it posts nothing); the words say why and how to go on.
  const uncheckable = batch.uncheckable?.[0];
  if (uncheckable) {
    return new AgentToolError(
      'APPROVAL_INVALID',
      `${label} is in approval batch ${
        uncheckable.batchId
      }, approved, but the batch ${uncheckableWords(
        uncheckable.check
      )}. Nothing was posted. It needs approving again: ${
        till
          ? `the cashier requests till session ${till}'s batch again (closing)`
          : 'request a new batch (request_batch_approval) or a single approval'
      }, and an approver approves that one.`,
      {
        ...details,
        batchIds: batch.uncheckable!.map((u) => u.batchId),
        signature: uncheckable.check,
        currentContentHash: currentHash,
      }
    );
  }
  const [unverified] = batch.unverified ?? [];
  if (unverified) {
    return new AgentToolError(
      'APPROVAL_REQUIRED',
      `${label} is in approval batch ${unverified.id}. ${String(
        unverified.words
      )}`,
      {
        ...details,
        batchIds: batch.lapsed,
        lapsed: true,
        lapseCode: APPROVER_SIGN_IN_UNVERIFIED,
      }
    );
  }
  if (batch.lapsed.length) {
    return new AgentToolError(
      'APPROVAL_REQUIRED',
      `${label} is in approval batch ${batch.lapsed.join(
        ', '
      )}, which lapsed ${batchLapseWhy(
        batch
      )}; it posts nothing. Request a new batch (request_batch_approval) or a single approval${
        batch.approverRevoked?.length ? ': another approver decides it' : ''
      }. Nothing was posted.`,
      {
        ...details,
        batchIds: batch.lapsed,
        lapsed: true,
        ...(batch.approverRevoked?.length
          ? { approverRevoked: batch.approverRevoked }
          : {}),
        ...(batch.wayEnded?.length
          ? { browserEnded: batch.wayEnded.map((w) => w.id) }
          : {}),
      }
    );
  }
  // Issues 407, 432: nor was it; what it depends on changed since.
  const remarked = batch.remarked?.[0];
  if (batch.stale.length && remarked)
    return stopError(
      remarked.why,
      { ...remarked.item, status: remarked.batch.status },
      `Approval batch ${remarked.batch.id}`,
      {
        by: till
          ? { till }
          : remarked.batch.draftedBy
          ? 'person'
          : 'agent',
        details: {
          ...details,
          batchIds: batch.stale,
          currentContentHash: currentHash,
        },
      }
    );
  // agent-dev N1: the draft wasn't edited; what it posts moved (a stock
  // cost: an earlier document of the batch not posted yet, or another
  // posting of the item first).
  const unedited = batch.unedited?.[0];
  if (batch.stale.length && unedited) {
    const d = unedited.difference;
    // r184 (verify r138 S3-1): master data the e-invoice prints moved
    // (a buyer's email, a unit name): that's the cause, not the order.
    const moved = unedited.einvoiceMoved ?? [];
    // Issue 271: it posts the same; only its direction reads otherwise.
    const direction = unedited.directionCorrected;
    if (direction)
      return new AgentToolError(
        'APPROVAL_STALE',
        `${label} isn't what approval batch ${
          unedited.batchId
        } covers.${directionCorrectedSentence(
          direction
        )} Request it again. Nothing was posted.`,
        {
          ...details,
          field: 'name',
          batchIds: batch.stale,
          unedited: true,
          directionCorrected: direction,
          currentContentHash: currentHash,
        }
      );
    return new AgentToolError(
      'APPROVAL_STALE',
      `${label} wasn't edited, but ${
        !d && coversMoreNow(unedited.why ?? null)
          ? `approval batch ${unedited.batchId} doesn't cover it any more`
          : `it posts differently than approved in batch ${unedited.batchId}`
      }${
        d
          ? `: ${d.account}${d.party ? ` (${d.party})` : ''} ${
              d.approved
            } approved, ${d.now} now`
          : ''
      }. ${
        returnsMoved
          ? `${returnsMovedSentence(returnsMoved).trim()} Request it again.`
          : moved.length
          ? `What its e-invoice prints moved since: ${einvoiceMovedWords(
              moved
            )}. Request it again for what it prints now.`
          : unedited.why
          ? `${whyWords(unedited.why)}.${unedited.also ?? ''} Request it again.`
          : "Likely cause: an earlier document of the batch isn't posted yet, or another posting of the same item came first (another batch, a back-dated receipt). Post the batch in order, or request it again."
      } Nothing was posted.`,
      {
        ...details,
        field: 'name',
        batchIds: batch.stale,
        unedited: true,
        ...(d ? { difference: d } : {}),
        ...(moved.length ? { einvoiceMoved: moved } : {}),
        ...whyFields(unedited.why ?? null),
        currentContentHash: currentHash,
      }
    );
  }
  if (batch.stale.length) {
    // Issue 258: only the date printed on the invoice differs; issue 407:
    // only whether the sale counts as tax-exempt.
    const redated = batch.redated?.[0];
    return new AgentToolError(
      'APPROVAL_STALE',
      `${label} changed after it was put in approval batch ${batch.stale.join(
        ', '
      )}: the batch covers other content than the document as it would post now (${currentHash.slice(
        0,
        12
      )}…).${
        redated
          ? ` ${whyWords(redated.why)}.`
          : ''
      } Request approval again for the current content. Nothing was posted.`,
      {
        ...details,
        batchIds: batch.stale,
        currentContentHash: currentHash,
        ...whyFields(redated?.why ?? null),
      }
    );
  }
  // Issue 365: said in full already; asking again comes after the owner.
  if (details.lapseCode === APPROVER_SIGN_IN_UNVERIFIED) return error;
  return new AgentToolError(
    'APPROVAL_REQUIRED',
    `${error.message.replace(
      / Nothing was posted\.$/,
      ''
    )} (or include it in request_batch_approval). Nothing was posted.`,
    details
  );
}

/**
 * The approval id this gate allowed `doc`'s last posting with, or null (no
 * posting, or another gate allowed it). For a batch it is the batch item id
 * (`APB-0001-00001`).
 */
export function approvalRefFor(
  doc: Doc,
  action: ApprovalAction
): string | null {
  const auth = postingAllowedBy(doc);
  if (!auth || auth.gateId !== APPROVALS_GATE_ID || auth.action !== action)
    return null;
  return auth.ref;
}

/**
 * The agent-facing error for a refused posting of `doc`: this gate's own
 * error when it refused (same code and details as before the gate existed),
 * otherwise the core's refusal mapped by toAgentToolError.
 */
export function refusalFor(doc: Doc, error: unknown): unknown {
  if (
    error instanceof PostingRefusedError &&
    error.gateId === APPROVALS_GATE_ID
  ) {
    const own = refusals.get(doc);
    refusals.delete(doc);
    if (own && own.code === error.code) return own;
  }
  return error;
}

/** The same, where the document isn't at hand: told by its code and words. */
export function lastRefusalOf(fyo: Fyo, error: unknown): unknown {
  const own = lastRefusal.get(fyo);
  return error instanceof PostingRefusedError &&
    error.gateId === APPROVALS_GATE_ID &&
    own?.code === error.code &&
    own.message === error.message
    ? own
    : error;
}

/** #95: why a batch lapsed, in words (a discard, or a revoked approver). */
function batchLapseWhy(batch: {
  lapsed: string[];
  approverRevoked?: string[];
  wayEnded?: { id: string; code: string }[];
  keyReplaced?: string[];
}): string {
  // Task lp1 (#182): a till's return of a points sale, discarded.
  if (
    batch.keyReplaced?.length &&
    batch.keyReplaced.length === batch.lapsed.length
  )
    return 'when one of its drafts was discarded after the approver key was replaced (APPROVER_KEY_REPLACED)';
  const revoked = batch.approverRevoked ?? [];
  const ended = batch.wayEnded ?? [];
  const why = wayEndedWords(ended.map((w) => w.code));
  if (ended.length && ended.length === batch.lapsed.length)
    return `because ${why}`;
  if (ended.length)
    return `for more than one reason; for ${ended
      .map((w) => w.id)
      .join(', ')}, ${why}`;
  if (revoked.length && revoked.length === batch.lapsed.length)
    return 'because the named approver who approved it was revoked before it posted (APPROVER_REVOKED)';
  if (revoked.length)
    return `when one of its drafts was discarded after a refused submit, or its named approver was revoked before it posted (${revoked.join(
      ', '
    )})`;
  return 'when one of its drafts was discarded after a refused submit';
}
