/**
 * Approvals: nothing reaches the ledger without a recorded, current approval.
 *
 * - An agent asks for an approval with `request_approval`. The approval
 *   records a SHA-256 hash of the document's posting-relevant content and a
 *   snapshot of that content (what the approver is shown and approves).
 * - Only the approver surface (`/api/approvals/:id/decide`, bearer
 *   PACIOLI_APPROVER_TOKEN) can approve or reject. The decision is signed
 *   with an HMAC keyed by the approver token, so a row written into the
 *   database by anything other than the approver surface does not verify.
 * - The posting gate (agent-tools/postingGate.ts, registered on the server's
 *   Fyo) lets the core post or cancel only if an approval for that action is
 *   `approved`, its signature verifies and its content hash equals the hash
 *   of the content the core is about to write. Editing the draft makes the
 *   approval stale.
 * - Lead r13 item 1: a submit approval also stores what its document posts
 *   (`posting`, postingPreview.ts) and signs it with the decision. The gate
 *   refuses a document that posts differently than approved (a write-off or
 *   round-off account changed, master data outside the content). Approvals
 *   stored before have no `posting`: they verify and post as before.
 *
 * See agent-tools/APPROVALS.md for the threat model.
 */
import { inOneRequest } from 'models/requestReads';
import { memberAgreementOf } from './linePurpose';
import { openingBeside } from './openings';
import type {
  BilledAgainView,
  OrderVatView,
  OtherPriceView,
  BilledTwiceView,
  ExemptionMovedView,
  ExemptTaxedView,
  ItemTaxNowView,
  LeavesOutView,
  CreditedBeforeSentView,
  MoreThanLeftView,
  MaybeTwiceView,
  FctGoodsNoteView,
  GoodsBackView,
  CantPostView,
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
import { assertRemittanceRequestable, remittanceMarks } from './remittance';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { Fyo } from 'fyo';
import { assertNotClearedByBankLine } from 'models/bank/errors';
import {
  assertAdjustableEInvoice,
  assertCancellableEInvoice,
  EInvoiceCancelError,
} from 'models/einvoice/einvoiceBlock';
import {
  adjustingSummary,
  einvoiceChanges,
  einvoiceMovedWords,
  einvoiceStatusOf,
} from './einvoiceApproval';
import { assertEInvoiceSymbol } from './einvoice/noSymbol';
import { getPeriodLock } from 'models/closing/periodLock';
import {
  PARTNERS_YEAR_CLOSED,
  partnersYearClosedFor,
} from 'models/closing/partnersYearClosed';
import {
  disabledAccountsMessage,
  disabledPostingAccounts,
} from 'models/posting/disabledAccounts';
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import {
  contentHashOf as coreContentHashOf,
  orderContent,
  postingContent as corePostingContent,
  postedContentAsSigned,
  postingContentInShapeOf,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Order } from 'models/baseModels/Order/Order';
import { OrderError } from 'models/baseModels/Order/orderDocuments';
import { signOffRequirement } from 'models/baseModels/Order/orderSignoff';
import { ZERO, formatUnits, parseUnits } from './decimal';
import {
  assertDeciderName,
  assertSelfApprovalAllowed,
  currentOrigin,
  originOf,
  recordApproverAction,
  sameAsker,
  selfApprovalOf,
  leftOutBySecondApprover,
  agentDraftsFor,
  ownerApproverName,
} from './selfApproval';
import { eventsView } from './approvalEvents';
import {
  APPROVAL_WAITS,
  APPROVER_REVOKED,
  APPROVER_SIGN_IN_UNVERIFIED,
  assertCredentialLive,
  isWayEnded,
  lapseNow,
  signInEndOf,
  unverifiedWords,
  WaitsForOwner,
  waitsForOwner,
  waitsWords,
  wayEndedWords,
} from './signInEnd';
import {
  credentialNameOf,
  credentialRecordOf,
} from './personCredential';
import { withDbTransaction } from 'models/dbTransaction';
import {
  currentCompany,
  currentCompanyId,
  furtherCompaniesOpen,
  MAIN_COMPANY,
  openCompanyCount,
  otherCompaniesApproverTokens,
} from './companyContext';
import {
  assertPaymentExactApprovable,
  assertPaymentExactRequestable,
} from './paymentPrecision';
import { AgentToolError, EXPORT_FIELDS, toAgentToolError } from './errors';
import { companyTimeZone, wallClockIn } from 'models/companyTimeZone';
import {
  assertCancelKeepsStockWorth,
  assertDraftPostable,
  notPostable,
  outflowRefusal,
  quantityRefusal,
} from './outflowsPostable';
import {
  assertApprovedCancels,
  assertApprovedPosts,
  assertWouldCancel,
  assertWouldPost,
} from './postingTrial';
import {
  assertCancelApprovable,
  assertRejectedNotNamed,
  assertRejectionNamed,
  assertWaited,
  cancelOverruled,
  cancelRejected,
  rejectedBefore as rejectedBeforeOf,
} from './rejectedCancels';
import {
  assertDraftApprovable,
  draftRejections,
  overruledBy,
  rejectionsAgainst,
  rejectionsOf,
  takenBackError,
  timeOfNo,
  withdrawnError,
} from './lastDecision';
import { isOvertaken, isWithdrawnWhy, WITHDRAWN } from './withdrawals';
import { withWithdrawals } from './withdrawnViews';
import type { Decision as OnDocument, Overruled } from './lastDecision';
import { entryRefusal, EntryRefusal } from './entryPostable';
import {
  assertInvoiceApprovable,
  assertInvoiceRequestable,
  invoiceRefusal,
  InvoiceRefusal,
} from './invoicePostable';
import { assertDimensionsPostable } from './lineDimensions';
import {
  VatWrongSideMark,
  assertVatSideApprovable,
  assertVatSideRequestable,
  vatWrongSideOf,
} from './vatSide';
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
import { invoicedAgainNote } from './invoicedAgain';
import { alsoInvoicedNote } from './looseInvoices';
import { maybeReceivedNote } from './maybeReceived';
import { maybeTwiceNote } from './maybeTwice';
import {
  assertExemptionSeen,
  exemptionMovedNote,
  noteExemptions,
} from './exemptionMoved';
import { stopAtPosting, stopError, stopOf } from './approvalStops';
import { goodsBackSinceStop } from './goodsBackSince';
import {
  exemptTaxedViews,
  leftOutRefusal,
  taxLeftOutViews,
} from './taxLeftOut';
import { fctGoodsNote } from './fct/fctDraftNote';
import { cancelBackNote } from './enteredAgain';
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
import { orderQuantityProblems } from 'models/baseModels/Order/orderChecks';
import {
  ExportError,
  assertExportPostable,
} from 'models/regionalModels/in/exports';
import {
  NO_PASSKEY_COLUMNS,
  PasskeyColumns,
  passkeyColumnsOf,
  passkeySigned,
} from './passkeyDecision';
import {
  PostingDifference,
  PostingLine,
  alsoMovedWords,
  orRefusal,
  parsePosting,
  postingDifference,
  postingHashOf,
  postingOf,
  postsDifferentlyError,
  ownChangeWords,
  requestPostingOf,
  roundedApart,
} from './postingPreview';
import { canonical } from './store';
import {
  StaleWhy,
  coversMoreNow,
  staleCauseNow,
  whyFields,
  whyWords,
} from './staleCause';
import {
  DriftLine,
  pricingDrift,
  pricingDriftFacts,
} from './tools/pricingApply';
import { customerAccountingNotOverThreshold } from './tools/sgGstF5';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { settlingJournalEntries } from 'models/baseModels/JournalEntry/journalReference';
import {
  assertInvoiceNowCancellable,
  srcaSNoCustomerGst,
} from 'models/baseModels/Invoice/invoiceNow';
import { assertNotOverReturn, assertOverReturnNotApproved } from './overReturn';
import {
  assertNotRedeemedReturn,
  assertRedeemedReturnNotApproved,
  assertReturnedPointsUnspent,
} from './redeemedReturn';
import { returnsMovedSentence, returnsMovedSince } from './returnsMoved';
import {
  assertSettlesWhatIsOwed,
  settledAtDecision,
  settledRefusal,
} from './settledSince';
import {
  documentFacts,
  entryRefunds,
  overviewOf,
  paymentSettles,
  replacementFacts,
} from './approvalOverview';
import { receivedNotBilledAccount } from 'models/inventory/receiptDiscount';
import { refundChecks } from './refunds';
import {
  assertMeetsRules,
  assertSignInKnown,
  assertSomebodyCanApprove,
  Decided,
  judge,
  refusalUnder,
  signedOnDevice,
  rulesInForce,
  RulesInForce,
  rulesView,
} from './ruleJudgement';
import { signedVersions } from './approvalRules';
import { droppedBrowser } from './signInUsers';
import type { MaybeDropped } from './signInUsers';
import type { Asked, Judged } from './ruleCounted';
import { countedColumns } from './ruleTogether';
import type { RulesView } from './viewTypes';
import { assertRefundNotTied } from 'models/baseModels/JournalEntry/journalRefunds';
import type {
  ApprovalView,
  DistributionCheckView,
  DistributionSplitNoteView,
  MemberAgreementView,
} from './viewTypes';
import {
  closeStaleness,
  VN_CLOSING_DRAFTS,
  VN_ENTRY_WORDS,
  vnCloseDrafts,
} from 'models/closing/yearEnd';
import type { ClosingStale } from 'models/closing/yearEnd';
import {
  cooperativeDistributionYear,
  distributionReference,
  distributionStaleAtPosting,
  distributionStaleness,
  DistributionStaleness,
  DISTRIBUTION_NOT_SEPARABLE_NOTE,
  DISTRIBUTION_SPLIT_NOTE,
} from 'models/cooperative/distribution';
import { saidNotSeparable } from 'models/cooperative/yearSides';

export type DistributionStaleView = DistributionStaleness & {
  fiscalYear: string;
  replacedBy?: { entry: string; approvalId: string | null };
};

/**
 * task d113 (Product/UX d113-2 S3-1): a distribution draft out of date
 * because the books changed: the year's newer draft that matches them now,
 * and its open approval, so the way out names it instead of asking for a
 * third draft. Null when there is none.
 */
async function distributionReplacement(
  fyo: Fyo,
  stale: string,
  fiscalYear: string
): Promise<DistributionStaleView['replacedBy'] | null> {
  // task g113 (d113 FU 10): the newest draft first, by creation, not by
  // name as text (JV-9999 would sort after JV-10000).
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'created'],
    filters: {
      referenceNumber: distributionReference(fiscalYear),
      cancelled: false,
      submitted: false,
    },
  })) as { name: string; created: unknown }[];
  for (const { name } of newestFirst(rows)) {
    if (name === stale) continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
    if (await distributionStaleness(doc, fiscalYear)) continue;
    const of = {
      schemaName: ModelNameEnum.JournalEntry,
      name,
      action: 'submit' as const,
    };
    const asked = await listApprovalRecords(fyo, of);
    const rejections = await rejectionsOf(fyo, of, asked);
    // Issue 383: not an approval that a later rejection took back.
    for (const a of asked)
      if (
        a.status === 'pending' ||
        (a.status === 'approved' &&
          !overruledBy(a, await rejectionsAgainst(fyo, a, rejections)))
      )
        return { entry: name, approvalId: a.id };
    return { entry: name, approvalId: null };
  }
  return null;
}

/**
 * task g113 (d113 FU 10): drafts newest first by creation; at the same
 * millisecond, the longer name (a later number) first, then by name.
 */
export function newestFirst<T extends { name: string; created: unknown }>(
  rows: readonly T[]
): T[] {
  return [...rows].sort(
    (a, b) =>
      createdMs(b.created) - createdMs(a.created) ||
      b.name.length - a.name.length ||
      b.name.localeCompare(a.name)
  );
}

/** A stored `created` (Date, ISO text or ms) in ms; 0 when unknown. */
function createdMs(v: unknown): number {
  const ms =
    v instanceof Date ? v.getTime() : new Date(String(v ?? '')).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Task co1 (issue 265): a cooperative's income distribution, whose split an
 * accountant checks first. Display only: neither hashed nor signed, and
 * approving stays possible. Null for any other document, or once posted. One
 * that posting would refuse (split the old way, or the books moved) says
 * that instead: the note must not vouch for a split that isn't today's.
 */
export async function distributionSplitNote(
  doc: Doc
): Promise<DistributionSplitNoteView | null> {
  if (doc.submitted || doc.cancelled) return null;
  const fiscalYear = await cooperativeDistributionYear(doc);
  if (!fiscalYear) return null;
  const stale = await distributionStaleness(doc, fiscalYear);
  return stale
    ? {
        fiscalYear,
        note: `This draft isn't ${fiscalYear}'s distribution as it is now, and posting it would be refused: ${stale.why.replace(
          /\.$/,
          ''
        )}.`,
        outOfDate: true,
      }
    : (await saidNotSeparable(doc.fyo, fiscalYear))
    ? {
        fiscalYear,
        note: DISTRIBUTION_NOT_SEPARABLE_NOTE,
        notSeparable: true,
      }
    : { fiscalYear, note: DISTRIBUTION_SPLIT_NOTE };
}

/**
 * task d113/g113: a distribution draft posting would refuse
 * (DISTRIBUTION_STALE), with the year's newer draft that matches the books
 * when it went stale because they changed; null for any other entry.
 */
export async function distributionStaleView(
  fyo: Fyo,
  doc: Doc
): Promise<DistributionStaleView | null> {
  const stale = await distributionStaleAtPosting(doc);
  if (stale?.kind !== 'changed') return stale;
  const replacedBy = await distributionReplacement(
    fyo,
    String(doc.name),
    stale.fiscalYear
  );
  return replacedBy ? { ...stale, replacedBy } : stale;
}

/**
 * task g113 (d113 FU 4, lead's decision): the decision's refusal for an
 * income distribution posting would refuse (DISTRIBUTION_STALE), as a
 * year-end close out of date: the same code, and a way out naming the
 * redraft (or the newer draft that already matches the books).
 */
export function distributionStaleAtDecision(
  approval: { name: string; id: string },
  stale: DistributionStaleView
): AgentToolError {
  const entry = approval.name;
  const why =
    stale.kind === 'changed'
      ? `the members' shares have changed since this draft: ${stale.why}.`
      : stale.kind === 'refused'
      ? stale.why
      : `${stale.why}.`;
  const r = stale.replacedBy;
  const wayOut =
    stale.kind !== 'changed'
      ? `the agent discards ${entry}.`
      : r
      ? `the agent discards ${entry}; draft ${
          r.entry
        } already matches the books and takes its place${
          r.approvalId ? ` (approval ${r.approvalId})` : ''
        }.`
      : `the agent discards ${entry} and drafts it again.`;
  return new AgentToolError(
    'APPROVAL_STALE',
    `Income distribution ${entry} can't be posted: ${why} Nothing was ` +
      `approved. Once ${approval.id} is rejected, ${wayOut}`,
    { field: 'id', approvalId: approval.id, distributionStale: stale }
  );
}
import { restrictionReleaseFacts } from './restrictionRelease';
import { fundTransferFacts } from 'models/fund/reserve';
import type { FundTransfer } from 'models/fund/reserve';
import type { RestrictionReleaseFacts } from './restrictionRelease';
import {
  assertBudgetApprovable,
  assertBudgetRequestable,
  budgetApprovalFacts,
  budgetContent,
  budgetDocumentStatus,
  budgetMismatch,
  makeOfficial,
} from './budgets/budgetApproval';
import {
  assertCustomsAllowed,
  assertCustomsWorks,
  carryOutCustoms,
  customsApprovalFacts,
  customsContent,
  customsMismatch,
  customsOfEntry,
  isCustomsPaper,
} from './vat/customsApproval';
import { BUDGET } from './budgets/budgets';
import type { PapersOf } from 'models/regionalModels/vn/customsPapers';

export const AGENT_APPROVAL = 'AgentApproval';
/**
 * Document types an agent can ask approval for, and post or cancel through
 * submit_document / cancel_document: the posting gate's types
 * (models/posting/gate.ts POSTING_SCHEMAS). Pacioli (#18, lead core2-task
 * r7): the stock documents (Shipment, PurchaseReceipt, StockMovement) with
 * the same approval, hash, stale and self-approval rules as the others.
 */
export const POSTABLE_SCHEMAS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'Shipment',
  'PurchaseReceipt',
  'StockMovement',
] as const;
export type PostableSchema = typeof POSTABLE_SCHEMAS[number];

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'superseded';
/**
 * What an approval authorises: posting a draft (`submit`) or reversing a
 * posted document (`cancel`, Spike 03 lead decision: cancellation writes
 * ledger reversals, so it needs its own approval).
 */
export const APPROVAL_ACTIONS = ['submit', 'cancel', 'confirm'] as const;
export type ApprovalAction = typeof APPROVAL_ACTIONS[number];
export type ApproverKind = 'human' | 'delegate';
export type Decision = 'approve' | 'reject';

export const MIN_TOKEN_LENGTH = 24;

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

const trimmedToken = (value: string | null | undefined): string | null => {
  const token = value?.trim();
  return token ? token : null;
};

/**
 * #46 P3 (lead r48): outside a company's request, `main`'s token (the env)
 * stands for the company only while no other is open. With several open
 * there is no token to use, and no quiet fallback to `main`'s: it throws.
 */
export function assertMainOutsideRequest(what: string): void {
  if (currentCompany() || !furtherCompaniesOpen()) return;
  throw new AgentToolError(
    'APPROVER_SURFACE_DISABLED',
    `${what} outside a company's request while ${openCompanyCount()} companies are open: no approver token to use. Nothing was approved or posted.`
  );
}

/**
 * #46 (lead r42/r43): the approver token of the request's company
 * (`currentCompany()`), else `main`'s, which is the env as in
 * `server/companies.ts`. With one company this is the env, as before;
 * with several, outside a request, it throws (lead r48).
 */
export function approverToken(): string | null {
  const company = currentCompany();
  if (company) return trimmedToken(company.approverToken());
  assertMainOutsideRequest('The approver token');
  return trimmedToken(process.env.PACIOLI_APPROVER_TOKEN);
}

/** The agent tool token of the request's company, else `main`'s (the env). */
export function agentToken(): string | null {
  const company = currentCompany();
  if (company) return trimmedToken(company.agentToken());
  assertMainOutsideRequest('The agent tool token');
  return trimmedToken(process.env.PACIOLI_AGENT_TOOL_TOKEN);
}

/**
 * Lead r42: an approval of `fyo` is signed and verified with `fyo`'s own
 * company's token. In a request, `fyo` must be that company's Fyo. Outside
 * one, the token is `main`'s, so it is used only while no other company is
 * open: main by construction (the CLI and scripts such as `rta:check`, the
 * tests, and a server with one company). Otherwise refused.
 */
export function assertApproverCompany(fyo: Fyo): void {
  const company = currentCompany();
  if (company) {
    if (company.fyo() === fyo) return;
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      `This request is company ${company.id}'s, and the approval is in another company's file: it is signed and verified only with its own company's approver token. Nothing was approved or posted.`
    );
  }
  if (furtherCompaniesOpen()) {
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      "Several companies are open and this runs outside a company's request, so there is no approver token to sign or verify with. Nothing was approved or posted."
    );
  }
}

/**
 * The approver token in effect, or an error explaining why approvals cannot
 * be decided or verified (unset, too short, or equal to the agent token).
 * Given the Fyo an approval is in, its company is checked first
 * (`assertApproverCompany`).
 */
export function requireApproverToken(fyo?: Fyo): string {
  if (fyo) assertApproverCompany(fyo);
  const id = currentCompanyId();
  const name =
    id === MAIN_COMPANY
      ? 'PACIOLI_APPROVER_TOKEN'
      : `Company ${id}'s approver token`;
  const token = approverToken();
  if (!token) {
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      `${name} is not set on the server, so approvals can neither be decided nor verified and nothing can be posted. Start the server with an approver token.`
    );
  }

  if (token.length < MIN_TOKEN_LENGTH) {
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      `${name} must be at least ${MIN_TOKEN_LENGTH} characters.`
    );
  }

  if (token === agentToken()) {
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      id === MAIN_COMPANY
        ? 'PACIOLI_APPROVER_TOKEN equals PACIOLI_AGENT_TOOL_TOKEN; the approver and agent credentials must differ.'
        : `${name} equals its agent token; the approver and agent credentials must differ.`
    );
  }

  return token;
}

export function tokensEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function keyIdFor(token: string): string {
  return createHash('sha256')
    .update(`pacioli-approver:${token}`)
    .digest('hex')
    .slice(0, 16);
}

/* ------------------------------------------------------------------ */
/* Content hash                                                        */
/* ------------------------------------------------------------------ */

/**
 * Everything about a document that decides what it posts: the core's
 * posting content (models/posting/postingContent.ts), the same content the
 * posting gate is asked about. Field values are normalised (money as exact
 * decimal strings, dates as YYYY-MM-DD) so the hash only changes when the
 * posting content changes. For Payment it is byte-identical to Spike 02's
 * agent-tools content, so older approvals keep their hash; invoice lines
 * gained `description` in Spike 08 r2, and approvals recorded before are
 * matched in their earlier shape (contentMatches).
 */
export function postingContent(doc: Doc): Record<string, unknown> {
  return corePostingContent(doc);
}

export function contentHashOf(content: Record<string, unknown>): string {
  return coreContentHashOf(content);
}

export function documentHash(doc: Doc): string {
  return contentHashOf(postingContent(doc));
}

/**
 * The content an approval for `action` is bound to.
 * - `submit`: the posting content itself (unchanged since Spike 02, so
 *   existing approvals stay valid).
 * - `cancel`: `{ action: 'cancel', document: <posting content of the posted
 *   document> }`. The action is part of the hashed content, so a submit
 *   approval can never match a cancel and vice versa, and the decision
 *   signature (which covers contentHash) binds the action too.
 */
