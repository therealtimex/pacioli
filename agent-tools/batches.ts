/**
 * Batch approvals (Spike 04 / WP2.1): one decision covers many drafts.
 *
 * - An agent asks for a batch with `request_batch_approval`, listing drafts.
 *   Each draft becomes a batch item recording its approval content hash and
 *   snapshot, exactly as a single approval does (approvals.ts).
 * - The batch hash binds the items: sha256 over the ordered list of
 *   { schemaName, name, contentHash }. The approver is shown a summary
 *   computed from the item snapshots (document counts, debit and credit per
 *   account, date range, whether it balances and which journal entries do
 *   not) and the batch hash, and decides the whole batch. A journal entry
 *   that would not post balanced is refused at request.
 * - Only the approver surface decides (approverHttp.ts, approver token). The
 *   decision is signed like a single approval's, over the batch id, its hash
 *   and item count, and the decision fields.
 * - The posting gate (postingGate.ts) allows a draft whose content hash is an
 *   item of an approved batch whose signature verifies, whose items still
 *   hash to the batch hash, whose item snapshot hashes to its content hash,
 *   and which has not been consumed. Posting marks the item consumed.
 *
 * Batches approve posting only (`submit`). Cancelling stays one approval per
 * document.
 */
import { openedWithOf } from './cashierSignIns';
import { inOneRequest } from 'models/requestReads';
import { memberAgreementOf } from './linePurpose';
import { atOnce, oneByOne, withMoments } from './moments';
import { openingBeside } from './openings';
import type {
  OrderVatView,
  OtherPriceView,
  BilledAgainView,
  BilledTwiceView,
  ExemptionMovedView,
  ItemTaxNowView,
  LeavesOutView,
  CreditedBeforeSentView,
  MoreThanLeftView,
  MaybeTwiceView,
  FctGoodsNoteView,
  GoodsBackView,
  ContractorVatView,
  FreeGoodsView,
  KeptVatView,
  OpeningBesideView,
  PartOfInvoiceView,
  DeferredLinesView,
  PrepaidLinesView,
  AllocationMonthView,
  ReturnedMonthsView,
} from './viewTypes';
import { remittanceRefusedWords } from './remittance';
import { AsyncLocalStorage } from 'async_hooks';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { Fyo } from 'fyo';
import { disabledPostingAccounts } from 'models/posting/disabledAccounts';
import { DocValueMap } from 'fyo/core/types';
import { isPesa } from 'fyo/utils';
import {
  ASKED_ANEW,
  ApproverKind,
  Decision,
  POSTABLE_SCHEMAS,
  ApprovalAction,
  approvalContent,
  approverToken,
  assertAccountsEnabledFor,
  assertPartnersYearOpenFor,
  assertPeriodOpenFor,
  assertWithinOrders,
  markConsumed,
  contentHashOf,
  alsoMoved,
  contentMatches,
  postedContentMatches,
  onlyCostMoved,
  cantPostAtDecision,
  cantPostCode,
  returnOf,
  journalImbalance,
  unbalancedAtDecision,
  unbalancedWords,
  keyIdFor,
  checkedWithRules,
  signatureCheckOf,
  rulesSigned,
  signatureValidOf,
  uncheckable,
  loadProjected,
  planReturn,
  assertApproverCompany,
  requireApproverToken,
  checked,
  companyCurrencyOf,
  documentContentOf,
  firstDrafter,
  pricingDependent,
  passedOverOnRequest,
  signedEInvoiceChanges,
  directionCorrected,
  directionCorrectedSentence,
  alreadyDecided,
  AGENT_APPROVAL,
  listApprovalRecords,
  distributionSplitNote,
  distributionStaleView,
  notDraftedAgain,
  refundParts,
  RefusedByRules,
  rulesOfDecision,
  trustedRules,
} from './approvals';
import {
  assertMeetsRules,
  assertSignInKnown,
  assertSomebodyCanApprove,
  judge,
  refusalUnder,
  signedOnDevice,
  rulesInForce,
  RulesInForce,
  rulesView,
} from './ruleJudgement';
import type { Judged } from './ruleCounted';
import { countedColumns } from './ruleTogether';
import { einvoiceMovedWords } from './einvoiceApproval';
import {
  countSettled,
  settledAtDecision,
  settledIssue,
  settledRefusal,
} from './settledSince';
import type { PendingOutstanding } from 'models/baseModels/Payment/pendingOutstanding';
import {
  calendarDateString,
  hasFieldsSince,
} from 'models/posting/postingContent';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import type {
  DirectionCorrected,
  DistributionStaleView,
  SignatureCheck,
} from './approvals';
import { documentFacts, overviewOf, paymentSettles } from './approvalOverview';
import { DriftFact, DriftLine, pricingDriftFacts } from './tools/pricingApply';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { waitsForLines } from 'models/baseModels/Invoice/returnOfMoved';
import { ModelNameEnum } from 'models/types';
import { ValidationError } from 'fyo/utils/errors';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { storedCalendarDate } from 'utils/dates';
import {
  assertDraftApprovable,
  batchDecision,
  batchRejectionsView,
  overruledBy,
  rejectionsAgainst,
  rejectionsIn,
  rejectionsOf,
  takenBackError,
  takenBackIn,
  timeOfNo,
  withdrawnError,
} from './lastDecision';
import { isOvertaken, WITHDRAWN } from './withdrawals';
import { withWithdrawals } from './withdrawnViews';
import type { Overruled } from './lastDecision';
import { blockedBatch } from './batchRest';
import { returnsMovedSentence, returnsMovedSince } from './returnsMoved';
import type { ReturnsMoved } from './returnsMoved';
import type {
  BatchView,
  BeforeItsBillInBatch,
  DistributionSplitNoteView,
  RulesView,
} from './viewTypes';
import {
  assertDeciderName,
  assertSelfApprovalAllowed,
  secondApproverNeededToPost,
  currentOrigin,
  originOf,
  samePrincipal,
  selfApprovalOf,
  leftOutBySecondApprover,
  agentDraftsFor,
  recordApproverAction,
} from './selfApproval';
import {
  PendingForeignRow,
  hasForeignRows,
  pendingForeignRowsOf,
  withPendingForeignRows,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import type { Doc } from 'fyo/model/doc';
import {
  assertAdjustableEInvoice,
  EInvoiceAdjustError,
} from 'models/einvoice/einvoiceBlock';
import { orderCheckDocs } from 'models/baseModels/Order/orderChecks';
import {
  CostsNothing,
  costsNothingIn,
  decimalsOf,
  itemsOnceBelowZero,
  keyOf,
  pendingStockEntriesOf,
  PendingStockEntry,
  sourceOf,
  valuationMethodOf,
  ValuedEntry,
  valuedEntries,
  withPendingStockEntries,
} from 'models/inventory/valuation';
import { ValuationMethod } from 'models/inventory/types';
import { laterBills } from 'models/inventory/lateOutflow';
import {
  maybePassed,
  standsBeforeCounted,
  wentLater,
} from 'models/inventory/passedOutflow';
import {
  receiptDiscountParts,
  receiptOf,
  receivedNotBilledAccount,
} from 'models/inventory/receiptDiscount';
import {
  CashOutBefore,
  CashOutLeft,
  TillHeader,
  TillSection,
  TillSectionItem,
  tillSectionOf,
  tillSectionProblem,
} from 'models/inventory/Point of Sale/tillSection';
import {
  auditAskedAgain,
  ClosedTillSession,
  closeEmptyTillSession,
  openingOf,
  sessionDocuments,
  tillPaymentProblems,
} from 'models/inventory/Point of Sale/tillSessionCore';
import {
  beforeItsBillInBatch,
  outsOf,
  passedByBills,
  takenBeforeBills,
} from './beforeItsBill';
import type { BatchBill, BatchOutflow } from './beforeItsBill';
import { saidCostsNothing, withCostsNothing } from './costsNothing';
import { wentBackAfter } from 'models/inventory/datedBeforeReturn';
import { withReceiptDiscount } from './approvalReceiptDiscount';
import { withClosedOrder } from './closedOrder';
import { withRestStays } from './restStays';
import { withForeignLines } from './foreignLines';
import { rateChecker } from './rateCheck';
import { refundKey } from './refunds';
import { withTaxChosen } from './taxChosen';
import { CHECKED_TYPES, withControlFindings } from './controls/findings';
import { batchFixedAssetWarnings } from './fixedAssetDraftWarnings';
import { journalScope } from './controls/journal';
import { moneyToString } from './money';
import { Units, ZERO, formatUnits, parseUnits } from './decimal';
import { eventsView, lastRefusals, recordPricesPaid } from './approvalEvents';
import {
  APPROVER_REVOKED,
  APPROVER_SIGN_IN_UNVERIFIED,
  UnverifiedLapse,
  assertCredentialLive,
  isWayEnded,
  lapseNow,
  WaitsForOwner,
  waitsForOwner,
} from './signInEnd';
import { droppedBrowser } from './signInUsers';
import {
  assertPaymentExactApprovable,
  paymentInexactIssue,
} from './paymentPrecision';
import { AgentToolError, toAgentToolError } from './errors';
import {
  CLOSING_ENTRY_TYPE,
  closeStaleness,
  vnCloseDrafts,
  VN_OTHER_CLOSING_DRAFTS,
} from 'models/closing/yearEnd';
import type { ClosingStale } from 'models/closing/yearEnd';
import {
  notPostable,
  outflowRefusal,
  quantityRefusal,
} from './outflowsPostable';
import {
  assertApprovedBatchPosts,
  NO_CODE,
  sentence,
  rehearse,
  undone,
} from './postingTrial';
import {
  CouponShort,
  couponShortWords,
  couponsShortOf,
} from './till/couponUses';
import {
  changedAfterSale,
  changedWhileOpen,
  groupPaid,
  judgeTillPrices,
  noProofWords,
} from './till/salePriced';
import type { NoProof, PricePaid } from './till/salePriced';
import { withDbTransaction } from 'models/dbTransaction';
import { rehearsingYearMove } from 'models/inventory/yearMoveEntries';
import { KeptRows, RawRow } from './keptRows';
import {
  assertRedeemedReturnNotApproved,
  discardedPointsReturns,
  outsideBooksOf,
  redeemedReturnRefusal,
} from './redeemedReturn';
import {
  assertOverReturnNotApproved,
  overReturnRefusal,
  returnRefusal,
  savedPositive,
} from './overReturn';
import { entryRefusal, EntryRefusal } from './entryPostable';
import {
  assertInvoiceApprovable,
  draftKey,
  invoiceIssue,
  invoiceRefusal,
  InvoiceRefusal,
} from './invoicePostable';
import { dimensionRefusal } from './lineDimensions';
import {
  agentVatSideWords,
  assertVatSideApprovable,
  vatWrongSideOf,
} from './vatSide';
import { wrongSideCode } from 'models/baseModels/Tax/wrongSide';
import { VatNotDeclaredNote, vatNotDeclaredNote } from './fuelVat';
import { itemTaxNow } from './itemTaxNow';
import { VatCutNote, vatCutNote } from './vatCut';
import { billedAgainNote } from './billedAgainNote';
import { orderVatNote } from './orderVatNote';
import { otherPriceNote } from './otherPriceNote';
import { billedTwiceNote } from './billedTwice';
import { leavesOut } from './leavesOut';
import { creditedBeforeSentNote } from './creditedBeforeSent';
import { moreThanLeft } from './moreThanLeft';
import { invoicedAgainNotes } from './invoicedAgain';
import { alsoInvoicedNote } from './looseInvoices';
import { maybeReceivedNote } from './maybeReceived';
import { maybeTwiceNote } from './maybeTwice';
import {
  assertExemptionSeen,
  exemptionMovedNote,
  noteExemptions,
} from './exemptionMoved';
import { leftCause } from './lessLeft';
import { Asked, stopAtPosting, stopKey, stopsOf } from './approvalStops';
import { goodsBackSinceStop } from './goodsBackSince';
import {
  exemptTaxedViews,
  leftOutRefusal,
  taxLeftOutViews,
} from './taxLeftOut';
import { fctGoodsNote } from './fct/fctDraftNote';
import { goodsBackNote } from './goodsBackNote';
import { contractorVatNote } from './contractorVatNote';
import { freeGoodsNote } from './freeGoodsNote';
import { keptVatNote } from './keptVatNote';
import { VatInCostNote, vatInCostNote } from './vatInCost';
import { partOfInvoiceNote } from './partOfInvoice';
import { deferredLinesNote } from './deferredLine';
import { prepaidLinesNote } from './prepaidLine';
import { allocationMonthNote } from './allocationMonth';
import { returnedMonthsNote } from './returnedMonths';
import { VatNotDeductedNote, vatNotDeductedNote } from './vatNotDeducted';
import { VatOnDirectSaleNote, vatOnDirectSaleNote } from './vatOnDirectSale';
import { returnNote } from './returnNote';
import type { ReturnNote } from './returnNote';
import { VatCutLeft, vatCutLeft } from './vatCutLeft';
import {
  ExportError,
  assertExportPostable,
} from 'models/regionalModels/in/exports';
import { canonical } from './store';
import {
  StaleCause,
  staleCauseWords,
  StaleDates,
  StaleCustomer,
  StaleLeft,
  StaleRest,
  StaleExemption,
  StaleWhy,
  whyFields,
  batchReturnCause,
  coversMoreNow,
  savedBefore,
  whyStale,
} from './staleCause';
import { credentialNameOf, credentialRecordOf } from './personCredential';
import {
  NO_PASSKEY_COLUMNS,
  PasskeyColumns,
  passkeyColumnsOf,
  passkeySigned,
} from './passkeyDecision';
import {
  CantPost,
  PostingLine,
  orRefusal,
  parsePosting,
  MONEY_MOVED,
  VAT_DEDUCTED,
  VAT_IN_COST,
  DISCOUNT_MOVED,
  VAT_ON_GOODS,
  postingDifference,
  postingHashOf,
  postingOf,
  requestPostingOf,
  roundedApart,
} from './postingPreview';

// Moved to postingPreview.ts (shared with single approvals); re-exported
// for the existing importers.
export { postingDifference, postingHashOf, postingOf };
export type { PostingLine };

export const AGENT_APPROVAL_BATCH = 'AgentApprovalBatch';
export const AGENT_APPROVAL_BATCH_ITEM = 'AgentApprovalBatchItem';
export const MAX_BATCH_DOCUMENTS = 5000;
export const BATCH_ID = /^APB-\d+$/;
export const BATCH_ITEM_ID = /^(APB-\d+)-(\d+)$/;

export type BatchStatus = 'pending' | 'approved' | 'rejected';

export interface BatchRecord extends PasskeyColumns {
  id: string;
  action: 'submit';
  status: BatchStatus;
  batchHash: string;
  itemCount: number;
  requestedBy: string;
  requestReason: string;
  requestKey: string | null;
  requestedAt: string | null;
  /** #11: the person who requested it from the approval UI; null for an agent. */
  draftedBy: string | null;
  /** #95 P2: an agent's batch, whom the owner said the agent drafts for; signed. */
  draftedFor: string | null;
  /**
   * #87 S3 (lead r173): who asked from the approval UI (a till session's
   * closer; unsigned); null for an agent's batch and older rows.
   */
  askedBy: string | null;
  approverId: string | null;
  approverKind: ApproverKind | null;
  /** #95: the credential that decided (`owner` or `APC-…`); signed. */
  approverCredential: string | null;
  /** Issue 414: the browser (SIB-…) it was decided in, if any; signed. */
  approverDevice: string | null;
  /**
   * Issue 359: the version of the approval rules it was judged under, and
   * that version's hash; both signed. Null without rules.
   */
  rulesVersion: number | null;
  rulesHash: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  signature: string | null;
  keyId: string | null;
  /** #11: approved by the person who drafted it (signed, batch-2). */
  selfApproved: boolean;
  /**
   * #21 (lead r11 item 8): a till session's batch: the session as counted
   * (its accounts and both counts), signed with the decision (batch-3).
   * Null for every other batch.
   */
  till: TillHeader | null;
  /**
   * #21 (lead r11 C2/C3): a till batch replaced by a newer request of its
   * session (an event, not a decision): it can't be decided, and its
   * unposted items don't post.
   */
  supersededBy: string | null;
}

export interface BatchItem {
  id: string;
  batch: string;
  position: number;
  schemaName: string;
  name: string;
  contentHash: string;
  snapshot: Record<string, unknown>;
  /** Hash of the draft's stored rows at request (null on older items). */
  sourceHash: string | null;
  /**
   * #21 (lead r11 item 7): what the document posts, as previewed at the
   * request in the batch's posting order (postingOf); signed through the
   * batch hash (v: 2) and checked at posting. Null on items of batches
   * requested before (v: 1).
   */
  posting?: PostingLine[] | null;
  requestedAt?: string | null;
  consumedAt: string | null;
  consumedBy: string | null;
  consumedByKey: string | null;
}

/* ------------------------------------------------------------------ */
/* Hashes and signature                                                */
/* ------------------------------------------------------------------ */

type HashedItem = Pick<BatchItem, 'schemaName' | 'name' | 'contentHash'> & {
  posting?: PostingLine[] | null;
};

/**
 * `v: 1`, exactly as before, for a batch whose items carry no posting
 * preview (requested before #21 r11 item 7); `v: 2` adds each item's
 * posting hash, so the previews are signed with the batch.
 */
export function batchHashOf(items: HashedItem[]): string {
  return atOnce(batchHashSteps(items));
}

/** The same, a document at a time (issue 303). */
function* batchHashSteps(items: HashedItem[]): Generator<void, string> {
  const v2 = items.some((i) => Array.isArray(i.posting));
  const hashed = [];
  for (const i of items) {
    hashed.push({
      schemaName: i.schemaName,
      name: i.name,
      contentHash: i.contentHash,
      ...(v2 ? { postingHash: postingHashOf(i.posting ?? null) } : {}),
    });
    yield;
  }
  return createHash('sha256')
    .update(
      canonical({
        v: v2 ? 2 : 1,
        action: 'submit',
        items: hashed,
      })
    )
    .digest('hex');
}

/** Issue 354: drafts as `itemState` loaded them, by item id. */
type Seen = Map<string, { doc: Doc; content: Record<string, unknown> }>;

/** The batch's earlier drafts counted as posted (posting order). */
type Projection = {
  /** Issues 273, 288: its returns (loadProjected, planReturn). */
  returns: Invoice[];
  foreign: PendingForeignRow[];
  stock: PendingStockEntry[];
  /**
   * Issue 208: the goods each item still as approved takes out at a cost of
   * 0, by item id: from the costing its state was checked with.
   */
  nothing?: Map<string, CostsNothing[]>;
  /**
   * Issue 215: for a page: the items posting would refuse now, with the
   * core's words, by item id. Without it (the decision) the refusal is thrown.
   */
  refused?: Map<string, string>;
  /** And what is refused only at posting, not when costed (#63). */
  asPosting?: ReadonlySet<string>;
  /** Deciding (issue 215): refuse what posting would, said as `<this> can't be approved`. */
  decide?: string;
  /**
   * An earlier draft's cost can't be read, so a later one's can differ from
   * what was previewed only because of that: one whose rows are unchanged
   * counts as current.
   */
  gap?: true;
  /** Issue 354: only filled, for a page to read afterwards. */
  seen?: Seen;
};

/** Issue 215: `itemState` of a draft that posting would refuse now. */
export const CANT_POST = "can't post";

/** Issue 259: above this many documents a batch isn't tried one by one. */
export const POSTING_NOTES_LIMIT = 500;
/** The code of a note on a document whose trial failed: not a refusal. */
export const NOT_TRIED = 'POSTING_NOT_TRIED';
/** Above this many, approving takes minutes (APPROVALS.md has the figures). */
export const SLOW_BATCH = 1000;

export type PostingNotes = {
  postingMayRefuse?: {
    schemaName: string;
    name: string;
    index: number;
    code?: string;
    message: string;
  }[];
  /** `above`: the limit, when there are too many to try. */
  postingNotesSkipped?: { documents: number; above?: number; message: string };
};

/**
 * Issue 259: for a waiting batch, what posting may refuse, each document
 * tried on its own up to the posting gate. A note, never a refusal: the
 * documents before it can still change that. Read live, not signed.
 */
export async function batchPostingNotes(
  fyo: Fyo,
  batch: Pick<BatchRecord, 'status'> & Partial<Pick<BatchRecord, 'till'>>,
  items: BatchItem[]
): Promise<PostingNotes> {
  if (batch.status !== 'pending') return {};
  if (items.length > POSTING_NOTES_LIMIT)
    return {
      postingNotesSkipped: {
        documents: items.length,
        above: POSTING_NOTES_LIMIT,
        message: `Not tried one by one, because there are more than ${POSTING_NOTES_LIMIT}; approving tries them all.${
          items.length > SLOW_BATCH
            ? ` Approving or posting ${items.length} documents can take minutes. Meanwhile your calls to this company wait until it ends; other companies, and Pacioli's sign-in and health check, still answer. If a call times out on your side, never send it again with a new idempotencyKey: it still runs when the batch ends. With the same key, the second waits behind the first and gets its answer. Batches of up to ${SLOW_BATCH} are quicker: tell the Human, or ask for smaller ones in posting order, each approved and posted before the next.`
            : ''
        }`,
      },
    };
  const notes: NonNullable<PostingNotes['postingMayRefuse']> = [];
  const note = (index: number, message: string, code?: string) => {
    const { schemaName, name } = items[index];
    notes.push({
      schemaName,
      name,
      index,
      ...(code ? { code } : {}),
      message: `${message} The documents before it in this batch may still change that; approving tries them all in order.`,
    });
  };
  // The batch exists already, so an error here is said, never thrown.
  const failed = (error: unknown) => sentence(toAgentToolError(error).message);
  const session = batch.till?.session ?? null;
  try {
    await undone(
      fyo,
      async () => {
        const before: Projection = { returns: [], foreign: [], stock: [] };
        // Issue 301: entries that post together are tried as a set.
        const names = items
          .filter((i) => i.schemaName === 'JournalEntry')
          .map((i) => i.name);
        for (const [index, item] of items.entries()) {
          const what = `${item.schemaName} ${item.name}`;
          try {
            if (!(await fyo.db.exists(item.schemaName, item.name))) continue;
            const doc = await projected(fyo, before, () =>
              loadProjected(
                fyo,
                item.schemaName,
                item.name,
                'id',
                before.returns
              )
            );
            if (doc.submitted || doc.cancelled) continue;
            const refusal = await projected(fyo, before, () =>
              rehearsingYearMove(fyo, names, () =>
                rehearse(fyo, item, '', 'submit', session)
              )
            ).catch((error) => {
              note(index, failed(error), NOT_TRIED);
              return null;
            });
            if (refusal)
              note(
                index,
                `Posting may refuse ${what}: ${sentence(refusal.message)}`,
                refusal.reason === NO_CODE ? undefined : refusal.reason
              );
            planReturn(before.returns, doc);
            before.foreign.push(...pendingForeignRowsOf(fyo, item.snapshot));
            before.stock.push(
              ...(await projected(fyo, before, () =>
                pendingStockEntriesOf(doc)
              ))
            );
          } catch (error) {
            // Goods to send back that were sold meanwhile end here too: they
            // move no stock, and their note says why already.
            if (!notes.some((n) => n.index === index))
              note(
                index,
                `${what} couldn't be tried: ${failed(error)}`,
                NOT_TRIED
              );
          }
        }
      },
      ''
    );
  } catch (error) {
    return {
      postingNotesSkipped: {
        documents: items.length,
        message: `They couldn't be tried: ${failed(
          error
        )} Approving tries them all.`,
      },
    };
  }
  return notes.length ? { postingMayRefuse: notes } : {};
}

const projected = <T>(fyo: Fyo, p: Projection, fn: () => Promise<T>) =>
  withPendingForeignRows(fyo, p.foreign, () =>
    withPendingStockEntries(fyo, p.stock, fn)
  );

/**
 * `batch-1` for every agent batch, exactly as before #11; `batch-2` for a
 * batch requested from the approval UI, adding `draftedBy` and
 * `selfApproved`.
 */
function signaturePayload(b: BatchRecord) {
  if (b.till) {
    // #21 (lead r11 item 8): batch-2 plus the till header (session,
    // accounts, opening and closing counts). batch-1 and batch-2 payloads
    // are unchanged.
    return canonical({
      v: 'batch-3',
      id: b.id,
      action: b.action,
      batchHash: b.batchHash,
      itemCount: b.itemCount,
      status: b.status,
      approverId: b.approverId,
      approverKind: b.approverKind,
      decisionReason: b.decisionReason,
      decidedAt: b.decidedAt,
      draftedBy: b.draftedBy,
      selfApproved: b.selfApproved === true,
      till: b.till,
    });
  }
  if (b.draftedBy) {
    return canonical({
      v: 'batch-2',
      id: b.id,
      action: b.action,
      batchHash: b.batchHash,
      itemCount: b.itemCount,
      status: b.status,
      approverId: b.approverId,
      approverKind: b.approverKind,
      decisionReason: b.decisionReason,
      decidedAt: b.decidedAt,
      draftedBy: b.draftedBy,
      selfApproved: b.selfApproved === true,
    });
  }
  return canonical({
    v: 'batch-1',
    id: b.id,
    action: b.action,
    batchHash: b.batchHash,
    itemCount: b.itemCount,
    status: b.status,
    approverId: b.approverId,
    approverKind: b.approverKind,
    decisionReason: b.decisionReason,
    decidedAt: b.decidedAt,
  });
}

/**
 * #95: the credential that decided, when one was recorded, signed with the
 * rest; a batch decided before #95 has none and signs byte for byte as
 * before (batch-1, batch-2, batch-3).
 */
function signedPayload(b: BatchRecord): string {
  const base = signaturePayload(b);
  // #95 P2: an agent's batch drafted for someone signs whom, and its
  // self-approval (batch-1's flag isn't signed otherwise).
  const forWhom =
    b.draftedFor && !b.draftedBy
      ? { draftedFor: b.draftedFor, selfApproved: b.selfApproved === true }
      : {};
  // Issue 359: the approval rules it was judged under, when there were any.
  // Issue 360: and the passkey that signed it on the person's device.
  const rules = { ...rulesSigned(b), ...passkeySigned(b) };
  if (
    !b.approverCredential &&
    !b.approverDevice &&
    !Object.keys(forWhom).length &&
    !Object.keys(rules).length
  )
    return base;
  return canonical({
    ...(JSON.parse(base) as Record<string, unknown>),
    ...(b.approverCredential
      ? { approverCredential: b.approverCredential }
      : {}),
    // Issue 414: and the browser it was decided in.
    ...(b.approverDevice ? { approverDevice: b.approverDevice } : {}),
    ...forWhom,
    ...rules,
  });
}