export function approvalContent(
  doc: Doc,
  action: ApprovalAction
): Record<string, unknown> {
  // Issue 233 round 2: a budget's confirm signs its content (budgetContent).
  if (doc.schemaName === BUDGET)
    return approvalContentOf(budgetContent(doc), 'confirm');
  // Issue 403: customs papers sign what they say (customsContent).
  if (isCustomsPaper(doc.schemaName))
    return approvalContentOf(customsContent(doc), action);
  // #53: a purchase order's confirm signs its order content (it posts nothing).
  return approvalContentOf(
    action === 'confirm' ? orderContent(doc) : postingContent(doc),
    action
  );
}

/**
 * The document content inside approval content: a cancel's and (#53) a
 * confirm's are wrapped `{ action, document }`, a submit's is the content.
 */
export function documentContentOf(
  content: Record<string, unknown>
): Record<string, unknown> {
  return (
    content.action === 'cancel' || content.action === 'confirm'
      ? content.document
      : content
  ) as Record<string, unknown>;
}

/** approvalContent from posting content already read (e.g. the gate's request). */
export function approvalContentOf(
  content: Record<string, unknown>,
  action: ApprovalAction
): Record<string, unknown> {
  return action === 'submit' ? content : { action, document: content };
}

/**
 * Whether stored approval content (an approval's or a batch item's
 * `contentHash` and `snapshot`) still covers `current`, the document's
 * approval content now. The hashes must be equal; or, for content recorded
 * in an earlier shape (without `description`, Spike 08 r2; or #51's unit,
 * #15's pricing and #50's address and #16's loyalty fields), the hash of
 * `current` in that shape must be (postingContentInShapeOf, which drops only
 * listed fields the snapshot lacks). Its snapshot shows the shape, so
 * content recorded since is held to the full content.
 */
export function contentMatches(
  stored: { contentHash: string; snapshot: Record<string, unknown> },
  current: Record<string, unknown>
): boolean {
  if (contentHashOf(current) === stored.contentHash) return true;
  // #53: order content has one shape: only the hash counts.
  if (current.action === 'confirm') return false;
  const unwrap = documentContentOf;
  // Issue 403: customs papers too, for their cancel as well.
  if (isCustomsPaper(String(unwrap(current)?.schemaName))) return false;
  if (!stored.snapshot) return false;
  const inShape = postingContentInShapeOf(
    unwrap(current),
    unwrap(stored.snapshot)
  );
  if (!inShape) return false;
  const shaped =
    current.action === 'cancel'
      ? { action: 'cancel', document: inShape }
      : inShape;
  return contentHashOf(shaped) === stored.contentHash;
}

/**
 * Issue 457: `contentMatches` for a document that has POSTED, or was cancelled:
 * its approval may be from before the lines' batches were signed
 * (postedContentAsSigned). Never for a draft: there the batch must count.
 */
export function postedContentMatches(
  stored: Parameters<typeof contentMatches>[0],
  current: Record<string, unknown>
): boolean {
  const inner = documentContentOf(current);
  const as = postedContentAsSigned(
    inner,
    documentContentOf(stored.snapshot ?? {}) ?? {}
  );
  return contentMatches(
    stored,
    as === inner
      ? current
      : inner === current
      ? as
      : { ...current, document: as }
  );
}

/** Issue 215: a return's `returnAgainst`, from its signed content, for its name. */
export function returnOf(
  snapshot: Record<string, unknown> | null | undefined
): { returnAgainst?: string } {
  const against = documentContentOf(snapshot ?? {})?.returnAgainst;
  return typeof against === 'string' && against
    ? { returnAgainst: against }
    : {};
}

/** Issues 254, 354: what a page words a `cantPost` with a code from. */
export const cantPostCode = (
  r:
    | { code: string; discount?: string; facts?: CantPostView['facts'] }
    | null
    | undefined
) =>
  r
    ? {
        code: r.code,
        ...(r.discount ? { discount: r.discount } : {}),
        ...(r.facts ? { facts: r.facts } : {}),
      }
    : {};

/**
 * Issue 215: what deciding answers for a draft posting would refuse now,
 * in the page's words (cantPost), as for one whose cost can't be read.
 */
export function cantPostAtDecision(
  doc: Doc,
  refusal: string,
  what: string
): AgentToolError {
  return new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${what} can't be approved: ${notPostable(
      doc,
      refusal
    )} Nothing was approved.`,
    {
      field: 'id',
      reason: 'CANT_POST',
      schemaName: doc.schemaName,
      name: doc.name as string,
      coreError: 'ValidationError',
    }
  );
}

/**
 * Issue 215: whether a stock draft is as it was asked for but for what it
 * posts: nobody edited it, its cost moved with the goods. It stays changed
 * (it is asked for again); its page may also say why posting is refused now.
 */
export function onlyCostMoved(
  stored: { snapshot: Record<string, unknown> },
  current: Record<string, unknown>
): boolean {
  const rest = (c: Record<string, unknown>) =>
    contentHashOf({ ...c, posting: null });
  return (
    Array.isArray(current.posting) &&
    !!stored.snapshot &&
    rest(current) === rest(stored.snapshot)
  );
}

/**
 * Spike 08 r3 (#35): refuse approval content dated in a closed period
 * (PERIOD_LOCKED): it could never post, and the core's gate would refuse it.
 */
export async function assertPeriodOpenFor(
  fyo: Fyo,
  content: Record<string, unknown>,
  field = 'name'
): Promise<void> {
  // #53: a confirm posts nothing, so the period lock doesn't apply.
  if (content.action === 'confirm') return;
  const doc = documentContentOf(content);
  // Issue 403: customs papers have a rule of their own (assertCustomsAllowed).
  if (isCustomsPaper(String(doc?.schemaName))) return;
  const date = typeof doc?.date === 'string' ? doc.date : null;
  const { lockDate } = await getPeriodLock(fyo);
  if (!lockDate || !date || date > lockDate) return;
  const verb = content.action === 'cancel' ? 'cancelled' : 'posted';
  throw new AgentToolError(
    'PERIOD_LOCKED',
    `${
      fyo.schemaMap[String(doc.schemaName)]?.label ?? String(doc.schemaName)
    } ${String(
      doc.name
    )} is dated ${date}, and the books are closed up to ${lockDate}: it cannot be ${verb}. An approver can reopen the period, with a reason.`,
    {
      field,
      schemaName: doc.schemaName,
      documentName: doc.name,
      date,
      lockDate,
    }
  );
}

/**
 * Core r117 (#100, agent-verify r159 S3-2): refuse, before anyone approves,
 * what the core's gate would refuse with PARTNERS_YEAR_CLOSED: a posting or
 * cancel that changes what a posted partnership close moved, dated inside
 * that closed year. At request nothing is requested; at approve the
 * approval stays pending and nothing is posted (or cancelled).
 */
export async function assertPartnersYearOpenFor(
  doc: Doc,
  content: Record<string, unknown>,
  action: ApprovalAction,
  field: string,
  stage: 'request' | 'approve'
): Promise<void> {
  // A submit's content is not wrapped, so the action is passed (#53: a
  // confirm posts nothing).
  if (action !== 'submit' && action !== 'cancel') return;
  const snapshot = documentContentOf(content);
  const date = typeof snapshot?.date === 'string' ? snapshot.date : null;
  const closed = await partnersYearClosedFor(doc, action, date);
  if (!closed) return;
  const nothing =
    stage === 'request'
      ? 'requested'
      : action === 'submit'
      ? 'posted'
      : 'cancelled';
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${closed.words} Nothing was ${nothing}.`,
    {
      field,
      reason: PARTNERS_YEAR_CLOSED,
      schemaName: doc.schemaName,
      documentName: doc.name,
      date: closed.date,
      closedYears: closed.closedYears,
    }
  );
}

/**
 * Core-task r9 (follow-ups queue item 1): refuse a draft that would post to
 * a disabled account (ACCOUNT_DISABLED): it could never post, and the
 * core's gate would refuse it.
 */
export async function assertAccountsEnabledFor(
  doc: Doc,
  field = 'name'
): Promise<void> {
  const accounts = await disabledPostingAccounts(doc);
  if (!accounts.length) return;
  // core r118 (Product/UX's r117 S4): the document's type as the owner reads it.
  const label = `${doc.schema?.label ?? doc.schemaName} ${String(doc.name)}`;
  throw new AgentToolError(
    'ACCOUNT_DISABLED',
    disabledAccountsMessage(label, accounts).replace(
      ' Nothing was posted.',
      ' Nothing was requested.'
    ),
    { field, schemaName: doc.schemaName, documentName: doc.name, accounts }
  );
}

export function approvalHash(doc: Doc, action: ApprovalAction): string {
  return contentHashOf(approvalContent(doc, action));
}

/** Why `action` does not apply to `doc` in its current state; null if it does. */
export function actionMismatch(doc: Doc, action: ApprovalAction): string | null {
  // Issue 233 round 2: only a draft budget is made official, by confirm.
  if (doc.schemaName === BUDGET)
    return action === 'confirm'
      ? budgetMismatch(doc)
      : 'a budget (made official with action "confirm")';
  if (isCustomsPaper(doc.schemaName)) return customsMismatch(doc, action);
  // #53: only a draft purchase order is confirmed with an approval.
  if (action === 'confirm') {
    if (doc.schemaName !== ModelNameEnum.PurchaseOrder)
      return `a ${doc.schemaName}, not a purchase order`;
    const status = (doc.status as string | undefined) ?? 'draft';
    return status === 'draft' ? null : status;
  }
  if (doc.cancelled) return 'cancelled';
  if (action === 'submit') return doc.submitted ? 'submitted' : null;
  return doc.submitted ? null : 'a draft (not posted)';
}

/**
 * Bring `doc` (a freshly loaded, unsaved draft) to the state `submit()` will
 * write, in memory only. `submit()` → `setAndSync('submitted')` →
 * `_preSync()` re-applies the model formulas before writing, and some (e.g.
 * Invoice.taxes, which has no dependsOn) recompute from master data such as
 * Tax templates. So the content an approver is shown (request_approval, the
 * decide endpoint, get_approval) is the draft as it would post.
 *
 * This is a preview only. The check itself is the posting gate
 * (agent-tools/postingGate.ts), which the core asks with the content it is
 * about to write; nothing posts on the strength of this projection.
 */
export async function projectForPosting(doc: Doc): Promise<Doc> {
  if (doc.submitted || doc.cancelled) {
    return doc;
  }
  // sync() sets _syncing before _preSync, and shouldApplyFormula then also
  // re-applies falsy (not only null) parent fields with dependsOn. Mirror it.
  const wasSyncing = doc._syncing;
  doc._syncing = true;
  try {
    doc._setChildDocsIdx();
    doc._setChildDocsParent();
    await doc._applyFormula();
    // Issue 273: the formulas work out the money and the points a return gives
    // back; what the points are worth, its save does in validate.
    await (doc as Partial<Invoice>).keepReturnedPointsValue?.();
  } finally {
    doc._syncing = wasSyncing;
  }
  return doc;
}

/**
 * Whether a stored document is a return of an invoice: a credit or a debit
 * note. Not a till's: it counts its session's earlier ones itself
 * (Invoice.pendingTillReturnsBefore).
 */
async function returnsInvoice(fyo: Fyo, schemaName: string, name: string) {
  const sale = schemaName === 'SalesInvoice';
  if (!sale && schemaName !== 'PurchaseInvoice') return false;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    // A bill has no till session.
    fields: ['returnAgainst', ...(sale ? ['tillSession'] : [])],
    filters: { name },
  })) as Record<string, unknown>[];
  return !!row?.returnAgainst && !row.tillSession;
}

/**
 * Issues 273, 288: a return, after those its batch posts before it. Never cached
 * (getDoc caches what it loads): whoever opens or saves the draft next must
 * not get this instance.
 */
async function loadPlanned(
  fyo: Fyo,
  schemaName: string,
  name: string,
  planned: Invoice[]
): Promise<Doc> {
  const ret = fyo.doc.getNewDoc(schemaName, { name }, false) as Invoice;
  await ret.load();
  // Its own invoice's only: a batch may hold thousands of other returns.
  ret._plannedBefore = planned.filter(
    (r) =>
      r.schemaName === ret.schemaName && r.returnAgainst === ret.returnAgainst
  );
  return ret;
}

/** Counts `doc` as posted for its batch's later returns (loadProjected). */
export function planReturn(planned: Invoice[], doc: Doc): void {
  const ret = doc as Invoice;
  if (ret._plannedBefore && !ret.submitted && !ret.cancelled) planned.push(ret);
}

/**
 * Issue 288: for a batch's page, the returns it posts before one of its items,
 * from all its items in the order they post. Loaded once, when first asked.
 */
export function returnsPlannedIn(
  fyo: Fyo,
  items: { schemaName: string; name: string }[]
): (item: { schemaName: string; name: string }) => Promise<Invoice[]> {
  let all: Promise<Invoice[]> | undefined;
  const load = async () => {
    const planned: Invoice[] = [];
    for (const { schemaName, name } of items)
      if (await returnsInvoice(fyo, schemaName, name))
        planReturn(
          planned,
          await loadProjected(fyo, schemaName, name, 'name', planned)
        );
    return planned;
  };
  return async (item) => {
    const planned = await (all ??= load());
    const at = planned.findIndex(
      (r) => r.schemaName === item.schemaName && r.name === item.name
    );
    return at < 0 ? [] : planned.slice(0, at);
  };
}

/** Load a fresh instance and project it (see projectForPosting). */
export async function loadProjected(
  fyo: Fyo,
  schemaName: string,
  name: string,
  field = 'name',
  /** Issues 273, 288: in a batch, the returns posted before it. */
  planned?: Invoice[]
) {
  const doc =
    planned && (await returnsInvoice(fyo, schemaName, name))
      ? await loadPlanned(fyo, schemaName, name, planned)
      : await loadPostable(fyo, schemaName, name, field);
  return projectForPosting(doc);
}

/** The snapshot stored on an approval must hash to its contentHash. */
export function snapshotValid(a: ApprovalRecord): boolean {
  return contentHashOf(a.snapshot) === a.contentHash;
}

/* ------------------------------------------------------------------ */
/* Records                                                             */
/* ------------------------------------------------------------------ */

export interface ApprovalRecord extends PasskeyColumns {
  id: string;
  schemaName: string;
  name: string;
  action: ApprovalAction;
  status: ApprovalStatus;
  contentHash: string;
  snapshot: Record<string, unknown>;
  /**
   * Lead r13 item 1: what a submit approval's document posts, as previewed
   * at the request (postingOf); signed with the decision (v4 / v5) and
   * checked at posting. Null on approvals stored before, and on cancels.
   */
  posting: PostingLine[] | null;
  requestedBy: string;
  requestReason: string;
  requestKey: string | null;
  requestedAt: string | null;
  /** #11: the person who drafted it in the approval UI; null for an agent's request. */
  draftedBy: string | null;
  /**
   * #95 P2: an agent's request, whom the owner said the agent drafts for
   * (`owner` or APC-…), as set when it was asked; signed with the decision.
   * Null on UI requests, rows before #95, and with the setting empty.
   */
  draftedFor: string | null;
  /**
   * #87 (Product/UX r168): who pressed in the approval UI (unsigned, like
   * requestReason); null for an agent's request or a row written before.
   */
  askedBy: string | null;
  approverId: string | null;
  approverKind: ApproverKind | null;
  /**
   * #95: the credential that decided: `owner` (the company's approver
   * key) or a named approver's `APC-…`; signed. Null on rows decided
   * before #95, all with the owner key.
   */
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
  /** #11: approved by the person who drafted it (signed, v3). */
  selfApproved: boolean;
  consumedAt: string | null;
  consumedBy: string | null;
  consumedByKey: string | null;
  /**
   * #70 (lead r128): a cancel's replacement as the agent names it. It is
   * the agent's pointer, not signed (as requestReason isn't); null when
   * none was named.
   */
  replacement: { schemaName: string; name: string } | null;
  /**
   * #101 part 3 (agent r203b2): a shareholder distribution's checks as at
   * the request, display only (not signed, not in contentHash); null for
   * any other approval.
   */
  distributionChecks: DistributionCheckView[] | null;
}

function toISO(value: unknown): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(+d) ? null : d.toISOString();
}