function sign(token: string, b: BatchRecord) {
  return createHmac('sha256', token).update(signedPayload(b)).digest('hex');
}

export function batchSignatureValid(token: string, b: BatchRecord): boolean {
  if (!b.signature || b.signature.length !== 64) return false;
  const expected = Buffer.from(sign(token, b), 'hex');
  return timingSafeEqual(expected, Buffer.from(b.signature, 'hex'));
}

/** #87 (lead r164): a batch's signature under `token` (null: not decided). */
export function batchSignatureCheck(
  token: string,
  b: BatchRecord
): SignatureCheck | null {
  if (!b.decidedAt) return null;
  return signatureCheckOf(token, b.keyId, (t) => batchSignatureValid(t, b));
}

/** The same, telling what an older Pacioli dropped (`rulesDropped`). */
export const batchCheckOf = async (
  fyo: Fyo,
  token: string,
  b: BatchRecord
): Promise<SignatureCheck | null> =>
  checkedWithRules(fyo, token, batchSignatureCheck(token, b), b, (named) =>
    batchSignatureValid(token, { ...b, ...named })
  );

/** Issue 414: the browser it was decided in, also where that was dropped. */
export const batchBrowserOf = async (
  fyo: Fyo,
  token: string | null,
  b: BatchRecord
): Promise<string | null> =>
  b.approverDevice ??
  (token && !batchSignatureValid(token, b)
    ? await droppedBrowser(fyo, token, b, (approverDevice) =>
        batchSignatureValid(token, { ...b, approverDevice })
      )
    : null);

export const itemSnapshotValid = (i: BatchItem) =>
  contentHashOf(i.snapshot) === i.contentHash;

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

function toISO(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(+d) ? null : d.toISOString();
}

/** Issue 359: the columns a batch's signature is over (and it itself). */
export const BATCH_SIGNED_FIELDS = [
  'name',
  'batchHash',
  'itemCount',
  'status',
  'approverId',
  'approverKind',
  'approverCredential',
  'approverDevice',
  'decisionReason',
  'decidedAt',
  'draftedBy',
  'draftedFor',
  'selfApproved',
  'till',
  'rulesVersion',
  'rulesHash',
  'passkey',
  'passkeyStatement',
  'signature',
];

export function rowToBatch(row: Record<string, unknown>): BatchRecord {
  return {
    id: row.name as string,
    action: 'submit',
    status: row.status as BatchStatus,
    batchHash: row.batchHash as string,
    itemCount: Number(row.itemCount),
    requestedBy: row.requestedBy as string,
    requestReason: row.requestReason as string,
    requestKey: (row.requestKey as string) || null,
    requestedAt: toISO(row.created),
    draftedBy: (row.draftedBy as string) || null,
    draftedFor: (row.draftedFor as string) || null,
    askedBy: (row.askedBy as string) || null,
    approverId: (row.approverId as string) || null,
    approverKind: (row.approverKind as ApproverKind) || null,
    approverCredential: (row.approverCredential as string) || null,
    approverDevice: (row.approverDevice as string) || null,
    rulesVersion: (row.rulesVersion as number) || null,
    rulesHash: (row.rulesHash as string) || null,
    ...passkeyColumnsOf(row),
    decisionReason: (row.decisionReason as string) || null,
    decidedAt: toISO(row.decidedAt),
    signature: (row.signature as string) || null,
    keyId: (row.keyId as string) || null,
    // Only a UI batch can be self-approved: a batch-1 row's flag is not signed.
    // #95 P2: or an agent's batch drafted for someone (signed with it).
    selfApproved:
      checked(row.selfApproved) && Boolean(row.draftedBy || row.draftedFor),
    till: parseTill(row.till),
    supersededBy: (row.supersededBy as string) || null,
  };
}

function parseTill(value: unknown): TillHeader | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value as string) as TillHeader;
    return parsed && typeof parsed.session === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

/** Issue 375: the cash-out lines of two till headers say the same. */
const sameCashOutLines = (
  a: TillHeader | null | undefined,
  b: TillHeader | null | undefined
) =>
  JSON.stringify([a?.cashOutLeft ?? null, a?.cashOutBefore ?? null]) ===
  JSON.stringify([b?.cashOutLeft ?? null, b?.cashOutBefore ?? null]);

export function rowToItem(row: Record<string, unknown>): BatchItem {
  let snapshot: Record<string, unknown> = {};
  try {
    snapshot = JSON.parse(row.snapshot as string) as Record<string, unknown>;
  } catch {
    snapshot = {};
  }
  return {
    id: row.name as string,
    batch: row.batch as string,
    position: Number(row.position),
    schemaName: row.referenceType as string,
    name: row.referenceName as string,
    contentHash: row.contentHash as string,
    snapshot,
    sourceHash: (row.sourceHash as string) || null,
    posting: parsePosting(row.posting),
    requestedAt: toISO(row.created),
    consumedAt: toISO(row.consumedAt),
    consumedBy: (row.consumedBy as string) || null,
    consumedByKey: (row.consumedByKey as string) || null,
  };
}

export const ITEM_FIELDS = [
  'name',
  'batch',
  'position',
  'referenceType',
  'referenceName',
  'contentHash',
  'snapshot',
  'sourceHash',
  'posting',
  'created',
  'consumedAt',
  'consumedBy',
  'consumedByKey',
];

export async function getBatch(
  fyo: Fyo,
  id: string
): Promise<BatchRecord | null> {
  if (!BATCH_ID.test(id) || !(await fyo.db.exists(AGENT_APPROVAL_BATCH, id)))
    return null;
  return rowToBatch(
    (await fyo.db.get(AGENT_APPROVAL_BATCH, id)) as Record<string, unknown>
  );
}

/** The batch's rows as they are stored, in the order of their positions. */
async function batchRows(fyo: Fyo, batch: string): Promise<RawRow[]> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ITEM_FIELDS,
    filters: { batch },
  })) as RawRow[];
  return rows.sort((a, b) => Number(a.position) - Number(b.position));
}

export async function getBatchItems(
  fyo: Fyo,
  batch: string
): Promise<BatchItem[]> {
  return (await batchRows(fyo, batch)).map(rowToItem);
}

export async function listBatches(
  fyo: Fyo,
  filters: { status?: BatchStatus; selfApproved?: boolean; limit?: number } = {}
): Promise<BatchRecord[]> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields: ['*'],
    filters: (filters.status ? { status: filters.status } : {}) as never,
  })) as Record<string, unknown>[];
  const seq = (id: string) => Number(/^APB-(\d+)$/.exec(id)?.[1] ?? 0);
  const out = rows
    .map(rowToBatch)
    .filter(
      (b) =>
        filters.selfApproved === undefined ||
        b.selfApproved === filters.selfApproved
    )
    .sort((a, b) => seq(b.id) - seq(a.id));
  return filters.limit ? out.slice(0, filters.limit) : out;
}

export async function nextBatchId(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields: ['name'],
  })) as { name: string }[];
  let max = 0;
  for (const { name } of rows) {
    const n = Number(/^APB-(\d+)$/.exec(name)?.[1] ?? 0);
    if (n > max) max = n;
  }
  return `APB-${String(max + 1).padStart(4, '0')}`;
}

const itemId = (batch: string, position: number) =>
  `${batch}-${String(position).padStart(5, '0')}`;

async function updateRow(
  fyo: Fyo,
  schema: string,
  id: string,
  values: Record<string, unknown>
) {
  const doc = await fyo.doc.getDoc(schema, id, { skipDocumentCache: true });
  await doc.setAndSync(values as DocValueMap);
}

/* ------------------------------------------------------------------ */
/* Summary                                                             */
/* ------------------------------------------------------------------ */

export interface BatchSummary {
  documents: number;
  bySchema: Record<string, number>;
  /** Of those, the returns (credit and debit notes, goods sent back), when any. */
  returns?: Record<string, number>;
  dateRange: { from: string | null; to: string | null };
  accounts: { account: string; debit: string; credit: string }[];
  totals: { debit: string; credit: string };
  /**
   * Whether the totals' debit equals their credit; null when a document's
   * ledger effect is not itemised (a stock document: see ledgerEffectOf),
   * so the summary neither claims nor denies that the batch balances.
   */
  balanced: boolean | null;
  /**
   * Journal entries whose content, as it would post, does not balance; the
   * core refuses to post them (see journalImbalance in approvals.ts).
   */
  unbalanced: {
    schemaName: string;
    name: string;
    debit: string;
    credit: string;
    cause: string | null;
  }[];
  /** Documents whose ledger effect the summary shows only in part (see note). */
  partial: { schemaName: string; name: string; note: string }[];
  /**
   * #42 P4: the rows with a cost centre, project or (#90, r180) donor
   * restriction, per account and dimension (from the stored postings),
   * only when there are any. `accounts` stays per account.
   */
  byDimension?: {
    account: string;
    costCenter: string | null;
    project: string | null;
    donorRestriction: string | null;
    debit: string;
    credit: string;
  }[];
  /**
   * Journal lines that settle an invoice (Spike 06 WP10), only when there
   * are any: the entry, the invoice, the party and the amount settled.
   */
  settles?: {
    schemaName: string;
    name: string;
    invoice: { schemaName: string; name: string };
    party: string | null;
    amount: string;
  }[];
}

type Effect = {
  lines: [string, Units][];
  partial: string | null;
  /** False when none of the document's ledger effect is in `lines`. */
  itemised: boolean;
};

/** #18: the stock documents (Shipment, PurchaseReceipt, StockMovement). */
const STOCK_SCHEMAS: readonly string[] = [
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
];
export const STOCK_NOT_ITEMISED =
  'a stock document approved before its content signed its posting: what it posts is worked out by the core at posting, not from the snapshot, so it is not in these totals and the summary does not say whether the batch balances';

const u = (v: unknown) => parseUnits(v ?? '0') ?? ZERO;
const nonZero = (v: unknown) => u(v) !== ZERO;

/**
 * What a document's approval content posts, as signed amounts per account
 * (debit positive, credit negative), read from the snapshot alone so that
 * anyone holding the snapshots can recompute it. Journal entries are exact.
 * Invoices and payments are exact unless they carry discounts, write-offs or
 * payment taxes; then the lines shown are the ones the snapshot names, and
 * `partial` says what is missing.
 */
export function ledgerEffectOf(content: Record<string, unknown>): Effect {
  const lines: [string, Units][] = [];
  const add = (account: unknown, amount: Units) => {
    if (amount !== ZERO) lines.push([String(account), amount]);
  };
  const schemaName = content.schemaName as string;
  const rows = (v: unknown) =>
    Array.isArray(v) ? (v as Record<string, unknown>[]) : [];

  // #18: a stock document's snapshot names its items and locations, not
  // accounts; reading it as an invoice made up an account "undefined".
  if (STOCK_SCHEMAS.includes(schemaName)) {
    // #18: since core-dev-2's r20 a stock document's content signs
    // `posting`, the accounts and amounts it will post (its postingPreview),
    // so its effect is read like a journal entry's. Content from before
    // that has no `posting` and stays not itemised.
    if (!Array.isArray(content.posting)) {
      return { lines, partial: STOCK_NOT_ITEMISED, itemised: false };
    }
    for (const r of rows(content.posting))
      add(r.account, u(r.debit) - u(r.credit));
    return { lines, partial: null, itemised: true };
  }

  if (schemaName === 'JournalEntry') {
    for (const r of rows(content.accounts))
      add(r.account, u(r.debit) - u(r.credit));
    return { lines, partial: null, itemised: true };
  }

  if (schemaName === 'Payment') {
    add(content.paymentAccount, u(content.amount));
    add(content.account, -u(content.amount));
    const partial =
      nonZero(content.writeoff) || rows(content.taxes).length
        ? 'write-off or payment taxes are not itemised'
        : null;
    return { lines, partial, itemised: true };
  }

  // Sales: Dr party, Cr income and tax. Purchase: the reverse. Returns carry
  // negative amounts, which put each line on the other side.
  const sign = schemaName === 'PurchaseInvoice' ? -1n : 1n;
  add(content.account, sign * u(content.baseGrandTotal ?? content.grandTotal));
  for (const r of rows(content.items)) add(r.account, -sign * u(r.amount));
  for (const r of rows(content.taxes)) add(r.account, -sign * u(r.amount));
  const discounted =
    nonZero(content.discountAmount) ||
    nonZero(content.discountPercent) ||
    rows(content.items).some(
      (r) => nonZero(r.itemDiscountAmount) || nonZero(r.itemDiscountPercent)
    );
  const foreign =
    content.exchangeRate !== null &&
    content.exchangeRate !== undefined &&
    u(content.exchangeRate) !== u('1');
  const partial = discounted
    ? 'discounts are not itemised'
    : foreign
    ? 'foreign-currency lines are shown in the document currency'
    : null;
  return { lines, partial, itemised: true };
}

/**
 * Issue 263: what a batch's totals are apart by (debit less credit), only
 * when payments' rounding is proved to be the whole of it (roundedApart).
 * Each document is judged by itself: one that is apart and not proved, or
 * whose posting isn't stored, gives null, even if others cancel it out.
 * `summary.balanced` stays false either way.
 */
export async function batchRoundedApart(
  fyo: Fyo,
  items: BatchItem[],
  summary: BatchSummary
): Promise<{ difference: string } | null> {
  if (summary.balanced !== false || summary.unbalanced.length) return null;
  let proved = ZERO;
  for (const i of items) {
    if (!i.posting) return null;
    const off = i.posting.reduce((a, l) => a + u(l.debit) - u(l.credit), ZERO);
    if (off === ZERO) continue;
    const rounding = await roundedApart(fyo, i);
    if (rounding === null || rounding !== off) return null;
    proved += rounding;
  }
  const difference = u(summary.totals.debit) - u(summary.totals.credit);
  return proved !== ZERO && proved === difference
    ? { difference: formatUnits(difference) }
    : null;
}

export function summarizeBatch(items: BatchItem[]): BatchSummary {
  const bySchema: Record<string, number> = {};
  const returns: Record<string, number> = {};
  const perAccount = new Map<string, { debit: Units; credit: Units }>();
  const partial: BatchSummary['partial'] = [];
  const unbalanced: BatchSummary['unbalanced'] = [];
  const settles: NonNullable<BatchSummary['settles']> = [];
  const perDimension = new Map<
    string,
    {
      account: string;
      costCenter: string | null;
      project: string | null;
      donorRestriction: string | null;
      debit: Units;
      credit: Units;
    }
  >();
  let from: string | null = null;
  let to: string | null = null;
  let unitemised = false;

  for (const item of items) {
    bySchema[item.schemaName] = (bySchema[item.schemaName] ?? 0) + 1;
    if (item.snapshot.isReturn === true)
      returns[item.schemaName] = (returns[item.schemaName] ?? 0) + 1;
    const date = (item.snapshot.date as string) ?? null;
    if (date) {
      if (!from || date < from) from = date;
      if (!to || date > to) to = date;
    }
    const off = journalImbalance(item.snapshot);
    if (off)
      unbalanced.push({ schemaName: item.schemaName, name: item.name, ...off });
    // #21 (lead r11 item 7): a stored posting is exact, for every type.
    const effect: Effect = item.posting
      ? {
          lines: item.posting.map(
            (l) => [l.account, u(l.debit) - u(l.credit)] as [string, Units]
          ),
          partial: null,
          itemised: true,
        }
      : ledgerEffectOf(item.snapshot);
    if (!effect.itemised) unitemised = true;
    for (const l of item.posting ?? []) {
      if (!l.costCenter && !l.project && !l.donorRestriction) continue;
      const key = `${l.account}\u0000${l.costCenter ?? ''}\u0000${
        l.project ?? ''
      }\u0000${l.donorRestriction ?? ''}`;
      const d = perDimension.get(key) ?? {
        account: l.account,
        costCenter: l.costCenter ?? null,
        project: l.project ?? null,
        donorRestriction: l.donorRestriction ?? null,
        debit: ZERO,
        credit: ZERO,
      };
      d.debit += u(l.debit);
      d.credit += u(l.credit);
      perDimension.set(key, d);
    }
    if (effect.partial)
      partial.push({
        schemaName: item.schemaName,
        name: item.name,
        note: effect.partial,
      });
    for (const [account, amount] of effect.lines) {
      const acc = perAccount.get(account) ?? { debit: ZERO, credit: ZERO };
      if (amount > ZERO) acc.debit += amount;
      else acc.credit -= amount;
      perAccount.set(account, acc);
    }
    const lines = Array.isArray(item.snapshot.accounts)
      ? (item.snapshot.accounts as Record<string, unknown>[])
      : [];
    for (const l of lines) {
      if (!l.referenceName) continue;
      const sales = l.referenceType === 'SalesInvoice';
      // Issue 317: a credit or debit note's line is on the other side.
      const [own, other] = sales ? [l.credit, l.debit] : [l.debit, l.credit];
      settles.push({
        schemaName: item.schemaName,
        name: item.name,
        invoice: {
          schemaName: String(l.referenceType),
          name: String(l.referenceName),
        },
        party: (l.party as string) || null,
        amount: formatUnits(u(own) || u(other)),
      });
    }
  }

  let debit = ZERO;
  let credit = ZERO;
  const accounts = [...perAccount.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([account, v]) => {
      debit += v.debit;
      credit += v.credit;
      return {
        account,
        debit: formatUnits(v.debit),
        credit: formatUnits(v.credit),
      };
    });

  return {
    documents: items.length,
    bySchema,
    ...(Object.keys(returns).length ? { returns } : {}),
    dateRange: { from, to },
    accounts,
    totals: { debit: formatUnits(debit), credit: formatUnits(credit) },
    balanced: unitemised ? null : debit === credit,
    unbalanced,
    partial,
    ...(settles.length ? { settles } : {}),
    ...(perDimension.size
      ? {
          byDimension: [...perDimension.values()]
            .sort(
              (a, b) =>
                a.account.localeCompare(b.account) ||
                (a.costCenter ?? '').localeCompare(b.costCenter ?? '') ||
                (a.project ?? '').localeCompare(b.project ?? '') ||
                (a.donorRestriction ?? '').localeCompare(
                  b.donorRestriction ?? ''
                )
            )
            .map((d) => ({
              account: d.account,
              costCenter: d.costCenter,
              project: d.project,
              donorRestriction: d.donorRestriction,
              debit: formatUnits(d.debit),
              credit: formatUnits(d.credit),
            })),
        }
      : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Request                                                             */
/* ------------------------------------------------------------------ */

export interface BatchDocumentRef {
  schemaName: typeof POSTABLE_SCHEMAS[number];
  name: string;
}

/** #52: the core's export refusal of `doc` at submit, or null. */
async function exportRefusalOf(
  doc: Doc
): Promise<{ code: string; message: string } | null> {
  try {
    await assertExportPostable(doc);
    return null;
  } catch (err) {
    if (!(err instanceof ExportError)) throw err;
    return { code: err.code, message: err.message };
  }
}

/**
 * #87 (lead r167): the drafter a UI batch records: every draft's first
 * recorded drafter, or the claim for a draft never asked for in the UI.
 * Refused when they name more than one person.
 */
async function batchDrafter(
  fyo: Fyo,
  documents: BatchDocumentRef[],
  claimed: string,
  /**
   * Task lp1 (#182): a till session asked for again: its closing entry, who
   * the batch before this one was drafted by, and who closed the session
   * (null for a cashier's own sign-in, whose batch is that cashier's).
   */
  again: TillAskedAgain | null = null
): Promise<{ by: string; also: string | null }> {
  const groups: { by: string; drafts: string[] }[] = [];
  for (const d of documents) {
    const by = (await firstDrafter(fyo, d.schemaName, d.name)) ?? claimed;
    const group = groups.find((g) => samePrincipal(g.by, by));
    if (group) group.drafts.push(`${d.schemaName} ${d.name}`);
    else groups.push({ by, drafts: [`${d.schemaName} ${d.name}`] });
  }
  // Task lp1 (#182, the Human's decision of 2026-12-16): a till session's
  // closing entry is drafted again at each request, so when someone else
  // asks again it is the one draft in their name. Both are recorded as the
  // batch's makers (selfApprovalOf). Till batches only, and only for that
  // entry: any other mix is refused as before.
  if (again?.closingEntry && again.by && groups.length === 2) {
    const entry = `JournalEntry ${again.closingEntry}`;
    const own = groups.find(
      (g) => g.drafts.length === 1 && g.drafts[0] === entry
    );
    const first = groups.find((g) => g !== own);
    if (own && first && samePrincipal(first.by, again.by))
      return { by: first.by, also: own.by };
  }
  if (groups.length > 1) {
    const said = groups
      .map((g) => `${g.by} (${g.drafts.join(', ')})`)
      .join('; ');
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `documents: these drafts were drafted by different people: ${said}. A batch has one drafter, so the second-approver rule can read it: ask for each person's drafts in a batch of their own. Nothing was requested.`,
      {
        field: 'documents',
        issues: [
          {
            field: 'documents',
            message: `drafted by different people: ${said}`,
          },
        ],
        drafters: groups.map((g) => ({ draftedBy: g.by, documents: g.drafts })),
      }
    );
  }
  // The Human's decision of 2026-12-17 ("Yes, always record both"): also when
  // all its drafts are one person's. With an exact count and no cash out that
  // is whoever closed it; with only the closing entry left, whoever asks.
  const by = groups[0].by;
  const closer = again?.closer;
  if (
    closer &&
    !samePrincipal(closer, claimed) &&
    (samePrincipal(by, closer) || samePrincipal(by, claimed))
  )
    return { by: closer, also: claimed };
  return { by, also: null };
}

/** The same person, or neither names one. */
const samePerson = (a: string | undefined, b: string | undefined) =>
  a || b ? samePrincipal(a ?? null, b ?? null) : true;

/** Task lp1 (#182): what a till session's earlier request says of its makers. */
interface TillAskedAgain {
  closingEntry: string | null;
  by: string | null;
  closer: string | null;
}

/**
 * Create (or complete, when `resumeId` names a batch this call started) a
 * pending batch. Every document must be a draft. An open batch (pending or
 * approved) with exactly the same items is returned instead, except an
 * approved one of a single draft that was ever rejected (`askAnew`).
 */
export async function requestBatchApproval(
  fyo: Fyo,
  args: {
    documents: BatchDocumentRef[];
    agentId: string;
    reason: string;
    key: string;
    resumeId?: string | null;
    onCreate?: (id: string) => Promise<void>;
    /** #11: set only by the approver surface; agent tools never pass it. */
    draftedBy?: string | null;
    /** #87 S3 (lead r173): who asked, with draftedBy only (unsigned). */
    askedBy?: string | null;
    /** #21: a till session's batch (requestTillSessionBatch only). */
    till?: TillHeader | null;
    /** Task lp1 (#182): set when the session had a batch before this one. */
    tillAskedAgain?: Omit<TillAskedAgain, 'closingEntry'> | null;
  }
): Promise<{
  batch: BatchRecord;
  items: BatchItem[];
  created: boolean;
  overruled?: OverruledBatchRequest;
}> {
  const { documents } = args;
  const claimed = args.draftedBy?.trim() || null;
  if (!documents.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'documents: list at least one draft',
      {
        field: 'documents',
        issues: [{ field: 'documents', message: 'must not be empty' }],
      }
    );
  }
  if (documents.length > MAX_BATCH_DOCUMENTS) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `documents: at most ${MAX_BATCH_DOCUMENTS} per batch (got ${documents.length}); split the drafts into several batches`,
      {
        field: 'documents',
        issues: [
          { field: 'documents', message: `at most ${MAX_BATCH_DOCUMENTS}` },
        ],
      }
    );
  }

  const seen = new Set<string>();
  const issues: { field: string; message: string }[] = [];
  documents.forEach((d, i) => {
    const k = `${d.schemaName}\u0000${d.name}`;
    if (seen.has(k))
      issues.push({
        field: `documents[${i}]`,
        message: `${d.schemaName} ${d.name} is listed twice`,
      });
    seen.add(k);
  });
  if (issues.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `documents: ${issues.map((i) => i.message).join('; ')}`,
      {
        field: 'documents',
        issues,
      }
    );
  }

  // #87 (lead r167): a UI batch's drafter is each draft's first recorded
  // drafter (a single approval or a batch, firstDrafter), whoever claims
  // otherwise; a draft never asked for in the UI takes the claim. Drafts
  // with different drafters don't share a batch: the second-approver rule
  // reads one drafter per batch.
  const makers = claimed
    ? await batchDrafter(
        fyo,
        documents,
        claimed,
        args.till && args.tillAskedAgain
          ? { ...args.tillAskedAgain, closingEntry: args.till.closingEntry }
          : null
      )
    : null;
  const draftedBy = makers?.by ?? null;
  const till =
    args.till && makers?.also
      ? { ...args.till, alsoMadeBy: makers.also }
      : args.till ?? null;
  // #95 P2: an agent's batch records whom the owner says it drafts for; a
  // pending one stands for this request only if drafted for the same one.
  const draftedFor = draftedBy ? null : await agentDraftsFor(fyo);
  const sameOrigin = (b: BatchRecord) =>
    (draftedBy ? samePrincipal(b.draftedBy, draftedBy) : !b.draftedBy) &&
    // Task lp1 (#182): with an exact count the drafts are the same ones, so a
    // waiting batch that names other makers would stand for this request.
    samePerson(b.till?.alsoMadeBy, till?.alsoMadeBy) &&
    // Issue 375: nor one whose header says another cash-out was left out,
    // or another one asked for before; both absent stand as before.
    sameCashOutLines(b.till, till) &&
    (b.status !== 'pending' || (b.draftedFor ?? null) === draftedFor);

  // What each draft would post now (formulas re-applied, as for one approval).
  const planned: PlannedItem[] = [];
  const pending: PendingForeignRow[] = [];
  const pendingStock: PendingStockEntry[] = [];
  const projection: Projection = {
    returns: [],
    foreign: pending,
    stock: pendingStock,
  };
  const settles: PendingOutstanding = new Map();
  const notDrafts: { field: string; message: string }[] = [];
  const unbalancedDrafts: { field: string; message: string }[] = [];
  const notPostableDrafts: {
    field: string;
    message: string;
    coreCode?: string;
    invoice?: string;
    einvoice?: EInvoiceAdjustError['einvoice'];
  }[] = [];
  const earlier = new Set<string>();
  for (const [i, d] of documents.entries()) {
    if (!(await fyo.db.exists(d.schemaName, d.name))) {
      notDrafts.push({
        field: `documents[${i}].name`,
        message: `${d.schemaName} "${d.name}" does not exist`,
      });
      continue;
    }
    // In posting order: the entries before it in this batch count as
    // posted (a foreign account's book rate), so its content is what it
    // will post when submit_batch reaches it.
    // #21 (lead r11 item 7): and their stock entries (a shipment's cost).
    const doc = await projected(fyo, projection, () =>
      loadProjected(
        fyo,
        d.schemaName,
        d.name,
        `documents[${i}].name`,
        projection.returns
      )
    );
    if (doc.submitted || doc.cancelled) {
      notDrafts.push({
        field: `documents[${i}].name`,
        message: `${d.schemaName} ${d.name} is ${
          doc.cancelled ? 'cancelled' : 'already submitted'
        }; only drafts can be approved for posting`,
      });
      continue;
    }
    const content = approvalContent(doc, 'submit');
    await assertPeriodOpenFor(fyo, content, `documents[${i}].name`);
    // Issue 254: an invoice posting would refuse, as request_approval refuses
    // it. Before what reads its posting: there may be none to read, and the
    // documents after it are still to be named.
    const invoiceRefused = await invoiceIssue(doc, earlier);
    earlier.add(draftKey(d));
    if (invoiceRefused) {
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        ...invoiceRefused,
      });
      pending.push(...pendingForeignRowsOf(fyo, content));
      continue;
    }
    await assertPartnersYearOpenFor(
      doc,
      content,
      'submit',
      `documents[${i}].name`,
      'request'
    );
    await assertAccountsEnabledFor(doc, `documents[${i}].name`);
    const off = journalImbalance(content);
    if (off) {
      unbalancedDrafts.push({
        field: `documents[${i}].name`,
        message: unbalancedWords(d.schemaName, d.name, off),
      });
      continue;
    }
    // #63 (lead r94/r95): what valuation would refuse at posting, asked
    // inside the projection, so the batch's earlier drafts count as
    // posting will (a receipt earlier in the batch can cover a shipment).
    const refusal = await projected(fyo, projection, () => outflowRefusal(doc));
    if (refusal)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, refusal),
      });
    // #52 (verifier-2 r34 item 1): an Indian export the core would refuse
    // at submit (address, tax, LUT, its note's type), as request_approval
    // refuses it, before anyone approves the batch. Read-only.
    const exportRefusal = await exportRefusalOf(doc);
    if (exportRefusal)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, exportRefusal.message),
        coreCode: exportRefusal.code,
      });
    // #114 6a (agent r188, contract §3/§7): a credit note whose original's
    // e-invoice isn't issued yet, or was refused, as request_approval
    // refuses it. (Its original can't be in the batch: a credit note is
    // made against a posted invoice, and a batch takes drafts only.)
    const adjustRefused = await adjustRefusal(doc);
    if (adjustRefused)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, adjustRefused.message),
        coreCode: adjustRefused.code,
        invoice: adjustRefused.invoice,
        einvoice: adjustRefused.einvoice,
      });
    // #42 P4 (lead r114): a centre disabled or a project closed since the
    // draft was saved, as request_approval refuses it. Read-only.
    const dimensionRefused = await dimensionRefusal(doc);
    if (dimensionRefused)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, dimensionRefused.message),
        coreCode: dimensionRefused.code,
        ...(dimensionRefused.line ? { line: dimensionRefused.line } : {}),
      });
    // core2 r183 (r179's follow-up): an older Vietnamese draft on the other
    // side's VAT template, as request_approval refuses it.
    const vatWrong = await vatWrongSideOf(doc);
    if (vatWrong)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, agentVatSideWords(vatWrong)),
        coreCode: wrongSideCode(vatWrong),
      });
    // Issue 245 round 3: a payment holding money finer than the company
    // currency, as request_approval refuses it.
    const inexact = await paymentInexactIssue(doc);
    if (inexact)
      notPostableDrafts.push({ field: `documents[${i}].name`, ...inexact });
    // Task lp1 (#179): a return of a sale that redeemed points, as
    // request_approval refuses it.
    const redeemedReturn = redeemedReturnRefusal(doc);
    if (redeemedReturn)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, redeemedReturn),
      });
    // Issue 192: a return's draft that gives back more than was paid.
    const overReturn = await returnRefusal(doc);
    if (overReturn)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, overReturn),
      });
    // Task lp1 (follow-ups 28, 29): one that takes more than its invoice
    // owes once the batch's earlier documents have posted.
    const settled = await projected(fyo, projection, () =>
      settledRefusal(fyo, doc, settles)
    );
    if (settled)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: settledIssue(settled),
        invoice: settled.invoice,
      });
    else await countSettled(fyo, doc, settles);
    // #111 P5 (core2 r185): a profit remittance not yet paid whose year
    // doesn't allow it.
    const remittanceRefused = await remittanceRefusedWords(doc);
    if (remittanceRefused)
      notPostableDrafts.push({
        field: `documents[${i}].name`,
        message: notPostable(doc, remittanceRefused.words),
        coreCode: remittanceRefused.reasons[0],
      });
    planReturn(projection.returns, doc);
    planned.push({
      schemaName: d.schemaName,
      name: d.name,
      contentHash: contentHashOf(content),
      snapshot: content,
      sourceHash: await sourceHashOf(fyo, d.schemaName, d.name),
      // Lead r14 (verifier-2 r41 note 2): a missing posting setting names it.
      posting: await projected(fyo, projection, () => requestPostingOf(doc)),
    });
    pending.push(...pendingForeignRowsOf(fyo, content));
    pendingStock.push(
      ...(await projected(fyo, projection, () => pendingStockEntriesOf(doc)))
    );
  }
  if (notDrafts.length) {
    const missing = notDrafts.some((n) => n.message.endsWith('does not exist'));
    throw new AgentToolError(
      missing ? 'NOT_FOUND' : 'CONFLICT',
      `documents: ${notDrafts.length} of ${
        documents.length
      } cannot be approved for posting: ${notDrafts
        .slice(0, 5)
        .map((n) => n.message)
        .join('; ')}${
        notDrafts.length > 5 ? '; …' : ''
      }. Nothing was requested.`,
      { field: 'documents', issues: notDrafts }
    );
  }
  if (unbalancedDrafts.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `documents: ${unbalancedDrafts.length} of ${
        documents.length
      } cannot be posted, so none is requested: ${unbalancedDrafts
        .slice(0, 5)
        .map((n) => n.message)
        .join('; ')}${unbalancedDrafts.length > 5 ? '; …' : ''}.`,
      { field: 'documents', issues: unbalancedDrafts }
    );
  }
  if (notPostableDrafts.length) {
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `documents: ${notPostableDrafts.length} of ${
        documents.length
      } can't post as they stand, so none is requested: ${notPostableDrafts
        .slice(0, 5)
        .map((n) => n.message)
        .join('; ')}${notPostableDrafts.length > 5 ? '; …' : ''}`,
      { field: 'documents', issues: notPostableDrafts }
    );
  }
  // Pacioli (#47, lead r16 item 5; r33, agent-dev's review): the batch's
  // documents made from orders, in posting order, each counting the ones
  // before it. After the unbalanced drafts, as for one approval; only the
  // documents naming an order, read as raw rows (none loaded).
  await assertWithinOrders(
    fyo,
    (await orderCheckDocs(fyo, planned)) as unknown as Doc[],
    'documents'
  );

  // #21 (lead r11 item 8): a till session's documents go through its own
  // batch only, all of them; and its closing entry's over/short must be
  // the closing count − expected cash, from the snapshots.
  const sessionIssues: { field: string; message: string }[] = [];
  for (const [i, d] of documents.entries()) {
    const own = (await fyo.getValue(d.schemaName, d.name, 'tillSession')) as
      | string
      | null
      | undefined;
    if ((own || null) !== (till?.session ?? null)) {
      sessionIssues.push({
        field: `documents[${i}].name`,
        message: own
          ? `${d.schemaName} ${d.name} belongs to till session ${own}; it is requested with that session's batch`
          : `${d.schemaName} ${
              d.name
            } is not a document of till session ${String(till?.session)}`,
      });
    }
  }
  if (till) {
    const listed = new Set(
      documents.map((d) => `${d.schemaName}\u0000${d.name}`)
    );
    for (const doc of await sessionDocuments(fyo, till.session)) {
      if (doc.submitted || doc.cancelled) continue;
      if (!listed.has(`${doc.schemaName}\u0000${doc.name}`)) {
        sessionIssues.push({
          field: 'documents',
          message: `${doc.schemaName} ${doc.name} of till session ${till.session} is missing`,
        });
      }
    }
  }
  if (sessionIssues.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `documents: ${sessionIssues
        .slice(0, 5)
        .map((i) => i.message)
        .join('; ')}${
        sessionIssues.length > 5 ? '; …' : ''
      }. Nothing was requested.`,
      {
        field: 'documents',
        reason: 'TILL_SESSION_DOCUMENTS',
        issues: sessionIssues,
      }
    );
  }
  if (till) {
    // verifier-2 r36: a payment the gate would refuse at posting (rows
    // above, or with partial payments off below, the invoice's outstanding
    // when it posts) is refused here, before anyone approves.
    const payments = await tillPaymentProblems(fyo, documents);
    if (payments.length) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `Till session ${till.session}: ${payments.join(
          '; '
        )}. Fix the sale or its payment, then request again. Nothing was requested.`,
        { field: 'documents', reason: 'TILL_PAYMENT_REFUSED', issues: payments }
      );
    }
    const problem = tillSectionProblem(
      fyo,
      tillSectionOf(fyo, till, await tillSectionItems(fyo, till, planned))
    );
    if (problem) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `Till session ${till.session}: ${problem}. Nothing was requested.`,
        { field: 'documents', reason: 'TILL_OVER_SHORT_MISMATCH' }
      );
    }
  }

  const batchHash = batchHashOf(planned);
  // Issue 359: refused now if no one person could approve all of it.
  const rules = await trustedRules(fyo);
  const judged = planned.map((p) => judgedItem(p, () => p.posting));
  const assertApprovable = async (documents: Judged[]) => {
    if (rules)
      assertSomebodyCanApprove(
        fyo,
        await judge(fyo, rules, documents),
        'documents',
        Boolean(till)
      );
  };

  if (args.resumeId) {
    const batch = await getBatch(fyo, args.resumeId);
    if (batch && batch.batchHash === batchHash && sameOrigin(batch)) {
      await assertApprovable(judged);
      // Issue 407: once it is decided, today's marks aren't what was seen.
      if (batch.status === 'pending')
        await noteExemptions(fyo, batch.id, planned);
      await writeMissingItems(fyo, batch.id, planned, rules ? judged : null);
      return {
        batch,
        items: await getBatchItems(fyo, batch.id),
        created: true,
      };
    }
  }

  // #87 (lead r164): an approved batch decided under a key today's can't
  // check posts nothing, so it doesn't stand for this request: asking
  // again makes a new batch. Without a token to check with, as before.
  let token: string | null = null;
  try {
    token = approverToken();
  } catch {
    token = null;
  }
  // #87 (lead r167): an approved batch whose signature fails under today's
  // key (invalid) is passed over the same way: it posts nothing either.
  const stands = (b: BatchRecord) =>
    b.status === 'pending' ||
    !(token && passedOverOnRequest(batchSignatureCheck(token, b)));
  // Issue 359: nor one that the approval rules don't let post.
  const refusedByRules = async (b: BatchRecord) =>
    b.status === 'approved' &&
    !!rules &&
    !!(await refusalUnder(
      fyo,
      rules,
      (await getBatchItems(fyo, b.id)).map(asAskedFor(fyo)),
      b
    ));
  // #95 (lead r93 answer 1): a lapsed batch (its named approver revoked
  // before it posted) posts nothing, so it doesn't stand either.
  const lapsedBatch = async (b: BatchRecord) =>
    b.status === 'approved' && Boolean(await lapseNow(fyo, b));
  // Issue 383: nor one that a later rejection took back for a document of it.
  let overruled: OverruledBatchRequest | null = null;
  const takenBack = async (b: BatchRecord) => {
    // Issue 268: one from before a withdrawal can't be approved any more.
    if (b.status !== 'approved')
      return await isOvertaken(fyo, { ...b, isBatch: true }, documents);
    const taken = await takenBackIn(fyo, b, await getBatchItems(fyo, b.id));
    if (taken.length)
      overruled ??= {
        batch: b.id,
        documents: taken.map(({ item, over }) => ({
          schemaName: item.schemaName,
          name: item.name,
          ...over,
        })),
        words: ASKED_ANEW,
      };
    return taken.length > 0;
  };
  // Nor an agent's with only a draft that was ever rejected: in an older file
  // the times can be the wrong way round (the clock went back), so it is
  // decided anew. A till session's has a drafter too. Not for a withdrawal: a
  // later request goes by its number (withdrawals.ts), never by a time.
  const askAnew = async (b: BatchRecord) =>
    b.status === 'approved' &&
    !draftedBy &&
    documents.length === 1 &&
    (await rejectionsOf(fyo, { ...documents[0], action: 'submit' })).some(
      (r) => !r.withdrawal
    );
  // Issue 407: nor one asked for with another exemption of a customer, or that
  // a Delegate approved and a person has to.
  const remarked = new Set<string>();
  const isRemarked = async (b: BatchRecord) => {
    const its = await getBatchItems(fyo, b.id);
    if (
      (await stopsOf(fyo, askedIn(b, its), true)).size ||
      (b.status === 'approved' &&
        (await leftOutRefusal(fyo, b.id, b.approverKind, its, true)))
    )
      remarked.add(b.id);
    return remarked.has(b.id);
  };
  for (const status of ['pending', 'approved'] as const) {
    let same: BatchRecord | undefined;
    for (const b of await listBatches(fyo, { status }))
      if (
        b.batchHash === batchHash &&
        sameOrigin(b) &&
        !b.supersededBy &&
        stands(b) &&
        !(await lapsedBatch(b)) &&
        !(await refusedByRules(b)) &&
        !(await takenBack(b)) &&
        !(await askAnew(b)) &&
        !(await isRemarked(b)) &&
        // Issue 199: nor a till session's that posting refuses until a
        // second approver approves: it is asked for again.
        !(
          till &&
          b.status === 'approved' &&
          (await secondApproverNeededToPost(fyo, b))
        )
      ) {
        same = b;
        break;
      }
    if (same) {
      const items = await getBatchItems(fyo, same.id);
      if (items.length === same.itemCount) {
        if (status === 'pending')
          await assertApprovable(items.map(asAskedFor(fyo)));
        return { batch: same, items, created: false };
      }
    }
  }

  await assertApprovable(judged);
  const id = await nextBatchId(fyo);
  await fyo.doc
    .getNewDoc(
      AGENT_APPROVAL_BATCH,
      {
        name: id,
        action: 'submit',
        status: 'pending',
        batchHash,
        itemCount: planned.length,
        requestedBy: args.agentId,
        requestReason: args.reason,
        requestKey: args.key,
        ...(draftedBy ? { draftedBy } : {}),
        ...(draftedFor ? { draftedFor } : {}),
        ...(draftedBy && args.askedBy?.trim()
          ? { askedBy: args.askedBy.trim() }
          : {}),
        ...(till
          ? { tillSession: till.session, till: JSON.stringify(till) }
          : {}),
      },
      false
    )
    .sync();
  // The call records the batch before its items, so a retry of an
  // interrupted request completes this batch instead of starting another.
  await args.onCreate?.(id);
  // Before the items: a batch that has them all has its note.
  await noteExemptions(fyo, id, planned);
  await writeMissingItems(fyo, id, planned, rules ? judged : null);
  // #95 r94 (agent-dev's reading S4-1, lead): the agent asked again for
  // the same drafts after the owner changed whom it drafts for. The newer
  // batch stands, as a single approval's newer request does; the older
  // pending one is superseded, so deciding it is refused (SUPERSEDED,
  // "decide <newer> instead") and the inbox lists one.
  // Issue 407: and one that asked with another exemption of a customer.
  if ((!draftedBy && !till) || remarked.size) {
    for (const b of await listBatches(fyo, { status: 'pending' }))
      if (
        b.id !== id &&
        b.batchHash === batchHash &&
        !b.supersededBy &&
        (remarked.has(b.id) ||
          (!draftedBy &&
            !till &&
            !b.draftedBy &&
            !b.till &&
            (b.draftedFor ?? null) !== draftedFor))
      ) {
        await fyo.db.update(AGENT_APPROVAL_BATCH, {
          name: b.id,
          supersededBy: id,
        });
        fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, b.id);
      }
  }

  return {
    batch: (await getBatch(fyo, id))!,
    items: await getBatchItems(fyo, id),
    created: true,
    ...(overruled ? { overruled } : {}),
  };
}

/** Issue 383: as OverruledRequest, for a batch. */
export interface OverruledBatchRequest {
  batch: string;
  documents: ({ schemaName: string; name: string } & Overruled)[];
  words: string;
}

type PlannedItem = {
  schemaName: string;
  name: string;
  contentHash: string;
  snapshot: Record<string, unknown>;
  sourceHash: string | null;
  posting: PostingLine[];
};

/** A stored value that says nothing: what a new column holds in an old row. */
const isEmptyValue = (value: unknown): boolean =>
  isPesa(value)
    ? value.isZero()
    : !value || (Array.isArray(value) && !value.length);

/**
 * A stored value as plain JSON: money exactly, dates as ISO strings. Without
 * the fields that `leaveOut` names.
 */
function plainValue(
  value: unknown,
  leaveOut: (fieldname: string, value: unknown) => boolean
): unknown {
  if (isPesa(value)) return value.store;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((v) => plainValue(v, leaveOut));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      // Save times change on a save that changes nothing else.
      if (['created', 'createdBy', 'modified', 'modifiedBy'].includes(k))
        continue;
      if (leaveOut(k, v)) continue;
      out[k] = plainValue(v, leaveOut);
    }
    return out;
  }
  return value ?? null;
}

const hashOfRows = (
  schemaName: string,
  rows: unknown,
  leaveOut: (fieldname: string, value: unknown) => boolean
) =>
  createHash('sha256')
    .update(canonical({ schemaName, rows: plainValue(rows, leaveOut) }))
    .digest('hex');

/**
 * A hash of a document's stored rows (its fields and child rows, as saved,
 * without formulas). Cheap to recompute: if it is unchanged since the
 * request, the draft was not edited. It is not the content hash: that one
 * re-applies formulas and master data, and stays the authority at decision
 * and posting. Null when the document does not exist.
 *
 * Issue 133: what is empty isn't in it. So a column that a later version (or
 * a custom field) adds doesn't make every waiting draft look edited.
 */
export async function sourceHashOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string | null> {
  if (!(await fyo.db.exists(schemaName, name))) return null;
  const rows = await fyo.db.get(schemaName, name);
  return hashOfRows(schemaName, rows, (_, value) => isEmptyValue(value));
}

/**
 * Columns that v0.4.77 added to documents that can wait in a batch. Hashes up
 * to then have every column in them, also the empty ones. A later column needs
 * no line here.
 */
const ADDED_IN_0477: Record<string, string[]> = { Payment: ['roundOff'] };

/** The hashes that versions up to v0.4.77 stored for these same rows. */
async function olderSourceHashesOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string[]> {
  const rows = await fyo.db.get(schemaName, name);
  const added = ADDED_IN_0477[schemaName] ?? [];
  return [
    hashOfRows(schemaName, rows, () => false),
    hashOfRows(
      schemaName,
      rows,
      (fieldname, value) => added.includes(fieldname) && isEmptyValue(value)
    ),
  ];
}

async function writeMissingItems(
  fyo: Fyo,
  batch: string,
  planned: PlannedItem[],
  /** Issue 359: in a company with rules, what a later document's add up. */
  judged: Judged[] | null
) {
  const counted = judged && (await countedColumns(fyo, judged));
  const existing = new Set((await getBatchItems(fyo, batch)).map((i) => i.id));
  for (const [i, p] of planned.entries()) {
    const id = itemId(batch, i + 1);
    if (existing.has(id)) continue;
    await fyo.doc
      .getNewDoc(
        AGENT_APPROVAL_BATCH_ITEM,
        {
          name: id,
          batch,
          position: i + 1,
          referenceType: p.schemaName,
          referenceName: p.name,
          contentHash: p.contentHash,
          snapshot: JSON.stringify(p.snapshot),
          ...(p.sourceHash ? { sourceHash: p.sourceHash } : {}),
          posting: JSON.stringify(p.posting),
          ...counted?.[i],
        },
        false
      )
      .sync();
  }
}

/* ------------------------------------------------------------------ */
/* Integrity                                                           */
/* ------------------------------------------------------------------ */

/** Why the stored items do not make up this batch, or null if they do. */
export function batchIntegrityProblem(
  batch: BatchRecord,
  items: BatchItem[]
): string | null {
  return atOnce(integritySteps(batch, items));
}

/** The same, and others get a moment meanwhile (issue 303). */
export const batchProblem = (
  batch: BatchRecord,
  items: BatchItem[]
): Promise<string | null> => withMoments(integritySteps(batch, items));

function* integritySteps(
  batch: BatchRecord,
  items: BatchItem[]
): Generator<void, string | null> {
  if (items.length > batch.itemCount) {
    return `it has ${items.length} documents, more than the ${batch.itemCount} it was requested with (rows added outside Pacioli)`;
  }
  if (items.length < batch.itemCount) {
    return `it has ${items.length} of its ${batch.itemCount} documents (the request was interrupted; repeat it with the same idempotency key)`;
  }
  if ((yield* batchHashSteps(items)) !== batch.batchHash) {
    return 'its documents do not hash to its batch hash (rows changed outside Pacioli)';
  }
  for (const i of items) {
    if (!itemSnapshotValid(i))
      return `the content stored for ${i.schemaName} ${i.name} does not hash to its content hash`;
    yield;
  }
  return null;
}

/**
 * All that `batchIntegrityProblem` reads of a row, and its name and source. Not
 * the `consumed` fields: each posting writes them, and the check doesn't read
 * them.
 */
const CHECKED_FIELDS = ITEM_FIELDS.filter((f) => !f.startsWith('consumed'));

/** The rows of the batch last found whole, for each open company. */
const lastWhole = new WeakMap<Fyo, KeptRows>();

/**
 * `batchIntegrityProblem` of the batch as it is stored now. Issue 303: all its
 * rows are read each time, and hashed unless each value is the one that was
 * last found whole (keptRows.ts).
 */
export async function storedBatchProblem(
  fyo: Fyo,
  batch: BatchRecord
): Promise<string | null> {
  const rows = await batchRows(fyo, batch.id);
  const head = [batch.id, batch.itemCount, batch.batchHash];
  let kept = lastWhole.get(fyo);
  if (kept?.same(head, rows)) return null;
  const problem = await batchProblem(batch, rows.map(rowToItem));
  if (!kept) lastWhole.set(fyo, (kept = new KeptRows(CHECKED_FIELDS)));
  if (problem) kept.drop();
  else kept.keep(head, rows);
  return problem;
}

/* ------------------------------------------------------------------ */
/* Describe                                                            */
/* ------------------------------------------------------------------ */

/**
 * Issue 288: the batch's returns that are their invoice's only one: no other in
 * the batch, and none ever posted. No other return can have changed what they
 * come to, so the list needn't work them out again each time it opens. Not
 * those that give loyalty points back.
 */
async function returnsAlone(
  fyo: Fyo,
  items: BatchItem[]
): Promise<Set<string>> {
  const alone = new Set<string>();
  for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
    const of = new Map<string, BatchItem[]>();
    for (const i of items) {
      if (i.schemaName !== schemaName || i.consumedAt) continue;
      const invoice = documentContentOf(i.snapshot)?.returnAgainst as
        | string
        | undefined;
      if (invoice) of.set(invoice, [...(of.get(invoice) ?? []), i]);
    }
    const invoices = [...of.keys()];
    for (let at = 0; at < invoices.length; at += 500)
      for (const { returnAgainst } of (await fyo.db.getAllRaw(schemaName, {
        fields: ['returnAgainst'],
        filters: {
          returnAgainst: ['in', invoices.slice(at, at + 500)],
          submitted: true,
        },
      })) as { returnAgainst: string }[])
        of.delete(returnAgainst);
    for (const [only, ...others] of of.values())
      if (
        !others.length &&
        documentContentOf(only.snapshot)?.returnedPointsValue === undefined
      )
        alone.add(only.id);
  }
  return alone;
}

type BatchOptions = NonNullable<Parameters<typeof describeBatch>[2]>;