/** A Check column: old rows (before #11) have none, and read as false. */
export function checked(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

/** Issue 359: the columns a decision's signature is over (and it itself). */
export const APPROVAL_SIGNED_FIELDS = [
  'name',
  'referenceType',
  'referenceName',
  'contentHash',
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
  'posting',
  'rulesVersion',
  'rulesHash',
  'passkey',
  'passkeyStatement',
  'signature',
];

export function rowToApproval(row: Record<string, unknown>): ApprovalRecord {
  let snapshot: Record<string, unknown> = {};
  try {
    snapshot = JSON.parse(row.snapshot as string) as Record<string, unknown>;
  } catch {
    snapshot = {};
  }

  return {
    id: row.name as string,
    schemaName: row.referenceType as string,
    name: row.referenceName as string,
    // Rows written before Spike 03 have no action: submit.
    action:
      row.action === 'cancel' || row.action === 'confirm'
        ? row.action
        : 'submit',
    status: row.status as ApprovalStatus,
    contentHash: row.contentHash as string,
    snapshot,
    posting: parsePosting(row.posting),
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
    // Only a UI request can be self-approved: a v2 row's flag is not signed.
    // #95 P2: or an agent's request drafted for someone (signed with it).
    selfApproved:
      checked(row.selfApproved) && Boolean(row.draftedBy || row.draftedFor),
    consumedAt: toISO(row.consumedAt),
    consumedBy: (row.consumedBy as string) || null,
    consumedByKey: (row.consumedByKey as string) || null,
    replacement: parseReplacement(row.replacement),
    distributionChecks: parseDistributionChecks(row.distributionChecks),
  };
}

function parseDistributionChecks(v: unknown): DistributionCheckView[] | null {
  if (typeof v !== 'string' || !v) return null;
  try {
    const r = JSON.parse(v) as unknown;
    return Array.isArray(r) ? (r as DistributionCheckView[]) : null;
  } catch {
    return null;
  }
}

function parseReplacement(
  v: unknown
): { schemaName: string; name: string } | null {
  if (typeof v !== 'string' || !v) return null;
  try {
    const r = JSON.parse(v) as Record<string, unknown>;
    return typeof r.schemaName === 'string' && typeof r.name === 'string'
      ? { schemaName: r.schemaName, name: r.name }
      : null;
  } catch {
    return null;
  }
}

/**
 * #70 (lead r128): the replacement a cancel request names. It must exist,
 * be of the cancelled document's type, for the same party, not the
 * cancelled document itself, and not cancelled. Refused on `replacement`;
 * nothing is requested.
 */
async function assertReplacement(
  fyo: Fyo,
  cancelled: Doc,
  action: ApprovalAction,
  replacement: { schemaName: string; name: string }
): Promise<void> {
  const refuse = (message: string) =>
    new AgentToolError(
      'VALIDATION_ERROR',
      `replacement: ${message} Nothing was requested.`,
      {
        field: 'replacement',
      }
    );
  const label = `${replacement.schemaName} ${replacement.name}`;
  if (action !== 'cancel') throw refuse('only a cancel names a replacement.');
  if (replacement.schemaName !== cancelled.schemaName)
    throw refuse(
      `${label} is not a ${String(cancelled.schemaName)}, as ${String(
        cancelled.name
      )} is.`
    );
  if (replacement.name === cancelled.name)
    throw refuse(`${label} is the document being cancelled.`);
  const [row] = (await fyo.db.getAllRaw(replacement.schemaName, {
    fields: [
      'name',
      'cancelled',
      ...(fyo.getField(replacement.schemaName, 'party') ? ['party'] : []),
    ],
    filters: { name: replacement.name },
  })) as Record<string, unknown>[];
  if (!row) throw refuse(`${label} does not exist.`);
  if (row.cancelled) throw refuse(`${label} is cancelled.`);
  const party = (cancelled.party as string | undefined) || null;
  if (((row.party as string | undefined) || null) !== party)
    throw refuse(
      `${label} is for ${String(row.party || 'no party')}, not ${
        party ?? 'no party'
      } as ${String(cancelled.name)} is.`
    );
}

/**
 * v2 for every agent request, exactly as before #11. v3 for a request drafted
 * in the approval UI: the v2 fields plus `draftedBy` and `selfApproved`, so
 * neither can be changed in the file without the signature failing.
 *
 * Lead r13 item 1: an approval that stores its posting signs its hash too,
 * as v4 (the v2 fields) or v5 (the v3 fields). An approval without one is
 * v2 or v3, byte for byte as before, so approvals stored before verify; and
 * adding or removing a posting in the file changes the payload, so it
 * doesn't.
 */
function signaturePayload(a: {
  id: string;
  schemaName: string;
  name: string;
  contentHash: string;
  status: string;
  approverId: string | null;
  approverKind: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  draftedBy?: string | null;
  selfApproved?: boolean;
  posting?: PostingLine[] | null;
  approverCredential?: string | null;
  approverDevice?: string | null;
  draftedFor?: string | null;
  rulesVersion?: number | null;
  rulesHash?: string | null;
  passkey?: string | null;
  passkeyStatement?: string | null;
}) {
  const postingHash = postingHashOf(a.posting ?? null);
  // #95: the credential that decided, when one was recorded; a row decided
  // before #95 has none and signs byte for byte as before.
  const signedPosting = {
    ...(postingHash ? { postingHash } : {}),
    ...(a.approverCredential
      ? { approverCredential: a.approverCredential }
      : {}),
    // Issue 414: and the browser it was decided in, only where there is one.
    ...(a.approverDevice ? { approverDevice: a.approverDevice } : {}),
    // #95 P2: an agent's request drafted for someone signs whom, and its
    // self-approval (a v2/v4 row's flag isn't signed otherwise).
    ...(a.draftedFor && !a.draftedBy
      ? { draftedFor: a.draftedFor, selfApproved: a.selfApproved === true }
      : {}),
    // Issue 359: the approval rules it was judged under; a row without them
    // signs byte for byte as before.
    ...rulesSigned(a),
    // Issue 360: and the passkey that signed it on the person's device.
    ...passkeySigned(a),
  };
  if (a.draftedBy) {
    return canonical({
      v: postingHash ? 5 : 3,
      decisionReason: a.decisionReason,
      id: a.id,
      schemaName: a.schemaName,
      name: a.name,
      contentHash: a.contentHash,
      status: a.status,
      approverId: a.approverId,
      approverKind: a.approverKind,
      decidedAt: a.decidedAt,
      draftedBy: a.draftedBy,
      selfApproved: a.selfApproved === true,
      ...signedPosting,
    });
  }

  return canonical({
    v: postingHash ? 4 : 2,
    decisionReason: a.decisionReason,
    id: a.id,
    schemaName: a.schemaName,
    name: a.name,
    contentHash: a.contentHash,
    status: a.status,
    approverId: a.approverId,
    approverKind: a.approverKind,
    decidedAt: a.decidedAt,
    ...signedPosting,
  });
}

/** Issue 359: what a decision signs of the rules; nothing without any. */
export const rulesSigned = (a: {
  rulesVersion?: number | null;
  rulesHash?: string | null;
}) =>
  a.rulesVersion || a.rulesHash
    ? { rulesVersion: a.rulesVersion ?? null, rulesHash: a.rulesHash ?? null }
    : {};

function sign(token: string, a: Parameters<typeof signaturePayload>[0]) {
  return createHmac('sha256', token).update(signaturePayload(a)).digest('hex');
}

/**
 * A decision's signature as the approver surface writes it: for tests only,
 * that write a decision as an older version did (issue 414, S2-1). Kept here
 * rather than in the test: the payload (canonical form, posting hash, rules,
 * passkey) would otherwise be copied and could drift.
 */
export const decisionSignatureOf = (token: string, a: ApprovalRecord): string =>
  sign(token, a);

export function signatureValid(token: string, a: ApprovalRecord): boolean {
  if (!a.signature || a.signature.length !== 64) {
    return false;
  }

  const expected = Buffer.from(sign(token, a), 'hex');
  return timingSafeEqual(expected, Buffer.from(a.signature, 'hex'));
}

/**
 * #87 (lead r164): what a decision's signature says under today's approver
 * key, for an approval or a batch.
 * - `valid`: it verifies.
 * - `invalid`: it fails under the key it names, today's (`keyId`): not made
 *   through the approver surface, or changed since. Also one signed with
 *   another open company's key (a copy from that company's file, lead r42).
 * - `earlierKey`: it names another key, not an open company's: one this
 *   company's approver used before the key was replaced. Today's key
 *   can't check it, so it is neither valid nor called tampered.
 * - `noKey`: it names no key (a row written without one) and neither
 *   today's key nor another open company's verifies it. Which key signed
 *   it can't be told, so it is unchecked, not tampered.
 *
 * - `rulesDropped` (issue 359, `checkedWithRules`): it names no version of
 *   the approval rules, but verifies with one of them. An older Pacioli
 *   that opened the file drops that from every decision.
 * - `browserDropped` (issue 414, there too): the same of the browser that it
 *   was decided in. The signature is good with it, so it reads as valid.
 *
 * Only `valid` posts: the gates check under today's key and refuse the
 * rest (those that can't be checked with words to approve it again). `keyId` is
 * not signed, so a row edited to name some other key reads `earlierKey`
 * rather than `invalid`: it still posts nothing.
 */
export type SignatureCheck =
  | 'valid'
  | 'invalid'
  | 'earlierKey'
  | 'noKey'
  | 'rulesDropped'
  | 'browserDropped';

export function signatureCheckOf(
  token: string,
  keyId: string | null,
  verifiesWith: (token: string) => boolean
): SignatureCheck {
  if (verifiesWith(token)) return 'valid';
  if (keyId === keyIdFor(token)) return 'invalid';
  const others = otherCompaniesApproverTokens().filter((t) => t !== token);
  if (keyId) {
    return others.some((t) => keyIdFor(t) === keyId) ? 'invalid' : 'earlierKey';
  }
  return others.some((t) => verifiesWith(t)) ? 'invalid' : 'noKey';
}

/**
 * #87: signed with a key today's can't check (earlierKey or noKey), or what
 * was signed isn't all there any more (rulesDropped, browserDropped).
 */
export function uncheckable(check: SignatureCheck | null): boolean {
  return (
    check === 'earlierKey' ||
    check === 'noKey' ||
    check === 'rulesDropped' ||
    check === 'browserDropped'
  );
}

/**
 * Issue 359: `invalid` may be what an older Pacioli left of a decision made
 * under the approval rules. It posts nothing either way; only the words
 * differ. The version isn't put back: the file could have been changed too.
 * Issue 414: or of one made in a browser signed in with a password.
 */
export async function checkedWithRules(
  fyo: Fyo,
  token: string,
  check: SignatureCheck | null,
  a: Parameters<typeof rulesSigned>[0] & MaybeDropped,
  verifiesWith: (named: {
    rulesVersion?: number;
    rulesHash?: string;
    approverDevice?: string;
  }) => boolean
): Promise<SignatureCheck | null> {
  if (check !== 'invalid') return check;
  const inBrowser = async (rules: {
    rulesVersion?: number;
    rulesHash?: string;
  }) =>
    (await droppedBrowser(fyo, token, a, (approverDevice) =>
      verifiesWith({ ...rules, approverDevice })
    )) !== null;
  const versions =
    a.rulesVersion || a.rulesHash ? [] : await signedVersions(fyo);
  for (const { version: rulesVersion, hash: rulesHash } of versions) {
    const rules = { rulesVersion, rulesHash };
    // Older still, it drops both.
    if (verifiesWith(rules) || (await inBrowser(rules))) return 'rulesDropped';
  }
  return (await inBrowser({})) ? 'browserDropped' : check;
}

/**
 * #87 (lead r164, r167): an approved request whose signature today's key
 * doesn't verify (earlierKey, noKey, or invalid) posts nothing, so it
 * doesn't stand for a new request: asking again makes a new one. It stays
 * as it was decided.
 */
export function passedOverOnRequest(check: SignatureCheck | null): boolean {
  return check !== null && check !== 'valid';
}

/** #87: an approval's signature under `token` (null: not decided). */
export function approvalSignatureCheck(
  token: string,
  a: ApprovalRecord
): SignatureCheck | null {
  if (!a.decidedAt) return null;
  return signatureCheckOf(token, a.keyId, (t) => signatureValid(t, a));
}

/** The same, telling what an older Pacioli dropped (`rulesDropped`). */
export const approvalCheckOf = async (
  fyo: Fyo,
  token: string,
  a: ApprovalRecord
): Promise<SignatureCheck | null> =>
  checkedWithRules(fyo, token, approvalSignatureCheck(token, a), a, (named) =>
    signatureValid(token, { ...a, ...named })
  );

/** Issue 414: the browser it was decided in, also where that was dropped. */
export const browserOf = async (
  fyo: Fyo,
  token: string | null,
  a: ApprovalRecord
): Promise<string | null> =>
  a.approverDevice ??
  (token && !signatureValid(token, a)
    ? await droppedBrowser(fyo, token, a, (approverDevice) =>
        signatureValid(token, { ...a, approverDevice })
      )
    : null);

/**
 * #87: the decision view's `signatureValid`: true or false only when
 * today's key can tell; null when it can't (no key configured, or signed
 * with an earlier key or none).
 */
export function signatureValidOf(check: SignatureCheck | null): boolean | null {
  if (check === 'valid' || check === 'browserDropped') return true;
  if (check === 'invalid') return false;
  return null;
}

/**
 * #87: the refusal's sentence for an approval or batch whose signature
 * today's key can't check.
 */
export function uncheckableWords(check: SignatureCheck): string {
  if (check === 'rulesDropped')
    return 'was decided under approval rules, but the decision no longer names their version (a Pacioli from before the approval rules drops it when it opens the company file), so its signature is no longer complete';
  if (check === 'browserDropped')
    return "was approved in a browser signed in with a password, but the decision no longer names that browser (a Pacioli from before the passwords drops it when it opens the company file). It isn't forged, but it posts nothing as it stands; ask the owner to look at it first";
  return check === 'earlierKey'
    ? "was decided with an earlier approver key, replaced since, so Pacioli can't check its signature with today's key"
    : "records no approver key with its decision and today's key doesn't verify it, so Pacioli can't check its signature";
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

async function update(fyo: Fyo, id: string, values: Record<string, unknown>) {
  const doc = await fyo.doc.getDoc(AGENT_APPROVAL, id, {
    skipDocumentCache: true,
  });
  await doc.setAndSync(values as DocValueMap);
}

export async function getApproval(
  fyo: Fyo,
  id: string
): Promise<ApprovalRecord | null> {
  if (!(await fyo.db.exists(AGENT_APPROVAL, id))) {
    return null;
  }

  return rowToApproval(
    (await fyo.db.get(AGENT_APPROVAL, id)) as Record<string, unknown>
  );
}

export async function listApprovalRecords(
  fyo: Fyo,
  filters: {
    schemaName?: string;
    name?: string;
    status?: ApprovalStatus;
    /** ga7 (#157): any of these statuses (the column, as rowToApproval reads it). */
    statuses?: ApprovalStatus[];
    action?: ApprovalAction;
    /** #11: true lists self-approvals only, false everything else. */
    selfApproved?: boolean;
    limit?: number;
  } = {}
): Promise<ApprovalRecord[]> {
  // Task w1215b (ga7 FU 3): no statuses asked for is none, read without a
  // query (knex already renders an empty `in` as 1 = 0; this doesn't rely
  // on it).
  if (!filters.status && filters.statuses && !filters.statuses.length)
    return [];
  const where: Record<string, unknown> = {};
  if (filters.selfApproved === true) where.selfApproved = true;
  // `false` takes every row the column does not mark: filtered below.
  const jsFilter = filters.selfApproved === false;
  if (filters.schemaName) where.referenceType = filters.schemaName;
  if (filters.name) where.referenceName = filters.name;
  if (filters.status) where.status = filters.status;
  else if (filters.statuses) where.status = ['in', filters.statuses];
  // Rows written before Spike 03 have no action; they are submit approvals,
  // so only `cancel` and (#53) `confirm` are filtered in SQL, `submit` below.
  if (filters.action === 'cancel' || filters.action === 'confirm')
    where.action = filters.action;

  const names = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name'],
    filters: where as never,
    orderBy: 'created',
    order: 'desc',
    limit: jsFilter ? undefined : filters.limit,
  })) as { name: string }[];

  const out: ApprovalRecord[] = [];
  for (const { name } of names) {
    const record = await getApproval(fyo, name);
    if (!record || (filters.action && record.action !== filters.action))
      continue;
    // The column is a hint; the record says whether it counts (a v2 row's
    // flag is ignored, rowToApproval).
    if (
      filters.selfApproved !== undefined &&
      record.selfApproved !== filters.selfApproved
    )
      continue;
    out.push(record);
    if (jsFilter && filters.limit && out.length >= filters.limit) break;
  }

  // created has millisecond resolution; break ties by sequence number.
  const seq = (id: string) => Number(/^APR-(\d+)$/.exec(id)?.[1] ?? 0);
  out.sort(
    (a, b) =>
      (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '') ||
      seq(b.id) - seq(a.id)
  );
  return out;
}

export async function nextApprovalId(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name'],
  })) as {
    name: string;
  }[];
  let max = 0;
  for (const { name } of rows) {
    const n = Number(/^APR-(\d+)$/.exec(name)?.[1] ?? 0);
    if (n > max) max = n;
  }
  return `APR-${String(max + 1).padStart(4, '0')}`;
}

export async function loadPostable(
  fyo: Fyo,
  schemaName: string,
  name: string,
  field = 'name'
) {
  if (!(await fyo.db.exists(schemaName, name))) {
    throw new AgentToolError(
      'NOT_FOUND',
      `${field}: ${schemaName} "${name}" does not exist`,
      {
        field,
        issues: [{ field, message: `${schemaName} "${name}" does not exist` }],
      }
    );
  }
  return fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
}

/**
 * Lead r14 (verifier-2 r41 note 1): an approved approval never used whose
 * document is past what its action applies to (a submit's document posted or
 * gone, a cancel's document cancelled) authorises nothing. Read-side only:
 * the row and its signature are unchanged, and nothing is written when
 * another approval posts. Null otherwise.
 */
/** When `schemaName name` was created (ms), or null. */
async function createdAt(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<number | null> {
  const row = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['created'],
      filters: { name },
    })) as {
      created?: unknown;
    }[]
  )[0];
  const at = row?.created ? Date.parse(String(row.created)) : NaN;
  return Number.isNaN(at) ? null : at;
}

/** A document's status for approvals: Draft, Submitted or Cancelled; an order's own (#53). */
function documentStatusOf(doc: Doc): string {
  if (doc.schemaName === BUDGET) return budgetDocumentStatus(doc);
  if (isCustomsPaper(doc.schemaName))
    return doc.cancelled ? 'Cancelled' : doc.submitted ? 'Approved' : 'Draft';
  if (
    doc.schemaName === ModelNameEnum.PurchaseOrder ||
    doc.schemaName === ModelNameEnum.SalesOrder
  ) {
    const status = String(doc.status ?? 'draft');
    return status.charAt(0).toUpperCase() + status.slice(1);
  }
  return doc.cancelled ? 'Cancelled' : doc.submitted ? 'Submitted' : 'Draft';
}

async function unusedOf(
  fyo: Fyo,
  a: ApprovalRecord,
  documentStatus: string | null,
  siblings?: ApprovalRecord[]
): Promise<{
  because: 'posted' | 'cancelled' | 'discarded';
  by: string | null;
  message: string;
} | null> {
  if (a.status !== 'approved' || a.consumedAt) return null;
  const label = `${a.schemaName} ${a.name}`;
  if (documentStatus === null) {
    return {
      because: 'discarded',
      by: null,
      message: `Not used: ${label} was discarded.`,
    };
  }
  const done =
    a.action === 'cancel'
      ? documentStatus === 'Cancelled'
      : documentStatus !== 'Draft';
  if (!done) return null;
  // The approval it went through instead, when it was a single one.
  // Verifier r124 note 1: from the list's siblings when it has them.
  const used = (
    siblings ??
    (await listApprovalRecords(fyo, {
      schemaName: a.schemaName,
      name: a.name,
      action: a.action,
    }))
  ).find(
    (o) =>
      o.id !== a.id &&
      o.consumedAt &&
      o.schemaName === a.schemaName &&
      o.name === a.name &&
      o.action === a.action
  );
  const by = used?.id ?? null;
  const how = by ? `under approval ${by}` : 'under another approval';
  if (a.action === 'confirm') {
    return {
      because: 'posted',
      by,
      message: `Not used: ${label} is ${String(documentStatus).toLowerCase()}${
        by ? ` (confirmed ${how})` : ''
      }.`,
    };
  }
  return a.action === 'submit'
    ? {
        because: 'posted',
        by,
        message: `Not used: ${label} was posted ${how}${
          documentStatus === 'Cancelled' ? ', and has since been cancelled' : ''
        }.`,
      }
    : {
        because: 'cancelled',
        by,
        message: `Not used: ${label} was cancelled ${how}.`,
      };
}

/**
 * #87 S3-4 and askedBy (Product/UX r168): an approval's place among the
 * requests for the same document and action. `askedAgain`: this one was
 * asked for after an earlier request (who asked, for whose draft, and the
 * earlier one's id, status and signature check). In the UI, by who pressed
 * (askedBy), for the UI drafter; #87 S3 (lead r173), the agent's route
 * too: by the agent that asked (requestedBy), for the draft's maker (the
 * first request's UI drafter, else the agent that first asked).
 * `askedAgainAs`: a newer request exists (its id), so this page links to it
 * instead of offering to ask again; never on a posted one.
 */
async function requestChain(
  fyo: Fyo,
  a: ApprovalRecord,
  token: string | null,
  siblings?: ApprovalRecord[]
): Promise<{
  askedAgain: {
    by: string;
    at: string | null;
    draftedBy: string | null;
    earlier: {
      id: string;
      status: string;
      signatureCheck: SignatureCheck | null;
    };
  } | null;
  askedAgainAs: string | null;
}> {
  const rows = (
    siblings ??
    (await listApprovalRecords(fyo, {
      schemaName: a.schemaName,
      name: a.name,
      action: a.action,
    }))
  ).filter(
    (r) =>
      r.id !== a.id &&
      r.schemaName === a.schemaName &&
      r.name === a.name &&
      r.action === a.action
  );
  const seq = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
  const before = (x: ApprovalRecord, y: ApprovalRecord) =>
    (x.requestedAt ?? '').localeCompare(y.requestedAt ?? '') ||
    seq(x.id) - seq(y.id);
  const earlier =
    rows
      .filter((r) => before(r, a) < 0)
      .sort(before)
      .pop() ?? null;
  const newest = a.consumedAt
    ? null
    : rows
        .filter((r) => before(r, a) > 0)
        .sort(before)
        .pop() ?? null;
  // #87 S3 (lead r173): an agent's request has no askedBy or draftedBy.
  const by = a.askedBy ?? (a.draftedBy ? null : a.requestedBy);
  // The draft's maker: the first request's UI drafter, else the agent that
  // first asked (verifier r127 note 1: an agent asking again on a draft a
  // person made in the UI names that person's draft).
  const agentsDrafter = () => {
    const first = [a, ...rows].sort(before)[0];
    return first ? first.draftedBy ?? first.requestedBy : null;
  };
  return {
    askedAgain:
      by && earlier
        ? {
            by,
            at: a.requestedAt,
            draftedBy: a.draftedBy ?? agentsDrafter(),
            earlier: {
              id: earlier.id,
              status: earlier.status,
              signatureCheck: token
                ? await approvalCheckOf(fyo, token, earlier)
                : null,
            },
          }
        : null,
    askedAgainAs: newest?.id ?? null,
  };
}

/**
 * #86 (lead r165, core-dev-2's r101 proposal): whether an approval's or
 * batch item's signed content leans on pricing that can change without its rows: a
 * line's pricing rule, a coupon, or a loyalty redemption.
 */
export function pricingDependent(snapshot: Record<string, unknown>): boolean {
  const c = documentContentOf(snapshot) ?? {};
  const lines = Array.isArray(c.items)
    ? (c.items as Record<string, unknown>[])
    : [];
  return (
    c.redeemLoyaltyPoints === true ||
    (Array.isArray(c.coupons) && c.coupons.length > 0) ||
    lines.some((l) => Boolean(l?.pricingRule))
  );
}

/**
 * Approval as shown to agents and approvers, with its current standing.
 *
 * `checkPosting` (default true): compare a current draft's posting with the
 * stored one (a fresh getPosting). Lists pass false, as batches' quick check
 * does (agent-dev's r13 review note 1): `postsDifferently` is then null and
 * `postingChecked` false, and a master-data change alone (the write-off
 * account) shows only in the detail, the decision and at posting, which
 * always check.
 */