export async function describeBatch(
  fyo: Fyo,
  batch: BatchRecord,
  options: {
    items?: boolean;
    snapshots?: boolean;
    /**
     * `true`: re-project every draft (the detail). `'quick'`: skip a draft
     * whose stored rows hash as at the request, and re-project only the
     * others (the list). A draft with foreign-account lines is always
     * re-applied (its content depends on the ledger). The quick check misses
     * a change of master data alone (a Tax template edited, rows
     * untouched); the detail, the decision and posting still catch it.
     */
    checkCurrent?: boolean | 'quick';
    /**
     * Name unposted items that post to a disabled account (postsToDisabled).
     * Default: with a full checkCurrent. The UI's batch detail asks for it
     * on an approved batch too, before Post.
     */
    checkDisabled?: boolean;
    /**
     * Issue 258: name items at 8 % VAT after it ended; issue 265: and a
     * cooperative's income distributions. Default as above.
     */
    vatCuts?: boolean;
    /** Each item's `costsNothing` (issue 208), for the approver's page. */
    costsNothing?: boolean;
    /**
     * Task fa3 (#246): the depreciation double-booking warnings, read live:
     * the summary always, each item's with `items`. Not in batchHash, never
     * a condition of posting.
     */
    fixedAssetWarnings?: boolean;
  } = {}
): Promise<BatchView> {
  const items = await getBatchItems(fyo, batch.id);
  const integrity = await batchProblem(batch, items);
  const token = approverToken();
  const signatureCheck = token ? await batchCheckOf(fyo, token, batch) : null;
  const browser = batch.decidedAt
    ? await batchBrowserOf(fyo, token, batch)
    : null;
  const posted = items.filter((i) => i.consumedAt).length;

  let stale: NotCurrentItem[] | null = null;
  const paid: PricePaid[] = [];
  let nothing: Map<string, CostsNothing[]> = new Map();
  const refused = new Map<string, string>();
  // agent-dev's review of 8220d3d2: an unposted item that posts to an account
  // disabled since it was approved. It is not stale (its content and posting
  // are as approved), but Post would stop at it: say so before.
  const postsToDisabled: {
    schemaName: string;
    name: string;
    accounts: string[];
  }[] = [];
  const openingsBeside: ({ name: string } & OpeningBesideView)[] = [];
  // Issue 258: as the single approval's vatCut, display only.
  const vatCuts: ({ schemaName: string; name: string } & VatCutNote)[] = [];
  // As the single approval's itemTaxNow, display only.
  const itemTaxesNow: ({
    schemaName: string;
    name: string;
  } & ItemTaxNowView)[] = [];
  // Issue 462: as the single approval's vatNotDeclared, display only.
  const vatsNotDeclared: ({
    schemaName: string;
    name: string;
  } & VatNotDeclaredNote)[] = [];
  // Issue 264: as the single approval's vatCutLeft.
  const vatCutsLeft: ({ schemaName: string; name: string } & VatCutLeft)[] = [];
  // Issue 384: as the single approval's returnNote.
  const returnNotes: ({ name: string } & ReturnNote)[] = [];
  // Issue 287: as the single approval's vatNotDeducted.
  const vatsNotDeducted: ({
    schemaName: string;
    name: string;
  } & VatNotDeductedNote)[] = [];
  // Issue 321: as the single approval's vatOnDirectSale.
  const vatsOnDirectSales: ({
    schemaName: string;
    name: string;
  } & VatOnDirectSaleNote)[] = [];
  // Issue 287: as the single approval's vatInCost.
  const vatsInCost: ({ schemaName: string; name: string } & VatInCostNote)[] =
    [];
  // Issue 340: as the single approval's partOfInvoice, once an invoice.
  const partsOfInvoices: PartOfInvoiceView[] = [];
  // Issue 319: as the single approval's prepaidLines.
  const billsWithPrepaidLines: ({
    schemaName: string;
    name: string;
  } & PrepaidLinesView)[] = [];
  const invoicesWithDeferredLines: ({
    schemaName: string;
    name: string;
  } & DeferredLinesView)[] = [];
  // Issue 319: as the single approval's allocationMonths.
  const allocationMonths: ({
    schemaName: string;
    name: string;
  } & AllocationMonthView)[] = [];
  // Issue 319: as the single approval's returnedMonths.
  const returnedMonths: ({
    schemaName: string;
    name: string;
  } & ReturnedMonthsView)[] = [];
  // Issue 330: as the single approval's keptVat.
  const keptVats: ({ schemaName: string; name: string } & KeptVatView)[] = [];
  // Issue 422: as the single approval's freeGoods.
  const freeGoodsOf: ({ schemaName: string; name: string } & FreeGoodsView)[] =
    [];
  // Issue 298: as the single approval's contractorVat.
  const contractorVats: ({
    schemaName: string;
    name: string;
  } & ContractorVatView)[] = [];
  // Issue 460: as the single approval's otherPrice.
  const otherPrices: ({ schemaName: string; name: string } & OtherPriceView)[] =
    [];
  // Issue 474: as the single approval's orderVat.
  const orderVats: ({ schemaName: string; name: string } & OrderVatView)[] = [];
  /** Once the notices of all of its bills are known. */
  const toRead: (() => Promise<void>)[] = [];
  // Issue 343: as the single approval's billedAgain.
  const billedAgains: ({
    schemaName: string;
    name: string;
  } & BilledAgainView)[] = [];
  // Issue 466: the books are read once for all of them.
  const invoicedAgainOf = invoicedAgainNotes(fyo, items);
  // Issue 405: as the single approval's maybeTwice.
  const maybeTwices: ({
    schemaName: string;
    name: string;
  } & MaybeTwiceView)[] = [];
  const leavesOuts: ({
    schemaName: string;
    name: string;
  } & LeavesOutView)[] = [];
  // Issue 472: as the single approval's creditedBeforeSent.
  const creditedOnes: ({
    schemaName: string;
    name: string;
  } & CreditedBeforeSentView)[] = [];
  const moreThanLefts: ({
    schemaName: string;
    name: string;
  } & MoreThanLeftView)[] = [];
  // Issue 407: as the single approval's taxLeftOut.
  const taxesLeftOut = [
    ...(options.checkCurrent === true
      ? await taxLeftOutViews(fyo, batch.id, items, batch.status === 'pending')
      : []),
  ].map(([name, v]) => ({
    schemaName: ModelNameEnum.SalesInvoice as string,
    name,
    ...v,
  }));
  // Issue 407: as the single approval's exemptTaxed.
  const taxedAll = [
    ...(options.checkCurrent === true && batch.status === 'pending'
      ? await exemptTaxedViews(fyo, items)
      : []),
  ].map(([name, v]) => ({
    schemaName: ModelNameEnum.SalesInvoice as string,
    name,
    ...v,
  }));
  // Issue 407: as the single approval's exemptionMoved.
  const exemptionsMoved: ({
    schemaName: string;
    name: string;
  } & ExemptionMovedView)[] = [];
  // Issue 258: as the single approval's billedTwice.
  const billedTwices: ({
    schemaName: string;
    name: string;
  } & BilledTwiceView)[] = [];
  // Issue 382: as the single approval's fctGoods.
  const fctGoods: ({ name: string } & FctGoodsNoteView)[] = [];
  // Issue 364: as the single approval's goodsBack.
  const goodsBacks: ({ schemaName: string; name: string } & GoodsBackView)[] =
    [];
  // Issue 265: as the single approval's distributionSplit, display only.
  const undecidedOrApproved =
    batch.status === 'pending' || batch.status === 'approved';
  const distributionSplits: ({
    schemaName: string;
    name: string;
  } & DistributionSplitNoteView)[] = [];
  // Issue 265: its sales with a member and no written agreement recorded.
  const memberAgreementsMissing: {
    schemaName: string;
    name: string;
    party: string;
    date: string;
    original?: string;
    income?: 'party' | 'nobody' | 'several';
    nothingIn?: string;
  }[] = [];
  // Issue 254: the invoices posting would refuse now, changed since the
  // request or not, by item id.
  const invoicesRefused = new Map<string, InvoiceRefusal>();
  const earlier = new Set<string>();
  if (options.checkDisabled ?? options.checkCurrent === true) {
    for (const i of items) {
      if (i.consumedAt || !(await fyo.db.exists(i.schemaName, i.name)))
        continue;
      const doc = await fyo.doc.getDoc(i.schemaName, i.name);
      if (doc.submitted || doc.cancelled) continue;
      const invoiceRefused = await invoiceRefusal(doc, earlier);
      if (invoiceRefused) invoicesRefused.set(i.id, invoiceRefused);
      earlier.add(draftKey(i));
      const accounts = await disabledPostingAccounts(doc);
      if (accounts.length)
        postsToDisabled.push({
          schemaName: i.schemaName,
          name: i.name,
          accounts,
        });
      // Task vn12 (issue 116): as the single approval's openingBeside.
      const beside = await openingBeside(fyo, doc);
      if (beside) openingsBeside.push({ name: i.name, ...beside });
    }
  }
  if (options.vatCuts ?? options.checkDisabled ?? options.checkCurrent === true)
    for (const i of items) {
      if (i.consumedAt || !(await fyo.db.exists(i.schemaName, i.name)))
        continue;
      const { schemaName, name } = i;
      const doc = await fyo.doc.getDoc(schemaName, name);
      const cut = await vatCutNote(doc);
      if (cut) vatCuts.push({ schemaName, name, ...cut });
      const noTax = await itemTaxNow(doc, batch.status === 'approved');
      if (noTax) itemTaxesNow.push({ schemaName, name, ...noTax });
      const undeclared = await vatNotDeclaredNote(doc);
      if (undeclared) vatsNotDeclared.push({ schemaName, name, ...undeclared });
      const left = await vatCutLeft(doc, batch.requestedAt);
      if (left) vatCutsLeft.push({ schemaName, name, ...left });
      const ofReturn = await returnNote(doc);
      if (ofReturn) returnNotes.push({ name, ...ofReturn });
      const vat = await vatNotDeductedNote(doc);
      if (vat) vatsNotDeducted.push({ schemaName, name, ...vat });
      const onSale = await vatOnDirectSaleNote(doc);
      if (onSale) vatsOnDirectSales.push({ schemaName, name, ...onSale });
      const inCost = await vatInCostNote(doc);
      if (inCost) vatsInCost.push({ schemaName, name, ...inCost });
      const part = await partOfInvoiceNote(doc);
      if (part && !partsOfInvoices.some((p) => p.parts.includes(name)))
        partsOfInvoices.push(part);
      for (const p of (await prepaidLinesNote(doc)) ?? [])
        billsWithPrepaidLines.push({ schemaName, name, ...p });
      for (const d of (await deferredLinesNote(doc)) ?? [])
        invoicesWithDeferredLines.push({ schemaName, name, ...d });
      for (const m of (await allocationMonthNote(doc)) ?? [])
        allocationMonths.push({ schemaName, name, ...m });
      for (const m of (await returnedMonthsNote(doc)) ?? [])
        returnedMonths.push({ schemaName, name, ...m });
      const kept = await keptVatNote(doc);
      if (kept) keptVats.push({ schemaName, name, ...kept });
      const free = await freeGoodsNote(doc);
      if (free) freeGoodsOf.push({ schemaName, name, ...free });
      const theirs = await contractorVatNote(doc);
      if (theirs) contractorVats.push({ schemaName, name, ...theirs });
      const price = await otherPriceNote(
        doc,
        items.slice(0, items.indexOf(i)).map((x) => x.name)
      );
      if (price) otherPrices.push({ schemaName, name, ...price });
      // Its bills after this one leave their VAT too, unlike goods receipts.
      const others = items.filter(
        (x, at) =>
          x.schemaName === ModelNameEnum.PurchaseInvoice ||
          at < items.indexOf(i)
      );
      toRead.push(async () => {
        const ofOrder = await orderVatNote(
          doc,
          others.map((x) => x.name),
          (bill, item) =>
            vatsInCost.some(
              (x) =>
                x.name === bill &&
                x.left.some((l) => l.item === item && l.kind === 'notTied')
            )
        );
        if (ofOrder) orderVats.push({ schemaName, name, ...ofOrder });
      });
      const again = await billedAgainNote(doc);
      if (again) billedAgains.push({ schemaName, name, ...again });
      const twice = await billedTwiceNote(doc, 'batch');
      if (twice) billedTwices.push({ schemaName, name, ...twice });
      const maybe =
        (await maybeTwiceNote(doc)) ??
        (await alsoInvoicedNote(
          doc,
          items.filter((x) => x.schemaName === schemaName).map((x) => x.name)
        )) ??
        (await invoicedAgainOf(doc)) ??
        (await maybeReceivedNote(
          doc,
          items
            .slice(0, items.indexOf(i))
            .filter((x) => x.schemaName === ModelNameEnum.PurchaseReceipt)
            .map((x) => x.name)
        ));
      if (maybe) maybeTwices.push({ schemaName, name, ...maybe });
      const without = await leavesOut(doc);
      if (without) leavesOuts.push({ schemaName, name, ...without });
      const credited = await creditedBeforeSentNote(doc);
      if (credited) creditedOnes.push({ schemaName, name, ...credited });
      const over = await moreThanLeft(doc);
      if (over) moreThanLefts.push({ schemaName, name, ...over });
      // It says how to decide, so not once that is done.
      const mark =
        batch.status === 'pending' ? await exemptionMovedNote(doc) : null;
      if (mark) exemptionsMoved.push({ schemaName, name, ...mark });
      const back = await goodsBackNote(doc);
      if (back) goodsBacks.push({ schemaName, name, ...back });
      const ofGoods = await fctGoodsNote(doc, true);
      if (ofGoods) fctGoods.push({ name, ...ofGoods });
      const split = undecidedOrApproved
        ? await distributionSplitNote(doc)
        : null;
      if (split) distributionSplits.push({ schemaName, name, ...split });
      const sale = undecidedOrApproved ? await memberAgreementOf(doc) : null;
      if (sale && !sale.agreement)
        memberAgreementsMissing.push({
          schemaName,
          name,
          party: sale.party,
          date: sale.date,
          ...(sale.original ? { original: sale.original } : {}),
          ...(sale.income ? { income: sale.income } : {}),
          ...(sale.nothingIn ? { nothingIn: sale.nothingIn } : {}),
        });
    }
  for (const run of toRead) await run();
  // As on the page of one: not of a customer who isn't exempt any more.
  const exemptsTaxed = taxedAll.filter(
    ({ name }) =>
      !exemptionsMoved.some((x) => x.name === name && x.kind === 'removed')
  );
  // Issue 215: only these can be refused now though the request took them.
  const moved =
    (options.checkCurrent || options.checkDisabled) &&
    (batch.status === 'pending' || batch.status === 'approved')
      ? await movedSinceRequest(fyo, batch, items)
      : new Set<string>();
  // Issue 354: what the check below loads, for `refusedOrMoved`.
  const seen: Seen = new Map();
  if (options.checkCurrent) {
    stale = [];
    const projection: Projection = {
      seen,
      returns: [],
      foreign: [],
      stock: [],
      nothing,
      refused,
      asPosting: moved,
    };
    const alone =
      options.checkCurrent === 'quick'
        ? await returnsAlone(fyo, items)
        : new Set<string>();
    for (const i of items) {
      if (i.consumedAt) continue;
      // Spike 08 r3: a draft with foreign-account lines can go stale with
      // its rows untouched (another entry moved the account's book rate),
      // so the quick shortcut never applies to it: it is always re-applied.
      if (
        options.checkCurrent === 'quick' &&
        i.sourceHash &&
        !hasForeignRows(pendingForeignRowsOf(fyo, i.snapshot)) &&
        // Issues 273, 288: what a return comes to depends on its invoice's
        // others: only one with none can be taken as its rows stand.
        (!documentContentOf(i.snapshot)?.returnAgainst || alone.has(i.id)) &&
        // #21: a stock document's cost depends on the ledger too.
        !STOCK_SCHEMAS.includes(i.schemaName) &&
        (await rowsUnchanged(fyo, i))
      ) {
        // Unchanged rows: still a draft, posting what it was approved for.
        projection.foreign.push(...pendingForeignRowsOf(fyo, i.snapshot));
        // #86: unless its pricing or redemption no longer holds (rows alike).
        const drift = await itemPricingChanged(fyo, batch, i, paid);
        if (drift) stale.push(drift);
        // core r125b (#118): nor a year-end close gone stale.
        const closing = await itemClosingStale(fyo, i, items);
        if (closing) stale.push(closeOutOfDate(i, closing));
        // task g113 (d113 FU 3): nor an income distribution out of date.
        const dist = await itemDistributionStale(fyo, i);
        if (dist) stale.push(distributionOutOfDate(i, dist));
        continue;
      }
      const state = await itemState(fyo, i, projection);
      // Issue 215: not changed, so not out of date: it says why by itself.
      if (state === CANT_POST) continue;
      if (state !== 'current')
        stale.push({ schemaName: i.schemaName, name: i.name, status: state });
      else {
        const drift = await itemPricingChanged(fyo, batch, i, paid);
        if (drift) stale.push(drift);
        // core r125b (#118): nor a year-end close gone stale.
        const closing = await itemClosingStale(fyo, i, items);
        if (closing) stale.push(closeOutOfDate(i, closing));
        // task g113 (d113 FU 3): nor an income distribution out of date.
        const dist = await itemDistributionStale(fyo, i);
        if (dist) stale.push(distributionOutOfDate(i, dist));
      }
    }
  }

  // Issue 407: nor is one whose customer's own exemption changed since.
  if (stale)
    for (const i of await stoppedFor(fyo, batch, items))
      if (!stale.some((n) => draftKey(n) === draftKey(i)))
        stale.push({
          schemaName: i.schemaName,
          name: i.name,
          status: 'changed',
        });

  // Issue 407: approved again by itself and posted so: done, and no stop.
  const elsewhere = await postedElsewhere(fyo, batch, items);
  if (stale && elsewhere.size)
    stale = stale.filter((n) => !elsewhere.has(draftKey(n)));

  // Issue 354: its entries in another currency posting would refuse now, and
  // why a document is no longer what the batch covers, where that is known.
  // The list asks why only for a batch that has such a document.
  const isPage = options.checkDisabled ?? options.checkCurrent === true;
  const why =
    (isPage || stale?.some((n) => n.status === 'changed')) &&
    (batch.status === 'pending' || batch.status === 'approved')
      ? await refusedOrMoved(fyo, batch, items, seen)
      : null;
  const entriesRefused =
    (isPage && why?.refused) || new Map<string, EntryRefusal>();
  const causes = (why?.causes ?? []).filter((c) => !elsewhere.has(draftKey(c)));
  if (stale && why?.untouched.size)
    stale = stale.map((n) =>
      n.status === 'changed' && why.untouched.has(draftKey(n))
        ? { ...n, afterRefused: true as const }
        : n
    );

  if (!options.checkCurrent) {
    // Issue 215: an approved batch is where Post would stop, as at a
    // disabled account: each draft not posted yet is costed to say so.
    if (options.costsNothing) nothing = await unpostedCostsNothing(fyo, items);
    if (options.checkDisabled && batch.status === 'approved')
      await costUnposted(
        fyo,
        items.filter((i) => moved.has(i.id)),
        { nothing: new Map(), refused, asPosting: moved }
      );
  }

  // Lead's discard rule: what happened after the decision (approvalEvents).
  const events = await eventsView(
    fyo,
    batch.id,
    posted + elsewhere.size < items.length
      ? await lapseNow(
          fyo,
          batch,
          items.find((i) => !i.consumedAt && !elsewhere.has(draftKey(i)))
        )
      : null
  );
  // Issue 414: approved, and the owner has to say first that it was them.
  const waits =
    events.lapsed || posted + elsewhere.size === items.length
      ? null
      : await waitsForOwner(fyo, batch);
  // v0.4.100: what the last try to post it stopped at, if nothing posted it.
  const stillRefused = await stillRefusedOf(fyo, items, events.submitRefusals);
  let effectiveStatus: string = batch.status;
  if (integrity || signatureCheck === 'invalid') effectiveStatus = 'invalid';
  else if (batch.supersededBy && posted < items.length)
    effectiveStatus = 'superseded';
  else if (
    batch.status === 'approved' &&
    posted + elsewhere.size === items.length
  )
    effectiveStatus = 'posted';
  else if (events.lapsed) effectiveStatus = 'lapsed';
  else if (batch.status === 'approved' && posted > 0)
    effectiveStatus = 'partly-posted';
  else if (stale && stale.length && batch.status !== 'rejected')
    effectiveStatus = 'stale';
  // #87 (lead r164): approved under a key today's can't check: what isn't
  // posted yet posts nothing (the gate checks under today's key), so it is
  // approved again. After superseded, posted, lapsed and stale.
  if (
    batch.status === 'approved' &&
    uncheckable(signatureCheck) &&
    (effectiveStatus === 'approved' || effectiveStatus === 'partly-posted')
  )
    effectiveStatus = 'unverifiable';
  // Issue 199: a till session's batch one of its makers approved, with a
  // second approver required since: posting refuses it, so it is asked for
  // again (requestTillSessionBatch).
  const needsSecondApprover =
    !!batch.till &&
    (effectiveStatus === 'approved' || effectiveStatus === 'partly-posted') &&
    (await secondApproverNeededToPost(fyo, batch));

  // Issue 327: why posting would refuse a sale of it, and the way out.
  const couponsShort =
    batch.till &&
    options.checkCurrent &&
    !events.lapsed &&
    !batch.supersededBy &&
    (batch.status === 'pending' || batch.status === 'approved')
      ? await couponsShortOf(
          fyo,
          batch.till.session,
          batch.status === 'approved'
        )
      : [];

  const tillSection = batch.till
    ? {
        ...tillSectionOf(
          fyo,
          batch.till,
          await tillSectionItems(fyo, batch.till, items),
          await methodTypes(fyo)
        ),
        ...(await sessionOpeningOf(fyo, batch.till.session)),
        // Task lp1 (#180): why the count is short: read from the session,
        // not signed, as the opening above.
        ...(await discardedPointsReturns(fyo, batch.till.session, items).then(
          (r) => (r.length ? { pointsReturns: r } : {})
        )),
        ...(await heldReturnsIn(fyo, batch, items, effectiveStatus)),
      }
    : null;

  // #95 r94: who decided, by the name on their sign-in, and its revoke.
  const decider = await credentialRecordOf(fyo, batch.approverCredential);
  const discounts =
    options.items && options.costsNothing
      ? await receiptDiscountsIn(fyo, items)
      : new Map<string, ReceiptBeside>();
  // Issue 326: stock drafts dated before a bill entered earlier; as above.
  const beforeBills =
    options.items &&
    options.costsNothing &&
    batch.status !== 'rejected' &&
    batch.action === 'submit' &&
    !events.lapsed
      ? await beforeBillsIn(fyo, items)
      : [];
  // Issue 237: open control findings per item, read live; information only
  // (not in batchHash, never a condition of posting).
  // Issue 378: the rules and the books' rates read once for all of them.
  const rateCheck = rateChecker(fyo, items);
  const findings = options.items
    ? await controlFindingsIn(fyo, items)
    : new Map<string, Awaited<ReturnType<typeof withControlFindings>>>();
  const assetWarnings = options.fixedAssetWarnings
    ? await batchFixedAssetWarnings(
        fyo,
        items.filter((i) => !i.consumedAt)
      )
    : null;
  const summary = summarizeBatch(items);
  const rounded = await batchRoundedApart(fyo, items, summary);
  // Issue 359: which approval rules apply, and who can approve all of it.
  const waiting = items.filter((i) => !i.consumedAt);
  let byRules: RulesView =
    waiting.length &&
    !batch.supersededBy &&
    (batch.status === 'pending' || batch.status === 'approved')
      ? await rulesView(
          fyo,
          waiting.map(asAskedFor(fyo)),
          batch.status === 'approved' ? batch : null
        )
      : {};
  // Finding AO (v0.4.59): not those a second approver leaves out.
  if (byRules.whoCanApprove?.length) {
    const madeIt = await leftOutBySecondApprover(
      fyo,
      batch,
      byRules.whoCanApprove,
      items.map(docOfItem)
    );
    if (madeIt.length)
      byRules = {
        ...byRules,
        whoCanApprove: byRules.whoCanApprove.filter((p) => !madeIt.includes(p)),
        madeIt,
      };
  }
  // As for a single approval (describeApproval).
  if (signatureCheck === 'rulesDropped') {
    delete byRules.rulesNotMet;
    delete byRules.rulesNotMetCode;
    delete byRules.rulesNotMetReason;
  }
  const { wontPost, ...rejected } = events.lapsed
    ? { wontPost: undefined }
    : await batchRejectionsView(fyo, batch, items);
  // Issue 317: the refunds among them that wait together.
  const together = new Set(items.filter((i) => !i.consumedAt).map(refundKey));
  return {
    ...byRules,
    ...rejected,
    ...(await withWithdrawals(fyo, batch)),
    id: batch.id,
    kind: 'batch',
    action: batch.action,
    status: batch.status,
    effectiveStatus,
    batchHash: batch.batchHash,
    integrity: integrity ? { ok: false, problem: integrity } : { ok: true },
    documents: batch.itemCount,
    posted,
    summary: {
      ...summary,
      ...(tillSection ? { till: tillSection } : {}),
    },
    ...(rounded ? { roundedApart: rounded } : {}),
    // #70 (lead r128, S2-1): kind, total, parties, dates, posted, from the
    // signed snapshots; a read shape only (not in batchHash).
    overview: overviewOf(
      items.map((i) => ({
        schemaName: i.schemaName,
        content: documentContentOf(i.snapshot ?? {}) ?? {},
        posted: Boolean(i.consumedAt),
      })),
      {
        companyCurrency: companyCurrencyOf(fyo),
        received: receivedNotBilledAccount(fyo),
        batch: true,
        till: tillSection,
      }
    ),
    requestedBy: batch.requestedBy,
    requestReason: batch.requestReason,
    requestKey: batch.requestKey,
    requestedAt: batch.requestedAt,
    draftedBy: batch.draftedBy,
    ...(batch.till?.alsoMadeBy ? { alsoMadeBy: batch.till.alsoMadeBy } : {}),
    ...(batch.till?.countedBy ? { countedBy: batch.till.countedBy } : {}),
    // Issue 398: only while it waits, and never signed.
    ...(batch.till && batch.status === 'pending'
      ? await openedWithOf(fyo, batch.till.session)
      : {}),
    draftedFor: batch.draftedFor,
    // #95 r94 (contract-r94-r139-95 A): the person's name beside the id.
    draftedForName: await credentialNameOf(fyo, batch.draftedFor),
    askedAgain: await batchAskedAgain(fyo, batch, token),
    selfApproved: batch.selfApproved,
    ...(needsSecondApprover ? { needsSecondApprover: true as const } : {}),
    ...(batch.supersededBy ? { supersededBy: batch.supersededBy } : {}),
    decision: batch.decidedAt
      ? {
          decision: batch.status === 'rejected' ? 'reject' : 'approve',
          approverId: batch.approverId,
          approverKind: batch.approverKind,
          selfApproved: batch.selfApproved,
          reason: batch.decisionReason,
          decidedAt: batch.decidedAt,
          keyId: batch.keyId,
          signatureValid: signatureValidOf(signatureCheck),
          signatureCheck,
          ...(browser ? { browser } : {}),
          approverCredential: batch.approverCredential ?? 'owner',
          approverCredentialName: decider?.fullName ?? null,
          credentialRevokedAt: decider?.revokedAt ?? null,
        }
      : null,
    lapsed: events.lapsed,
    ...(waits ? { waitsForOwner: waits } : {}),
    submitRefusals: events.submitRefusals,
    ...(stillRefused.length ? { stillRefused } : {}),
    ...(stale ? { notCurrent: stale } : {}),
    ...(couponsShort.length
      ? {
          couponsShort: couponsShort.map((c) => ({
            ...c,
            message: couponShortWords(c),
          })),
        }
      : {}),
    ...(await pricesPaidIn(fyo, batch, items, events, paid, options)),
    ...(postsToDisabled.length ? { postsToDisabled } : {}),
    ...(causes.length && !events.lapsed ? { staleCauses: causes } : {}),
    ...((refused.size || invoicesRefused.size || entriesRefused.size) &&
    !events.lapsed &&
    batch.status !== 'rejected'
      ? {
          cantPost: cantPostOf(
            items,
            refused,
            new Map<string, InvoiceRefusal | EntryRefusal>([
              ...entriesRefused,
              ...invoicesRefused,
            ])
          ),
        }
      : {}),
    ...(openingsBeside.length ? { openingsBeside } : {}),
    ...(vatCuts.length ? { vatCuts } : {}),
    ...(itemTaxesNow.length ? { itemTaxesNow } : {}),
    ...(vatsNotDeclared.length ? { vatsNotDeclared } : {}),
    ...(vatCutsLeft.length ? { vatCutsLeft } : {}),
    ...(returnNotes.length ? { returnNotes } : {}),
    ...(beforeBills.length ? { beforeItsBill: beforeBills } : {}),
    ...(vatsNotDeducted.length ? { vatsNotDeducted } : {}),
    ...(vatsOnDirectSales.length ? { vatsOnDirectSales } : {}),
    ...(vatsInCost.length ? { vatsInCost } : {}),
    ...(partsOfInvoices.length ? { partsOfInvoices } : {}),
    ...(billsWithPrepaidLines.length ? { billsWithPrepaidLines } : {}),
    ...(invoicesWithDeferredLines.length ? { invoicesWithDeferredLines } : {}),
    ...(allocationMonths.length ? { allocationMonths } : {}),
    ...(returnedMonths.length ? { returnedMonths } : {}),
    ...(keptVats.length ? { keptVats } : {}),
    ...(freeGoodsOf.length ? { freeGoodsOf } : {}),
    ...(contractorVats.length ? { contractorVats } : {}),
    ...(billedAgains.length ? { billedAgains } : {}),
    ...(otherPrices.length ? { otherPrices } : {}),
    ...(orderVats.length ? { orderVats } : {}),
    ...(billedTwices.length ? { billedTwices } : {}),
    ...(maybeTwices.length ? { maybeTwices } : {}),
    ...(leavesOuts.length ? { leavesOuts } : {}),
    ...(creditedOnes.length ? { creditedBeforeSents: creditedOnes } : {}),
    ...(moreThanLefts.length ? { moreThanLefts } : {}),
    ...(exemptionsMoved.length ? { exemptionsMoved } : {}),
    ...(exemptsTaxed.length ? { exemptsTaxed } : {}),
    ...(taxesLeftOut.length ? { taxesLeftOut } : {}),
    ...(elsewhere.size ? { postedElsewhere: elsewhere.size } : {}),
    ...(goodsBacks.length ? { goodsBacks } : {}),
    ...(fctGoods.length ? { fctGoods } : {}),
    ...(distributionSplits.length ? { distributionSplits } : {}),
    ...(memberAgreementsMissing.length ? { memberAgreementsMissing } : {}),
    // Issue 237: how many documents have open control findings; absent
    // with none.
    ...withFindingCount(
      findings,
      items.filter((i) => CHECKED_TYPES.has(i.schemaName)).length
    ),
    // Task fa3 (#246): the documents warned, and those not checked.
    ...(assetWarnings?.summary ?? {}),
    // agent-dev N5: why it's stale, in words: "posts differently" (what it
    // posts moved; the draft as approved), "changed" (the draft was
    // edited), "missing", "submitted", "cancelled".
    ...(effectiveStatus === 'stale' && stale?.length
      ? { staleBecause: stale[0].status }
      : {}),
    ...(options.items
      ? {
          // Issue 303: thousands of them.
          items: await oneByOne(items, async (i) => ({
            id: i.id,
            position: i.position,
            schemaName: i.schemaName,
            name: i.name,
            // #70 B (lead r128, S2-2): date, party, total and currency from
            // the signed snapshot; a payment's invoices with what each owes
            // now (read live).
            ...documentFacts(
              i.schemaName,
              documentContentOf(i.snapshot ?? {}) ?? {},
              companyCurrencyOf(fyo),
              receivedNotBilledAccount(fyo)
            ),
            ...(i.schemaName === 'Payment'
              ? {
                  settles: await paymentSettles(fyo, i.snapshot ?? {}, i.name),
                }
              : {}),
            // Issue 317: a refund, with the others that wait beside it.
            ...(i.consumedAt
              ? {}
              : await refundParts(
                  fyo,
                  i.schemaName,
                  i.name,
                  i.snapshot ?? {},
                  together
                )),
            contentHash: i.contentHash,
            ...(wontPost?.has(i.id) ? { wontPost: true as const } : {}),
            ...(elsewhere.has(draftKey(i))
              ? { postedElsewhere: elsewhere.get(draftKey(i))! }
              : {}),
            posted: i.consumedAt
              ? {
                  at: i.consumedAt,
                  by: i.consumedBy,
                  idempotencyKey: i.consumedByKey,
                }
              : null,
            ...(options.snapshots ? { snapshot: i.snapshot } : {}),
            // A draft's as it was costed above; a posted one's by itself.
            ...(options.costsNothing
              ? nothing.has(i.id)
                ? saidCostsNothing(nothing.get(i.id)!, false)
                : i.consumedAt
                ? await withCostsNothing(fyo, i)
                : {}
              : {}),
            // Issue 221 (Product/UX S2-1): a purchase discount's split,
            // costed after the batch's earlier drafts as its rows are.
            ...(discounts.get(i.id) ?? {}),
            // An invoice of a closed order: units that went back.
            ...(options.costsNothing && !i.consumedAt
              ? await withClosedOrder(fyo, i)
              : {}),
            // Issue 237: its open control findings, when it has any.
            ...(findings.get(i.id) ?? {}),
            // Issue 318: its lines in another currency, from the snapshot.
            ...withForeignLines(fyo, i),
            // Issue 378: its rate beside the books'; display only.
            ...(await rateCheck({
              schemaName: i.schemaName,
              name: i.name,
              action: batch.action,
              snapshot: i.snapshot,
              open:
                !i.consumedAt && ['pending', 'approved'].includes(batch.status),
            })),
            // Issue 256: a tax Pacioli chose, from the recorded call.
            ...(await withTaxChosen(fyo, {
              schemaName: i.schemaName,
              name: i.name,
              action: batch.action,
            })),
            // Task fa3 (#246): depreciation booked twice, when it may.
            ...(assetWarnings?.byItem.get(i.id) ?? {}),
          })),
        }
      : {}),
  };
}