export async function describeApproval(
  fyo: Fyo,
  a: ApprovalRecord,
  options: {
    checkPosting?: boolean;
    /**
     * #86 S3-3 (Product/UX r168): the pricing drift check without the other
     * posting checks, for the list (only for content that leans on pricing).
     */
    checkPricing?: boolean;
    /**
     * core r126 (#118): the year-end close stale check without the other
     * posting checks, for the list (closeStaleness projects only a draft
     * closing entry), so a stale close lists stale as its page reads.
     */
    checkClosing?: boolean;
    /**
     * #87 S3-4: the requests for the same document and action, when the
     * caller has them (the list); else read here. Rows of another
     * document or action are passed over.
     */
    siblings?: ApprovalRecord[];
  } = {}
): Promise<ApprovalView> {
  const checkPosting = options.checkPosting ?? true;
  const checkPricing = checkPosting || options.checkPricing === true;
  const checkClosing = checkPosting || options.checkClosing === true;
  let currentContentHash: string | null = null;
  let documentStatus: string | null = null;
  let current = false;
  // Lead r13 item 1: whether the draft still posts what was requested; null
  // when nothing was stored, or it is no longer a draft.
  let postsDifferently: PostingDifference | null = null;
  // Issue 215: why posting would refuse it now, in the core's words: read
  // each time, so it goes when the draft can post again.
  let refusedNow: string | null = null;
  // Issue 254: the same for an invoice, changed since or not: an account
  // removed since the request changes its content too.
  let invoiceRefused: InvoiceRefusal | null = null;
  // Issue 354: the same of an entry's lines in another currency.
  let entryRefused: EntryRefusal | null = null;
  // Issue 354: why a waiting or approved request no longer covers its draft.
  let because: StaleWhy | null = null;
  // verifier-2 r61 note 1, lead r58: as a batch's detail does, name a
  // disabled account the draft would post to before Post (same field and
  // shape as describeBatch's postsToDisabled). Only for a current, unposted
  // draft under a pending or approved submit; one getPosting per read, so
  // only with checkPosting (the details, not the lists).
  const postsToDisabled: {
    schemaName: string;
    name: string;
    accounts: string[];
  }[] = [];
  // #86 (lead r165, core-dev-2's r101 proposal): what posting would refuse
  // as APPROVAL_STALE though the content and its rows are unchanged: a
  // pricing rule, coupon or loyalty program changed, switched off or used
  // up since the request (pricingDrift, the posting check's own words).
  // Same reach as postsToDisabled: the details, not the lists.
  let drift: DriftLine[] = [];
  // core r125 (#118): a year-end close posting would refuse as stale
  // (r124's per-account check, or the partnership's split); same reach.
  let closingStale: ClosingStale | null = null;
  // task d113 (issue 113 C7): a cooperative's income distribution draft
  // posting would refuse (DISTRIBUTION_STALE); same reach as closingStale.
  // task g113: its approve is refused at the decision too.
  let distributionStale: DistributionStaleView | null = null;
  // core2 r169 (#90 P5): what a release does, for its card (the page only).
  let restrictionRelease: RestrictionReleaseFacts | null = null;
  // Issue 359: which approval rules apply, and who can approve it.
  let byRules: RulesView = {};
  // #104 P2 (core-dev-2): a transfer between an association's funds, for
  // its card (Product/UX words-104 W4).
  let fundTransfer: FundTransfer | null = null;
  // core2 r183: an older Vietnamese draft on the other side's VAT template,
  // for the page to withhold Approve (Product/UX's S3 on ui r183).
  let vatWrongSide: VatWrongSideMark | null = null;
  // Issue 258: 8 % lines dated after that rate ended (display only: neither
  // hashed nor signed, and approving stays possible).
  let vatCut: VatCutNote | null = null;
  // Issue 462: a sale's line that may be fuel (display only too).
  let vatNotDeclared: VatNotDeclaredNote | null = null;
  let noTax: ItemTaxNowView | null = null;
  let vatNotDeducted: VatNotDeductedNote | null = null;
  // Issue 321: a sale's VAT where VAT is paid on revenue (display only too).
  let vatOnDirectSale: VatOnDirectSaleNote | null = null;
  // Issue 287: a bill's VAT that is part of its cost (display only too).
  let vatInCost: VatInCostNote | null = null;
  // Issue 340: the other bills of its VAT invoice (display only too).
  let partOfInvoice: PartOfInvoiceView | null = null;
  // Issue 319: costs paid in advance, and the months of their schedules.
  let prepaidLines: PrepaidLinesView[] | null = null;
  let deferredLines: DeferredLinesView[] | null = null;
  let allocationMonths: AllocationMonthView[] | null = null;
  let returnedMonths: ReturnedMonthsView[] | null = null;
  // Issue 330: VAT a sale kept from a cancelled bill (display only too).
  let kept: KeptVatView | null = null;
  // Issue 422: free goods that a bill leaves out (display only too).
  let freeGoods: FreeGoodsView | null = null;
  let theirVat: ContractorVatView | null = null;
  let again: BilledAgainView | null = null;
  let otherPrice: OtherPriceView | null = null;
  let orderVat: OrderVatView | null = null;
  let twice: BilledTwiceView | null = null;
  // Issue 405: its goods invoiced, or shipped, on their own already.
  let maybeTwice: MaybeTwiceView | null = null;
  let isWithout: LeavesOutView | null = null;
  // Issue 472: units on it that a credit or debit note took off.
  let credited: CreditedBeforeSentView | null = null;
  let isOver: MoreThanLeftView | null = null;
  let exemptionMoved: ExemptionMovedView | null = null;
  // Issue 407: also once it is decided, as the request kept it.
  const taxLeftOut =
    a.action === 'submit'
      ? (
          await taxLeftOutViews(fyo, a.id, [a], a.status === 'pending')
        ).get(a.name)
      : undefined;
  let exemptTaxed: ExemptTaxedView | undefined;
  let goodsBack: GoodsBackView | null = null;
  let fctGoods: FctGoodsNoteView | null = null;
  // Issue 264: goods that left at 8 %, on lines at 10 % (display only too).
  let cutLeft: VatCutLeft | null = null;
  let ofReturn: ReturnNote | null = null;
  // Issue 265: a cooperative's distribution, its split to be checked first.
  let distributionSplit: DistributionSplitNoteView | null = null;
  // Issue 265: a sale with a cooperative's member: under which agreement.
  let memberAgreement: MemberAgreementView | null = null;
  // #111 P5 (core2 r185): a profit remittance paid before its conditions
  // (it posts, with this warning) and the once-a-year note.
  let remittance: Awaited<ReturnType<typeof remittanceMarks>> = {
    remittancePaidEarly: null,
    remittanceNote: null,
  };
  // Task vn12 (issue 116): an Opening Entry beside another live one, or with
  // stock received item by item too (display only: neither hashed nor signed).
  let beside: OpeningBesideView | null = null;
  // #120 SG9a part 2: a Singapore sale's SRCA-S lines at S$10,000 or less,
  // for the page's attention (display only: neither hashed nor signed).
  let customerAccounting: { value: string } | null = null;
  // #114 round 2 (D): the signed e-invoice block, and what moved since.
  const signedEInvoice = (documentContentOf(a.snapshot ?? {})?.einvoice ??
    null) as Record<string, unknown> | null;
  let einvoiceMoved: string[] = [];
  let liveEInvoice: unknown = null;
  if (await fyo.db.exists(a.schemaName, a.name)) {
    const doc = await loadProjected(fyo, a.schemaName, a.name);
    const content = approvalContent(doc, a.action);
    // The projection re-reads the block's master data, as the posting's
    // save does: what it would print now.
    liveEInvoice = documentContentOf(content)?.einvoice ?? null;
    einvoiceMoved = einvoiceChanges(signedEInvoice, liveEInvoice);
    currentContentHash = contentHashOf(content);
    // Issue 457: one that was used is from before the batch was signed, or not:
    // nothing is approved by it any more, and what it lacks isn't a change.
    current = (a.consumedAt ? postedContentMatches : contentMatches)(
      a,
      content
    );
    documentStatus = documentStatusOf(doc);
    // Issue 407: nor one whose customer's own exemption changed since.
    if (current && !a.consumedAt && documentStatus === 'Draft') {
      because = await stopOf(fyo, a);
      if (because) current = false;
    }
    if (
      checkPosting &&
      !a.consumedAt &&
      (a.status === 'pending' || a.status === 'approved')
    )
      byRules = await rulesView(
        fyo,
        [judgedOf(a, doc)],
        a.status === 'approved' ? a : null
      );
    // Finding AO (v0.4.59): not those a second approver leaves out.
    if (byRules.whoCanApprove?.length) {
      const madeIt = await leftOutBySecondApprover(
        fyo,
        a,
        byRules.whoCanApprove,
        [{ schemaName: a.schemaName, name: a.name }]
      );
      if (madeIt.length)
        byRules = {
          ...byRules,
          whoCanApprove: byRules.whoCanApprove.filter(
            (p) => !madeIt.includes(p)
          ),
          madeIt,
        };
    }
    if (
      checkPosting &&
      current &&
      a.posting &&
      !a.consumedAt &&
      documentStatus === 'Draft'
    ) {
      const now = await orRefusal(() => postingOf(doc));
      if (now.value)
        postsDifferently = postingDifference(a.posting, now.value, (x) =>
          fyo.format(fyo.pesa(x), 'Currency')
        );
      else refusedNow = now.refusal;
    }
    const undone =
      !a.consumedAt &&
      a.action === 'submit' &&
      (a.status === 'pending' || a.status === 'approved') &&
      documentStatus === 'Draft';
    const open = current && undone;
    if (
      !current &&
      !a.consumedAt &&
      (a.status === 'pending' || a.status === 'approved')
    )
      because ??= await staleCauseNow(fyo, a, content);
    // Issue 215: and what the request asks (#63): goods a later outflow took
    // are refused only at posting, not when its cost is read.
    // Goods that are gone also move the cost, so it reads as changed too.
    if (!undone) refusedNow = null;
    else if (checkPosting && (current || onlyCostMoved(a, content)))
      refusedNow ??=
        (await outflowRefusal(doc)) ?? (await quantityRefusal(doc));
    if (checkPosting && undone) invoiceRefused = await invoiceRefusal(doc);
    if (checkPosting && open) entryRefused = await entryRefusal(doc);
    if (checkPosting && open) {
      const accounts = await disabledPostingAccounts(doc);
      if (accounts.length)
        postsToDisabled.push({
          schemaName: a.schemaName,
          name: a.name,
          accounts,
        });
    }
    if (
      checkPricing &&
      open &&
      a.schemaName === ModelNameEnum.SalesInvoice &&
      pricingDependent(a.snapshot)
    )
      drift = await pricingDriftFacts(fyo, doc);
    if (checkClosing && open && a.schemaName === ModelNameEnum.JournalEntry)
      closingStale = await closeUnitStaleness(fyo, doc, a.status);
    if (checkClosing && open && a.schemaName === ModelNameEnum.JournalEntry)
      distributionStale = await distributionStaleView(fyo, doc);
    if (checkPosting && open && a.schemaName === ModelNameEnum.JournalEntry)
      restrictionRelease = await restrictionReleaseFacts(fyo, doc);
    if (a.schemaName === ModelNameEnum.JournalEntry)
      fundTransfer = await fundTransferFacts(fyo, doc);
    // Issue 261: and a purchase order's sign-off, while the order is a draft.
    const openConfirm =
      current &&
      a.action === 'confirm' &&
      !a.consumedAt &&
      (a.status === 'pending' || a.status === 'approved');
    if (open || openConfirm) vatWrongSide = await vatWrongSideOf(doc);
    if (open && a.action === 'submit') vatCut = await vatCutNote(doc);
    if (open && a.action === 'submit')
      noTax = await itemTaxNow(doc, a.status === 'approved');
    if (open && a.action === 'submit')
      vatNotDeclared = await vatNotDeclaredNote(doc);
    if (open && a.action === 'submit')
      vatNotDeducted = await vatNotDeductedNote(doc);
    if (open && a.action === 'submit')
      vatOnDirectSale = await vatOnDirectSaleNote(doc);
    if (open && a.action === 'submit') vatInCost = await vatInCostNote(doc);
    if (open && a.action === 'submit')
      partOfInvoice = await partOfInvoiceNote(doc);
    if (open && a.action === 'submit') prepaidLines = await prepaidLinesNote(doc);
    if (open && a.action === 'submit')
      deferredLines = await deferredLinesNote(doc);
    if (open && a.action === 'submit')
      allocationMonths = await allocationMonthNote(doc);
    if (open && a.action === 'submit')
      returnedMonths = await returnedMonthsNote(doc);
    if (open && a.action === 'submit') kept = await keptVatNote(doc);
    if (open && a.action === 'submit') freeGoods = await freeGoodsNote(doc);
    if (open && a.action === 'submit') theirVat = await contractorVatNote(doc);
    if (open && a.action === 'submit') again = await billedAgainNote(doc);
    if (open && a.action === 'submit') otherPrice = await otherPriceNote(doc);
    if (open && a.action === 'submit') orderVat = await orderVatNote(doc);
    if (open && a.action === 'submit') twice = await billedTwiceNote(doc, 'approval');
    if (open && a.action === 'submit') 
      maybeTwice =
        (await maybeTwiceNote(doc)) ??
        (await alsoInvoicedNote(doc)) ??
        (await invoicedAgainNote(doc)) ??
        (await maybeReceivedNote(doc));
    if (open && a.action === 'submit') isWithout = await leavesOut(doc);
    if (open && a.action === 'submit')
      credited = await creditedBeforeSentNote(doc);
    if (open && a.action === 'submit') isOver = await moreThanLeft(doc);
    // It says how to decide, so not once that is done.
    if (open && a.status === 'pending')
      exemptionMoved = await exemptionMovedNote(doc);
    // Not exempt any more: that note says so, and the tax may be right.
    if (
      open &&
      a.action === 'submit' &&
      a.status === 'pending' &&
      exemptionMoved?.kind !== 'removed'
    )
      exemptTaxed = (await exemptTaxedViews(fyo, [a])).get(a.name);
    if (open && a.action === 'submit') goodsBack = await goodsBackNote(doc);
    // Issue 380: whether the goods return is right, before it is cancelled.
    if (
      current &&
      !a.consumedAt &&
      a.action === 'cancel' &&
      (a.status === 'pending' || a.status === 'approved')
    )
      goodsBack = await cancelBackNote(doc);
    if (open && a.action === 'submit') fctGoods = await fctGoodsNote(doc);
    if (open && a.action === 'submit')
      cutLeft = await vatCutLeft(doc, a.requestedAt);
    if (open && a.action === 'submit') ofReturn = await returnNote(doc);
    if (open && a.action === 'submit')
      distributionSplit = await distributionSplitNote(doc);
    if (open && a.action === 'submit')
      memberAgreement = await memberAgreementOf(doc);
    if (
      open &&
      a.action === 'submit' &&
      a.schemaName === ModelNameEnum.JournalEntry
    )
      remittance = await remittanceMarks(doc);
    if (open && a.schemaName === ModelNameEnum.JournalEntry)
      beside = await openingBeside(fyo, doc);
    if (
      open &&
      a.action === 'submit' &&
      a.schemaName === ModelNameEnum.SalesInvoice
    ) {
      // #120 SG9a part 2 (verifier S3-1): advice beside the document, so a
      // failed read gives none, as sgUncodedSold does; never a list or page
      // that fails to load.
      try {
        customerAccounting = await customerAccountingNotOverThreshold(doc);
      } catch {
        customerAccounting = null;
      }
    }
  }

  const token = approverToken();
  const signatureCheck = token ? await approvalCheckOf(fyo, token, a) : null;
  const browser = a.decidedAt ? await browserOf(fyo, token, a) : null;
  // Issue 359: it was approved under rules, which an older Pacioli dropped:
  // `signatureCheck` says so, and "without the rules" wouldn't be true.
  if (signatureCheck === 'rulesDropped') {
    delete byRules.rulesNotMet;
    delete byRules.rulesNotMetCode;
    delete byRules.rulesNotMetReason;
  }
  const snapshotOk = snapshotValid(a);
  // Lead's discard rule: what happened after the decision (approvalEvents).
  const events = await eventsView(
    fyo,
    a.id,
    a.consumedAt ? null : await lapseNow(fyo, a, a)
  );
  // Issue 414: approved, and the owner has to say first that it was them.
  const waits =
    a.consumedAt || events.lapsed ? null : await waitsForOwner(fyo, a);
  // Issue 328: a cancel's requests, read once.
  const siblings =
    options.siblings ??
    (a.action === 'cancel'
      ? await listApprovalRecords(fyo, {
          schemaName: a.schemaName,
          name: a.name,
          action: a.action,
        })
      : undefined);
  const unused = await unusedOf(fyo, a, documentStatus, siblings);
  // Issue 383: a draft's, only while its request can still be used.
  const rejections =
    a.action === 'cancel'
      ? rejectedBeforeOf(a, siblings ?? [], documentStatus === 'Submitted')
      : (a.status === 'pending' || a.status === 'approved') &&
        !a.consumedAt &&
        documentStatus === 'Draft'
      ? await draftRejections(fyo, a, await rejectionsOf(fyo, a, siblings))
      : {};
  let effectiveStatus: string = a.status;
  if (!snapshotOk || signatureCheck === 'invalid') {
    effectiveStatus = 'invalid';
  } else if (a.consumedAt) {
    effectiveStatus = 'posted';
  } else if (events.lapsed) {
    effectiveStatus = 'lapsed';
  } else if (unused) {
    effectiveStatus = 'unused';
  } else if (
    (a.status === 'approved' || a.status === 'pending') &&
    (!current ||
      postsDifferently ||
      drift.length ||
      closingStale ||
      distributionStale)
  ) {
    effectiveStatus = 'stale';
  } else if (a.status === 'approved' && uncheckable(signatureCheck)) {
    // #87 (lead r164): approved under a key today's can't check: it posts
    // nothing (the gate checks under today's key), so it is approved again.
    // After posted, lapsed, unused and stale, so those still read as such.
    effectiveStatus = 'unverifiable';
  }

  // #95 r94: who decided, by the name on their sign-in, and its revoke.
  const decider = await credentialRecordOf(fyo, a.approverCredential);
  // Issue 263: the signed rows a unit apart by rounding alone; unsigned.
  const rounded = a.action === 'submit' ? await roundedApart(fyo, a) : null;
  // Issue 403: customs papers that name it are decided by themselves.
  const forCustoms =
    checkPosting &&
    a.schemaName === ModelNameEnum.JournalEntry &&
    a.action !== 'cancel'
      ? await customsOfEntry(fyo, a.name)
      : [];
  return {
    id: a.id,
    schemaName: a.schemaName,
    name: a.name,
    action: a.action,
    status: a.status,
    effectiveStatus,
    current,
    snapshotValid: snapshotOk,
    contentHash: a.contentHash,
    currentContentHash,
    documentStatus,
    requestedBy: a.requestedBy,
    requestReason: a.requestReason,
    requestKey: a.requestKey,
    requestedAt: a.requestedAt,
    draftedBy: a.draftedBy,
    draftedFor: a.draftedFor,
    // #95 r94 (contract-r94-r139-95 A): the person's name beside the id.
    draftedForName: await credentialNameOf(fyo, a.draftedFor),
    askedBy: a.askedBy,
    ...(await requestChain(fyo, a, token, siblings)),
    // Issue 328: read live, not signed.
    ...rejections,
    ...(await withWithdrawals(fyo, a)),
    selfApproved: a.selfApproved,
    decision: a.decidedAt
      ? {
          decision: a.status === 'rejected' ? 'reject' : 'approve',
          approverId: a.approverId,
          approverKind: a.approverKind,
          selfApproved: a.selfApproved,
          reason: a.decisionReason,
          decidedAt: a.decidedAt,
          keyId: a.keyId,
          signatureValid: signatureValidOf(signatureCheck),
          signatureCheck,
          ...(browser ? { browser } : {}),
          approverCredential: a.approverCredential ?? 'owner',
          approverCredentialName: decider?.fullName ?? null,
          credentialRevokedAt: decider?.revokedAt ?? null,
        }
      : null,
    posted: a.consumedAt
      ? { at: a.consumedAt, by: a.consumedBy, idempotencyKey: a.consumedByKey }
      : null,
    lapsed: events.lapsed,
    ...(waits ? { waitsForOwner: waits } : {}),
    submitRefusals: events.submitRefusals,
    snapshot: a.snapshot,
    // Lead r13 item 1: what it posts, exact per account and party (as a
    // batch's summary), signed with the decision; null on approvals stored
    // before, and on cancels. `postsDifferently` names the first line that
    // differs now (the approval is then stale).
    posting: a.posting,
    postsDifferently,
    ...(rounded === null
      ? {}
      : { roundedApart: { difference: formatUnits(rounded) } }),
    ...(postsToDisabled.length ? { postsToDisabled } : {}),
    // #86: why posting would refuse it though it reads unchanged; only
    // when there is something to say.
    ...(drift.length
      ? {
          pricingDrift: drift.map((d) => d.text),
          // #86 S3-5 (Product/UX r168): the same, as facts to word per language.
          pricingDriftFacts: drift.map((d) => d.fact),
        }
      : {}),
    // core r125 (#118): why posting would refuse this close; only then.
    ...(closingStale ? { closingStale } : {}),
    // task d113: why posting would refuse this distribution; only then.
    ...(distributionStale ? { distributionStale } : {}),
    ...(restrictionRelease ? { restrictionRelease } : {}),
    ...byRules,
    ...(fundTransfer ? { fundTransfer } : {}),
    ...whyFields(because),
    ...((invoiceRefused || entryRefused || refusedNow) && !events.lapsed
      ? {
          cantPost: [
            {
              schemaName: a.schemaName,
              name: a.name,
              message:
                (invoiceRefused ?? entryRefused)?.message ??
                (refusedNow as string),
              ...returnOf(a.snapshot),
              ...cantPostCode(invoiceRefused ?? entryRefused),
            },
          ],
        }
      : {}),
    ...(vatWrongSide ? { vatWrongSide } : {}),
    ...(vatCut ? { vatCut } : {}),
    ...(noTax ? { itemTaxNow: noTax } : {}),
    ...(vatNotDeclared ? { vatNotDeclared } : {}),
    ...(vatNotDeducted ? { vatNotDeducted } : {}),
    ...(vatOnDirectSale ? { vatOnDirectSale } : {}),
    ...(vatInCost ? { vatInCost } : {}),
    ...(partOfInvoice ? { partOfInvoice } : {}),
    ...(prepaidLines ? { prepaidLines } : {}),
    ...(deferredLines ? { deferredLines } : {}),
    ...(allocationMonths ? { allocationMonths } : {}),
    ...(returnedMonths ? { returnedMonths } : {}),
    ...(kept ? { keptVat: kept } : {}),
    ...(freeGoods ? { freeGoods } : {}),
    ...(theirVat ? { contractorVat: theirVat } : {}),
    ...(again ? { billedAgain: again } : {}),
    ...(otherPrice ? { otherPrice } : {}),
    ...(orderVat ? { orderVat } : {}),
    ...(twice ? { billedTwice: twice } : {}),
    ...(maybeTwice ? { maybeTwice } : {}),
    ...(isWithout ? { leavesOut: isWithout } : {}),
    ...(credited ? { creditedBeforeSent: credited } : {}),
    ...(isOver ? { moreThanLeft: isOver } : {}),
    ...(exemptionMoved ? { exemptionMoved } : {}),
    ...(taxLeftOut ? { taxLeftOut } : {}),
    ...(exemptTaxed ? { exemptTaxed } : {}),
    ...(goodsBack ? { goodsBack } : {}),
    ...(fctGoods ? { fctGoods } : {}),
    ...(cutLeft ? { vatCutLeft: cutLeft } : {}),
    ...(ofReturn ? { returnNote: ofReturn } : {}),
    ...(distributionSplit ? { distributionSplit } : {}),
    ...(memberAgreement ? { memberAgreement } : {}),
    ...(remittance.remittancePaidEarly
      ? { remittancePaidEarly: remittance.remittancePaidEarly }
      : {}),
    ...(remittance.remittanceNote
      ? { remittanceNote: remittance.remittanceNote }
      : {}),
    ...(beside ? { openingBeside: beside } : {}),
    ...(customerAccounting
      ? { customerAccountingNotOverThreshold: customerAccounting }
      : {}),
    unused,
    // #114 round 2 (D): only for an invoice issued as an e-invoice (signed
    // or now), so every other approval reads as before. `signed` is the
    // block as signed; `moved` what differs now; `status` the e-invoice's
    // record (unsigned, never hashed).
    ...(signedEInvoice || liveEInvoice
      ? {
          einvoice: {
            signed: signedEInvoice,
            moved: einvoiceMoved,
            status: await einvoiceStatusOf(fyo, a.name),
            // #114 6a (agent r188): a credit note's adjusting e-invoice, in
            // one line, from the signed block and the signed total.
            ...(() => {
              const signed = documentContentOf(a.snapshot ?? {}) ?? {};
              const line = adjustingSummary(
                signedEInvoice ?? liveEInvoice,
                signed.grandTotal,
                signed.currency
              );
              return line ? { adjusts: line } : {};
            })(),
          },
        }
      : {}),
    postingChecked: checkPosting && Boolean(a.posting),
    // What the approver would approve does not balance: warn, never hide it.
    imbalance:
      a.action === 'confirm'
        ? null
        : journalImbalance(documentContentOf(a.snapshot) ?? {}),
    // #101 part 3 (agent r203b2): a shareholder distribution's checks as
    // at the request (display only; absent on any other approval).
    ...(a.distributionChecks
      ? { distributionChecks: a.distributionChecks }
      : {}),
    // #53 (lead r109): a confirm approval's order, as signed, with its
    // status now; only on a confirm, so the other approvals read as before.
    ...(a.action === 'confirm' && a.schemaName === BUDGET
      ? { budget: await budgetApprovalFacts(fyo, a) }
      : isCustomsPaper(a.schemaName)
      ? {
          customs: await customsApprovalFacts(
            fyo,
            documentContentOf(a.snapshot) ?? {},
            documentStatus
          ),
        }
      : a.action === 'confirm'
      ? { order: confirmedOrderOf(a, documentStatus) }
      : {}),
    ...(forCustoms.length ? { forCustoms } : {}),
    // #70 B (lead r128, S2-5): a cancel's document as signed, and the
    // replacement the agent names (read live; unsigned, apart from what is
    // approved).
    ...(a.action === 'cancel'
      ? {
          cancels: {
            schemaName: a.schemaName,
            name: a.name,
            ...documentFacts(
              a.schemaName,
              documentContentOf(a.snapshot ?? {}) ?? {},
              companyCurrencyOf(fyo),
              receivedNotBilledAccount(fyo)
            ),
          },
          replacement: await replacementFacts(fyo, a.replacement),
        }
      : {}),
    // #70 B: a payment's invoices with what each owes now and after it
    // (the detail only: read live).
    ...(checkPosting && a.action === 'submit' && a.schemaName === 'Payment'
      ? { settles: await paymentSettles(fyo, a.snapshot ?? {}, a.name) }
      : {}),
    // Issue 317: a journal entry on a credit or debit note, the same way; and
    // what is told about any refund before it posts.
    ...(checkPosting && a.action === 'submit'
      ? await refundParts(fyo, a.schemaName, a.name, a.snapshot ?? {})
      : {}),
    // #70 (lead r128, S2-1): kind, total, parties, dates, posted, from the
    // signed snapshot; a read shape only.
    overview: overviewOf(
      [
        {
          schemaName: a.schemaName,
          content: documentContentOf(a.snapshot ?? {}) ?? {},
          posted: Boolean(a.consumedAt),
        },
      ],
      {
        companyCurrency: companyCurrencyOf(fyo),
        received: receivedNotBilledAccount(fyo),
        action: a.action,
      }
    ),
  };
}