/**
 * Issue 237: the batch's count of documents with open findings, and the
 * unavailable line when any item's findings could not be read, with how
 * many of the checked documents (purchase invoices, payments, journal
 * entries) it covers: `all` when every one (Product/UX 237 r2 Q2).
 */
function withFindingCount(
  findings: Map<string, Awaited<ReturnType<typeof withControlFindings>>>,
  checked: number
): {
  controlFindings?: { documents: number };
  controlFindingsUnavailable?: string;
  controlFindingsNotChecked?: { documents: number; all: boolean };
} {
  const all = [...findings.values()];
  const documents = all.filter((f) => f.controlFindings).length;
  const failed = all.filter((f) => f.controlFindingsUnavailable);
  return {
    ...(documents ? { controlFindings: { documents } } : {}),
    ...(failed.length
      ? {
          controlFindingsUnavailable: failed[0].controlFindingsUnavailable,
          controlFindingsNotChecked: {
            documents: failed.length,
            all: failed.length === checked,
          },
        }
      : {}),
  };
}

/**
 * Issue 237: the open control findings of a batch's purchase invoices,
 * payments and journal entries, and their dismissed ones (round 3), by item
 * id; items without any are left out.
 */
async function controlFindingsIn(
  fyo: Fyo,
  items: BatchItem[]
): Promise<Map<string, Awaited<ReturnType<typeof withControlFindings>>>> {
  const out = new Map<
    string,
    Awaited<ReturnType<typeof withControlFindings>>
  >();
  // One journal read for all the batch's entries (verifier 237 r2 S3-2).
  const scope = journalScope(
    items.filter((i) => i.schemaName === 'JournalEntry').map((i) => i.name)
  );
  for (const i of items) {
    if (!CHECKED_TYPES.has(i.schemaName)) continue;
    const extra = await withControlFindings(fyo, i, undefined, scope);
    // Any key (open, dismissed, unavailable): the wrapper gives none
    // without something to say.
    if (Object.keys(extra).length) out.set(i.id, extra);
  }
  return out;
}

/**
 * #21 (lead r11 item 8): requests a counted till session's batch. It holds
 * every draft of the session in posting order (sales invoices, their
 * shipments, payments received, return invoices, return shipments,
 * refunds, then the closing entry) and the till header: the session, its
 * cash and over/short accounts and both counts, signed with the decision
 * (batch-3). Refused (by requestBatchApproval) when a session document is
 * missing or another session's is in it, and when the closing entry's
 * over/short isn't closing − expected cash from the snapshots. Requested
 * from the approver surface (`draftedBy`, the cashier): an agent's
 * submit_batch can't post it, and only a Human decides it.
 *
 * Lead r12: a session with no documents and no closing entry (no sales, the
 * count equal to the expected float, no cash taken out) has nothing to
 * approve. It is closed instead (`closeEmptyTillSession`): no batch, and
 * the result carries `closed` with `batch: null`. With a difference or a
 * cash-out, the batch holds the closing entry alone, as usual.
 */
export type TillSessionRequest =
  | { batch: BatchRecord; items: BatchItem[]; created: boolean; closed?: never }
  | { batch: null; items: []; created: false; closed: ClosedTillSession };

/**
 * #87 S3 (lead r173), the till batch's "asked again": the batch this one
 * replaced (its supersededBy names this one; a till session's newer
 * request), who asked (askedBy, else the drafter), for whose draft, and the
 * earlier one's status and signature check. Null for a first request.
 */
export async function batchAskedAgain(
  fyo: Fyo,
  b: BatchRecord,
  token: string | null
): Promise<BatchView['askedAgain']> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields: ['name'],
    filters: { supersededBy: b.id },
  })) as { name: string }[];
  const earlier = rows.length ? await getBatch(fyo, rows[0].name) : null;
  if (!earlier) return null;
  return {
    by: b.askedBy ?? b.draftedBy ?? b.requestedBy,
    at: b.requestedAt,
    draftedBy: b.draftedBy,
    earlier: {
      id: earlier.id,
      status: earlier.status,
      signatureCheck: token ? await batchCheckOf(fyo, token, earlier) : null,
    },
  };
}

/**
 * Task lp1 (#182, Product/UX): the returns of points sales a till batch still
 * stands for: it can't post them (assertRedeemedReturnNotApproved), and the
 * way out is on the session's page. Read now, not signed; nothing when none.
 */
async function heldReturnsIn(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[],
  effectiveStatus: string
): Promise<{
  heldReturns?: {
    invoice: string;
    returnAgainst: string;
    overSale?: true;
    positive?: true;
  }[];
}> {
  if (['rejected', 'superseded', 'lapsed', 'posted'].includes(effectiveStatus))
    return {};
  const held = [];
  for (const i of items) {
    if (i.consumedAt || i.schemaName !== ModelNameEnum.SalesInvoice) continue;
    if (!(await fyo.db.exists(i.schemaName, i.name))) continue;
    const doc = await fyo.doc.getDoc(i.schemaName, i.name, {
      skipDocumentCache: true,
    });
    if (redeemedReturnRefusal(doc))
      held.push({ invoice: i.name, returnAgainst: String(doc.returnAgainst) });
    else if (
      (await overReturnRefusal(doc)) &&
      // Issue 384: a right one posts once its sale's lines are back.
      !(await waitsForLines(doc as Invoice))
    )
      held.push({
        invoice: i.name,
        returnAgainst: String(doc.returnAgainst),
        overSale: true as const,
        ...(savedPositive(doc) ? { positive: true as const } : {}),
      });
  }
  return held.length ? { heldReturns: held } : {};
}

/** Whether a session's approved batch can't post as it is: asked for again. */
export const needsNewRequest = (shown: BatchView): boolean =>
  !!shown.notCurrent?.length ||
  shown.effectiveStatus === 'unverifiable' ||
  // Issue 399: one that lapsed, for whatever reason (its approver's sign-in
  // was revoked, for one), posts nothing.
  shown.effectiveStatus === 'lapsed' ||
  !!shown.needsSecondApprover ||
  !!shown.rulesNotMet;

export async function requestTillSessionBatch(
  fyo: Fyo,
  args: {
    session: string;
    draftedBy: string;
    /**
     * #65 P2: who closes an empty session (default draftedBy). A cashier's
     * session's batch is drafted by that cashier, whoever closes it.
     */
    closedBy?: string;
    /** Issue 199: the cashier's sign-in asking; null or absent: an approver. */
    askedByLogin?: string | null;
    key: string;
    agentId?: string;
    reason?: string;
    resumeId?: string | null;
    onCreate?: (id: string) => Promise<void>;
    /** Issue 375: the cash-out left out of this batch, signed in its header. */
    cashOutLeft?: CashOutLeft | null;
    /** Issue 375: the cash-outs asked for before, signed in its header. */
    cashOutBefore?: CashOutBefore[] | null;
  }
): Promise<TillSessionRequest> {
  const rows = (await fyo.db.getAllRaw('TillSession', {
    fields: [
      'name',
      'till',
      'cashier',
      'cashierLogin',
      'status',
      'cashAccount',
      'openedAt',
      'closedAt',
      'closedBy',
      'closedByLogin',
      'closingEntry',
      'batch',
    ],
    filters: { name: args.session },
  })) as Record<string, unknown>[];
  const s = rows[0];
  if (!s) {
    throw new AgentToolError(
      'NOT_FOUND',
      `Till session "${args.session}" does not exist`,
      { field: 'session' }
    );
  }
  // The session's current batch (C2/C3): a pending one is superseded by a
  // new request; an approved one that can no longer post (not current, or
  // partly posted and stuck) too, its unposted drafts going into the new
  // batch; a current approved one is posted, not requested again.
  const previous = (s.batch as string) || null;
  const prevBatch = previous ? await getBatch(fyo, previous) : null;
  const prevItems = prevBatch ? await getBatchItems(fyo, prevBatch.id) : [];
  const postedCount = prevItems.filter((i) => i.consumedAt).length;
  const state =
    s.status === 'approved' && postedCount > 0
      ? 'partly posted'
      : String(s.status);
  if (!s.closedAt || s.status === 'open') {
    throw new AgentToolError(
      'CONFLICT',
      `Till session ${args.session} is open: it is requested for approval after its closing count. Nothing was requested.`,
      { field: 'session', reason: 'TILL_SESSION_NOT_COUNTED' }
    );
  }
  if (s.status === 'posted' || s.status === 'closed') {
    throw new AgentToolError(
      'CONFLICT',
      s.status === 'closed'
        ? `Till session ${args.session} is closed with nothing to post; there is nothing to request. Nothing was requested.`
        : `Till session ${args.session} is posted (batch ${String(
            previous
          )}); there is nothing left to request. Nothing was requested.`,
      { field: 'session', reason: 'TILL_SESSION_POSTED' }
    );
  }
  const closed = await closeEmptyTillSession(fyo, {
    session: args.session,
    by: args.closedBy ?? args.draftedBy,
    // Task lp1 (#180): its batch was rejected or has lapsed, so it posts
    // nothing any more; with nothing left to post, no new one is needed.
    spent:
      !!prevBatch &&
      (s.status === 'rejected' ||
        (s.status === 'approved' && !!(await lapseNow(fyo, prevBatch)))),
    outsideBooks: await outsideBooksOf(fyo, args.session),
  });
  if (closed) return { batch: null, items: [], created: false, closed };
  if (s.status === 'approved' && prevBatch) {
    const shown = await describeBatch(fyo, prevBatch, { checkCurrent: true });
    // #87 (lead r164): one decided under a key today's can't check posts
    // nothing, so it is requested again, as a stale one is. Issue 199: and
    // one posting refuses until a second approver approves. Issue 359: and
    // one that doesn't meet the approval rules as they are now.
    if (!needsNewRequest(shown)) {
      throw new AgentToolError(
        'CONFLICT',
        `Till session ${args.session} is ${state}: its batch ${prevBatch.id} is approved and current; post it (${postedCount} of ${prevItems.length} posted) rather than requesting again. Nothing was requested.`,
        { field: 'session', reason: 'TILL_BATCH_APPROVED' }
      );
    }
  }
  const d = decimalsOf(fyo);
  const counts = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['denomination', 'count', 'idx'],
        filters: { parent: args.session, parentSchemaName: 'TillSession' },
        orderBy: 'idx',
        order: 'asc',
      })) as Record<string, unknown>[]
    ).map((r) => ({
      denomination: fyo.pesa(r.denomination as string).round(d),
      count: Number(r.count),
    }));
  const pos = fyo.singles.POSSettings;
  const iso = (v: unknown) => new Date(String(v)).toISOString();
  const header: TillHeader = {
    session: args.session,
    till: (s.till as string) || null,
    cashier: String(s.cashier),
    cashAccount: String(s.cashAccount),
    cashSurplusAccount: (pos?.cashSurplusAccount as string) || null,
    cashShortageAccount: (pos?.cashShortageAccount as string) || null,
    closingEntry: (s.closingEntry as string) || null,
    openedAt: iso(s.openedAt),
    closedAt: iso(s.closedAt),
    currency: fyo.singles.SystemSettings?.currency ?? '',
    openingCount: await counts('OpeningCash'),
    closingCount: await counts('ClosingCash'),
    // C3: the batches before this one whose posted items are the session's.
    postedUnder: [
      ...(prevBatch?.till?.postedUnder ?? []),
      ...(prevBatch && postedCount > 0 ? [prevBatch.id] : []),
    ],
    ...cashiersOtherMakers(args, s),
    ...(args.cashOutLeft ? { cashOutLeft: args.cashOutLeft } : {}),
    ...(args.cashOutBefore?.length
      ? { cashOutBefore: args.cashOutBefore }
      : {}),
  };

  // Posting order: what each later document needs is posted before it.
  const rank = async (schemaName: string, name: string) => {
    const field = (f: string) => fyo.getValue(schemaName, name, f);
    if (schemaName === 'SalesInvoice') return (await field('isReturn')) ? 3 : 0;
    if (schemaName === 'Shipment') return (await field('isReturn')) ? 4 : 1;
    if (schemaName === 'Payment')
      return (await field('paymentType')) === 'Pay' ? 5 : 2;
    return 6;
  };
  const docs: { schemaName: string; name: string; rank: number }[] = [];
  for (const doc of await sessionDocuments(fyo, args.session)) {
    if (doc.submitted || doc.cancelled) continue;
    docs.push({ ...doc, rank: await rank(doc.schemaName, doc.name) });
  }
  // Issue 222: by number within a series, so SINV-9999 posts before
  // SINV-10000 (Invoice.pendingTillReturnsBefore reads the same order).
  docs.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.name.localeCompare(b.name, undefined, { numeric: true })
  );

  const out = await requestBatchApproval(fyo, {
    documents: docs.map(({ schemaName, name }) => ({
      schemaName: schemaName as BatchDocumentRef['schemaName'],
      name,
    })),
    agentId: args.agentId ?? `till:${args.draftedBy}`,
    reason: args.reason ?? tillBatchReason(args, s),
    key: args.key,
    resumeId: args.resumeId,
    onCreate: args.onCreate,
    draftedBy: args.draftedBy,
    // #87 S3 (lead r173): who closed (or asked again), shown when a newer
    // batch replaces one.
    askedBy: args.closedBy ?? args.draftedBy,
    till: header,
    tillAskedAgain: prevBatch
      ? {
          by: prevBatch.draftedBy,
          closer: s.cashierLogin
            ? null
            : (s.closedBy as string) || prevBatch.draftedBy,
        }
      : null,
  });
  const { alsoMadeBy, countedBy } = out.batch.till ?? {};
  if (out.created && prevBatch && alsoMadeBy)
    await auditAskedAgain(fyo, {
      session: args.session,
      batch: out.batch.id,
      askedBy: args.askedByLogin
        ? `cashier:${args.askedByLogin}`
        : args.closedBy ?? args.draftedBy,
      makers: [
        String(out.batch.draftedBy),
        alsoMadeBy,
        ...(countedBy && !samePrincipal(countedBy, alsoMadeBy)
          ? [countedBy]
          : []),
      ],
    });
  // C2: the earlier batch, if undecided or stuck, is superseded by this one
  // (an event on it; nothing it decided is rewritten).
  if (prevBatch && prevBatch.id !== out.batch.id && !prevBatch.supersededBy) {
    await fyo.db.update(AGENT_APPROVAL_BATCH, {
      name: prevBatch.id,
      supersededBy: out.batch.id,
    });
    fyo.doc.removeFromCache(AGENT_APPROVAL_BATCH, prevBatch.id);
  }
  await fyo.db.update('TillSession', {
    name: args.session,
    status: 'closingRequested',
    batch: out.batch.id,
  });
  fyo.doc.removeFromCache('TillSession', args.session);
  return out;
}

/**
 * Issue 199 (the Human's decision of 2026-12-17): a cashier's session's batch
 * is drafted by that cashier, and an approver who counted and closed it, or
 * who asks for it, made it too. Who counted is read from `closedByLogin`: the
 * name in `closedBy` is typed, so the cashier's name there proves nothing.
 */
function cashiersOtherMakers(
  args: { draftedBy: string; closedBy?: string; askedByLogin?: string | null },
  s: Record<string, unknown>
): Pick<TillHeader, 'alsoMadeBy' | 'countedBy'> {
  if (!s.cashierLogin) return {};
  const counted = s.closedByLogin ? '' : String(s.closedBy ?? '').trim();
  const asks = args.askedByLogin
    ? ''
    : String(args.closedBy ?? args.draftedBy).trim();
  return {
    ...(asks || counted ? { alsoMadeBy: asks || counted } : {}),
    ...(counted ? { countedBy: counted } : {}),
  };
}

/**
 * #65 (lead r123b, ui-dev r84): the till batch's default reason says who
 * closed the session (its stored closedBy, with the cashier's id when a
 * cashier did: closedByLogin), and, when that isn't the session's cashier,
 * whose sales they are. It named draftedBy, which for a cashier's session
 * is the cashier whoever closed it, as an id. draftedBy itself is
 * unchanged (#11's self-approval check reads it). Not signed (the batch
 * signature and batchHash leave the reason out); a stored batch keeps its
 * reason.
 */
function tillBatchReason(
  args: { session: string; draftedBy: string; closedBy?: string },
  s: Record<string, unknown>
): string {
  const who = (name: unknown, login: unknown) =>
    login ? `${String(name)} (${String(login)})` : String(name);
  const closer = s.closedBy
    ? who(s.closedBy, s.closedByLogin)
    : args.closedBy ?? args.draftedBy;
  const sales =
    s.cashierLogin && s.closedByLogin !== s.cashierLogin
      ? `, the sales of cashier ${who(s.cashier, s.cashierLogin)}`
      : '';
  return `Till session ${args.session}, closed by ${closer}${sales}`;
}

/**
 * The items a till section is computed from: the posted items of the
 * session's earlier batches its header names (C3), then the batch's own.
 */
async function tillSectionItems(
  fyo: Fyo,
  till: TillHeader,
  items: TillSectionItem[]
): Promise<TillSectionItem[]> {
  const earlier: TillSectionItem[] = [];
  for (const id of till.postedUnder ?? []) {
    earlier.push(...(await getBatchItems(fyo, id)).filter((i) => i.consumedAt));
  }
  return [...earlier, ...items];
}

/** PaymentMethod name → type, to label a till section's methods. */
async function methodTypes(fyo: Fyo): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw('PaymentMethod', {
    fields: ['name', 'type'],
  })) as { name: string; type: string }[];
  return Object.fromEntries(rows.map((r) => [r.name, r.type]));
}

/** The till section of a batch, or null for any other batch. */
export async function tillSectionOfBatch(
  fyo: Fyo,
  batch: BatchRecord,
  /** Task lp1 (#180): only what it posted, for a session closed after it. */
  postedOnly = false
): Promise<TillSection | null> {
  if (!batch.till) return null;
  return tillSectionOf(
    fyo,
    batch.till,
    await tillSectionItems(
      fyo,
      batch.till,
      (
        await getBatchItems(fyo, batch.id)
      ).filter((i) => !postedOnly || i.consumedAt)
    ),
    await methodTypes(fyo)
  );
}

/**
 * #73 (lead r155): the session's opening as measured, for the batch's till
 * section: read from the session, not the signed header (the opening is
 * recorded once, when the session opens). All null for a till's first
 * session, or a session no longer there.
 */
async function sessionOpeningOf(
  fyo: Fyo,
  session: string
): Promise<{
  expectedFrom: string | null;
  expectedAtOpen: string | null;
  openingDifference: string | null;
}> {
  const [row] = (await fyo.db.getAllRaw('TillSession', {
    fields: ['expectedFrom', 'expectedAtOpen', 'openingDifference'],
    filters: { name: session },
  })) as Record<string, unknown>[];
  const o = openingOf(fyo, row ?? {});
  return {
    expectedFrom: o.expectedFrom,
    expectedAtOpen: o.expectedAtOpen ? moneyToString(o.expectedAtOpen) : null,
    openingDifference: o.openingDifference
      ? moneyToString(o.openingDifference)
      : null,
  };
}

/** #21: the session follows its batch (approved, rejected, posted). */
async function syncTillSessionStatus(fyo: Fyo, batch: BatchRecord) {
  if (!batch.till) return;
  const session = batch.till.session;
  if (!(await fyo.db.exists('TillSession', session))) return;
  // C2: only the session's current batch moves it (a superseded one decided
  // late doesn't).
  const current = (await fyo.getValue('TillSession', session, 'batch')) as
    | string
    | null;
  if (current && current !== batch.id) return;
  const items = await getBatchItems(fyo, batch.id);
  const status =
    batch.status === 'rejected'
      ? 'rejected'
      : batch.status === 'approved'
      ? items.every((i) => i.consumedAt)
        ? 'posted'
        : 'approved'
      : 'closingRequested';
  await fyo.db.update('TillSession', {
    name: session,
    status,
    batch: batch.id,
  });
  fyo.doc.removeFromCache('TillSession', session);
}

/** An unposted item that isn't as approved, and why (#86: the drift). */
type NotCurrentItem = {
  schemaName: string;
  name: string;
  status: string;
  pricingDrift?: string[];
  /** #86 S3-5: the same, as facts a page words in its own language. */
  pricingDriftFacts?: DriftFact[];
  /** Issue 325: a till sale whose record doesn't prove its price. */
  noProof?: NoProof;
  /** #114 (r184, verify r138 S3-1): what its e-invoice prints moved. */
  einvoiceMoved?: string[];
  /** Issue 271: only its direction reads otherwise now. */
  directionCorrected?: DirectionCorrected;
  /** core r125b (#118): a year-end close posting would refuse as stale. */
  closingStale?: ClosingStale;
  /**
   * task g113 (d113 FU 3): a cooperative's income distribution draft
   * posting would refuse (DISTRIBUTION_STALE), as a single approval's.
   */
  distributionStale?: DistributionStaleView;
  /**
   * Issue 354: still what was asked for; it reads as changed only because an
   * entry before it can't be posted now. Display only.
   */
  afterRefused?: true;
  /** Issue 354: why, in a refused decision, as a batch's `staleCauses`. */
  staleCause?: StaleCause;
  staleDates?: StaleDates;
  staleExemption?: StaleExemption;
  staleCustomer?: StaleCustomer;
  staleLeft?: StaleLeft;
  staleRest?: StaleRest;
};

/**
 * core r125b (#118): why an unposted year-end close item posting would
 * refuse as stale (r125's closeStaleness), or null.
 */
/** core2 r171b: how many of a batch's documents aren't closing entries. */
async function batchNonClosingCount(
  fyo: Fyo,
  items: BatchItem[]
): Promise<number> {
  const jeNames = items
    .filter((i) => i.schemaName === ModelNameEnum.JournalEntry)
    .map((i) => i.name);
  const closing = new Set(
    jeNames.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
            fields: ['name'],
            filters: { name: ['in', jeNames], entryType: CLOSING_ENTRY_TYPE },
          })) as { name: string }[]
        ).map((r) => r.name)
      : []
  );
  return items.filter(
    (i) => !(i.schemaName === ModelNameEnum.JournalEntry && closing.has(i.name))
  ).length;
}

async function itemClosingStale(
  fyo: Fyo,
  item: BatchItem,
  items: BatchItem[]
): Promise<ClosingStale | null> {
  if (item.consumedAt || item.schemaName !== ModelNameEnum.JournalEntry)
    return null;
  // Read raw first: only a draft closing entry is projected, so the list's
  // quick path still re-projects no other unchanged draft (#21).
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['entryType', 'submitted', 'cancelled'],
    filters: { name: item.name },
  })) as { entryType?: string; submitted?: unknown; cancelled?: unknown }[];
  if (
    !row ||
    row.entryType !== CLOSING_ENTRY_TYPE ||
    Number(row.submitted) ||
    Number(row.cancelled)
  )
    return null;
  const doc = await loadProjected(fyo, item.schemaName, item.name);
  // core2 r170c (the lead; core-dev's S4 on r170b): a year start whose
  // result isn't in the batch reads that result's staleness, as a single
  // approval does (posting refuses it then). When the result is in the
  // batch, its own item says so, as before.
  const stale = await closeStaleness(doc, { yearStartResult: true });
  if (
    stale?.otherEntry &&
    items.some(
      (i) =>
        i.schemaName === ModelNameEnum.JournalEntry &&
        i.name === stale.otherEntry!.name
    )
  )
    return null;
  // core2 r171 (Product/UX words-core2-r171 3): the way out names every
  // pending approval of the close, oldest first, as the single page does.
  // core2 r174 (words-core2-r174 Q3): for any out-of-date Vietnamese close
  // in a batch, not only a year start reading its result.
  const drafts = stale ? await vnCloseDrafts(doc) : null;
  if (stale && drafts) {
    type Pending = NonNullable<ClosingStale['closeApprovals']>[number];
    const pending: (Pending & { at: string })[] = [];
    for (const d of drafts)
      for (const r of await listApprovalRecords(fyo, {
        schemaName: ModelNameEnum.JournalEntry,
        name: d.name,
        status: 'pending',
        action: 'submit',
      }))
        pending.push({
          id: r.id,
          name: d.name,
          entry: d.entry,
          at: r.requestedAt ?? '',
        });
    pending.sort((a, b) => a.at.localeCompare(b.at));
    return {
      ...stale,
      closeApprovals: pending.map(({ id, name, entry }) => ({
        id,
        name,
        entry,
      })),
    };
  }
  return stale;
}

/** "A", "A and B", "A, B and C". */
const andList = (items: string[]) =>
  items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const closeOutOfDate = (
  i: BatchItem,
  closingStale: ClosingStale
): NotCurrentItem => ({
  schemaName: i.schemaName,
  name: i.name,
  status: 'close out of date',
  closingStale,
});

/**
 * task g113 (d113 FU 3): why an unposted income distribution item posting
 * would refuse (DISTRIBUTION_STALE), or null (any other item, or current).
 */
async function itemDistributionStale(
  fyo: Fyo,
  item: BatchItem
): Promise<DistributionStaleView | null> {
  if (item.consumedAt || item.schemaName !== ModelNameEnum.JournalEntry)
    return null;
  // Read raw first: only a draft whose reference names a year's
  // distribution is loaded.
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['referenceNumber', 'submitted', 'cancelled'],
    filters: { name: item.name },
  })) as {
    referenceNumber?: string;
    submitted?: unknown;
    cancelled?: unknown;
  }[];
  if (
    !row ||
    !/^Income distribution \d{4}$/.test(
      String(row.referenceNumber ?? '').trim()
    ) ||
    Number(row.submitted) ||
    Number(row.cancelled)
  )
    return null;
  const doc = await fyo.doc.getDoc(item.schemaName, item.name);
  return distributionStaleView(fyo, doc);
}

const distributionOutOfDate = (
  i: BatchItem,
  distributionStale: DistributionStaleView
): NotCurrentItem => ({
  schemaName: i.schemaName,
  name: i.name,
  status: 'distribution out of date',
  distributionStale,
});

/**
 * #86: why an unposted sales invoice item's pricing or loyalty redemption
 * no longer holds (posting's own check, assertPricingCurrent), or null when it
 * does, or when its content leans on none. Issue 325: in a till session's
 * batch, what only changed after the sale goes to `paid` instead.
 */
async function itemPricingChanged(
  fyo: Fyo,
  { till }: Pick<BatchRecord, 'till'>,
  item: BatchItem,
  paid: PricePaid[]
): Promise<NotCurrentItem | null> {
  if (item.consumedAt || item.schemaName !== ModelNameEnum.SalesInvoice)
    return null;
  if (!pricingDependent(item.snapshot)) return null;
  if (!(await fyo.db.exists(item.schemaName, item.name))) return null;
  const doc = await loadProjected(fyo, item.schemaName, item.name);
  if (doc.submitted || doc.cancelled) return null;
  const judged = await judgeTillPrices(
    fyo,
    doc,
    await pricingDriftFacts(fyo, doc),
    till?.session ?? null
  );
  paid.push(...judged.paid);
  return judged.stops.length
    ? pricingChanged(item, judged.stops, judged.noProof)
    : null;
}

/**
 * Issue 325: what changed since a till session's sales, which post at the price
 * the customers paid: live for those not posted yet, as it was kept for the
 * others; and rules changed while the till was open, before its sales.
 */
async function pricesPaidIn(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[],
  { lapsed, pricesPaid }: Awaited<ReturnType<typeof eventsView>>,
  live: PricePaid[],
  { items: isWhole, checkCurrent }: BatchOptions
) {
  // The list says neither.
  if (!isWhole && checkCurrent !== true) return {};
  if (!batch.till || lapsed || batch.status === 'rejected') return {};
  // An approved batch isn't checked above, and its sales are still to post.
  if (!checkCurrent && batch.status === 'approved') {
    const changed = await changedAfterSale(fyo, batch.till.session);
    for (const i of items)
      if (changed.has(i.name)) await itemPricingChanged(fyo, batch, i, live);
  }
  const all = groupPaid(fyo, [...(pricesPaid as PricePaid[]), ...live]);
  const before = await changedWhileOpen(
    fyo,
    batch.till.session,
    items.map((i) => i.name)
  );
  return {
    ...(all.length ? { pricesPaid: all } : {}),
    ...(before.length ? { changedWhileOpen: before } : {}),
  };
}

/** Issue 327: nothing about it changed but a coupon `short` speaks of. */
const onlyCouponsShort = (n: NotCurrentItem, short: CouponShort[]): boolean =>
  !!n.pricingDriftFacts?.length &&
  n.pricingDriftFacts.every(
    (f) =>
      f.kind === 'coupon' &&
      f.state === 'usedUp' &&
      short.some((c) => c.code === f.code)
  );

const pricingChanged = (
  i: BatchItem,
  drift: DriftLine[],
  noProof: NoProof | null
): NotCurrentItem => ({
  schemaName: i.schemaName,
  name: i.name,
  status: 'pricing changed',
  pricingDrift: drift.map((d) => d.text),
  pricingDriftFacts: drift.map((d) => d.fact),
  ...(noProof ? { noProof } : {}),
});

/**
 * 'current' if the draft would still post exactly what the item holds,
 * projected with `pending` (the rows of the batch's earlier drafts) as
 * posted. Adds this draft's rows, from the content it was approved for, to
 * `pending` for the items after it.
 */
async function itemState(
  fyo: Fyo,
  item: BatchItem,
  projection: Projection
): Promise<string> {
  if (!(await fyo.db.exists(item.schemaName, item.name))) return 'missing';
  const doc = await projected(fyo, projection, () =>
    loadProjected(fyo, item.schemaName, item.name, 'name', projection.returns)
  );
  if (doc.cancelled) return 'cancelled';
  if (doc.submitted) return 'submitted';
  projection.foreign.push(...pendingForeignRowsOf(fyo, item.snapshot));
  planReturn(projection.returns, doc);
  const afterGap =
    projection.gap === true &&
    STOCK_SCHEMAS.includes(item.schemaName) &&
    (await rowsUnchanged(fyo, item));
  const content = approvalContent(doc, 'submit');
  projection.seen?.set(item.id, { doc, content });
  // Issue 215: too few goods (it takes none, so a later draft may still have
  // its own), or goods a later outflow took.
  const refusedAtPosting = async () => {
    if (!projection.asPosting?.has(item.id)) return null;
    const short = await projected(fyo, projection, () =>
      quantityRefusal(doc, true)
    );
    const refusal =
      short ?? (await projected(fyo, projection, () => outflowRefusal(doc)));
    if (refusal) projection.refused?.set(item.id, refusal);
    return refusal ? { short: short !== null } : null;
  };
  if (!afterGap && !contentMatches(item, content)) {
    // Goods that are gone also move the cost: it says why, beside "changed".
    if (onlyCostMoved(item, content)) await refusedAtPosting();
    return 'changed';
  }
  // #21: and it posts what was previewed (master data outside the content,
  // a stock cost).
  const cost = async () => ({
    now: item.posting
      ? await projected(fyo, projection, () => postingOf(doc))
      : [],
    entries: await projected(fyo, projection, () => pendingStockEntriesOf(doc)),
  });
  let costed: Awaited<ReturnType<typeof cost>>;
  if (projection.refused) {
    const asked = await orRefusal(cost);
    if (!asked.value) {
      projection.refused.set(item.id, asked.refusal);
      projection.gap = true;
      return CANT_POST;
    }
    costed = asked.value;
  } else costed = await cost();
  const { now, entries } = costed;
  // Issue 215 (lead): deciding refuses one posting would refuse for goods a
  // later outflow took, as the request does (#63), in the page's words.
  if (projection.decide) {
    const refusal = await projected(fyo, projection, () => outflowRefusal(doc));
    if (refusal) throw cantPostAtDecision(doc, refusal, projection.decide);
  }
  const refusal = await refusedAtPosting();
  if (refusal?.short) {
    projection.gap = true;
    return CANT_POST;
  }
  projection.stock.push(...entries);
  const differs =
    !afterGap && item.posting ? postingDifference(item.posting, now) : null;
  if (differs)
    return differs.moved && item.schemaName === 'Payment'
      ? MONEY_MOVED
      : differs.vatInCost && item.schemaName === ModelNameEnum.PurchaseInvoice
      ? VAT_IN_COST
      : differs.vatDeducted && item.schemaName === ModelNameEnum.PurchaseInvoice
      ? VAT_DEDUCTED
      : differs.discountMoved &&
        item.schemaName === ModelNameEnum.PurchaseInvoice
      ? DISCOUNT_MOVED
      : differs.vatOnGoods && item.schemaName === ModelNameEnum.PurchaseInvoice
      ? VAT_ON_GOODS
      : 'posts differently';
  if (refusal) return CANT_POST;
  projection.nothing?.set(item.id, costsNothingIn(entries));
  return 'current';
}

type ReceiptBeside = Awaited<ReturnType<typeof withReceiptDiscount>> &
  Awaited<ReturnType<typeof withRestStays>>;

/**
 * Issue 221 (Product/UX S2-1): beside each purchase invoice or correction of
 * one in a batch, why it posts to stock and to the cost of goods sold, worked
 * out with the batch's earlier stock drafts not posted yet as if posted, as
 * its signed rows are (itemState's projection). Read only when the batch
 * holds such a document.
 */
async function receiptDiscountsIn(
  fyo: Fyo,
  items: BatchItem[]
): Promise<Map<string, ReceiptBeside>> {
  const out = new Map<string, ReceiptBeside>();
  const asks = (i: BatchItem) =>
    i.schemaName === ModelNameEnum.PurchaseInvoice ||
    i.schemaName === ModelNameEnum.JournalEntry;
  // Issue 404: a goods return at average cost.
  const mayRest = (i: BatchItem) =>
    i.schemaName === ModelNameEnum.PurchaseReceipt;
  // Issue 440: a customer's return, after the batch's goods returns.
  const isBack = (i: BatchItem) =>
    i.schemaName === ModelNameEnum.Shipment &&
    Boolean(documentContentOf(i.snapshot ?? {})?.returnAgainst);
  // Issue 478: a sale or other outflow dated before goods went back.
  const isLate = await maybeBeforeReturn(fyo, items);
  if (!isLate && !items.some((i) => asks(i) || mayRest(i) || isBack(i)))
    return out;
  const pending: PendingStockEntry[] = [];
  for (const i of [...items].sort((a, b) => a.position - b.position)) {
    if (asks(i)) {
      const extra = await withPendingStockEntries(fyo, [...pending], () =>
        withReceiptDiscount(fyo, i)
      );
      if (extra.receiptDiscount) out.set(i.id, extra);
      continue;
    }
    if (mayRest(i)) {
      // One that can't post has none: the batch opens and says why.
      const { value } = await orRefusal(() =>
        withPendingStockEntries(fyo, [...pending], () =>
          withReceiptDiscount(fyo, i)
        )
      );
      const { averageRest, returnPrice } = value ?? {};
      if (averageRest || returnPrice)
        out.set(i.id, {
          ...(averageRest ? { averageRest } : {}),
          ...(returnPrice ? { returnPrice } : {}),
        });
    }
    if (isBack(i) && !i.consumedAt) {
      const extra = await withPendingStockEntries(fyo, [...pending], () =>
        withRestStays(fyo, i)
      );
      if (extra.restStays) out.set(i.id, extra);
    } else if (isLate && mayBeLate(i)) {
      const { beforeReturn } = await withPendingStockEntries(
        fyo,
        [...pending],
        () => withReceiptDiscount(fyo, i)
      );
      if (beforeReturn) out.set(i.id, { beforeReturn });
    }
    if (
      i.consumedAt ||
      !STOCK_SCHEMAS.includes(i.schemaName) ||
      !(await fyo.db.exists(i.schemaName, i.name))
    )
      continue;
    const doc = await withPendingStockEntries(fyo, [...pending], () =>
      loadProjected(fyo, i.schemaName, i.name)
    );
    if (doc.submitted || doc.cancelled) continue;
    const { value: moves } = await orRefusal(() =>
      withPendingStockEntries(fyo, [...pending], () =>
        pendingStockEntriesOf(doc)
      )
    );
    pending.push(...(moves ?? []));
  }
  return out;
}

const mayBeLate = (i: BatchItem) =>
  !i.consumedAt &&
  (i.schemaName === ModelNameEnum.Shipment ||
    i.schemaName === ModelNameEnum.StockMovement);

/**
 * Issue 478: one look, before each document is costed: whether goods of the
 * batch's outflows went back after the first of them, or go back in the batch.
 */
async function maybeBeforeReturn(
  fyo: Fyo,
  items: BatchItem[]
): Promise<boolean> {
  if (valuationMethodOf(fyo) !== ValuationMethod.FIFO) return false;
  const late = items.filter(mayBeLate);
  if (!late.length) return false;
  const contentOf = (i: BatchItem) => documentContentOf(i.snapshot ?? {}) ?? {};
  if (
    items.some(
      (i) =>
        i.schemaName === ModelNameEnum.PurchaseReceipt &&
        contentOf(i).returnAgainst
    )
  )
    return true;
  const days = late.map(
    (i) => storedCalendarDate(contentOf(i).date as string) ?? ''
  );
  const goods = late.flatMap((i) =>
    ((contentOf(i).items ?? []) as { item?: string }[]).map((l) =>
      String(l.item)
    )
  );
  return wentBackAfter(
    fyo,
    [...new Set(goods)],
    days.reduce((a, d) => (d < a ? d : a))
  );
}

/**
 * Issue 326: a batch's stock drafts dated before a supplier's bill that is
 * posted, or that waits earlier in the batch. Costing them is slow, so first
 * one look for any such bill.
 */
async function beforeBillsIn(
  fyo: Fyo,
  all: BatchItem[]
): Promise<BeforeItsBillInBatch[]> {
  if (!isVietnamCompany(fyo)) return [];
  const items = [...all]
    .filter((i) => !i.consumedAt)
    .sort((a, b) => a.position - b.position);
  const contentOf = (i: BatchItem) => documentContentOf(i.snapshot ?? {}) ?? {};
  const dayOf = (i: BatchItem) =>
    storedCalendarDate(contentOf(i).date as string) ?? '';
  const stock = items.filter((i) => STOCK_SCHEMAS.includes(i.schemaName));
  if (!stock.length) return [];
  const first = stock.map(dayOf).reduce((a, d) => (d < a ? d : a));
  const goods = stock.flatMap((i) =>
    ((contentOf(i).items ?? []) as { item?: string }[]).map((l) =>
      String(l.item)
    )
  );
  const between = items.filter(
    (i) =>
      i.schemaName === ModelNameEnum.PurchaseInvoice &&
      stock.some((x) => x.position > i.position)
  );
  // Issue 333: one dated before them all matters where goods of a later day
  // are entered before it.
  const isLater =
    between.some((i) => dayOf(i) <= first) &&
    (stock.some((x) => dayOf(x) > first) ||
      (await wentLater(fyo, goods, first)));
  const waiting = between.filter((i) => isLater || dayOf(i) > first);
  if (
    !waiting.length &&
    !(await laterBills(fyo, goods, first)).size &&
    !(await maybePassed(fyo, goods, first))
  )
    return [];

  const drafts: BatchOutflow[] = [];
  const bills: BatchBill[] = [];
  const average = valuationMethodOf(fyo) === ValuationMethod.MovingAverage;
  let posted: ValuedEntry[] | undefined;
  const pending: PendingStockEntry[] = [];
  const after = async <T>(run: () => Promise<T>) =>
    await withPendingStockEntries(fyo, [...pending], run);
  for (const i of items) {
    const isStock = STOCK_SCHEMAS.includes(i.schemaName);
    if (!isStock && !waiting.includes(i)) continue;
    if (!(await fyo.db.exists(i.schemaName, i.name))) continue;
    const doc = await after(() => loadProjected(fyo, i.schemaName, i.name));
    if (doc.submitted || doc.cancelled) continue;
    if (!isStock) {
      const bill = doc as Invoice;
      const receipt = bill.isReturn ? null : await receiptOf(bill);
      const { asked } = await orNothing(() =>
        after(() => receiptDiscountParts(bill))
      );
      if (receipt && asked?.some((p) => !p.discount.isZero()))
        bills.push({
          bill: i.name,
          billDate: dayOf(i),
          source: sourceOf(ModelNameEnum.PurchaseReceipt, receipt),
          after: drafts.length,
          entries: pending.length,
        });
      continue;
    }
    // One that can't go out as it is: its own refusal says why.
    const { asked: entries } = await orNothing(() =>
      after(() => pendingStockEntriesOf(doc))
    );
    if (!entries?.length) continue;
    if (entries.some((e) => e.quantity < 0)) {
      if (bills.length)
        posted ??= await valuedEntries(fyo, '9999-12-31', [...new Set(goods)]);
      const passedWaiting = bills
        .filter((b) =>
          standsBeforeCounted(
            entries,
            b,
            [...posted!, ...pending.slice(0, b.entries)],
            pending.slice(b.entries),
            average
          )
        )
        .map((b) => b.bill);
      drafts.push({
        schemaName: i.schemaName,
        name: i.name,
        date: entries[0].date,
        taken: await after(() => takenBeforeBills(doc, entries)),
        passed: await after(() => passedByBills(doc, entries)),
        passedWaiting,
        ...outsOf(doc, entries),
      });
    }
    pending.push(...entries);
  }
  // Read once, and only when a later draft takes such goods too.
  let left: Map<string, { units: number; lastOut: string }> | undefined;
  const isLastOut = async (key: string, date: string) => {
    if (!left) {
      left = new Map();
      for (const e of await after(() =>
        valuedEntries(fyo, '9999-12-31', [...new Set(goods)])
      )) {
        const k = keyOf(e.item, e.location, e.batch);
        const at = left.get(k) ?? { units: 0, lastOut: '' };
        at.units += e.quantity;
        if (e.quantity < 0 && e.date > at.lastOut) at.lastOut = e.date;
        left.set(k, at);
      }
    }
    const at = left.get(key);
    return !at || (at.units <= 1e-6 && at.lastOut <= date);
  };
  return await beforeItsBillInBatch(fyo, drafts, bills, isLastOut);
}

/** What `run` gives, or nothing where the core refuses. */
async function orNothing<T>(run: () => Promise<T>): Promise<{ asked?: T }> {
  try {
    return { asked: await run() };
  } catch (err) {
    if (err instanceof ValidationError) return {};
    throw err;
  }
}

/**
 * Issue 208: what a batch's items not posted yet take out at a cost of 0,
 * where their state isn't checked (an approved batch). Costing them all is
 * slow, so first one read of the stock ledger: goods of theirs were never
 * worth less than nothing in most books, and then there is nothing to say.
 * A purchase return can take more than its lot is worth by itself.
 */
async function unpostedCostsNothing(
  fyo: Fyo,
  items: BatchItem[]
): Promise<Map<string, CostsNothing[]>> {
  const nothing: Projection['nothing'] = new Map();
  const stock = items.filter(
    (i) => !i.consumedAt && STOCK_SCHEMAS.includes(i.schemaName)
  );
  if (!stock.length) return nothing;
  const below = await itemsOnceBelowZero(fyo);
  const contents = stock.map((i) => documentContentOf(i.snapshot ?? {}) ?? {});
  const itemsOf = (c: Record<string, unknown>) =>
    ((c.items ?? []) as { item?: string }[]).map((l) => String(l.item));
  // 208 S4-1 (verifier): a draft dated before a posted outflow of its goods
  // is costed before that outflow, which can take its goods below 0 though
  // the posted ledger never was.
  const lastOut = await lastOutflowDays(fyo, [
    ...new Set(contents.flatMap(itemsOf)),
  ]);
  const asked = stock.some((i, k) => {
    const c = contents[k];
    const day = storedCalendarDate(c.date as string) ?? '';
    return (
      (i.schemaName === ModelNameEnum.PurchaseReceipt && c.returnAgainst) ||
      itemsOf(c).some(
        (item) => below.has(item) || day < (lastOut.get(item) ?? '')
      )
    );
  });
  if (!asked) return nothing;
  await costUnposted(fyo, stock, { nothing, refused: new Map() });
  return nothing;
}

/** Issue 208: the day of the last posted outflow of each of `items`. */
async function lastOutflowDays(
  fyo: Fyo,
  items: string[]
): Promise<Map<string, string>> {
  const last = new Map<string, string>();
  if (!items.length) return last;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'date'],
    filters: { item: ['in', items], quantity: ['<', 0] },
  })) as { item: string; date: string }[];
  for (const r of rows) {
    const day = storedCalendarDate(r.date) ?? '';
    if (day > (last.get(r.item) ?? '')) last.set(r.item, day);
  }
  return last;
}

/**
 * Issue 215: the batch's unposted stock drafts that posting may refuse now
 * though it took them at the request: those whose goods moved since, by
 * documents outside the batch. Costing every draft is slow (about 8 s for 100
 * shipments), so the page costs only these. A cancel deletes its stock
 * entries, so cancelled documents are read by when they were cancelled. A
 * draft sharing goods with one of these is costed too: what an earlier one
 * brings in, a later one may take.
 */
async function movedSinceRequest(
  fyo: Fyo,
  batch: Pick<BatchRecord, 'requestedAt'>,
  items: BatchItem[]
): Promise<Set<string>> {
  const goodsOf = (i: BatchItem) =>
    (
      ((documentContentOf(i.snapshot ?? {}) ?? {}).items ?? []) as {
        item?: string;
      }[]
    ).map((l) => String(l.item));
  const stock = items
    .filter((i) => !i.consumedAt && STOCK_SCHEMAS.includes(i.schemaName))
    .map((i) => ({ id: i.id, goods: goodsOf(i) }));
  if (!stock.length) return new Set();
  // Exact: the request costs its drafts and saves the batch in one turn of
  // the company's queue (invoke.ts serialized), which every write takes, so
  // nothing else posts in between. No time at all: everything counts.
  const since = new Date(batch.requestedAt ?? 0).toISOString();
  const own = new Set(items.map((i) => `${i.schemaName}/${i.name}`));
  const moved = new Set<string>();
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'referenceType', 'referenceName'],
    filters: { created: ['>=', since] },
  })) as Record<string, string>[];
  for (const e of entries)
    if (!own.has(`${e.referenceType}/${e.referenceName}`)) moved.add(e.item);
  for (const schemaName of STOCK_SCHEMAS) {
    const gone = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { cancelled: true, modified: ['>=', since] },
    })) as { name: string }[];
    if (!gone.length) continue;
    const lines = (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['item'],
      filters: { parent: ['in', gone.map((g) => g.name)] },
    })) as { item: string }[];
    for (const l of lines) moved.add(l.item);
  }
  const ids = new Set<string>();
  for (let grew = moved.size > 0; grew; ) {
    grew = false;
    for (const d of stock) {
      if (ids.has(d.id) || !d.goods.some((g) => moved.has(g))) continue;
      ids.add(d.id);
      for (const g of d.goods) moved.add(g);
      grew = true;
    }
  }
  return ids;
}