/**
 * Issue 317: a refund's part of an approval or a batch's document: what a
 * journal entry takes of a note (`settles`, as a payment's), and what to
 * check before deciding. Empty for every other document. `together`: the
 * refundKeys of what waits in its batch.
 */
export async function refundParts(
  fyo: Fyo,
  schemaName: string,
  name: string,
  snapshot: Record<string, unknown>,
  together?: ReadonlySet<string>
): Promise<Pick<ApprovalView, 'settles' | 'refundChecks'>> {
  const settles =
    schemaName === 'JournalEntry'
      ? await entryRefunds(fyo, documentContentOf(snapshot) ?? {}, name)
      : [];
  const checks = await refundChecks(fyo, { schemaName, name }, together);
  return {
    ...(settles.length ? { settles } : {}),
    ...(checks.length ? { refundChecks: checks } : {}),
  };
}

/** The company's currency (SystemSettings). */
export function companyCurrencyOf(fyo: Fyo): string {
  return fyo.singles.SystemSettings?.currency ?? '';
}

/**
 * #53 (lead r109): what a purchase order's confirm approval signed (its
 * snapshot's document): party, date, currency, rate, line count, totals and
 * companyTotal; with the order's status now (draft, confirmed, ...; null
 * when it was deleted).
 */
function confirmedOrderOf(a: ApprovalRecord, documentStatus: string | null) {
  const signed = documentContentOf(a.snapshot ?? {}) ?? {};
  const text = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    schemaName: a.schemaName,
    name: a.name,
    party: text(signed.party),
    date: text(signed.date),
    currency: text(signed.currency),
    exchangeRate: text(signed.exchangeRate),
    lines: Array.isArray(signed.items) ? signed.items.length : 0,
    netTotal: text(signed.netTotal),
    grandTotal: text(signed.grandTotal),
    companyTotal: text(signed.companyTotal),
    status: documentStatus === null ? null : documentStatus.toLowerCase(),
  };
}

/**
 * Posted, not cancelled payments against an invoice. Cancelling the invoice
 * would make the core cancel them too, as derived postings, which the gate
 * does not accept: each payment needs its own cancel approval first.
 */
export async function livePaymentsOf(fyo: Fyo, doc: Doc): Promise<string[]> {
  if (
    doc.schemaName !== 'SalesInvoice' &&
    doc.schemaName !== 'PurchaseInvoice'
  ) {
    return [];
  }

  const rows = (await fyo.db.getAll('PaymentFor', {
    fields: ['parent'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name as string,
    },
  })) as { parent: string }[];

  const live: string[] = [];
  for (const parent of [...new Set(rows.map((r) => r.parent))].sort()) {
    const payment = (await fyo.db.get('Payment', parent, [
      'submitted',
      'cancelled',
    ])) as {
      submitted?: unknown;
      cancelled?: unknown;
    };
    if (payment?.submitted && !payment.cancelled) live.push(parent);
  }
  return live;
}

export function livePaymentsError(
  schemaName: string,
  name: string,
  payments: string[]
) {
  return new AgentToolError(
    'CONFLICT',
    `${schemaName} ${name} has posted payments (${payments.join(
      ', '
    )}). Cancel each payment first, each with its own cancel approval (request_approval { schemaName: "Payment", name, action: "cancel" }, then cancel_document); the invoice can be cancelled after that. Nothing was cancelled.`,
    { field: 'name', payments }
  );
}

const PAYMENT_STAYS = 'PAYMENT_CANNOT_BE_CANCELLED';

/** Where a cancel is refused: asked for, approved (its id), or under way. */
type CancelStage =
  | { at: 'request' }
  | { at: 'cancel' }
  | { at: 'approve'; id: string };

/**
 * Issue 495: what refuses the cancel of `doc` whatever else is cancelled: its
 * closed period or partnership year, its e-invoice, its InvoiceNow file, or a
 * payment of it that is refused so itself. Asked before all that names
 * documents to cancel first: they would be cancelled for nothing. The core
 * and its gate ask the same again.
 */
export async function assertNotRefusedForGood(
  fyo: Fyo,
  doc: Doc,
  stage: CancelStage
): Promise<void> {
  await assertItselfOpen(fyo, doc, stage);
  const closed = await closedPaymentError(fyo, doc, stage);
  if (closed) throw closed;
}

async function assertItselfOpen(
  fyo: Fyo,
  doc: Doc,
  stage: CancelStage
): Promise<void> {
  const content = approvalContent(doc, 'cancel');
  const field = stage.at === 'approve' ? 'id' : 'name';
  await assertPeriodOpenFor(fyo, content, field);
  await assertPartnersYearOpenFor(
    doc,
    content,
    'cancel',
    field,
    stage.at === 'request' ? 'request' : 'approve'
  );
  try {
    await assertCancellableEInvoice(doc);
    await assertInvoiceNowCancellable(doc);
  } catch (error) {
    // At the decision no step is asked for: it can't be put right.
    if (
      stage.at === 'cancel' ||
      (stage.at === 'request' && error instanceof EInvoiceCancelError)
    )
      throw error;
    const { message, details } = toAgentToolError(error);
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      stage.at === 'request'
        ? `name: cancelling ${doc.schemaName} ${String(
            doc.name
          )} would be refused. ${message} No approval was requested.`
        : `Approval ${stage.id} can't be approved: ${message} Nothing was approved.`,
      {
        ...details,
        field,
        action: 'cancel',
        reason: details?.reason ?? details?.coreCode,
        schemaName: doc.schemaName,
        name: doc.name,
      }
    );
  }
}

/**
 * The first payment of `doc`, or journal entry that settles it, that can't be
 * cancelled: why `doc` can't be. A payment in another currency is an entry.
 */
async function closedPaymentError(
  fyo: Fyo,
  doc: Doc,
  stage: CancelStage
): Promise<AgentToolError | null> {
  const isInvoice = ['SalesInvoice', 'PurchaseInvoice'].includes(
    doc.schemaName
  );
  const entries = isInvoice
    ? await settlingJournalEntries(fyo, doc.schemaName, String(doc.name))
    : [];
  const all = [
    ...(await livePaymentsOf(fyo, doc)).map((name) => ['Payment', name]),
    ...entries.map((name) => ['JournalEntry', name]),
  ];
  for (const [schemaName, name] of all) {
    const settling = await loadProjected(fyo, schemaName, name);
    try {
      await assertItselfOpen(fyo, settling, stage);
    } catch (error) {
      if (!(error instanceof AgentToolError)) throw error;
      // Its own code and dates are the payment's, not this document's.
      return new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${doc.schemaName} ${String(
          doc.name
        )} can't be cancelled, because ${
          schemaName === 'Payment'
            ? `its payment ${name}`
            : `journal entry ${name}, which settles it,`
        } can't be. Cancel none of its payments${
          entries.length ? ' or of the entries that settle it' : ''
        }. ${error.message}${stage.at === 'approve' ? ' Nothing was approved.' : ''}`,
        {
          field: stage.at === 'approve' ? 'id' : 'name',
          reason: PAYMENT_STAYS,
          schemaName: doc.schemaName,
          name: doc.name,
          payment: { schemaName, name, code: error.code, ...error.details },
        }
      );
    }
  }
  return null;
}

/** What the gate says of the posted payments of `doc`; null without any. */
export async function paymentsInTheWay(
  fyo: Fyo,
  doc: Doc
): Promise<AgentToolError | null> {
  const payments = await livePaymentsOf(fyo, doc);
  if (!payments.length) return null;
  return (
    (await closedPaymentError(fyo, doc, { at: 'cancel' })) ??
    livePaymentsError(doc.schemaName, String(doc.name), payments)
  );
}

/**
 * Where a journal entry's approval content, as it would post, does not
 * balance: its debit and credit totals, and why when a cause is known. The
 * core refuses to submit such an entry (debit must equal credit), so no
 * approval is asked for it, and an approver shown one is warned. Null when
 * it balances, or for other documents.
 *
 * Known cause (core, JournalEntry/foreignCurrency.ts): a line on a
 * foreign-currency account given a company-currency amount but no
 * exchangeRate. Saving the draft posts the line at the book rate and adds the
 * exchange-difference line; re-applying the formulas (as submit does) reads
 * the posted amount as the given one, finds no difference and drops that
 * line. A line with exchangeRate keeps it.
 */
export function journalImbalance(
  content: Record<string, unknown>
): { debit: string; credit: string; cause: string | null } | null {
  if (content.schemaName !== 'JournalEntry' || !Array.isArray(content.accounts))
    return null;
  const rows = content.accounts as Record<string, unknown>[];
  const u = (v: unknown) => parseUnits(v ?? '0') ?? ZERO;
  let debit = ZERO;
  let credit = ZERO;
  for (const r of rows) {
    debit += u(r.debit);
    credit += u(r.credit);
  }
  if (debit === credit) return null;
  const rateless = rows.some(
    (r) =>
      r.currency &&
      !r.fxAdjustment &&
      !r.isExchangeDifference &&
      u(r.exchangeRate) === ZERO
  );
  return {
    debit: formatUnits(debit),
    credit: formatUnits(credit),
    cause: rateless
      ? 'a foreign-currency line has no exchangeRate, so the exchange-difference line is dropped when the entry is re-applied before posting; draft that line with exchangeRate (company-currency amount ÷ foreign amount)'
      : null,
  };
}

/**
 * Pacioli (#47, lead r16 item 5): documents made from an order, posted in
 * this order, stay within the order's lines (net of posted returns, each
 * counting the ones before it); refused before anyone approves. Posting
 * checks the same (Invoice / StockTransfer validate).
 */
export async function assertWithinOrders(
  fyo: Fyo,
  docs: Doc[],
  field: string
): Promise<void> {
  const issues = await orderQuantityProblems(
    fyo,
    docs as unknown as Parameters<typeof orderQuantityProblems>[1]
  );
  if (issues.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${issues.join('; ')}. Nothing was requested.`,
      { field, reason: 'ORDER_QUANTITY_REFUSED', issues }
    );
  }
}

/** One document's imbalance, in the request's words (batches.ts too). */
export function unbalancedWords(
  schemaName: unknown,
  name: unknown,
  off: { debit: string; credit: string; cause: string | null }
): string {
  return `${String(schemaName)} ${String(
    name
  )} does not balance as it would post (debit ${off.debit}, credit ${
    off.credit
  })${off.cause ? `: ${off.cause}` : ''}`;
}

/**
 * Task gb1 (os1 FU 1, lead 12-15): approving is refused when what was
 * requested doesn't balance as it would post, as the request is (a record
 * stored before the request-time check, or changed outside Pacioli and
 * still hashing). VALIDATION_ERROR, reason UNBALANCED; reject stays open.
 * `what` is "Approval APR-…" or "Approval batch APB-…"; `of` the batch's
 * document count (null for a single approval).
 */
export function unbalancedAtDecision(
  what: string,
  issues: {
    schemaName: string;
    name: string;
    debit: string;
    credit: string;
    cause: string | null;
  }[],
  of: number | null
): AgentToolError {
  const listed = issues
    .slice(0, 5)
    .map((i) => unbalancedWords(i.schemaName, i.name, i))
    .join('; ');
  const many = issues.length > 1;
  return new AgentToolError(
    'VALIDATION_ERROR',
    `${what} can't be approved: ${
      // verify gb1 S4-1: a one-document batch says it as a single does.
      of === null || of === 1
        ? listed
        : `${issues.length} of ${of} documents cannot be posted: ${listed}${
            issues.length > 5 ? '; …' : ''
          }`
    }. Nothing was approved; reject ${
      of === null ? 'it' : 'the batch'
    }, and the agent corrects the ${
      many ? 'entries' : 'entry'
    } and requests a new ${of === null ? 'approval' : 'batch'}.`,
    { field: 'id', reason: 'UNBALANCED', issues }
  );
}

/** Throws unless the content would post balanced (see journalImbalance). */
export function assertPostsBalanced(
  content: Record<string, unknown>,
  field: string
) {
  const off = journalImbalance(content);
  if (!off) return;
  const label = `${String(content.schemaName)} ${String(content.name)}`;
  const cause = off.cause ? `: ${off.cause}` : '';
  throw new AgentToolError(
    'VALIDATION_ERROR',
    `${field}: ${label} does not balance as it would post ` +
      `(debit ${off.debit}, credit ${off.credit}), so it cannot be posted` +
      `${cause}. Nothing was requested.`,
    {
      field,
      document: { schemaName: content.schemaName, name: content.name },
      debit: off.debit,
      credit: off.credit,
    }
  );
}

/* ------------------------------------------------------------------ */
/* Request                                                             */
/* ------------------------------------------------------------------ */

/**
 * #21 (lead r11 C1): a document of a till session goes through that
 * session's batch, requested at closing from the approval UI and decided by
 * a Human; never a single approval, nor another batch.
 */
export function tillSessionDocumentError(
  schemaName: string,
  name: string,
  session: string
): AgentToolError {
  return new AgentToolError(
    'VALIDATION_ERROR',
    `name: ${schemaName} ${name} belongs to till session ${session}; it is approved and posted with that session's batch, requested at closing from the approval UI (the cashier closes the session). It has no approval of its own. Nothing was requested or posted.`,
    {
      field: 'name',
      reason: 'TILL_SESSION_DOCUMENTS',
      schemaName,
      documentName: name,
      tillSession: session,
    }
  );
}

/**
 * #52 (lead r51): the core's export refusal as a request refusal, on
 * `name` (the field request_approval was given), keeping the core's code
 * and naming the field to fix. Anything else is rethrown as it is.
 */
async function assertExportRequestable(doc: Doc): Promise<void> {
  try {
    await assertExportPostable(doc);
  } catch (err) {
    if (!(err instanceof ExportError)) throw err;
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `name: ${notPostable(doc, err.message)} No approval was requested.`,
      {
        field: 'name',
        coreCode: err.code,
        fix: EXPORT_FIELDS[err.code],
        schemaName: doc.schemaName,
        name: doc.name as string,
        coreError: err.name,
      }
    );
  }
}

/**
 * The same draft was rejected: why it isn't asked for again, and what to do.
 * A cancel may be (issue 328, rejectedCancels.ts).
 */
function rejectedBefore(a: ApprovalRecord): AgentToolError {
  return new AgentToolError(
    'APPROVAL_REJECTED',
    `name: ${a.schemaName} ${a.name} with this exact content was rejected in ${
      a.id
    } by ${a.approverId ?? 'the approver'} (${
      a.decisionReason ?? 'no reason given'
    }). Tell the Human why it was rejected. Change the draft before asking again; only if the Human says nothing in it is wrong, discard it and make it again.`,
    { field: 'name', approvalId: a.id, contentHash: a.contentHash }
  );
}

/**
 * Issue 383: asked for again because a later no took back the approval that
 * there was: a new request, never "already requested".
 */
export type OverruledRequest = Overruled & { approval: string; words: string };
export const ASKED_ANEW =
  'The earlier approval was taken back by a later no; this is a new request.';

export async function requestApproval(
  fyo: Fyo,
  args: {
    /** A postable document; for `confirm` (#53), a PurchaseOrder. */
    schemaName: PostableSchema | 'PurchaseOrder' | 'Budget' | PapersOf;
    name: string;
    action?: ApprovalAction;
    agentId: string;
    reason: string;
    key: string;
    /**
     * #11: set only by the approver surface (a person's UI draft). Agent
     * tools never pass it.
     */
    draftedBy?: string | null;
    /** #70: a cancel's replacement, as the agent names it (unsigned). */
    replacement?: { schemaName: string; name: string } | null;
    /**
     * #87 (Product/UX r168): who pressed, from the approver surface only
     * (unsigned, shown with the request; draftedBy is the drafter).
     */
    askedBy?: string | null;
    /** Issue 328: the newest rejection, to ask for a cancel again after it. */
    rejected?: string | null;
  }
): Promise<{
  record: ApprovalRecord;
  created: boolean;
  superseded: string[];
  overruled?: OverruledRequest;
}> {
  const action: ApprovalAction = args.action ?? 'submit';
  const again = {
    schemaName: args.schemaName,
    name: args.name,
    reason: args.reason,
    rejected: args.rejected ?? null,
  };
  if (action !== 'cancel') assertRejectedNotNamed(again.rejected);
  // #87 (verifier-2 r118): a UI draft's maker is the person its first UI
  // request recorded. Asking again, whoever asks (the caller stays in
  // requestedBy), keeps that person, so the second-approver rule reads
  // who drafted it, not who clicked.
  const claimed = args.draftedBy?.trim() || null;
  const draftedBy = claimed
    ? (await firstDrafter(fyo, args.schemaName, args.name)) ?? claimed
    : null;
  // #95 P2: an agent's request records whom the owner says it drafts for.
  const draftedFor = draftedBy ? null : await agentDraftsFor(fyo);
  const doc = await loadProjected(fyo, args.schemaName, args.name);
  // #21 (lead r11 C1): a till session's document is approved and posted
  // with its session's batch only (Human only, the till header signed).
  if (doc.tillSession)
    throw tillSessionDocumentError(
      args.schemaName,
      args.name,
      String(doc.tillSession)
    );
  const mismatch = actionMismatch(doc, action);
  if (mismatch) {
    throw new AgentToolError(
      'CONFLICT',
      `name: ${args.schemaName} ${args.name} is ${mismatch}; ${
        isCustomsPaper(args.schemaName)
          ? 'a draft is approved with action "confirm", and what is approved is taken back with "cancel"'
          : action === 'submit'
          ? 'only drafts can be approved for posting'
          : action === 'confirm' && args.schemaName === BUDGET
          ? 'only a draft budget is made official with an approval (set_budget drafts; a revision names the budget it revises)'
          : action === 'confirm'
          ? 'only a draft purchase order is confirmed with an approval'
          : 'only posted documents can be approved for cancellation'
      }`,
      { field: 'name', action, status: documentStatusOf(doc) }
    );
  }
  // Issue 403: what customs papers need, for a confirm and for a cancel.
  if (isCustomsPaper(doc.schemaName))
    await assertCustomsAllowed(fyo, doc, action, 'request');
  // #53: what a confirm of this purchase order needs, before anyone decides.
  // Issue 233 round 2: a budget's own (lines; its base still in force).
  else if (action === 'confirm')
    await (doc.schemaName === BUDGET
      ? assertBudgetRequestable(fyo, doc)
      : assertConfirmRequestable(fyo, doc));
  const replacement = args.replacement ?? null;
  if (replacement) await assertReplacement(fyo, doc, action, replacement);

  if (action === 'cancel') {
    // Issue 328: a rejected one first. What stands in its way now is not to be
    // cleared before the rejection has been read. An open request is returned
    // below as it is, whatever was rejected.
    const all = await listApprovalRecords(fyo, {
      schemaName: args.schemaName,
      name: args.name,
      action,
    });
    const hash = contentHashOf(approvalContent(doc, action));
    if (
      !all.some(
        (a) =>
          a.contentHash === hash &&
          (a.status === 'pending' ||
            (a.status === 'approved' && !overruledBy(a, all)))
      )
    )
      await assertRejectionNamed(fyo, again, all);
    // Issues 491, 495: what no step can change, before all that names steps.
    await assertNotRefusedForGood(fyo, doc, { at: 'request' });
    const payments = await livePaymentsOf(fyo, doc);
    if (payments.length)
      throw livePaymentsError(args.schemaName, args.name, payments);
    // A document a reconciled bank line clears cannot be cancelled (the
    // core's beforeCancel refuses it, BANK_DOCUMENT_RECONCILED): say so now
    // rather than ask an approver for a cancel that cannot happen.
    await assertNotClearedByBankLine(doc);
    // Issue 317: nor a refund that a journal entry ties to its note.
    if (doc.schemaName === 'Payment' || doc.schemaName === 'JournalEntry')
      await assertRefundNotTied(doc);
    // Issue 201: nor a return whose points have been used since.
    await assertReturnedPointsUnspent(doc, 'name');
    // Issue 208: nor one that would leave goods worth less than nothing.
    await assertCancelKeepsStockWorth(doc, 'name');
  }

  const content = approvalContent(doc, action);
  // A confirm posts nothing: no posting checks (#53).
  await assertPeriodOpenFor(fyo, content);
  // Issue 254: an invoice posting would refuse. Before what reads its
  // posting: with no discount account there is none to read.
  if (action === 'submit') await assertInvoiceRequestable(doc, 'name');
  await assertPartnersYearOpenFor(doc, content, action, 'name', 'request');
  if (action === 'submit') await assertAccountsEnabledFor(doc);
  if (action === 'submit') assertPostsBalanced(content, 'name');
  // Pacioli (#47, lead r16 item 5): a document made from an order stays
  // within the order's lines; refused here, before anyone approves.
  if (action === 'submit') await assertWithinOrders(fyo, [doc], 'name');
  // #52 (lead r43 B): an Indian export the core would refuse at submit
  // (address, tax, LUT, its note's type) is refused here, before anyone
  // approves. Read-only; the submit runs the same guard. On `name`, as the
  // other refusals here (lead r51); the field to fix is in `fix`.
  if (action === 'submit') await assertExportRequestable(doc);
  // #63 (lead r94/r96): a stock draft valuation would refuse at posting
  // (the core's own check, read-only) is refused here, before anyone
  // decides on it or is shown a cost that would never be booked.
  if (action === 'submit') await assertDraftPostable(doc, 'name');
  // #42 P4 (lead r114): a cost centre disabled or a project closed after the
  // draft was saved: the core refuses it at submit, so no approval is asked.
  if (action === 'submit') await assertDimensionsPostable(doc, 'name');
  // core2 r183 (r179's follow-up): an older Vietnamese draft on the other
  // side's VAT template; the core refuses it at submit.
  // Issue 261: and a purchase order's, before its sign-off is asked for.
  if (action !== 'cancel') await assertVatSideRequestable(doc, 'name');
  // Issue 245 round 3 (task dw3): a payment holding money finer than the
  // company currency; the core refuses it at submit, and its posting would
  // be signed rounded.
  if (action === 'submit') await assertPaymentExactRequestable(doc, 'name');
  // Task lp1 (#179): a return of a sale that redeemed points; the core
  // refuses it at submit.
  if (action === 'submit') assertNotRedeemedReturn(doc, 'name');
  // Issue 192: a return's draft that gives back more than was paid.
  if (action === 'submit') await assertNotOverReturn(doc, 'name');
  // Task lp1 (follow-ups 28, 29): a payment or a journal line against an
  // invoice settled since; posting's own check.
  if (action === 'submit') await assertSettlesWhatIsOwed(fyo, doc, 'name');
  // task gstn (#120, L-gstn-1 = A): a Singapore SRCA-S sale whose customer
  // has no GST registration number; the core refuses it at submit.
  if (action === 'submit') {
    const srcaS = await srcaSNoCustomerGst(doc);
    if (srcaS)
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `party: ${srcaS.message
          .replace(' and post again,', ' and ask for approval again,')
          .replace(/Nothing was posted\.$/, 'No approval was requested.')}`,
        {
          field: 'party',
          schemaName: doc.schemaName,
          name: doc.name as string,
          coreCode: srcaS.code,
          party: srcaS.party,
        }
      );
  }
  // #111 P5 (core2 r185): a profit remittance not yet paid whose year
  // doesn't allow it; the core refuses it at submit.
  if (action === 'submit') await assertRemittanceRequestable(doc, 'name');
  // #114 6a (agent r188, contract §3/§7): a credit note whose original's
  // e-invoice isn't issued yet, or was refused: the core's posting refuses
  // it (EINVOICE_PENDING / EINVOICE_ORIGINAL_NOT_ISSUED, on returnAgainst),
  // so it is refused here, before anyone signs a posting that can't happen.
  if (action === 'submit') await assertAdjustableEInvoice(doc);
  // #114 (agent r207b): an invoice whose e-invoice block, as it would be
  // signed now, makes no symbol can't be issued (the sweep holds it,
  // no-symbol): refused here, before an approval is spent on it.
  if (action === 'submit' && args.schemaName === 'SalesInvoice')
    await assertEInvoiceSymbol(fyo, doc);
  // Lead r13 item 1: what it posts, signed with the decision and checked at
  // posting (a cancel reverses what was posted, so it stores none).
  const posting = action === 'submit' ? await requestPostingOf(doc) : null;
  // Issue 259: whatever else posting itself would refuse, after the checks
  // above, which name the step to take (a missing account in the settings).
  if (action === 'submit')
    await assertWouldPost(fyo, {
      schemaName: args.schemaName,
      name: args.name,
    });
  // Issue 328: and whatever else the core would refuse to cancel.
  // Issue 403: customs papers are cancelled by their approval, not by the tool.
  if (isCustomsPaper(args.schemaName))
    await assertCustomsWorks(fyo, { ...args, action });
  else if (action === 'cancel')
    await assertWouldCancel(fyo, {
      schemaName: args.schemaName,
      name: args.name,
    });
  const contentHash = contentHashOf(content);
  // Issue 359: refused now if nobody could approve it. While the rules can't
  // be trusted, asking goes on: only approving and posting wait.
  const judged: Judged = {
    schemaName: args.schemaName,
    name: args.name,
    action,
    content,
    posting: () => posting ?? postingOf(doc),
    asked: null,
  };
  const rules = await trustedRules(fyo);
  const assertApprovable = async (asked: Judged['asked']) => {
    if (rules)
      assertSomebodyCanApprove(
        fyo,
        await judge(fyo, rules, [{ ...judged, asked }]),
        'name'
      );
  };
  // #101 part 3 (agent r203b2): a shareholder distribution's checks, shown
  // with the request; null for any other document. Imported here, not at
  // the top: the tool's module reaches the journal tools, which import this.
  // Task k113 (issue 113 C7): or a cooperative's checks (members' capital,
  // an indivisible asset's disposal), in the same display-only column.
  const distributionChecks =
    action === 'submit' && args.schemaName === 'JournalEntry'
      ? (await (
          await import('./tools/shareholderDistribution')
        ).distributionChecksOfEntry(fyo, doc)) ??
        (await (await import('./coopChecks')).coopChecksOfEntry(fyo, doc))
      : null;
  // An approval stored before has no posting and stands as before; one
  // with a posting stands for this request only if it still posts that.
  const samePosting = (a: ApprovalRecord) =>
    !a.posting || !posting || !postingDifference(a.posting, posting);
  // #11: an agent's request and a person's UI request never stand in for
  // each other (each is posted by its own path), so each path reuses and
  // supersedes only its own; a UI request only the same person's.
  const all = await listApprovalRecords(fyo, {
    schemaName: args.schemaName,
    name: args.name,
    action,
  });
  const existing = all.filter((a) => sameAsker(a.draftedBy, draftedBy));

  const sameContent = existing.filter(
    (a) => a.contentHash === contentHash && samePosting(a)
  );
  // #87 (lead r164, r167): an approval decided under a key today's can't
  // check, or whose signature fails under it (invalid), posts nothing, so
  // it doesn't stand for this request: asking again makes a new one to
  // approve (the old one stays as it was decided).
  // Without a token to check with (none set, or none to use here), an
  // approved one stands as before; the gate refuses it anyway.
  let token: string | null = null;
  try {
    token = approverToken();
  } catch {
    token = null;
  }
  // #95 (lead r93 answer 1): an approval that lapsed (its named approver
  // revoked before it posted) posts nothing, so it doesn't stand for this
  // request: asking again makes a new one for another approver.
  const lapsedIds = new Set<string>();
  for (const a of sameContent)
    if (a.status === 'approved' && (await lapseNow(fyo, a)))
      lapsedIds.add(a.id);
  const notMet = new Set<string>();
  for (const a of rules ? sameContent : [])
    if (
      a.status === 'approved' &&
      (await refusalUnder(fyo, rules!, [{ ...judged, asked: askedOf(a) }], a))
    )
      notMet.add(a.id);
  // Issues 328, 383: nor one that a rejection has overruled.
  let overruled: OverruledRequest | null = null;
  const approvedSame = sameContent.filter((a) => a.status === 'approved');
  const rejections = approvedSame.length
    ? await rejectionsOf(
        fyo,
        { schemaName: args.schemaName, name: args.name, action },
        all
      )
    : [];
  for (const a of approvedSame) {
    const over = overruledBy(a, await rejectionsAgainst(fyo, a, rejections));
    if (!over) continue;
    notMet.add(a.id);
    if (action !== 'cancel' && !a.consumedAt && !lapsedIds.has(a.id))
      overruled ??= { approval: a.id, ...over, words: ASKED_ANEW };
  }
  // Issue 407: nor one asked for with another exemption of its customer, or
  // that a Delegate approved and a person has to.
  const remarked = new Set<string>();
  for (const a of sameContent)
    if (
      // Issue 268: from before a withdrawal: it can't be approved any more.
      (a.status === 'pending' &&
        (await isOvertaken(fyo, { ...a, isBatch: false }, [a], action))) ||
      (await stopOf(fyo, a, true)) ||
      (action === 'submit' &&
        a.status === 'approved' &&
        (await leftOutRefusal(fyo, a.id, a.approverKind, [a], true)))
    )
      remarked.add(a.id);
  const open = sameContent.find(
    (a) =>
      !lapsedIds.has(a.id) &&
      !remarked.has(a.id) &&
      // #95 P2: a pending request stands only if drafted for the same one.
      ((a.status === 'pending' && (a.draftedFor ?? null) === draftedFor) ||
        (a.status === 'approved' &&
          !(token && passedOverOnRequest(approvalSignatureCheck(token, a))) &&
          // Issues 359, 328: nor one the gate would refuse.
          !notMet.has(a.id)))
  );
  // As it stands among the requests: an open one where it was asked for.
  if (open?.status !== 'approved')
    await assertApprovable(open ? askedOf(open) : null);
  if (open) {
    // #70: a pending cancel takes the replacement named now (the agent's
    // pointer, unsigned); an approved one keeps what the approver saw.
    if (
      replacement &&
      open.status === 'pending' &&
      JSON.stringify(open.replacement) !== JSON.stringify(replacement)
    ) {
      await update(fyo, open.id, { replacement: JSON.stringify(replacement) });
      return {
        record: (await getApproval(fyo, open.id))!,
        created: false,
        superseded: [],
      };
    }
    return { record: open, created: false, superseded: [] };
  }

  const rejected =
    action !== 'cancel' && sameContent.find((a) => a.status === 'rejected');
  if (rejected) throw rejectedBefore(rejected);

  const make = async () => {
    const superseded: string[] = [];
    for (const a of existing) {
      if (a.status === 'pending') {
        await update(fyo, a.id, { status: 'superseded' });
        superseded.push(a.id);
      }
    }

    const id = await nextApprovalId(fyo);
    await fyo.doc
      .getNewDoc(
        AGENT_APPROVAL,
        {
          name: id,
          referenceType: args.schemaName,
          referenceName: args.name,
          action,
          status: 'pending',
          contentHash,
          snapshot: JSON.stringify(content),
          ...(posting ? { posting: JSON.stringify(posting) } : {}),
          requestedBy: args.agentId,
          requestReason: args.reason,
          requestKey: args.key,
          ...(draftedBy ? { draftedBy } : {}),
          ...(draftedFor ? { draftedFor } : {}),
          ...(draftedBy && args.askedBy?.trim()
            ? { askedBy: args.askedBy.trim() }
            : {}),
          ...(replacement ? { replacement: JSON.stringify(replacement) } : {}),
          // #101 part 3 (agent r203b2, Product/UX S3-2): a shareholder
          // distribution's checks, for the owner's card: display only, read
          // after contentHash and the posting, and outside the signature.
          ...(distributionChecks
            ? { distributionChecks: JSON.stringify(distributionChecks) }
            : {}),
          // What a later document's rules add up; outside the signature.
          ...(rules ? (await countedColumns(fyo, [judged]))[0] : {}),
        },
        false
      )
      .sync();
    if (action === 'submit')
      await noteExemptions(fyo, id, [{ name: args.name, snapshot: content }]);

    return {
      record: (await getApproval(fyo, id))!,
      created: true,
      superseded,
      ...(overruled ? { overruled } : {}),
    };
  };
  if (action !== 'cancel') return make();
  // Issue 328: the rejections are counted where the new request is made.
  return withDbTransaction(fyo, async () => {
    const now = await listApprovalRecords(fyo, {
      schemaName: args.schemaName,
      name: args.name,
      action,
    });
    await assertRejectionNamed(fyo, again, now);
    await assertWaited(fyo, again, now);
    return make();
  });
}

/**
 * #87 (verifier-2 r118, lead r167): who drafted a document in the approval
 * UI: the draftedBy of the earliest request for it that recorded one, a
 * single approval (any action, any status) or a batch holding it, or null
 * when no UI request was ever made for it. A later request keeps this
 * person whoever claims otherwise, so the second-approver rule reads who
 * drafted it, not who asked.
 */
export async function firstDrafter(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string | null> {
  // The batch schemas by name: batches.ts imports this module.
  const AGENT_APPROVAL_BATCH = 'AgentApprovalBatch';
  const AGENT_APPROVAL_BATCH_ITEM = 'AgentApprovalBatchItem';
  const ref = { referenceType: schemaName, referenceName: name };
  const singles = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name', 'draftedBy', 'created'],
    filters: ref as never,
  })) as Record<string, unknown>[];
  const items = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
    fields: ['batch'],
    filters: ref as never,
  })) as { batch: string }[];
  const batchIds = [...new Set(items.map((i) => i.batch))];
  const batches = batchIds.length
    ? ((await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
        fields: ['name', 'draftedBy', 'created'],
        filters: { name: ['in', batchIds] } as never,
      })) as Record<string, unknown>[])
    : [];
  // Oldest first: created (millisecond resolution), then singles before
  // batches, then the sequence number within a kind (an arbitrary but
  // fixed order for the same millisecond; verifier r123).
  const seq = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
  const rows = [
    ...singles.map((r) => ({ r, kind: 0 })),
    ...batches.map((r) => ({ r, kind: 1 })),
  ]
    .filter(({ r }) => typeof r.draftedBy === 'string' && r.draftedBy.trim())
    .map(({ r, kind }) => ({
      at: toISO(r.created) ?? '',
      seq: seq(r.name as string),
      kind,
      by: (r.draftedBy as string).trim(),
    }))
    .sort(
      (a, b) => a.at.localeCompare(b.at) || a.kind - b.kind || a.seq - b.seq
    );
  return rows[0]?.by ?? null;
}

/**
 * #53: a purchase order's confirm request: lines, the party's currency
 * (#61), and a rate for a foreign order while a threshold is set
 * (RATE_REQUIRED). Refusals on `name`, keeping the core's code.
 */
async function assertConfirmRequestable(fyo: Fyo, doc: Doc): Promise<void> {
  const order = doc as Order;
  const label = `${doc.schemaName} ${String(doc.name)}`;
  if (!order.items?.length) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `name: ${label} has no lines to confirm.`,
      {
        field: 'name',
      }
    );
  }
  // Issue 190: confirm_order refuses a line at 0, so nobody is asked first.
  try {
    order.assertLineQuantities();
  } catch (err) {
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `name: ${(err as Error).message} No approval was requested.`,
      {
        field: 'name',
      }
    );
  }
  let requirement: Awaited<ReturnType<typeof signOffRequirement>>;
  try {
    await order.assertPartyCurrency();
    requirement = await signOffRequirement(order);
  } catch (err) {
    if (!(err instanceof OrderError)) throw err;
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `name: ${err.message} No approval was requested.`,
      {
        field: 'name',
        coreCode: err.code,
        ...(err.code === 'RATE_REQUIRED'
          ? { fix: err.rateField ?? 'exchangeRate' }
          : {}),
      }
    );
  }
  // Lead r58 (agent-dev's note 1): no sign-off asked for "just in case". One
  // that isn't needed would still be used at the confirm (D4) and then lock
  // the order to reductions (change B). A pending request stays valid if the
  // threshold moves later: only the request is judged here.
  // Issue 359: an approval rule can ask for it below the threshold too. While
  // the rules can't be trusted, asking works: they may ask for it.
  if (!requirement.required && !(await ruleMayAskSignOff(fyo, doc))) {
    throw new AgentToolError(
      'CONFLICT',
      `name: ${label} needs no sign-off: its total is ${
        requirement.companyTotal ?? 'unknown'
      } ${String(order.companyCurrency)}, ${
        requirement.threshold === null
          ? 'and no threshold is set'
          : `not above the threshold ${requirement.threshold}`
      }. Confirm it with confirm_order; no approval was requested.`,
      {
        field: 'name',
        reason: 'SIGN_OFF_NOT_NEEDED',
        companyTotal: requirement.companyTotal,
        threshold: requirement.threshold,
      }
    );
  }
}

/* ------------------------------------------------------------------ */
/* Decide (approver surface only)                                      */
/* ------------------------------------------------------------------ */

export interface DecideInput {
  decision: Decision;
  approverId: string;
  approverKind: ApproverKind;
  reason: string;
}

/**
 * #70 (agent r197): a decision on an approval (or batch) already decided,
 * as data beside the message: `reason` ALREADY_DECIDED, the approval, the
 * decision it has, who decided (as the approvals list shows them: kind and
 * name), `decidedAt` and `decidedOn` (its wall clock in the company's zone,
 * `timeZone` beside it, #84). `sameSignIn`: the deciding sign-in is the
 * caller's own (another tab or screen of theirs), so the message doesn't
 * send them to the agent. Still CONFLICT (409): what is refused, and that
 * nothing changes, is as before.
 */
/**
 * agent r198: the decider's name for a refusal. A named approver's
 * approverId is its sign-in's full name; a Delegate's is how the list
 * labels it. The owner key's Human decision is the owner's recorded name
 * when it was decided under it, else `the owner`: never an empty name or
 * whatever id the client sent before the name was set.
 */
async function deciderName(
  fyo: Fyo,
  rec: {
    approverId: string | null;
    approverKind: string | null;
    approverCredential: string | null;
  }
): Promise<string> {
  const id = (rec.approverId ?? '').trim();
  // `|| OWNER_WORD` is defensive: the decide route refuses an empty or blank
  // approverId (VALIDATION_ERROR, s.string's min 1 after trim) before
  // anything is decided, so a decided row always has one (pinned in
  // testAlreadyDecided70, agent r199). Never an empty name.
  if (rec.approverCredential !== null || rec.approverKind === 'delegate')
    return id || OWNER_WORD;
  const owner = await ownerApproverName(fyo);
  return owner !== null && id === owner ? owner : OWNER_WORD;
}

const OWNER_WORD = 'the owner';

export async function alreadyDecided(
  fyo: Fyo,
  noun: 'Approval' | 'Approval batch',
  id: string,
  rec: {
    status: string;
    approverId: string | null;
    approverKind: string | null;
    approverCredential: string | null;
    decidedAt: string | null;
  },
  credential: string
): Promise<AgentToolError> {
  const { timeZone } = await companyTimeZone(fyo);
  const at = rec.decidedAt ? new Date(rec.decidedAt) : null;
  const decidedOn =
    at && !Number.isNaN(at.getTime()) && timeZone
      ? wallClockIn(at, timeZone)
      : null;
  // The owner key's decision stores no credential (#95): it reads as the
  // owner's.
  const sameSignIn = (rec.approverCredential ?? 'owner') === credential;
  // The words stay as before for older clients; only the advice to ask the
  // agent goes when the caller decided it themselves.
  const message =
    `${noun} ${id} was already ${rec.status} by ${rec.approverId ?? '?'} at ${
      rec.decidedAt ?? '?'
    }; decisions are final.` +
    (noun === 'Approval' && !sameSignIn
      ? ' Ask the agent to request a new approval if the document should be reconsidered.'
      : '');
  return new AgentToolError('CONFLICT', message, {
    field: 'id',
    status: rec.status,
    reason: 'ALREADY_DECIDED',
    approval: id,
    decision: rec.status,
    // As the approvals list shows the decider (kind, and approverId as the
    // name: a named approver's is its sign-in's full name). Never the
    // credential, a key or a token. agent r198 (verifier r143 S4-1): the
    // owner key's Human decision before the owner's name was recorded
    // carries whatever the client sent, so it is named in a plain word.
    decidedBy: {
      name: await deciderName(fyo, rec),
      approverKind: rec.approverKind,
      approverId: rec.approverId,
    },
    decidedAt: rec.decidedAt,
    decidedOn,
    timeZone,
    sameSignIn,
  });
}

/** Issue 378: one decision is one request (models/requestReads.ts). */
export function decideApproval(
  ...args: Parameters<typeof decideApprovalNow>
): Promise<{ record: ApprovalRecord; replayed: boolean }> {
  return inOneRequest(args[0], () => decideApprovalNow(...args));
}