/**
 * The stock drafts of a batch not posted yet, costed in its order for its
 * page: what each takes out at a cost of 0 (issue 208), and which posting
 * would refuse now, with the core's words (issue 215).
 */
async function costUnposted(
  fyo: Fyo,
  items: BatchItem[],
  into: Required<Pick<Projection, 'nothing' | 'refused'>> &
    Pick<Projection, 'asPosting'>
): Promise<void> {
  const projection: Projection = {
    returns: [],
    foreign: [],
    stock: [],
    ...into,
  };
  for (const i of items)
    if (!i.consumedAt && STOCK_SCHEMAS.includes(i.schemaName))
      await itemState(fyo, i, projection);
}

const cantPostOf = (
  items: BatchItem[],
  refused: Map<string, string>,
  coded: Map<string, InvoiceRefusal | EntryRefusal>
): CantPost[] =>
  items
    .filter((i) => refused.has(i.id) || coded.has(i.id))
    .map((i) => ({
      schemaName: i.schemaName,
      name: i.name,
      message: coded.get(i.id)?.message ?? refused.get(i.id)!,
      ...returnOf(i.snapshot),
      ...cantPostCode(coded.get(i.id)),
    }));

/**
 * Issue 354: for the page of a batch, each document not posted yet after its
 * earlier drafts: the entries in another currency whose lines posting would
 * refuse now, by item id, and the documents the batch no longer covers, where
 * the contents prove why. Only to show: no item's state, and so neither the
 * decision nor a discard, reads it. An entry that is refused posts nothing,
 * so the next ones don't count it, and one that still matches then is
 * `untouched` (draftKey), though its state counts the refused one. Reads only the documents either can be
 * about, and up to such an entry takes those that `itemState` has loaded.
 */
/**
 * The documents of an approved batch that were posted under another request,
 * by draftKey: its id. `submit_batch` goes past them. One cancelled since stops
 * it, and one without a used approval is this batch's own, from a call that was
 * broken off: neither is in here. Read live.
 */
async function postedElsewhere(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[]
): Promise<Map<string, { by: string }>> {
  const out = new Map<string, { by: string }>();
  if (batch.status !== 'approved') return out;
  const open = items.filter((i) => !i.consumedAt);
  for (const schemaName of new Set(open.map((i) => i.schemaName))) {
    if (!fyo.getField(schemaName, 'submitted')) continue;
    const names = open
      .filter((i) => i.schemaName === schemaName)
      .map((i) => i.name);
    for (let n = 0; n < names.length; n += 500) {
      const posted = (
        (await fyo.db.getAllRaw(schemaName, {
          fields: ['name'],
          filters: {
            name: ['in', names.slice(n, n + 500)],
            submitted: true,
            cancelled: false,
          },
        })) as { name: string }[]
      ).map((r) => r.name);
      if (!posted.length) continue;
      const of = { referenceType: schemaName, referenceName: ['in', posted] };
      const singles = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
        fields: ['name', 'referenceName', 'consumedAt'],
        filters: { ...of, action: 'submit' } as never,
      })) as Record<string, string | null>[];
      const inBatches = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
        fields: ['batch', 'referenceName', 'consumedAt'],
        filters: of as never,
      })) as Record<string, string | null>[];
      const used = [
        ...singles.map((r) => ({ ...r, by: r.name })),
        ...inBatches.map((r) => ({ ...r, by: r.batch })),
      ] as { referenceName: string; consumedAt?: string; by: string }[];
      for (const r of used)
        if (r.consumedAt)
          out.set(draftKey({ schemaName, name: r.referenceName }), {
            by: r.by,
          });
    }
  }
  return out;
}

/**
 * v0.4.100: the last refusal of each document that is still a draft as the
 * batch has it. One that was posted or cancelled since isn't in the way, also
 * when a call broke off before it was marked; nor is one that was edited, as
 * the approval doesn't stand for it.
 */
async function stillRefusedOf<T extends { schemaName: string; name: string }>(
  fyo: Fyo,
  items: BatchItem[],
  refusals: T[]
): Promise<T[]> {
  const out: T[] = [];
  for (const r of lastRefusals(refusals)) {
    const item = items.find((i) => draftKey(i) === draftKey(r));
    if (!item || item.consumedAt) continue;
    const row = (await fyo.db.exists(r.schemaName, r.name))
      ? await fyo.db.get(r.schemaName, r.name, ['submitted'])
      : null;
    if (!row || row.submitted) continue;
    const content = await loadProjected(fyo, r.schemaName, r.name)
      .then((d) => approvalContent(d, 'submit'))
      .catch(() => null);
    if (
      (content && contentMatches(item, content)) ||
      (await rowsUnchanged(fyo, item))
    )
      out.push(r);
  }
  return out;
}

/** The item of another batch that this one's document was posted with. */
export async function postedByOther(
  fyo: Fyo,
  item: BatchItem
): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['name', 'batch', 'consumedAt'],
    filters: { referenceType: item.schemaName, referenceName: item.name },
  })) as { name: string; batch: string; consumedAt: string | null }[];
  return rows.find((r) => r.consumedAt && r.batch !== item.batch)?.name ?? null;
}

/** The batch's own, for one of its documents. */
const batchTimes = (b: BatchRecord) => ({
  id: b.id,
  status: b.status,
  requestedAt: b.requestedAt,
  decidedAt: b.decidedAt,
});

/** What `stopsOf` asks of a batch: its documents not posted yet. */
const askedIn = (
  batch: Pick<BatchRecord, 'id' | 'status' | 'decidedAt'>,
  items: BatchItem[]
): Asked[] =>
  items
    .filter((i) => !i.consumedAt)
    .map(({ schemaName, name, snapshot, posting }) => ({
      ...{ id: batch.id, status: batch.status, action: 'submit' },
      ...{ schemaName, name, snapshot, decidedAt: batch.decidedAt },
      posting,
    }));

/** Its documents that stop though their contents don't (approvalStops.ts). */
async function stoppedFor(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[]
): Promise<(BatchItem & { why: StaleWhy })[]> {
  const stops = await stopsOf(fyo, askedIn(batch, items));
  return items.flatMap((i) => {
    const why = i.consumedAt ? undefined : stops.get(stopKey(i));
    return why ? [{ ...i, why }] : [];
  });
}

async function refusedOrMoved(
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[],
  seen: Seen
): Promise<{
  refused: Map<string, EntryRefusal>;
  causes: ({ schemaName: string; name: string } & StaleWhy)[];
  untouched: Set<string>;
}> {
  const untouched = new Set<string>();
  const refused = new Map<string, EntryRefusal>();
  const causes: ({ schemaName: string; name: string } & StaleWhy)[] = [];
  const open = items
    .filter((i) => !i.consumedAt)
    .sort((a, b) => a.position - b.position);
  const numbered = await numberedSince(fyo, open);
  const stops = new Map(
    (await stoppedFor(fyo, batch, open)).map((i) => [i.id, i.why])
  );
  const foreign: PendingForeignRow[] = [];
  for (const i of open) {
    const rows = pendingForeignRowsOf(fyo, i.snapshot);
    const entry =
      i.schemaName === ModelNameEnum.JournalEntry && hasForeignRows(rows);
    if (
      (entry || numbered.has(draftKey(i)) || stops.has(i.id)) &&
      (await fyo.db.exists(i.schemaName, i.name))
    ) {
      const loaded = refused.size ? undefined : seen.get(i.id);
      const doc =
        loaded?.doc ??
        (await withPendingForeignRows(fyo, foreign, () =>
          loadProjected(fyo, i.schemaName, i.name)
        ));
      const refusal = entry ? await entryRefusal(doc) : null;
      if (refusal) {
        refused.set(i.id, refusal);
        continue;
      }
      const content = loaded?.content ?? approvalContent(doc, 'submit');
      const isMatch = contentMatches(i, content);
      const stop = stops.get(i.id) ?? null;
      if (isMatch && !stop && refused.size) untouched.add(draftKey(i));
      const unedited = !isMatch && (await notEdited(fyo, i, batch));
      const why = isMatch
        ? stop
        : whyStale(i, content, unedited) ??
          (unedited
            ? await leftCause(fyo, { ...i, ...batchTimes(batch) }, content)
            : null);
      if (why) causes.push({ schemaName: i.schemaName, name: i.name, ...why });
    }
    foreign.push(...rows);
  }
  return { refused, causes, untouched };
}

/** Issue 407: the documents it no longer covers for a known cause. */
export const outdatedIn = async (
  fyo: Fyo,
  batch: BatchRecord,
  items: BatchItem[]
) => (await refusedOrMoved(fyo, batch, items, new Map())).causes;

type GoodsLine = { batch?: string | null; isFreeItem?: unknown };
const goodsLineOf = (l: GoodsLine) => [l.batch || null, !!l.isFreeItem];

/** Issue 457: profit remittances of another year, or notified another day. */
async function otherRemittances(
  fyo: Fyo,
  items: BatchItem[]
): Promise<string[]> {
  const schemaName = ModelNameEnum.JournalEntry;
  const its = items.filter((i) => i.schemaName === schemaName);
  if (!its.length || !fyo.getField(schemaName, 'profitRemittanceYear'))
    return [];
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'profitRemittanceYear', 'remittanceNoticeDate'],
    filters: { name: ['in', its.map((i) => i.name)] },
  })) as Record<string, unknown>[];
  const now = new Map(rows.map((r) => [String(r.name), r]));
  // Read as the content reads it.
  const of = (e: Record<string, unknown> | undefined) => [
    e?.profitRemittanceYear ? String(e.profitRemittanceYear) : null,
    e?.remittanceNoticeDate ? calendarDateString(e.remittanceNoticeDate) : null,
  ];
  return its
    .filter(
      ({ name, snapshot }) =>
        canonical(of(documentContentOf(snapshot ?? {}))) !==
        canonical(of(now.get(name)))
    )
    .map((i) => i.name);
}

/** Issue 457: those whose lines name other batches, or other free goods. */
async function otherGoodsBatches(
  fyo: Fyo,
  schemaName: string,
  items: BatchItem[]
): Promise<string[]> {
  const its = items.filter((i) => i.schemaName === schemaName);
  if (!its.length) return [];
  const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    // Only a sale's lines can be free goods.
    fields: ['parent', 'batch', 'isFreeItem'].filter(
      (f) => f === 'parent' || fyo.getField(`${schemaName}Item`, f)
    ),
    filters: { parent: ['in', its.map((i) => i.name)] },
    orderBy: 'idx',
    order: 'asc',
  })) as (GoodsLine & { parent: string })[];
  const now = new Map<string, unknown[]>();
  for (const l of rows)
    now.set(l.parent, [...(now.get(l.parent) ?? []), goodsLineOf(l)]);
  return its.flatMap(({ name, snapshot }) => {
    const signed = documentContentOf(snapshot ?? {})?.items;
    const was = ((signed ?? []) as GoodsLine[]).map(goodsLineOf);
    return canonical(was) === canonical(now.get(name) ?? []) ? [] : [name];
  });
}

/**
 * The invoices with a series or number that the batch's content lacks, or
 * with another date printed on them than it has; issue 407: and US sales that
 * count otherwise as exempt from sales tax than it has; issue 457: and those
 * whose lines name other batches of the goods, or that were made from another
 * goods document, and profit remittances of another year or notice.
 */
async function numberedSince(
  fyo: Fyo,
  items: BatchItem[]
): Promise<Set<string>> {
  const out = new Set<string>();
  for (const name of await otherRemittances(fyo, items))
    out.add(draftKey({ schemaName: ModelNameEnum.JournalEntry, name }));
  for (const schemaName of [
    ModelNameEnum.PurchaseInvoice,
    ModelNameEnum.SalesInvoice,
  ] as string[]) {
    for (const name of await otherGoodsBatches(fyo, schemaName, items))
      out.add(draftKey({ schemaName, name }));
    // Only Vietnam's invoices have the numbers, only US sales the exemption.
    const fields = [
      'backReference',
      ...['invoiceSeries', 'invoiceNumber', 'invoiceDate'],
      ...['customerTaxExempt', 'exemptionCertificate'],
    ].filter((f) => fyo.getField(schemaName, f));
    if (!fields.length) continue;
    const signed = new Map(
      items
        .filter((i) => i.schemaName === schemaName)
        .map((i) => [i.name, documentContentOf(i.snapshot ?? {})])
    );
    if (!signed.size) continue;
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', ...fields],
      filters: { name: ['in', [...signed.keys()]] },
    })) as Record<string, unknown>[];
    for (const r of rows) {
      const its = signed.get(String(r.name));
      const isNumbered =
        !its?.invoiceSeries &&
        !its?.invoiceNumber &&
        (r.invoiceSeries || r.invoiceNumber);
      // Read as the content reads it.
      const day = calendarDateString(r.invoiceDate);
      const isExemptOther =
        canonical(exemptionIn(its)) !== canonical(exemptionIn(r));
      const isFromOther =
        (its?.backReference ?? null) !== (r.backReference || null);
      if (
        isNumbered ||
        (its?.invoiceDate ?? null) !== day ||
        isExemptOther ||
        isFromOther
      )
        out.add(draftKey({ schemaName, name: r.name }));
    }
  }
  return out;
}

/**
 * Lead's discard rule: each unposted item's state ('current', 'changed',
 * 'missing', …), projected in the batch's order as describeBatch does.
 * CANT_POST (issue 215): as approved, but posting would refuse it now.
 */
export async function batchItemStates(
  fyo: Fyo,
  batchId: string
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  // #21: projected with the earlier items' foreign rows and stock entries.
  const projection: Projection = {
    returns: [],
    foreign: [],
    stock: [],
    refused: new Map(),
  };
  for (const i of await getBatchItems(fyo, batchId)) {
    if (i.consumedAt) continue;
    out.set(i.id, await itemState(fyo, i, projection));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Decide (approver surface only)                                      */
/* ------------------------------------------------------------------ */

/** Issue 378: one decision is one request (models/requestReads.ts). */
export function decideBatch(
  ...args: Parameters<typeof decideBatchNow>
): Promise<{ batch: BatchRecord; replayed: boolean }> {
  return inOneRequest(args[0], () => decideBatchNow(...args));
}

async function decideBatchNow(
  fyo: Fyo,
  id: string,
  input: {
    decision: Decision;
    approverId: string;
    approverKind: ApproverKind;
    reason: string;
  },
  token: string,
  // #95: `owner` (the company's approver key) or a named approver's APC id.
  credential = 'owner',
  // Issue 360: what their passkey signed of it (passkeyDecisions.ts).
  passkey: PasskeyColumns = NO_PASSKEY_COLUMNS,
  // Issue 414: the browser (SIB-…) of whoever signed in with a password.
  approverDevice: string | null = null
): Promise<{ batch: BatchRecord; replayed: boolean }> {
  assertApproverCompany(fyo);
  // #95 S3-1: the sign-in still live now, at the head of the queue.
  await assertCredentialLive(fyo, credential, approverDevice);
  const batch = await getBatch(fyo, id);
  if (!batch)
    throw new AgentToolError(
      'NOT_FOUND',
      `Approval batch "${id}" does not exist`,
      { field: 'id' }
    );

  const target: BatchStatus =
    input.decision === 'approve' ? 'approved' : 'rejected';
  // #21 (pos decision 2): a till session is decided by a Human only; there
  // is no Delegate class for tills.
  if (batch.supersededBy) {
    throw new AgentToolError(
      'CONFLICT',
      `Approval batch ${id} was superseded by ${batch.supersededBy}${
        batch.till
          ? ` (till session ${batch.till.session} requested again)`
          : ''
      }; decide ${batch.supersededBy} instead. Nothing was decided.`,
      { field: 'id', reason: 'SUPERSEDED', supersededBy: batch.supersededBy }
    );
  }
  if (batch.till && input.approverKind !== 'human') {
    throw new AgentToolError(
      'FORBIDDEN',
      `Approval batch ${id} is till session ${batch.till.session}'s: only a Human decides a till session. Nothing was decided.`,
      { field: 'approverKind', reason: 'TILL_HUMAN_ONLY' }
    );
  }
  if (batch.status !== 'pending') {
    if (
      batch.status === target &&
      batch.approverId === input.approverId &&
      batch.approverKind === input.approverKind &&
      batch.decisionReason === input.reason
    ) {
      return { batch, replayed: true };
    }
    throw await alreadyDecided(fyo, 'Approval batch', id, batch, credential);
  }
  // #95 (lead r93 answer 5): the owner key's Human name, once set.
  await assertDeciderName(fyo, credential, input);

  const items = await getBatchItems(fyo, id);
  const problem = await batchProblem(batch, items);
  if (problem) {
    throw new AgentToolError(
      'APPROVAL_INVALID',
      `Approval batch ${id} cannot be decided: ${problem}. Nothing was decided.`,
      {
        field: 'id',
      }
    );
  }

  // Issue 359: rejecting works for everybody who may decide, and while the
  // rules can't be trusted; approving doesn't.
  const rules =
    target === 'approved' ? await rulesInForce(fyo) : await trustedRules(fyo);
  if (rules) assertSignInKnown(rules, credential);

  // Issue 325: what its sales are priced by changed since they were made.
  const paid: PricePaid[] = [];
  if (target === 'approved') {
    // Issue 383: nor a draft as a person rejected it, by a Delegate.
    const now = {
      ...batch,
      approverKind: input.approverKind,
      approverCredential: credential,
      decidedAt: new Date().toISOString(),
    };
    const rejections = await rejectionsIn(
      fyo,
      items,
      now,
      input.approverKind === 'human'
    );
    await assertDraftApprovable(
      fyo,
      id,
      items.flatMap((i) =>
        rejections.has(i.id)
          ? [
              {
                of: i,
                now: batchDecision(now, i),
                rejections: rejections.get(i.id)!,
              },
            ]
          : []
      )
    );
    // Task gb1 (os1 FU 1): nor a batch holding a document that doesn't
    // balance as it would post (as at request); its snapshots hash, above.
    const unbalanced = items.flatMap((i) => {
      const off = journalImbalance(i.snapshot);
      return off ? [{ schemaName: i.schemaName, name: i.name, ...off }] : [];
    });
    if (unbalanced.length)
      throw unbalancedAtDecision(
        `Approval batch ${id}`,
        unbalanced,
        items.length
      );
    // Spike 08 r3 (#35): nothing dated in a closed period can be approved.
    for (const i of items) await assertPeriodOpenFor(fyo, i.snapshot, 'id');
    // Core-task r9: nor anything posting to a disabled account.
    const earlier = new Set<string>();
    const returns: Invoice[] = [];
    for (const i of items) {
      const doc = await loadProjected(fyo, i.schemaName, i.name, 'id', returns);
      planReturn(returns, doc);
      if (!doc.submitted && !doc.cancelled) {
        // Issue 254: nor an invoice posting would refuse, as at the request.
        // First: the checks below read its posting.
        await assertInvoiceApprovable(doc, `Approval batch ${id}`, earlier);
        earlier.add(draftKey(i));
        // Task lp1 (#179): nor a return of a sale that redeemed points.
        assertRedeemedReturnNotApproved(doc, `Approval batch ${id}`, true);
        // Issue 192: nor a return that gives back more than was paid.
        await assertOverReturnNotApproved(doc, `Approval batch ${id}`, true);
        // Core r117: nor anything inside a closed partnership year.
        await assertPartnersYearOpenFor(
          doc,
          i.snapshot,
          'submit',
          'id',
          'approve'
        );
        await assertAccountsEnabledFor(doc, 'id');
        // core2 r183: nor an older Vietnamese draft on the other side's VAT
        // template, in the owner's words.
        await assertVatSideApprovable(doc, 'id');
        // Issue 245 round 3: nor a payment holding money finer than the
        // company currency.
        await assertPaymentExactApprovable(doc, `Approval batch ${id}`, true);
      }
    }
    // Task lp1 (follow-ups 28, 29): nor what takes more than its invoice
    // owes, each after the ones before it, as posting reaches it.
    const settles: PendingOutstanding = new Map();
    const settling: Projection = { returns: [], foreign: [], stock: [] };
    for (const i of items) {
      const doc = await projected(fyo, settling, () =>
        loadProjected(fyo, i.schemaName, i.name, 'id', settling.returns)
      );
      if (doc.submitted || doc.cancelled) continue;
      // Issue 288: a refund in the batch takes what its return will come to.
      planReturn(settling.returns, doc);
      const settled = await projected(fyo, settling, () =>
        settledRefusal(fyo, doc, settles)
      );
      if (settled)
        throw settledAtDecision(
          doc,
          settled,
          `Approval batch ${id}`,
          items.length
        );
      await countSettled(fyo, doc, settles);
      settling.foreign.push(...pendingForeignRowsOf(fyo, i.snapshot));
    }
    const notCurrent: NotCurrentItem[] = [];
    // Issue 273: another return of the sale posted, or was cancelled, since.
    let returnsMoved: ReturnsMoved | null = null;
    const projection: Projection = {
      returns: [],
      foreign: [],
      stock: [],
      decide: `Approval batch ${id}`,
    };
    // Issue 407: nor a sale whose request noted another exemption of its
    // customer; and with one that its customer doesn't have, only a person.
    const stops = new Map(
      (await stoppedFor(fyo, batch, items)).map((i) => [i.id, i.why])
    );
    if (!stops.size)
      await assertExemptionSeen(fyo, id, input.approverKind, items);
    for (const i of items) {
      const state = await itemState(fyo, i, projection);
      const stop = stops.get(i.id);
      if (state === 'current' && stop) {
        notCurrent.push({
          schemaName: i.schemaName,
          name: i.name,
          status: 'changed',
          ...whyFields(stop),
        });
      } else if (state !== 'current') {
        // r184 (verify r138 S3-1): name the e-invoice block that moved, as
        // the single approval's decision does.
        const doc =
          state === 'changed'
            ? await loadProjected(fyo, i.schemaName, i.name)
            : null;
        const moved = doc
          ? signedEInvoiceChanges(
              i.snapshot,
              documentContentOf(approvalContent(doc, 'submit'))?.einvoice
            )
          : [];
        if (doc)
          returnsMoved ??= await returnsMovedSince(doc, batch.requestedAt);
        const direction =
          doc && directionCorrected(i, approvalContent(doc, 'submit'));
        notCurrent.push({
          schemaName: i.schemaName,
          name: i.name,
          status: state,
          ...(moved.length ? { einvoiceMoved: moved } : {}),
          ...(direction ? { directionCorrected: direction } : {}),
        });
      } else {
        // #86 (lead r165): nor one whose pricing or loyalty redemption
        // posting would refuse (APPROVAL_STALE there too).
        const drift = await itemPricingChanged(fyo, batch, i, paid);
        if (drift) notCurrent.push(drift);
        // core r125b (#118): nor a year-end close posting would refuse.
        const closing = await itemClosingStale(fyo, i, items);
        if (closing) notCurrent.push(closeOutOfDate(i, closing));
        // task g113 (d113 FU 3, lead's decision): nor an income
        // distribution posting would refuse (DISTRIBUTION_STALE).
        const dist = await itemDistributionStale(fyo, i);
        if (dist) notCurrent.push(distributionOutOfDate(i, dist));
      }
    }
    // Issue 354: the causes the page names. Words only: it is refused as
    // before, so what goes wrong here is no other refusal.
    if (!returnsMoved && notCurrent.some((n) => n.status === 'changed')) {
      const { causes } = await refusedOrMoved(
        fyo,
        batch,
        items,
        new Map()
      ).catch(() => ({
        causes: [] as Awaited<ReturnType<typeof refusedOrMoved>>['causes'],
      }));
      for (const n of notCurrent) {
        const its = causes.find((c) => draftKey(c) === draftKey(n));
        if (its && !n.einvoiceMoved && !n.directionCorrected)
          Object.assign(n, whyFields(its));
      }
    }
    // Issue 327: a till's coupon with too few uses left has its own way out:
    // asking again doesn't help, its limit does.
    const couponsShort = batch.till
      ? await couponsShortOf(fyo, batch.till.session)
      : [];
    const couponWords = couponsShort.map(couponShortWords).join(' ');
    const proofWords = noProofWords(notCurrent);
    if (
      couponsShort.length &&
      notCurrent.every((n) => onlyCouponsShort(n, couponsShort))
    )
      throw new AgentToolError(
        'APPROVAL_STALE',
        `Approval batch ${id} can't be approved. ${couponWords} Nothing was approved.`,
        { field: 'id', couponsShort }
      );
    if (notCurrent.length) {
      // core r125c (#118; Product/UX's S3 on r125): a stale close in its own
      // sentence, as a single approval's (W3); the documents that changed
      // still in "N of M … no longer match".
      const closes = notCurrent.filter((n) => n.closingStale);
      const others = notCurrent.filter((n) => !n.closingStale);
      // task g113: a distribution out of date: its way out is a redraft.
      const dists = others.filter((n) => n.distributionStale);
      const otherWords = others.length
        ? `${others.length} of ${
            items.length
          } documents no longer match what was requested (${others
            .slice(0, 5)
            .map(
              (n) =>
                `${n.schemaName} ${n.name}: ${
                  n.staleCause
                    ? staleCauseWords(
                        n.staleCause,
                        n.staleDates,
                        n.staleExemption,
                        n.staleCustomer,
                        n.staleLeft,
                        n.staleRest
                      )
                    : n.status
                }${n.pricingDrift ? ` (${n.pricingDrift.join('; ')})` : ''}${
                  n.einvoiceMoved
                    ? ` (what its e-invoice prints moved: ${einvoiceMovedWords(
                        n.einvoiceMoved
                      )})`
                    : ''
                }${
                  n.directionCorrected
                    ? ` (${directionCorrectedSentence(
                        n.directionCorrected
                      ).trim()})`
                    : ''
                }${n.distributionStale ? ` (${n.distributionStale.why})` : ''}`
            )
            .join(', ')}${others.length > 5 ? ', …' : ''})`
        : '';
      const closeNames = closes.map((n) => n.name).join(', ');
      // core2 r167 (core-verify r97 S4-2 on core r125c; Product/UX
      // words-core2-r167 Q2): a Vietnamese close is several drafts.
      const vnOthers = closes.some((n) => n.closingStale?.facts)
        ? ` and ${VN_OTHER_CLOSING_DRAFTS}`
        : '';
      // core2 r171 (core-dev's S4 on r170c; Product/UX
      // words-core2-r171): a year start read stale for its result says so
      // as posting does, and the way out names every pending approval.
      const forResult = closes.filter(
        (n) => n.closingStale!.otherEntry?.entry === 'result'
      );
      // core2 r171/r174 (Product/UX words-core2-r171, -r174): a Vietnamese
      // close names every approval to reject, the batch first, then the
      // close's single approvals oldest first; one template even with none.
      const pendingIds = [
        ...new Set(
          closes.flatMap((n) =>
            (n.closingStale!.closeApprovals ?? []).map((c) => c.id)
          )
        ),
      ];
      // core2 r171b (Product/UX words-core2-r171b): the batch's other
      // documents go with it; say so, and that the agent asks again.
      const vnTail = async () => {
        const otherDocs = await batchNonClosingCount(fyo, items);
        return otherDocs === 0
          ? ', for your approval.'
          : `. Rejecting the batch also rejects its ${
              otherDocs === 1
                ? 'other document; the agent asks for it'
                : `${otherDocs} other documents; the agent asks for them`
            } again with the new close, in a new batch for your approval.`;
      };
      const reasons = `Approval batch ${id} can't be approved. ${closes
        .map((n) =>
          n.closingStale!.otherEntry?.entry === 'result'
            ? `Year-end close ${n.name} won't post. It moves the result of ${
                n.closingStale!.otherEntry.name
              }, which is out of date: ${n.closingStale!.since}.`
            : `Year-end close ${n.name} can't be posted: ${
                n.closingStale!.since
              }.`
        )
        .join(' ')}${
        otherWords ? ` ${otherWords}.` : ''
      } Nothing was approved.`;
      const rejectList = `Reject batch ${andList([id, ...pendingIds])}`;
      if (forResult.length)
        throw new AgentToolError(
          'APPROVAL_STALE',
          `${reasons} ${rejectList}, and the agent discards the year's closing drafts, ${closeNames} too, and drafts the close again${await vnTail()}`,
          { field: 'id', notCurrent }
        );
      // core2 r174 (words-core2-r174 Q2): r167's tail, the instruction
      // naming every approval to reject.
      if (vnOthers)
        throw new AgentToolError(
          'APPROVAL_STALE',
          `${reasons} ${rejectList}, and the agent discards ${closeNames}${vnOthers} and drafts the close again${await vnTail()}`,
          { field: 'id', notCurrent }
        );
      throw new AgentToolError(
        'APPROVAL_STALE',
        closes.length
          ? `${reasons} Once batch ${id} is rejected, the agent discards ${closeNames}${
              // Task lp1 (vn9 follow-up 1): nothing replaces a household's
              // year start; the batch's other documents are asked for again.
              closes.every((n) => notDraftedAgain(n.closingStale!))
                ? items.length > closes.length
                  ? ' and requests a new batch with the rest'
                  : ''
                : ` and drafts the close again${
                    others.length ? ', then requests a new batch' : ''
                  }`
            }.`
          : `Approval batch ${id}: ${otherWords}.${returnsMovedSentence(
              returnsMoved
            )} Nothing was approved; ${
              batch.till
                ? `the cashier requests till session ${batch.till.session}'s batch again (closing).`
                : dists.length
                ? `the agent discards ${dists.map((n) => n.name).join(', ')}${
                    dists.every((n) => n.distributionStale!.kind === 'changed')
                      ? ", drafts the year's distribution again"
                      : ''
                  } and requests a new batch.`
                : 'the agent must request a new batch.'
            }${couponWords && ` ${couponWords}`}${
              proofWords && ` ${proofWords}`
            }`,
        {
          field: 'id',
          notCurrent,
          documents: items.length,
          ...(couponsShort.length ? { couponsShort } : {}),
        }
      );
    }
  }

  const under = rulesOfDecision(target === 'approved' ? rules : null);
  const given = target === 'approved' ? passkey : NO_PASSKEY_COLUMNS;
  // A no is never dated before a yes that it takes back (lastDecision.ts).
  const clock = new Date().toISOString();
  const dated =
    target === 'rejected'
      ? await timeOfNo(
          fyo,
          'submit',
          (await getBatchItems(fyo, batch.id)).map(docOfItem)
        )
      : null;
  const decidedAt = dated?.decidedAt ?? clock;
  const deciding: BatchRecord = {
    ...batch,
    status: target,
    approverId: input.approverId,
    approverKind: input.approverKind,
    decisionReason: input.reason,
    decidedAt,
    // #95: stored for a named approver only; the owner key's decision
    // signs byte for byte as before (batch-1/2/3).
    approverCredential: credential === 'owner' ? null : credential,
    approverDevice,
    ...under,
    ...given,
  };

  // Issue 359: by somebody that every rule that applies asks for, for all of
  // its documents, with the amounts and postings that are signed; and with a
  // passkey (issue 360).
  if (target === 'approved' && rules)
    assertMeetsRules(
      fyo,
      await judge(fyo, rules, items.map(asAskedFor(fyo))),
      {
        approverKind: input.approverKind,
        approverCredential: deciding.approverCredential,
        signed: await signedOnDevice(fyo, rules, deciding),
      },
      id
    );

  // #11: the drafter approving their own UI batch.
  const selfApproved = await selfApprovalOf(
    fyo,
    batch,
    input,
    credential,
    (await getBatchItems(fyo, batch.id)).map(docOfItem)
  );

  const signed: BatchRecord = { ...deciding, selfApproved };
  const decided = await withDbTransaction(fyo, async () => {
    await updateRow(fyo, AGENT_APPROVAL_BATCH, id, {
      status: target,
      approverId: input.approverId,
      approverKind: input.approverKind,
      decisionReason: input.reason,
      decidedAt,
      signature: sign(token, signed),
      keyId: keyIdFor(token),
      approverCredential: signed.approverCredential,
      approverDevice,
      ...under,
      ...given,
      ...(selfApproved ? { selfApproved: true } : {}),
    });
    // The clock is behind the approval's time: the computer's own is kept.
    if (dated?.isMoved)
      await recordApproverAction(fyo, {
        action: 'reject_clock_behind',
        approverId: input.approverId,
        approverKind: input.approverKind,
        reason: input.reason,
        detail: { batch: id, name: id, decidedAt, clock },
      });
    const row = (await getBatch(fyo, id))!;
    await syncTillSessionStatus(fyo, row);
    // Issue 259: kept only if all of it posts, tried with this very approval.
    if (target === 'approved')
      await assertApprovedBatchPosts(fyo, batch, items);
    if (paid.length)
      await recordPricesPaid(fyo, batch, 'APPROVED', groupPaid(fyo, paid));
    return row;
  });
  return { batch: decided, replayed: false };
}

/* ------------------------------------------------------------------ */
/* The check behind the posting gate                                   */
/* ------------------------------------------------------------------ */

/**
 * The unconsumed item of an approved, verified batch that allows posting
 * the draft whose approval content hashes to `currentHash`, or null.
 * `pending` lists batches that would allow it once approved (for the
 * refusal message).
 */
/**
 * agent-dev N1/N3: the draft's stored rows are as at the request (its
 * sourceHash), so it wasn't edited; null when the item has no rows hash.
 */
export async function rowsUnchanged(
  fyo: Fyo,
  item: Pick<BatchItem, 'schemaName' | 'name' | 'sourceHash'>
): Promise<boolean> {
  const { schemaName, name, sourceHash } = item;
  if (!sourceHash) return false;
  const now = await sourceHashOf(fyo, schemaName, name);
  if (now === null || now === sourceHash) return now !== null;
  return (await olderSourceHashesOf(fyo, schemaName, name)).includes(
    sourceHash
  );
}

/**
 * As `rowsUnchanged`, for the words of a refusal only. A batch from before a
 * version that gave its documents new columns has a hash that no longer comes
 * out: there it goes by when the draft was last saved, as a single approval.
 */
const notEdited = async (
  fyo: Fyo,
  i: Pick<BatchItem, 'schemaName' | 'name' | 'sourceHash'>,
  batch: Pick<BatchRecord, 'requestedAt'>
) =>
  (await rowsUnchanged(fyo, i)) ||
  savedBefore(fyo, i.schemaName, i.name, batch.requestedAt);

/** What an item posts; one stored before batches had previews has none. */
const itemPosting = async (fyo: Fyo, i: BatchItem) =>
  i.posting ?? postingOf(await loadProjected(fyo, i.schemaName, i.name));

const judgedItem = (
  i: Pick<BatchItem, 'schemaName' | 'name' | 'snapshot'>,
  posting: Judged['posting'],
  asked: Judged['asked'] = null
): Judged => ({
  schemaName: i.schemaName,
  name: i.name,
  action: 'submit',
  content: i.snapshot,
  posting,
  asked,
});

const askedOf = (i: BatchItem) => ({ at: i.requestedAt ?? '', id: i.id });
const docOfItem = (i: BatchItem) => ({
  schemaName: i.schemaName,
  name: i.name,
});

/** Issue 359: a stored document of a batch, as the rules judge it. */
const asAskedFor = (fyo: Fyo) => (i: BatchItem) =>
  judgedItem(i, () => itemPosting(fyo, i), askedOf(i));

/** The first line where a stock document's signed `posting` moved. */
function snapshotPostingDifference(
  fyo: Fyo,
  approved: Record<string, unknown>,
  now: Record<string, unknown>
): ReturnType<typeof postingDifference> {
  const lines = (c: Record<string, unknown>): PostingLine[] | null =>
    Array.isArray(c.posting)
      ? (c.posting as Record<string, unknown>[]).map((l) => ({
          account: String(l.account ?? ''),
          party: (l.party as string) || null,
          debit: String(l.debit ?? '0'),
          credit: String(l.credit ?? '0'),
        }))
      : null;
  const a = lines(approved);
  const b = lines(now);
  if (!a || !b) return null;
  return postingDifference(a, b, (x) => fyo.format(fyo.pesa(x), 'Currency'));
}

/**
 * verify r139 S4 (agent r185): the batch whose submit is posting now, so the
 * gate's refusal names it, not the document's first stale batch. Set by
 * submit_batch around each post; read for the refusal words, and for which of
 * several valid batches is used (what the gate allows doesn't change).
 */
const submitting = new AsyncLocalStorage<string>();

export function runInBatch<T>(batchId: string, fn: () => Promise<T>) {
  return submitting.run(batchId, fn);
}

export function currentSubmittingBatch(): string | null {
  return submitting.getStore() ?? null;
}

/** The till session whose batch, approved by a person, is posting now. */
export async function tillSessionPosting(fyo: Fyo): Promise<string | null> {
  const id = currentSubmittingBatch();
  const batch = id ? await getBatch(fyo, id) : null;
  return batch?.status === 'approved' && batch.approverKind === 'human'
    ? batch.till?.session ?? null
    : null;
}

export async function findBatchItemFor(
  fyo: Fyo,
  args: {
    schemaName: string;
    name: string;
    /** The draft's approval content as it would post now. */
    currentContent: Record<string, unknown>;
    /**
     * #21 (lead r11 item 7): what the draft posts now (postingOf). An item
     * with a preview (v: 2) is used only if they are equal; one that
     * differs is skipped and reported in `postsDifferently`.
     */
    postingNow?: () => Promise<PostingLine[]>;
    /** #21 (lead r11 C1): only items of this batch (a till session's current one). */
    batchId?: string;
    refusedByRules?: RefusedByRules;
  }
): Promise<{
  /** Issue 359: approved, but not as the approval rules ask. */
  rulesNotMet: AgentToolError | null;
  /** Issue 383: approved, but a later rejection counts. */
  overruled: AgentToolError | null;
  item: BatchItem | null;
  pending: string[];
  invalid: string[];
  /**
   * #87 (lead r164): approved batches whose signature today's key can't
   * check (decided with an earlier key, or none recorded): they post
   * nothing and are approved again.
   */
  uncheckable: { batchId: string; check: SignatureCheck }[];
  stale: string[];
  lapsed: string[];
  /** #95: those of `lapsed` whose named approver was revoked before posting. */
  approverRevoked: string[];
  /** Issue 414: those whose approver's browser or long key the owner ended. */
  wayEnded: { id: string; code: string }[];
  /** Issue 414: approved by somebody whom the owner has to confirm first. */
  waiting: { id: string; waits: WaitsForOwner }[];
  /** Issue 365: approved with a sign-in that the owner's key didn't sign. */
  unverified: UnverifiedLapse[];
  /** Task lp1 (#182): those lapsed because the approver key was replaced. */
  keyReplaced: string[];
  postsDifferently: {
    batchId: string;
    difference: NonNullable<ReturnType<typeof postingDifference>>;
  }[];
  /**
   * agent-dev N1: stale items whose stored rows are as requested (the
   * draft wasn't edited): what it posts moved, e.g. a stock cost after an
   * earlier document of the batch, or another posting of the item.
   */
  redated: { batchId: string; why: StaleWhy }[];
  /** Issue 407: only the customer's own exemption changed since. */
  remarked: { batch: BatchRecord; item: BatchItem; why: StaleWhy }[];
  unedited: {
    batchId: string;
    difference: ReturnType<typeof postingDifference>;
    /** r184 (verify r138 S3-1): the e-invoice block paths that moved. */
    einvoiceMoved: string[];
    directionCorrected: DirectionCorrected | null;
    /** Beside its reason: that it posts other amounts too, in words. */
    also: string;
  }[];
}> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ITEM_FIELDS,
    filters: { referenceType: args.schemaName, referenceName: args.name },
  })) as Record<string, unknown>[];
  const pending: string[] = [];
  const invalid: string[] = [];
  const uncheckableBatches: { batchId: string; check: SignatureCheck }[] = [];
  const stale: string[] = [];
  const lapsed: string[] = [];
  const approverRevoked: string[] = [];
  const wayEnded: { id: string; code: string }[] = [];
  const waiting: { id: string; waits: WaitsForOwner }[] = [];
  const unverified: UnverifiedLapse[] = [];
  const keyReplaced: string[] = [];
  const postsDifferently: {
    batchId: string;
    difference: NonNullable<ReturnType<typeof postingDifference>>;
  }[] = [];
  const redated: { batchId: string; why: StaleWhy }[] = [];
  const remarked: { batch: BatchRecord; item: BatchItem; why: StaleWhy }[] = [];
  const unedited: {
    batchId: string;
    difference: ReturnType<typeof postingDifference>;
    einvoiceMoved: string[];
    directionCorrected: DirectionCorrected | null;
    /** Issue 354: why, when the contents prove it. */
    why: StaleWhy | null;
    /** Beside that: that it posts other amounts too, in words. */
    also: string;
  }[] = [];
  let now: PostingLine[] | null = null;
  let rulesNotMet: AgentToolError | null = null;
  let overruled: AgentToolError | null = null;
  if (!rows.length)
    return {
      rulesNotMet,
      overruled,
      item: null,
      pending,
      invalid,
      uncheckable: uncheckableBatches,
      stale,
      lapsed,
      approverRevoked,
      wayEnded,
      waiting,
      unverified,
      keyReplaced,
      postsDifferently,
      unedited,
      redated,
      remarked,
    };

  const token = requireApproverToken(fyo);
  // #11: only batches of this posting's origin (selfApproval.ts).
  const origin = currentOrigin();
  let rejections: Awaited<ReturnType<typeof rejectionsOf>> | null = null;
  // v0.4.100 (core-dev, 0442): the batch that is posting uses its own item, if
  // that one is valid. Which are valid doesn't change.
  const posting = currentSubmittingBatch();
  const notOwn = (i: BatchItem) => Number(i.batch !== posting);
  for (const item of rows
    .map(rowToItem)
    .sort((a, b) => notOwn(a) - notOwn(b) || a.id.localeCompare(b.id))) {
    if (item.consumedAt) continue;
    if (args.batchId && item.batch !== args.batchId) continue;
    const batch = await getBatch(fyo, item.batch);
    if (!batch || batch.status === 'rejected') continue;
    if (originOf(batch) !== origin) continue;
    // Lead's discard rule: a lapsed batch posts nothing.
    // #95 S3-1 (lead): decided with a sign-in revoked since: as a revoke
    // lapse, whether or not one was recorded. Issue 365: or with one that the
    // owner's key didn't sign.
    const lapse = await lapseNow(fyo, batch);
    if (lapse) {
      lapsed.push(batch.id);
      if (lapse.code === APPROVER_REVOKED) approverRevoked.push(batch.id);
      if (isWayEnded(lapse.code))
        wayEnded.push({ id: batch.id, code: lapse.code });
      if (lapse.code === APPROVER_SIGN_IN_UNVERIFIED)
        unverified.push({ id: batch.id, words: lapse.message });
      if (lapse.code === 'APPROVER_KEY_REPLACED') keyReplaced.push(batch.id);
      // Issue 268: withdrawn by a person; it says who may decide now.
      if (lapse.code === WITHDRAWN)
        overruled ??= await withdrawnError(
          fyo,
          {
            ...{ schemaName: args.schemaName, name: args.name },
            action: 'submit',
          },
          batch.id,
          { field: 'name', batchId: batch.id }
        );
      continue;
    }
    if (!contentMatches(item, args.currentContent)) {
      // In a batch, but for other content: the draft changed since.
      stale.push(batch.id);
      // agent-dev N1: or its rows didn't, and what it posts moved.
      if (await notEdited(fyo, item, batch)) {
        const { schemaName, posting } = item;
        const { status } = batch;
        const isCoverage = coversMoreNow(
          whyStale(item, args.currentContent, true)
        );
        unedited.push({
          also: isCoverage
            ? await alsoMoved(
                fyo,
                { schemaName, posting: posting ?? null, status },
                args.postingNow
              )
            : '',
          batchId: batch.id,
          difference: snapshotPostingDifference(
            fyo,
            item.snapshot,
            args.currentContent
          ),
          einvoiceMoved: signedEInvoiceChanges(
            item.snapshot,
            documentContentOf(args.currentContent)?.einvoice
          ),
          directionCorrected: directionCorrected(item, args.currentContent),
          why:
            whyStale(item, args.currentContent, true) ??
            (await batchReturnCause(
              fyo,
              { snapshot: item.snapshot, requestedAt: batch.requestedAt },
              args.currentContent,
              (await getBatchItems(fyo, batch.id))
                .filter((i) => i.id !== item.id && !i.consumedAt)
                .map((i) => i.snapshot)
            )) ??
            (await leftCause(
              fyo,
              { ...item, ...batchTimes(batch) },
              args.currentContent
            )),
        });
      } else {
        // Saved since: which came first, the request or the date (issue 407:
        // or the exemption), isn't known.
        const why = whyStale(item, args.currentContent, false);
        if (why?.dates || why?.exemption)
          redated.push({ batchId: batch.id, why });
      }
      continue;
    }
    const [asked] = askedIn(batch, [item]);
    const stop = await stopAtPosting(fyo, asked);
    if (stop) {
      stale.push(batch.id);
      remarked.push({ batch, item, why: stop });
      continue;
    }
    if (batch.status === 'pending') {
      pending.push(batch.id);
      continue;
    }
    const check = await batchCheckOf(fyo, token, batch);
    const integrity = await storedBatchProblem(fyo, batch);
    if (check && uncheckable(check) && !integrity) {
      uncheckableBatches.push({ batchId: batch.id, check });
      continue;
    }
    if (check !== 'valid' || integrity) {
      invalid.push(batch.id);
      continue;
    }
    // Issue 383: nor when the document was rejected later, alone or in a batch.
    const { schemaName, name } = args;
    rejections ??= await rejectionsOf(fyo, {
      schemaName,
      name,
      action: 'submit',
    });
    const approved = batchDecision(batch, item);
    // submit_batch has looked for drafts made again already, for all of them.
    const submitting = currentSubmittingBatch() === batch.id;
    const against = submitting
      ? rejections
      : await rejectionsAgainst(fyo, approved, rejections);
    const over = overruledBy(approved, against);
    if (over) {
      overruled ??= await takenBackError(
        fyo,
        { schemaName, name },
        approved,
        over,
        against,
        {
          field: 'name',
          schemaName,
          documentName: name,
          action: 'submit',
          batchId: batch.id,
        },
        origin === 'approver'
      );
      continue;
    }
    // Nor by itself, when a journal entry of its batch was: they can belong
    // together. submit_batch looks once, before it posts.
    const blocked = submitting ? null : await blockedBatch(fyo, batch);
    if (blocked) {
      overruled ??= blocked;
      continue;
    }
    const waits = await waitsForOwner(fyo, batch);
    if (waits) {
      waiting.push({ id: batch.id, waits });
      continue;
    }
    await assertSelfApprovalAllowed(
      fyo,
      batch,
      {
        field: 'name',
        schemaName: args.schemaName,
        documentName: args.name,
        batchId: batch.id,
      },
      [{ schemaName: args.schemaName, name: args.name }]
    );
    const refused =
      (await args.refusedByRules?.(batch, askedOf(item))) ??
      (await leftOutRefusal(fyo, batch.id, batch.approverKind, [item], true));
    if (refused) {
      rulesNotMet ??= refused;
      continue;
    }
    // #21 (lead r11 item 7): after the lapse (agent-dev's discard rule),
    // the preview: an item whose document posts differently now is skipped.
    if (item.posting && args.postingNow) {
      now ??= await args.postingNow();
      const difference = postingDifference(item.posting, now, (a) =>
        fyo.format(fyo.pesa(a), 'Currency')
      );
      if (difference) {
        postsDifferently.push({ batchId: batch.id, difference });
        continue;
      }
    }
    // Issue 425: the same amounts, but the file would need a newer version.
    const rest = await goodsBackSinceStop(fyo, {
      ...{ ...asked, isPosting: true },
    });
    if (rest) {
      stale.push(batch.id);
      remarked.push({ batch, item, why: rest });
      continue;
    }
    return {
      rulesNotMet,
      overruled,
      item,
      pending,
      invalid,
      uncheckable: uncheckableBatches,
      stale,
      lapsed,
      approverRevoked,
      wayEnded,
      waiting,
      unverified,
      keyReplaced,
      postsDifferently,
      unedited,
      redated,
      remarked,
    };
  }
  return {
    rulesNotMet,
    overruled,
    item: null,
    pending,
    invalid,
    uncheckable: uncheckableBatches,
    stale,
    lapsed,
    approverRevoked,
    wayEnded,
    waiting,
    unverified,
    keyReplaced,
    postsDifferently,
    unedited,
    redated,
    remarked,
  };
}

export async function getBatchItem(
  fyo: Fyo,
  id: string
): Promise<BatchItem | null> {
  if (
    !BATCH_ITEM_ID.test(id) ||
    !(await fyo.db.exists(AGENT_APPROVAL_BATCH_ITEM, id))
  )
    return null;
  return rowToItem(
    (await fyo.db.get(AGENT_APPROVAL_BATCH_ITEM, id)) as Record<string, unknown>
  );
}

export async function markItemConsumed(
  fyo: Fyo,
  id: string,
  by: { agentId: string; key: string }
) {
  const item = await getBatchItem(fyo, id);
  if (!item || item.consumedAt) return;
  await updateRow(fyo, AGENT_APPROVAL_BATCH_ITEM, id, {
    consumedAt: new Date().toISOString(),
    consumedBy: by.agentId,
    consumedByKey: by.key,
  });
  // #21: a till session is posted once its batch is.
  const batch = await getBatch(fyo, item.batch);
  if (batch?.till) await syncTillSessionStatus(fyo, batch);
}

/**
 * Mark the approval a posting used as consumed: a single approval
 * (APR-…) or a batch item (APB-…-nnnnn).
 */
export async function consumeApprovalRef(
  fyo: Fyo,
  ref: string,
  by: { agentId: string; key: string }
) {
  if (BATCH_ITEM_ID.test(ref)) return markItemConsumed(fyo, ref, by);
  return markConsumed(fyo, ref, by);
}

/**
 * Issue 457: how to tell the approval that a document POSTED under, or was
 * cancelled under. One from before v0.4.90 lacks what is signed since, so it is
 * compared without that; but only when no approved request covers the
 * document as it is now. Such a one is it, whoever used it, and an older one
 * that lies there unused never posted this.
 */
export async function matchesOfPosted(
  fyo: Fyo,
  doc: Doc,
  action: ApprovalAction
): Promise<typeof contentMatches> {
  const content = approvalContent(doc, action);
  if (!hasFieldsSince(documentContentOf(content))) return contentMatches;
  const { schemaName } = doc;
  const name = String(doc.name);
  const singles = await listApprovalRecords(fyo, { schemaName, name, action });
  if (
    singles.some((a) => a.status === 'approved' && contentMatches(a, content))
  )
    return contentMatches;
  if (action !== 'submit') return postedContentMatches;
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ITEM_FIELDS,
    filters: { referenceType: schemaName, referenceName: name },
  })) as Record<string, unknown>[];
  for (const item of rows.map(rowToItem))
    if (
      contentMatches(item, content) &&
      (await getBatch(fyo, item.batch))?.status === 'approved'
    )
      return contentMatches;
  return postedContentMatches;
}

/** The batch item a previous call with idempotency key `key` posted `content` with. */
export async function batchItemForPosted(
  fyo: Fyo,
  args: {
    schemaName: string;
    name: string;
    content: Record<string, unknown>;
    key: string;
    /** Issue 457: of matchesOfPosted. */
    matches?: typeof contentMatches;
  }
): Promise<BatchItem | null> {
  const { matches = contentMatches } = args;
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ITEM_FIELDS,
    filters: {
      referenceType: args.schemaName,
      referenceName: args.name,
    },
  })) as Record<string, unknown>[];
  let unused: BatchItem | null = null;
  for (const item of rows.map(rowToItem)) {
    const isMine = !!item.consumedAt && item.consumedByKey === args.key;
    if (!matches(item, args.content) || (item.consumedAt && !isMine)) continue;
    if ((await getBatch(fyo, item.batch))?.status !== 'approved') continue;
    if (isMine) return item;
    unused ??= item;
  }
  return unused;
}

/**
 * #114 6a (agent r188): the core's posting refusal of a credit note whose
 * original's e-invoice isn't issued (assertAdjustableEInvoice), as a value;
 * null when it would post. Read-only.
 */
async function adjustRefusal(doc: Doc): Promise<EInvoiceAdjustError | null> {
  try {
    await assertAdjustableEInvoice(doc);
    return null;
  } catch (e) {
    if (e instanceof EInvoiceAdjustError) return e;
    throw e;
  }
}