async function decideApprovalNow(
  fyo: Fyo,
  id: string,
  input: DecideInput,
  token: string,
  // #95: who decides: `owner` (the company's approver key, the CLI and
  // every caller before #95) or a named approver's APC id.
  credential = 'owner',
  // Issue 360: what their passkey signed of it (passkeyDecisions.ts).
  passkey: PasskeyColumns = NO_PASSKEY_COLUMNS,
  // Issue 414: the browser (SIB-…) of whoever signed in with a password.
  approverDevice: string | null = null
): Promise<{ record: ApprovalRecord; replayed: boolean }> {
  assertApproverCompany(fyo);
  // #95 S3-1: the sign-in still live now, at the head of the queue.
  await assertCredentialLive(fyo, credential, approverDevice);
  const approval = await getApproval(fyo, id);
  if (!approval) {
    throw new AgentToolError('NOT_FOUND', `Approval "${id}" does not exist`, {
      field: 'id',
    });
  }

  const target = input.decision === 'approve' ? 'approved' : 'rejected';
  if (approval.status === 'approved' || approval.status === 'rejected') {
    if (
      approval.status === target &&
      approval.approverId === input.approverId &&
      approval.approverKind === input.approverKind &&
      approval.decisionReason === input.reason
    ) {
      return { record: approval, replayed: true };
    }

    throw await alreadyDecided(fyo, 'Approval', id, approval, credential);
  }

  // #95 (lead r93 answer 5): the owner key decides as Human under the
  // owner's recorded name, once set.
  await assertDeciderName(fyo, credential, input);

  if (!snapshotValid(approval)) {
    throw new AgentToolError(
      'APPROVAL_INVALID',
      `Approval ${id}: its stored snapshot does not hash to its contentHash, so what you would be shown is not what was requested (the row was changed outside Pacioli). Nothing was decided; ask the agent to request a new approval.`,
      { field: 'id' }
    );
  }

  if (approval.status === 'superseded') {
    throw new AgentToolError(
      'CONFLICT',
      `Approval ${id} was superseded by a newer request for ${approval.schemaName} ${approval.name}; decide the newest one.`,
      { field: 'id', status: approval.status }
    );
  }

  // Task gb1: nor what doesn't balance as it would post (as at request).
  if (input.decision === 'approve' && approval.action === 'submit') {
    const off = journalImbalance(documentContentOf(approval.snapshot) ?? {});
    if (off)
      throw unbalancedAtDecision(
        `Approval ${id}`,
        [{ schemaName: approval.schemaName, name: approval.name, ...off }],
        null
      );
  }

  // Issue 359: rejecting works for everybody who may decide, and while the
  // rules can't be trusted; approving doesn't.
  const rules =
    input.decision === 'approve'
      ? await rulesInForce(fyo)
      : await trustedRules(fyo);
  if (rules) assertSignInKnown(rules, credential);

  const doc = await loadProjected(
    fyo,
    approval.schemaName,
    approval.name,
    'id'
  );
  const mismatch = actionMismatch(doc, approval.action);
  if (mismatch) {
    throw new AgentToolError(
      'CONFLICT',
      `${approval.schemaName} ${approval.name} is ${mismatch}; approval ${id} (${approval.action}) no longer applies`,
      { field: 'id', action: approval.action }
    );
  }
  // Issue 233 round 2: a budget is approved by a person, and only while the
  // budget it revises is still in force.
  if (input.decision === 'approve' && approval.schemaName === BUDGET)
    await assertBudgetApprovable(fyo, id, doc, input.approverKind);
  // Issue 403: and customs papers, by a person too.
  if (input.decision === 'approve' && isCustomsPaper(approval.schemaName))
    await assertCustomsAllowed(
      fyo,
      doc,
      approval.action,
      'approve',
      input.approverKind
    );

  // Issue 328: nor a cancel that a person rejected, by a Delegate.
  if (input.decision === 'approve' && approval.action === 'cancel')
    await assertCancelApprovable(
      fyo,
      approval,
      { approverKind: input.approverKind, approverCredential: credential },
      await listApprovalRecords(fyo, {
        schemaName: approval.schemaName,
        name: approval.name,
        action: 'cancel',
      })
    );
  // Issue 383: nor a draft as a person rejected it, by a Delegate.
  if (input.decision === 'approve' && approval.action !== 'cancel') {
    const now = {
      ...approval,
      approverKind: input.approverKind,
      approverCredential: credential,
      decidedAt: new Date().toISOString(),
    };
    const own = await rejectionsOf(fyo, approval);
    await assertDraftApprovable(fyo, id, [
      {
        of: approval,
        now,
        rejections: await rejectionsAgainst(fyo, now, own),
      },
    ]);
  }

  // Task lp1 (#179): nor a return of a sale that redeemed points, asked for
  // before its request was refused.
  if (input.decision === 'approve' && approval.action === 'submit')
    assertRedeemedReturnNotApproved(doc, `Approval ${id}`, false);
  // Issue 245 round 3: nor a payment holding money finer than the company
  // currency, asked for before its request was refused.
  if (input.decision === 'approve' && approval.action === 'submit')
    await assertPaymentExactApprovable(doc, `Approval ${id}`, false);
  if (input.decision === 'approve' && approval.action === 'cancel') {
    // Issues 491, 495: what no step can change before all that names steps,
    // as at the request.
    await assertNotRefusedForGood(fyo, doc, { at: 'approve', id });
    // Issue 201: nor the cancel of one whose points have been used since.
    await assertReturnedPointsUnspent(doc, 'id', `Approval ${id}`);
    // Issue 208: nor one that would leave goods worth less than nothing.
    await assertCancelKeepsStockWorth(doc, 'id', `Approval ${id}`);
  }
  // Issue 192: nor a return that gives back more than was paid.
  if (input.decision === 'approve' && approval.action === 'submit')
    await assertOverReturnNotApproved(doc, `Approval ${id}`, false);

  const currentContent = approvalContent(doc, approval.action);
  if (input.decision === 'approve')
    await assertPeriodOpenFor(fyo, currentContent, 'id');
  // Issue 254: nor an invoice posting would refuse, whether it was asked for
  // before its request was refused or could post then (its account removed).
  if (input.decision === 'approve' && approval.action === 'submit')
    await assertInvoiceApprovable(doc, `Approval ${id}`);
  if (input.decision === 'approve')
    await assertPartnersYearOpenFor(
      doc,
      currentContent,
      approval.action,
      'id',
      'approve'
    );
  if (input.decision === 'approve' && approval.action === 'submit') {
    await assertAccountsEnabledFor(doc, 'id');
  }
  const currentHash = contentHashOf(currentContent);
  if (
    input.decision === 'approve' &&
    !contentMatches(approval, currentContent)
  ) {
    // #114 round 2 (D): name the e-invoice field that moved, when one did.
    const moved = signedEInvoiceChanges(
      approval.snapshot,
      documentContentOf(currentContent)?.einvoice
    );
    const direction = directionCorrected(approval, currentContent);
    const returns = returnsMovedSentence(
      await returnsMovedSince(doc, approval.requestedAt)
    );
    // Issue 354: the cause posting would name. Words only: it is refused.
    const cause =
      moved.length || direction || returns
        ? null
        : await staleCauseNow(fyo, approval, currentContent);
    const also =
      coversMoreNow(cause) && approval.action === 'submit'
        ? await alsoMoved(fyo, approval, () => postingOf(doc))
        : '';
    throw new AgentToolError(
      'APPROVAL_STALE',
      `${approval.schemaName} ${approval.name} ${
        cause
          ? `isn't what approval ${id} was requested for any more`
          : `changed after approval ${id} was requested`
      } (requested content ${approval.contentHash.slice(
        0,
        12
      )}…, now ${currentHash.slice(0, 12)}…).${einvoiceMovedSentence(
        moved
      )}${directionCorrectedSentence(direction)}${returns}${
        cause ? ` ${whyWords(cause)}.` : ''
      }${also} Nothing was approved; the agent must request a new approval for the current content.`,
      {
        field: 'id',
        approvalContentHash: approval.contentHash,
        currentContentHash: currentHash,
        ...(moved.length ? { einvoiceMoved: moved } : {}),
        ...(direction ? { directionCorrected: direction } : {}),
        ...whyFields(cause),
      }
    );
  }

  // Issue 407: nor what its request noted another exemption for; and with
  // one that its customer doesn't have, only a person.
  if (input.decision === 'approve') {
    const stop = await stopOf(fyo, approval);
    if (stop) throw stopError(stop, approval, `Approval ${id}`);
    if (approval.action === 'submit')
      await assertExemptionSeen(fyo, id, input.approverKind, [
        approval,
      ]);
  }

  // Lead r13 item 1: and it still posts what was requested, so the
  // approver approves what posts.
  if (input.decision === 'approve' && approval.posting) {
    const difference = postingDifference(
      approval.posting,
      await postingOf(doc),
      (a) => fyo.format(fyo.pesa(a), 'Currency')
    );
    if (difference)
      throw postsDifferentlyAtDecision(
        approval,
        difference,
        returnsMovedSentence(await returnsMovedSince(doc, approval.requestedAt))
      );
  }
  // Issue 215 (lead): nor one posting would refuse for goods a later outflow
  // took, as the request refuses it (#63); its cost reads, so only asked.
  if (input.decision === 'approve' && approval.action === 'submit') {
    const refusal = await outflowRefusal(doc);
    if (refusal) throw cantPostAtDecision(doc, refusal, `Approval ${id}`);
  }
  // #86 (lead r165): nor is a draft approved whose pricing or loyalty
  // redemption posting would refuse (APPROVAL_STALE there too).
  if (
    input.decision === 'approve' &&
    approval.action === 'submit' &&
    approval.schemaName === ModelNameEnum.SalesInvoice
  ) {
    const drift = await pricingDrift(fyo, doc);
    if (drift.length) throw pricingDriftAtDecision(approval, drift);
  }
  // core r125 (#118): nor a year-end close posting would refuse as stale.
  if (
    input.decision === 'approve' &&
    approval.action === 'submit' &&
    approval.schemaName === ModelNameEnum.JournalEntry
  ) {
    const stale = await closeUnitStaleness(fyo, doc, approval.status);
    if (stale) throw closingStaleAtDecision(approval, stale);
    // task g113 (d113 FU 4, lead's decision): nor a cooperative's income
    // distribution posting would refuse (DISTRIBUTION_STALE), as the close.
    const dist = await distributionStaleView(fyo, doc);
    if (dist) throw distributionStaleAtDecision(approval, dist);
  }
  // Task lp1 (follow-ups 28, 29): nor what takes more than its invoice owes.
  if (input.decision === 'approve' && approval.action === 'submit') {
    const settled = await settledRefusal(fyo, doc);
    if (settled) throw settledAtDecision(doc, settled, `Approval ${id}`, null);
  }
  // core2 r183: nor an older Vietnamese draft on the other side's VAT
  // template (a request made before r183): its submit is refused.
  // Issue 261: nor a purchase order's sign-off, whose confirm is refused.
  if (input.decision === 'approve' && approval.action !== 'cancel')
    await assertVatSideApprovable(doc, 'id');

  // A no is never dated before a yes that it takes back (lastDecision.ts).
  const clock = new Date().toISOString();
  const dated =
    input.decision === 'reject'
      ? await timeOfNo(fyo, approval.action, [approval])
      : null;
  const decidedAt = dated?.decidedAt ?? clock;
  // #95: a named approver's credential is stored and signed; the owner
  // key's decision stores none, so it signs byte for byte as before #95
  // (v2–v5), and reads as the owner's (credentialOfDecision).
  const storedCredential = credential === 'owner' ? null : credential;
  // Issue 359: an approval signs the rules it was judged under.
  const under = rulesOfDecision(input.decision === 'approve' ? rules : null);
  const given = input.decision === 'approve' ? passkey : NO_PASSKEY_COLUMNS;
  const deciding = {
    ...approval,
    status: target as ApprovalStatus,
    approverId: input.approverId,
    approverKind: input.approverKind,
    decisionReason: input.reason,
    decidedAt,
    approverCredential: storedCredential,
    approverDevice,
    ...under,
    ...given,
  };

  // Issue 359: by somebody that every rule that applies asks for, with the
  // amount and the posting that are signed; and with a passkey (issue 360).
  if (input.decision === 'approve' && rules)
    assertMeetsRules(fyo, await judge(fyo, rules, [judgedOf(approval, doc)]), {
      approverKind: input.approverKind,
      approverCredential: storedCredential,
      signed: await signedOnDevice(fyo, rules, deciding),
    });

  // #11: the drafter approving their own UI draft (refused for a Delegate,
  // or while a second approver is required).
  const selfApproved = await selfApprovalOf(
    fyo,
    approval,
    input,
    credential,
    [{ schemaName: approval.schemaName, name: approval.name }]
  );

  const signed = { ...deciding, selfApproved };

  // #70 (lead r132, verifier-2 r103 note 2): a cancel's replacement is the
  // agent's pointer, unsigned, and can change while the cancel waits. The
  // replacement as it stood at the decision is recorded in the approver
  // action log with it, in one transaction: what the approver saw.
  await withDbTransaction(fyo, async () => {
    await update(fyo, id, {
      status: target,
      approverId: input.approverId,
      approverKind: input.approverKind,
      decisionReason: input.reason,
      decidedAt,
      signature: sign(token, signed),
      keyId: keyIdFor(token),
      approverCredential: storedCredential,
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
        detail: {
          approval: id,
          schemaName: approval.schemaName,
          name: approval.name,
          decidedAt,
          clock,
        },
      });
    // Issue 233 round 2: approving a budget makes it official now (the one
    // it revises superseded), and the approval is used by it.
    if (approval.schemaName === BUDGET && target === 'approved') {
      const { superseded } = await makeOfficial(fyo, {
        name: approval.name,
        approval: id,
        approvedBy: input.approverId,
        at: decidedAt,
      });
      await update(fyo, id, {
        consumedAt: decidedAt,
        consumedBy: `${input.approverKind}:${input.approverId}`,
        consumedByKey: `decide:${id}`,
      });
      await recordApproverAction(fyo, {
        action: 'make_budget_official',
        approverId: input.approverId,
        approverKind: input.approverKind,
        reason: input.reason,
        detail: {
          approval: id,
          budget: approval.name,
          superseded,
          ...(storedCredential ? { approverCredential: storedCredential } : {}),
          ...(approverDevice ? { approverDevice } : {}),
        },
      });
    }
    // Issue 403: customs papers stand, or are cancelled, with the decision.
    const papers = isCustomsPaper(approval.schemaName) && target === 'approved';
    if (papers) {
      const { records, declarationNo: papersNumber } = await carryOutCustoms(
        fyo,
        approval,
        input.approverKind,
        (now) => contentMatches(approval, approvalContent(now, approval.action))
      );
      await update(fyo, id, {
        consumedAt: decidedAt,
        consumedBy: `${input.approverKind}:${input.approverId}`,
        consumedByKey: `decide:${id}`,
      });
      if (approval.action === 'confirm')
        await recordApproverAction(fyo, {
          action: 'approve_customs',
          approverId: input.approverId,
          approverKind: input.approverKind,
          reason: input.reason,
          detail: {
            approval: id,
            name: papersNumber,
            records,
            ...(storedCredential
              ? { approverCredential: storedCredential }
              : {}),
          },
        });
    }
    if (approval.action === 'cancel')
      await recordApproverAction(fyo, {
        action: 'decide_cancel',
        approverId: input.approverId,
        approverKind: input.approverKind,
        reason: input.reason,
        detail: {
          approval: id,
          schemaName: approval.schemaName,
          name: approval.name,
          decision: input.decision,
          replacement: approval.replacement,
          ...(storedCredential ? { approverCredential: storedCredential } : {}),
          ...(approverDevice ? { approverDevice } : {}),
        },
      });
    // Issue 259: kept only if it posts, tried with this very approval.
    if (target === 'approved' && approval.action === 'submit')
      await assertApprovedPosts(fyo, approval);
    // Issue 328: and a cancel only if it can be made.
    if (target === 'approved' && approval.action === 'cancel' && !papers)
      await assertApprovedCancels(fyo, approval);
  });

  return { record: (await getApproval(fyo, id))!, replayed: false };
}

/** That what `a` covers posts other amounts now, in words; '' if not. */
export async function alsoMoved(
  fyo: Fyo,
  a: Pick<ApprovalRecord, 'schemaName' | 'posting'> & { status: string },
  postingNow?: () => Promise<PostingLine[]>
): Promise<string> {
  if (!a.posting || !postingNow) return '';
  try {
    const moved = postingDifference(a.posting, await postingNow(), (amount) =>
      fyo.format(fyo.pesa(amount), 'Currency')
    );
    return alsoMovedWords(
      a.schemaName,
      moved,
      a.status === 'approved' ? 'approved' : 'requested'
    );
  } catch {
    // It is refused in any case; this is only words.
    return '';
  }
}

/** #114 round 2 (D): the signed block against `now` (paths that moved). */
export function signedEInvoiceChanges(
  snapshot: Record<string, unknown> | null | undefined,
  now: unknown
): string[] {
  return einvoiceChanges(documentContentOf(snapshot ?? {})?.einvoice, now);
}

/** " The e-invoice block moved: …" ('' when nothing did: words as before). */
export function einvoiceMovedSentence(moved: string[]): string {
  return moved.length
    ? ` What its e-invoice prints moved: ${einvoiceMovedWords(moved)}.`
    : '';
}

export interface DirectionCorrected {
  was: string;
  now: string;
}

/**
 * Issue 271: a draft payment that an older version typed by its party's role,
 * and that now reads the way its money goes. Null when anything else in what
 * was signed differs too: then the correction isn't the whole reason.
 */
export function directionCorrected(
  stored: { snapshot: Record<string, unknown> },
  current: Record<string, unknown>
): DirectionCorrected | null {
  const was = stored.snapshot?.paymentType;
  const now = current.paymentType;
  if (typeof was !== 'string' || typeof now !== 'string' || was === now)
    return null;
  const snapshot = { ...stored.snapshot, paymentType: now };
  return contentMatches(
    { snapshot, contentHash: contentHashOf(snapshot) },
    current
  )
    ? { was, now }
    : null;
}

/** " Pacioli corrected …", with its leading space ('' when it didn't). */
export function directionCorrectedSentence(
  corrected: DirectionCorrected | null
): string {
  return corrected
    ? ` Pacioli corrected which way its money goes, from ${corrected.was} to ${corrected.now}: its invoices or its accounts decide that, not the party's role. Nothing else in it changed.`
    : '';
}

/**
 * #86 (lead r165): the decision's refusal for a draft whose pricing or
 * loyalty redemption no longer holds; the posting check's own words.
 */
export function pricingDriftAtDecision(
  approval: { schemaName: string; name: string; id: string },
  drift: string[]
): AgentToolError {
  return new AgentToolError(
    'APPROVAL_STALE',
    `${approval.schemaName} ${approval.name}: its pricing or loyalty ` +
      `redemption changed since approval ${approval.id} was requested ` +
      `(${drift.join('; ')}), and posting would refuse it. Nothing was ` +
      'approved. The agent updates the draft with update_draft_invoice ' +
      '(which re-applies the rules), then requests approval again.',
    { field: 'id', approvalId: approval.id, pricingDrift: drift }
  );
}

/**
 * core2 r170 (Product/UX's S3 on ui r168, words-core2-r170): a single
 * approval's close staleness, a Vietnamese close as one unit, on its page,
 * in the Approvals lists (core r126's checkClosing: list = page; core-dev's
 * r170 reading) and at its decision. A draft that
 * is itself current reads stale when another draft of its close isn't
 * (closingStale.otherEntry), and `closeApprovals` lists every pending
 * approval of the close, this one included, in the close's order, so the
 * way out can name them: the agent can discard the drafts only once all are
 * rejected. Other closes as core r125. core2 r170b: the unit is for a
 * pending approval; an approved one reads its own, except a year start
 * whose result draft is out of date (otherEntry the result).
 */
async function closeUnitStaleness(
  fyo: Fyo,
  doc: Doc,
  status: string
): Promise<ClosingStale | null> {
  // core2 r170b (Product/UX (a), PRODUCTUX-r170-approved.md): the unit is
  // for a pending approval; an approved one reads its own staleness, as
  // posting judges it, except a year start, which reads its result's.
  const stale = await closeStaleness(doc, {
    asUnit: status === 'pending',
    yearStartResult: true,
  });
  if (!stale?.facts) return stale;
  const drafts = (await vnCloseDrafts(doc)) ?? [];
  const closeApprovals: NonNullable<ClosingStale['closeApprovals']> = [];
  for (const d of drafts)
    for (const r of await listApprovalRecords(fyo, {
      schemaName: ModelNameEnum.JournalEntry,
      name: d.name,
      status: 'pending',
      action: 'submit',
    }))
      closeApprovals.push({ id: r.id, name: d.name, entry: d.entry });
  return { ...stale, closeApprovals };
}

/** "A", "A and B", "A, B and C". */
function andList(items: string[]): string {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Task lp1 (vn9 follow-up 1): a household's year start from before issue 138
 * is discarded and nothing takes its place, so no draft follows it.
 */
export const notDraftedAgain = (stale: ClosingStale): boolean =>
  stale.code === 'CLOSING_YEAR_START_HOUSEHOLD';

/**
 * core r125 (#118; Product/UX words-r125 Q3): the decision's refusal for a
 * year-end close posting would refuse as stale; one sentence for the agent
 * and the page.
 */
export function closingStaleAtDecision(
  approval: { schemaName: string; name: string; id: string },
  stale: ClosingStale
): AgentToolError {
  const details = { field: 'id', approvalId: approval.id, closingStale: stale };
  if (!stale.facts)
    return new AgentToolError(
      'APPROVAL_STALE',
      `Year-end close ${approval.name} can't be posted: ${stale.since}. ` +
        `Nothing was approved. Once ${approval.id} is rejected, the agent ` +
        `discards ${approval.name}${
          notDraftedAgain(stale) ? '' : ' and drafts the close again'
        }.`,
      details
    );
  // core2 r170 (Product/UX words-core2-r170): a Vietnamese close is one
  // unit: the way out names every pending approval of the close and
  // discards all its drafts (core2 r167's Q2 sentence, as one unit).
  const ids = stale.closeApprovals?.length
    ? stale.closeApprovals.map((c) => c.id)
    : [approval.id];
  const reason = stale.otherEntry
    ? `Year-end close ${approval.name} can't be approved on its own. ` +
      `${stale.otherEntry.name} (${VN_ENTRY_WORDS[stale.otherEntry.entry]}), ` +
      `from the same close, is out of date: ${stale.since}.`
    : `Year-end close ${approval.name} can't be posted: ${stale.since}.`;
  return new AgentToolError(
    'APPROVAL_STALE',
    `${reason} Nothing was approved. Once ${andList(ids)} ` +
      `${ids.length === 1 ? 'is' : 'are'} rejected, the agent discards ` +
      `${VN_CLOSING_DRAFTS} and drafts the close again.`,
    details
  );
}

function postsDifferentlyAtDecision(
  approval: ApprovalRecord,
  d: PostingDifference,
  /** Issue 273: another return of its sale, if that is why. */
  because: string
): AgentToolError {
  const own = ownChangeWords(approval.schemaName, d, 'requested');
  if (own)
    return new AgentToolError(
      'APPROVAL_STALE',
      `${approval.schemaName} ${approval.name} posts differently than when approval ${approval.id} was requested. ${own} Nothing was approved; request approval again: a new request takes a fresh preview.`,
      { field: 'id', approvalId: approval.id, difference: d }
    );
  return new AgentToolError(
    'APPROVAL_STALE',
    `${approval.schemaName} ${
      approval.name
    } posts differently than when approval ${approval.id} was requested: ${
      d.account
    }${d.party ? ` (${d.party})` : ''} ${d.approved} requested, ${d.now} now.${
      because ||
      ' Something it depends on changed after the request (master data such as the write-off account, or an update of Pacioli).'
    } Nothing was approved; request approval again: a new request takes a fresh preview.`,
    { field: 'id', approvalId: approval.id, difference: d }
  );
}

/* ------------------------------------------------------------------ */
/* The check behind the posting gate                                   */
/* ------------------------------------------------------------------ */

/**
 * Returns the approval that authorises `action` on the document whose
 * approval content (approvalContent) hashes to `currentHash`, or throws an
 * APPROVAL_* error naming why nothing may be posted. Used by the posting
 * gate (agent-tools/postingGate.ts) with the content the core is about to
 * write.
 */
export async function findCurrentApproval(
  fyo: Fyo,
  args: {
    schemaName: string;
    name: string;
    action: ApprovalAction;
    /** The document's approval content as it would post now. */
    currentContent: Record<string, unknown>;
    /**
     * Lead r13 item 1: what the document posts now (postingOf). An approval
     * with a stored posting is used only if they are equal.
     */
    postingNow: () => Promise<PostingLine[]>;
    /** Issue 273: the document, for what else changed what it posts. */
    doc?: Doc;
    refusedByRules?: RefusedByRules;
  }
): Promise<ApprovalRecord> {
  const { schemaName, name, action, currentContent } = args;
  const currentHash = contentHashOf(currentContent);
  // #11: only approvals of this posting's origin: an agent posts what an
  // agent requested, the approver surface what a person drafted in the UI.
  const origin = currentOrigin();
  const all = await listApprovalRecords(fyo, { schemaName, name, action });
  const approvals = all.filter((a) => originOf(a) === origin);
  const base = {
    field: 'name',
    schemaName,
    documentName: name,
    action,
    currentContentHash: currentHash,
  };
  const verb =
    action === 'cancel' ? 'cancel' : action === 'confirm' ? 'confirm' : 'post';
  const tool =
    action === 'cancel'
      ? 'cancel_document'
      : action === 'confirm'
      ? 'confirm_order'
      : 'submit_document';
  const nothing =
    action === 'confirm' ? 'Nothing was confirmed.' : 'Nothing was posted.';

  if (!approvals.length && all.length) {
    throw new AgentToolError(
      'APPROVAL_REQUIRED',
      origin === 'agent'
        ? `${schemaName} ${name}: its approvals (${all
            .map((a) => a.id)
            .join(
              ', '
            )}) were requested from the approval UI, for a draft a person made there; that person posts it from the UI. An agent cannot post it. ${nothing}`
        : `${schemaName} ${name}: its approvals (${all
            .map((a) => a.id)
            .join(
              ', '
            )}) were requested by an agent; the agent posts them (submit_document). The approval UI posts only drafts made in the UI. ${nothing}`,
      { ...base, approvalIds: all.map((a) => a.id), origin }
    );
  }

  if (!approvals.length) {
    throw new AgentToolError(
      'APPROVAL_REQUIRED',
      // #11 (verifier-2 r18 note 2): on the approver path, words for the
      // person in the approval UI, not advice for an agent.
      origin === 'approver'
        ? `${schemaName} ${name} has no ${action} approval requested from the approval UI. The approval UI posts only drafts a person made and requested there; a draft an agent asked approval for, alone or in a batch, is posted by the agent. ${nothing}`
        : `${schemaName} ${name} has no ${action} approval. Call request_approval { schemaName: "${schemaName}", name: "${name}"${
            action === 'submit' ? '' : `, action: "${action}"`
          } }; an approver must approve it before ${tool} can ${verb} it. ${nothing}`,
      base
    );
  }

  // Issue 407: nor one whose customer's own exemption changed since.
  const remarked = new Map<string, StaleWhy>();
  const matching: ApprovalRecord[] = [];
  for (const a of approvals) {
    if (!contentMatches(a, currentContent)) continue;
    const stop = await stopAtPosting(fyo, a);
    if (stop) remarked.set(a.id, stop);
    else matching.push(a);
  }
  // Lead's discard rule: a lapsed approval posts nothing.
  const lapsed = new Set<string>();
  // #53: an order made after the approval was requested is another order
  // of the same name (the first was deleted): its approvals lapsed.
  const orderCreated =
    action === 'confirm' ? await createdAt(fyo, schemaName, name) : null;
  // #95: which lapses were a named approver's revocation (the words differ).
  const revokedLapses = new Set<string>();
  // Issue 414: or the end of the browser or long key it was approved with.
  const browserLapses = new Map<string, string>();
  let unverified: ApprovalRecord | null = null;
  // Issue 268: withdrawn by a person; it says who may decide now.
  const withdrawnIds = new Set<string>();
  for (const a of matching) {
    if (a.status !== 'approved') continue;
    // #95 S3-1 (lead): also one decided with a sign-in revoked since, with no
    // lapse recorded (a decide queued behind the revoke, or any other path).
    // Issue 365: or with one that the owner's key didn't sign.
    const lapse = await lapseNow(fyo, a);
    if (lapse) {
      if (lapse.code === WITHDRAWN) {
        withdrawnIds.add(a.id);
        continue;
      }
      lapsed.add(a.id);
      if (lapse.code === APPROVER_REVOKED) revokedLapses.add(a.id);
      if (isWayEnded(lapse.code)) browserLapses.set(a.id, lapse.code);
      if (lapse.code === APPROVER_SIGN_IN_UNVERIFIED) unverified ??= a;
    } else if (
      orderCreated &&
      a.requestedAt &&
      Date.parse(a.requestedAt) < orderCreated
    )
      lapsed.add(a.id);
  }
  const approvedAll = matching.filter(
    (a) =>
      a.status === 'approved' && !lapsed.has(a.id) && !withdrawnIds.has(a.id)
  );
  const approved = approvedAll[0];
  if (!approved && unverified) {
    const { id, approverCredential } = unverified;
    throw new AgentToolError(
      'APPROVAL_REQUIRED',
      `${schemaName} ${name}: ${unverifiedWords(
        `approval ${id}`,
        (await signInEndOf(fyo, approverCredential)) ?? {
          fullName:
            (await credentialRecordOf(fyo, approverCredential))?.fullName ??
            null,
        }
      )}`,
      {
        ...base,
        approvalIds: [...lapsed],
        lapsed: true,
        lapseCode: APPROVER_SIGN_IN_UNVERIFIED,
      }
    );
  }
  if (!approved && lapsed.size) {
    throw new AgentToolError(
      'APPROVAL_REQUIRED',
      action === 'confirm'
        ? `${schemaName} ${name}: approval ${[...lapsed].join(
            ', '
          )} lapsed (its order was cancelled or deleted, or it was for an earlier order of this name); it confirms nothing. Request a new approval. Nothing was confirmed.`
        : revokedLapses.size === lapsed.size
        ? `${schemaName} ${name}: approval ${[...lapsed].join(
            ', '
          )} lapsed: the named approver who approved it was revoked before it posted (APPROVER_REVOKED); it posts nothing. Request a new approval: another approver decides it. Nothing was posted.`
        : browserLapses.size === lapsed.size
        ? `${schemaName} ${name}: approval ${[...lapsed].join(
            ', '
          )} lapsed: ${wayEndedWords(
              browserLapses.values()
            )}; it posts nothing. Ask the owner to look at the document first, and request a new approval only when they say it is right. Nothing was posted.`
        : `${schemaName} ${name}: approval ${[...lapsed].join(
            ', '
          )} lapsed when its draft was discarded after a refused submit${
            revokedLapses.size
              ? `, or its named approver was revoked before it posted (${[
                  ...revokedLapses,
                ].join(', ')})`
              : ''
          }${
            browserLapses.size
              ? `, or ${wayEndedWords(browserLapses.values())}: ${[
                  ...browserLapses.keys(),
                ].join(', ')}`
              : ''
          }; it posts nothing. Request a new approval. Nothing was posted.`,
      {
        ...base,
        approvalIds: [...lapsed],
        lapsed: true,
        ...(revokedLapses.size ? { approverRevoked: [...revokedLapses] } : {}),
        ...(browserLapses.size
          ? {
              browserEnded: [...browserLapses.keys()],
              lapseCode: [...browserLapses.values()][0],
            }
          : {}),
      }
    );
  }
  // Lead r13 item 1: the first approval (newest first) that verifies and
  // posts what it was approved for. One whose stored posting differs from
  // what the document posts now is passed over and named below.
  let postsDifferently: {
    id: string;
    requestedAt: string | null;
    difference: PostingDifference;
  } | null = null;
  let now: PostingLine[] | null = null;
  // #87 (lead r164): approved under a key today's can't check. Passed over
  // (a newer request may be pending or approved), and refused below with
  // words to approve it again if nothing else posts.
  let uncheckableApproval: { id: string; check: SignatureCheck } | null = null;
  let rulesNotMet: AgentToolError | null = null;
  let overruled: AgentToolError | null = null;
  const [firstWithdrawn] = withdrawnIds;
  let withdrawn = firstWithdrawn
    ? await withdrawnError(fyo, { schemaName, name, action }, firstWithdrawn, {
        ...base,
        approvalId: firstWithdrawn,
      })
    : null;
  /** Issue 414: the owner has to say first that its approver is them. */
  let waiting: { id: string; waits: WaitsForOwner } | null = null;
  let rejections: OnDocument[] | null = null;
  for (const candidate of approvedAll) {
    const token = requireApproverToken(fyo);
    const check = await checkedWithRules(
      fyo,
      token,
      signatureCheckOf(token, candidate.keyId, (t) =>
        signatureValid(t, candidate)
      ),
      candidate,
      (named) => signatureValid(token, { ...candidate, ...named })
    );
    if (check && uncheckable(check) && snapshotValid(candidate)) {
      uncheckableApproval ??= { id: candidate.id, check };
      continue;
    }
    if (check !== 'valid' || !snapshotValid(candidate)) {
      throw new AgentToolError(
        'APPROVAL_INVALID',
        `Approval ${
          candidate.id
        } for ${schemaName} ${name} is marked approved but its decision signature or stored snapshot does not verify under the key it names (written outside the approver surface, or changed since). Nothing was ${
          action === 'confirm' ? 'confirmed' : 'posted'
        }; request a new approval.`,
        { ...base, approvalId: candidate.id }
      );
    }
    // Issues 328, 383: nor one that was rejected later, or by a person when
    // only a Delegate approved it. `all`: from both ways of asking.
    rejections ??= await rejectionsOf(fyo, { schemaName, name, action }, all);
    const against = await rejectionsAgainst(fyo, candidate, rejections);
    const over = overruledBy(candidate, against);
    if (over) {
      const error =
        action === 'cancel' && !isWithdrawnWhy(over)
          ? await cancelOverruled(fyo, candidate, all, base)
          : await takenBackError(
              fyo,
              { schemaName, name },
              candidate,
              over,
              against,
              { ...base, approvalId: candidate.id },
              origin === 'approver'
            );
      if (isWithdrawnWhy(over)) withdrawn ??= error;
      else overruled ??= error;
      continue;
    }
    const waits = await waitsForOwner(fyo, candidate);
    if (waits) {
      waiting ??= { id: candidate.id, waits };
      continue;
    }
    await assertSelfApprovalAllowed(fyo, candidate, base, [
      { schemaName: candidate.schemaName, name: candidate.name },
    ]);
    const refused =
      (await args.refusedByRules?.(candidate, askedOf(candidate))) ??
      (action === 'submit'
        ? await leftOutRefusal(
            fyo,
            candidate.id,
            candidate.approverKind,
            [candidate],
            true
          )
        : null);
    if (refused) {
      rulesNotMet ??= refused;
      continue;
    }
    if (candidate.posting) {
      now ??= await args.postingNow();
      const difference = postingDifference(candidate.posting, now, (a) =>
        fyo.format(fyo.pesa(a), 'Currency')
      );
      if (difference) {
        postsDifferently ??= {
          id: candidate.id,
          requestedAt: candidate.requestedAt,
          difference,
        };
        continue;
      }
    }
    // Issue 425: the same amounts, but the file would need a newer version.
    const rest = await goodsBackSinceStop(fyo, {
      ...{ ...candidate, isPosting: true },
    });
    if (rest) {
      remarked.set(candidate.id, rest);
      matching.splice(matching.indexOf(candidate), 1);
      continue;
    }
    return candidate;
  }

  const latest = matching[0];
  if (latest?.status === 'pending') {
    throw new AgentToolError(
      'APPROVAL_PENDING',
      `Approval ${latest.id} for ${schemaName} ${name} is still pending; wait for the approver's decision. ${nothing}`,
      {
        ...base,
        approvalId: latest.id,
        ...(withdrawn ? { withdrawal: withdrawn.details?.withdrawal } : {}),
      }
    );
  }

  if (overruled) throw overruled;

  if (latest?.status === 'rejected' && action === 'cancel')
    throw await cancelRejected(fyo, { schemaName, name }, all, base);

  if (latest?.status === 'rejected') {
    throw new AgentToolError(
      'APPROVAL_REJECTED',
      `Approval ${latest.id} for ${schemaName} ${name} was rejected by ${
        latest.approverId ?? 'the approver'
      }: ${latest.decisionReason ?? 'no reason given'}. ${nothing}`,
      {
        ...base,
        approvalId: latest.id,
        approverId: latest.approverId,
        decisionReason: latest.decisionReason,
      }
    );
  }

  // Issue 268: after those, which say what became of a request made since.
  if (withdrawn) throw withdrawn;

  if (waiting)
    throw new AgentToolError(
      APPROVAL_WAITS,
      `Approval ${waiting.id} for ${schemaName} ${name} posts nothing yet: ${waitsWords(
        waiting.waits
      )}. ${nothing}`,
      { ...base, approvalId: waiting.id, waitsForOwner: waiting.waits }
    );

  if (rulesNotMet) throw rulesNotMet;

  if (postsDifferently) {
    throw postsDifferentlyError({
      schemaName,
      name,
      approvalId: postsDifferently.id,
      difference: postsDifferently.difference,
      because: returnsMovedSentence(
        args.doc
          ? await returnsMovedSince(args.doc, postsDifferently.requestedAt)
          : null
      ),
    });
  }

  if (uncheckableApproval) {
    // #87 (lead r164): the gate is unchanged: only a signature today's key
    // verifies posts. Same code as a signature that fails; the words and
    // `signature` say it's a replaced key, and how to go on.
    throw new AgentToolError(
      'APPROVAL_INVALID',
      `Approval ${
        uncheckableApproval.id
      } for ${schemaName} ${name} ${uncheckableWords(
        uncheckableApproval.check
      )}. ${nothing} It needs approving again: ${
        origin === 'approver'
          ? 'request approval for it again from the approval UI'
          : `call request_approval { schemaName: "${schemaName}", name: "${name}"${
              action === 'submit' ? '' : `, action: "${action}"`
            } }, which makes a new request`
      }, and an approver approves that one.`,
      {
        ...base,
        approvalId: uncheckableApproval.id,
        signature: uncheckableApproval.check,
      }
    );
  }

  const stale =
    approvals.find((a) => a.status === 'approved' || a.status === 'pending') ??
    approvals[0];
  const stop = remarked.get(stale.id);
  if (stop)
    throw stopError(stop, stale, `Approval ${stale.id}`, {
      by: origin === 'approver' ? 'person' : 'agent',
      details: { ...base, approvalId: stale.id, approvalStatus: stale.status },
    });
  // #114 round 2 (D): name the e-invoice field that moved, when one did.
  const einvoiceMoved = signedEInvoiceChanges(
    stale.snapshot,
    documentContentOf(currentContent)?.einvoice
  );
  // Issue 273: another return is the reason, so no guess at one.
  const direction = directionCorrected(stale, currentContent);
  const moved =
    directionCorrectedSentence(direction) ||
    returnsMovedSentence(
      args.doc ? await returnsMovedSince(args.doc, stale.requestedAt) : null
    );
  // Issue 354: nor when the contents say it themselves.
  const cause =
    moved || einvoiceMoved.length
      ? null
      : await staleCauseNow(fyo, stale, currentContent);
  const also =
    coversMoreNow(cause) && action === 'submit'
      ? await alsoMoved(fyo, stale, args.postingNow)
      : '';
  throw new AgentToolError(
    'APPROVAL_STALE',
    `${schemaName} ${name} would not ${verb} what approval ${stale.id} (${
      stale.status
    }) covers: the approval is for content ${stale.contentHash.slice(
      0,
      12
    )}…, the document as it would post now is ${currentHash.slice(0, 12)}…${
      moved || cause
        ? ''
        : ' (the draft was edited, or master data such as a Tax template changed)'
    }.${einvoiceMovedSentence(
      einvoiceMoved
    )}${moved}${
      cause ? ` ${whyWords(cause)}.` : ''
    }${also} Call request_approval again for the current content. ${nothing}`,
    {
      ...base,
      approvalId: stale.id,
      approvalStatus: stale.status,
      approvalContentHash: stale.contentHash,
      ...(einvoiceMoved.length ? { einvoiceMoved } : {}),
      ...(direction ? { directionCorrected: direction } : {}),
      ...whyFields(cause),
    }
  );
}

/** The rules in force; null without any, or while they can't be trusted. */
export async function trustedRules(fyo: Fyo): Promise<RulesInForce | null> {
  try {
    return await rulesInForce(fyo);
  } catch (error) {
    if (
      error instanceof AgentToolError &&
      error.code === 'APPROVAL_RULES_UNVERIFIED'
    )
      return null;
    throw error;
  }
}

/** Issue 359: whether a rule asks for this order's sign-off, or could. */
export async function ruleMayAskSignOff(fyo: Fyo, doc: Doc): Promise<boolean> {
  let rules: RulesInForce | null;
  try {
    rules = await rulesInForce(fyo);
  } catch (error) {
    if (!(error instanceof AgentToolError)) throw error;
    return true;
  }
  if (!rules) return false;
  const [judgement] = await judge(fyo, rules, [
    {
      schemaName: doc.schemaName,
      name: String(doc.name),
      action: 'confirm',
      content: approvalContent(doc, 'confirm'),
      posting: () => [],
      asked: null,
    },
  ]);
  return judgement.applies.length > 0;
}

/** Issue 359: why the approval rules don't let a decision post. */
export type RefusedByRules = (
  decision: Decided,
  asked: Asked
) => Promise<AgentToolError | null>;

const askedOf = (a: ApprovalRecord): Asked => ({
  at: a.requestedAt ?? '',
  id: a.id,
});

/** An approval as the rules judge it: what is signed, its posting too. */
const judgedOf = (a: ApprovalRecord, doc: Doc): Judged => ({
  schemaName: a.schemaName,
  name: a.name,
  action: a.action,
  content: a.snapshot,
  // One stored before postings were signed has none.
  posting: () => a.posting ?? postingOf(doc),
  asked: askedOf(a),
});

/** The version of the rules an approval names; none in a company without. */
export const rulesOfDecision = (rules: RulesInForce | null) =>
  rules
    ? { rulesVersion: rules.rules.version, rulesHash: rules.rules.hash }
    : {};

/** findCurrentApproval for `doc` as it is in memory. */
export async function requireCurrentApproval(
  fyo: Fyo,
  doc: Doc,
  action: ApprovalAction = 'submit'
): Promise<ApprovalRecord> {
  return findCurrentApproval(fyo, {
    schemaName: doc.schemaName,
    name: doc.name as string,
    action,
    currentContent: approvalContent(doc, action),
    postingNow: () => postingOf(doc),
    doc,
  });
}

export async function markConsumed(
  fyo: Fyo,
  id: string,
  by: { agentId: string; key: string }
) {
  const a = await getApproval(fyo, id);
  if (!a || a.consumedAt) return;
  await update(fyo, id, {
    consumedAt: new Date().toISOString(),
    consumedBy: by.agentId,
    consumedByKey: by.key,
  });
}

/**
 * The approval that a previous, interrupted call with idempotency key `key`
 * posted `doc` with (`action`): approved for the content as posted, and
 * either not yet marked consumed (the call stopped between the posting and
 * markConsumed) or consumed by this same key. An approval consumed by
 * another call means this key did not post it: a retried call that was
 * refused (e.g. APPROVAL_STALE) must not report another call's posting.
 */
export async function approvalForPosted(
  fyo: Fyo,
  doc: Doc,
  action: ApprovalAction,
  key: string,
  /** Issue 457: of matchesOfPosted (batches.ts). */
  matches: typeof contentMatches = contentMatches
): Promise<ApprovalRecord | null> {
  const content = approvalContent(doc, action);
  const approvals = await listApprovalRecords(fyo, {
    schemaName: doc.schemaName,
    name: doc.name as string,
    action,
  });
  const its = approvals.filter(
    (a) => a.status === 'approved' && matches(a, content)
  );
  return (
    its.find((a) => a.consumedAt && a.consumedByKey === key) ??
    its.find((a) => !a.consumedAt) ??
    null
  );
}
