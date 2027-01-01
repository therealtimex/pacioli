import { confirmInvoiceNowLegacyIdentity } from './invoiceNowLegacy';
import { assertOwnerNameFree } from './ownerNameFree';
import { correctPartyGstRegistrationNumber } from './partyGstCorrection';
/**
 * Approver surface: the only place an approval can be decided.
 *
 *   GET  /api/approvals                 list (filters: status, schemaName, name, limit)
 *   GET  /api/approvals/:id             one approval with its content snapshot
 *   POST /api/approvals/:id/decide      { decision: approve|reject, approverId,
 *                                         approverKind: human|delegate, reason }
 *   POST /api/approvals/:id/withdraw    issue 268: a person takes back what
 *                                       they approved, the owner anybody's, as
 *                                       long as it didn't post: { approverId,
 *                                         approverKind: human, reason, money?,
 *                                         then?: wait|change, documents? }
 *   POST /api/approvals/:id/money       and says later whether the money of a
 *                                       withdrawn payment was sent:
 *                                       { approverId, approverKind: human,
 *                                         withdrawal, document, money, on?,
 *                                         payments? }
 *
 * Batches (Spike 04) use the same routes with a batch id (APB-…):
 *   GET  /api/approvals?kind=batch      list batches (filters: status, limit)
 *   GET  /api/approvals/APB-0001        summary, batch hash, decision
 *                                       (?items=1 lists the documents, ?snapshots=1 their content)
 *   POST /api/approvals/APB-0001/decide approve or reject the whole batch
 *
 * The period lock (Spike 08 r3, #35), the approver's alone:
 *   GET  /api/approvals/period-lock     the lock in force and its history
 *   POST /api/approvals/period-lock     { lockDate: YYYY-MM-DD | null, reopen?, confirm?,
 *                                         approverId, approverKind, reason }
 *                                       move it forward (close), or back with
 *                                       reopen: true and a reason (reopen)
 * #11 (v0.2), drafts a person makes in the approval UI (agent-tools/
 * approverPost.ts, selfApproval.ts):
 *   POST /api/approvals/contribution-value  #91 { schemaName, name, row?,
 *                                         value, description?, approverId,
 *                                         approverKind, reason }
 *   POST /api/approvals/donor-restrictions  core2 r169 (#90), owner only:
 *                                       { action: create | update, name,
 *                                         purpose, kind?, availableFrom?,
 *                                         donor?, longLivedAssets?,
 *                                         disabled? (update: retire or
 *                                         bring back), approverId,
 *                                         approverKind, reason } (recorded;
 *                                         posts nothing)
 *   POST /api/approvals/property-units  core r138 (#104 P6), owner only:
 *                                       { action: create, name, share?,
 *                                         area?, residential?, unitOwner?:
 *                                         { party, fromDate } } or
 *                                       { action: owner, unit, party,
 *                                         fromDate }, with approverId,
 *                                         approverKind, reason (audited;
 *                                         posts nothing)
 *   POST /api/approvals/donor-letter    #91 { party, year, approverId,
 *                                         approverKind, reason }: the letter
 *                                         PDF, recorded as produced
 *   POST /api/approvals/request         { draftedBy, reason, schemaName, name }
 *                                       or { draftedBy, reason, documents: [...] }
 *                                       → an APR or APB recording draftedBy
 *   POST /api/approvals/:id/post        { postedBy } posts an approved UI request
 *   GET  /api/approvals/settings        { requireSecondApprover,
 *                                         purchaseOrderApprovalAbove,
 *                                         timeZone, timeZoneSource (#84) }
 *   POST /api/approvals/settings        { requireSecondApprover?,
 *                                         purchaseOrderApprovalAbove?
 *                                         (#53; null clears it), timeZone?
 *                                         (#84; null: the country's),
 *                                         ownerApproverName? (#95),
 *                                         agentDraftsFor? (#95 P2; owner
 *                                         only, as every settings change),
 *                                         sgIdentifiers? (#120 SG5:
 *                                         Singapore's UEN and GST
 *                                         registration number),
 *                                         companyTaxCode?, companyContact?
 *                                         (#129: the Company group; GET
 *                                         gives `company`),
 *                                         sgCitChoices? (#120 CIT 2b:
 *                                         Singapore's Form C-S account
 *                                         lists; GET gives them),
 *                                         covenants? (issue 241: one
 *                                         lender's covenant set, whole;
 *                                         the owner as a Human only; GET
 *                                         gives every set in force),
 *                                         addEquityGroup? (issue 243:
 *                                         true adds an Equity group to an
 *                                         Indian or Guatemalan chart set
 *                                         up without one; adds only; the
 *                                         owner as a Human only),
 *                                         approverId, approverKind, reason }
 *                                         (recorded)
 *   GET  /api/approvals/actions         the approver actions (audit log)
 *   GET  /api/approvals?selfApproved=1  (also with kind=batch) self-approvals only
 * #70 (lead r128), the inbox:
 *   GET  /api/approvals?kind=all        singles and batches in one list, each
 *                                       with `overview`; waiting=1 | waiting=0
 *                                       | decided=1, status, action,
 *                                       order=asc|desc, limit (50), offset;
 *                                       → { count, total, waitingCount, requests }
 *   GET  /api/approvals?kind=all&waiting=1&limit=0
 *                                       the waiting count only, from two
 *                                       index reads (task 70: the navigation)
 *
 * Every request needs `Authorization: Bearer <PACIOLI_APPROVER_TOKEN>`.
 * There is no loopback exemption, the agent token is refused, and the
 * agent-tools surface refuses the approver token (see agent-tools/http.ts).
 */
import { randomUUID } from 'crypto';
import { answerPurchasePayment, MAX_BILLS } from './answerPurchasePayment';
import { compareAgain } from './oldBooks/comparisons';
import {
  DUE_DATE_ANSWERS,
  PAYMENT_ANSWERS,
} from 'models/regionalModels/vn/PurchasePaymentAnswer';
import { ownerPartyList } from './ownerPartyList';
import {
  associationSettings,
  setAssociationKind,
} from './associationSettings';
import { withdrawUnitOwner } from './tools/hoaUnits';
import { lateFeeRuleInput, setLateFeeRule } from './tools/hoaDelinquency';
import {
  einvoicePreview,
  einvoiceSettings,
  setEInvoiceSymbol,
} from './einvoiceSettings';
import { setSgIdentifiers, sgIdentifierSettings } from './sgIdentifiers';
import {
  companyProfileSettings,
  setCompanyContactByOwner,
  setCompanyTaxCode,
} from './companyProfile';
import { contactFields } from './tools/contacts';
import { IncomingMessage } from 'http';
import { Fyo } from 'fyo';
import {
  CashierIdentity,
  isCashierShaped,
  liveCashierOf,
} from './cashierCredential';
import {
  SIGN_IN_UNVERIFIED_WORDS,
  signInOf,
  personShapeOf,
} from './personCredential';
import { assertCredentialLive } from './signInEnd';
import { recordCredentialRead } from './credentialReads';
import { currentCompany } from './companyContext';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyTimeZone,
  companyToday,
  timeZoneName,
  timeZoneRefusal,
} from 'models/companyTimeZone';
import { microTaxGroupSettings, setMicroTaxGroup } from './micro';
import {
  setVatMethod,
  vatMethodPreviewOf,
  vatMethodSettings,
} from './vatMethod';
import {
  microBusinessKindsSettings,
  setMicroBusinessKinds,
} from './microRevenueTax';
import { cooperativeRevenueChoiceSettings, setCoopRevenueChoice } from './cooperativeRevenueChoiceSettings';
import {
  setShareholding,
  shareholdingSettings,
  withdrawShareholding,
} from './shareholding';
import { setInvestmentValuation } from './investmentValuation';
import { COUNTS_AS, setForm1120HCount } from './form1120hCounts';
import {
  ALLOCATION_METHODS,
  setPartnershipAllocation,
} from './partnershipAllocation';
import { annualFilingSettings, setAnnualFiling } from './annualFiling';
import {
  citReturnChoiceSettings,
  setCitReturnChoices,
} from './citReturnChoices';
import {
  setTaxDepreciation,
  taxDepreciationSettings,
} from './taxDepreciationFigures';
import {
  scheduleCChoiceSettings,
  setScheduleCChoices,
} from './scheduleCChoices';
import { setPayee1099ByOwner } from './payee1099Owner';
import { saveReceived1099 } from './received1099';
import { setSgCitChoices, sgCitChoiceSettings } from './sgCitChoices';
import {
  BASES,
  COMPARATORS,
  covenantSettings,
  delegateRefused,
  FREQUENCIES,
  MEASURES,
  setCovenants,
} from './covenants';
import { setFctChoices } from './fctChoices';
import { addEquityGroup } from './equityGroup';
import { setFctDeclareByMonth } from './fctDeclareByMonth';
import { setTaxFilingFrequency } from './taxFilingFrequency';
import {
  openBefore,
  setTellOwner,
  TELL_CHOICES,
  TELL_LANGUAGES,
  tellOwnerSettings,
} from './controls/tellOwnerSetting';
import {
  nameDistributionEntry,
  withdrawDistributionEntry,
} from './distributionEntry';
import { MARKED_DOCUMENTS, PURPOSES } from 'models/cooperative/linePurposes';
import { VALUE_KINDS } from 'models/cooperative/statementValues';
import {
  COOPERATIVE_SPLIT_KEYS,
  saveCooperativeSplit,
} from './cooperativeSplit';
import { setVatCutExtensions, vatCutExtensionsInput } from './vatCutExtension';
import { setCarLimit, vatCarLimitInput } from './carLimitOwner';
import { answerVatFiled, vatAnsweredInput } from './vat/answerVatFiled';
import { setVatLines, vatLinesInput } from './vat/setVatLines';
import { setVatFiled, vatFiledInput } from './vat/setVatFiled';
import {
  giveVatNumbers,
  refuseTrialToOthers,
  vatNumbersAsked,
  vatNumbersInput,
} from './vat/vatNumbers';
import { vatCutSettings } from './vatCutStatus';
import { setFctTaxForPayment } from './fctTaxForPayment';
import {
  goodsPricedApartInput,
  setGoodsPricedApart,
} from './fct/goodsPricedApart';
import { setFctTermsByOwner } from './fctTermsOwner';
import { setRelatedPartyByOwner } from './relatedPartyOwner';
import { recordVndRatesByOwner, vndRatesSpec } from './vndRateOwner';
import {
  setVndStatementRatesByOwner,
  vndStatementRatesSpec,
} from './vndStatementRatesOwner';
import { FCT_CIT_LINES, FCT_VAT_GROUPS } from './tools/fctReturn';
import { SECURITIES_KINDS } from 'models/regionalModels/vn/fctParty';
import { RELATED_PARTY_CHOICES } from 'models/regionalModels/vn/relatedParties';
import {
  form990pfFigureSettings,
  PREPARER_KINDS,
  setForm990pfFigure,
} from './form990pfFigures';
import {
  sCorpFiguresSettings,
  setOpeningAAA,
  setShareholderPayrollCode,
} from './sCorpFigures';
import { SHAREHOLDING_KINDS } from 'models/sCorp/shareholding';
// #100 P1 (core r115): a partnership's partners, the owner's only.
import {
  partnerSettings,
  setPartnerShares,
  withdrawPartnerShares,
} from './partners';
import { PARTNER_TYPES } from 'models/partnership/partners';
// #113 C1 (core r139): a cooperative's charter and members, the owner's only.
import {
  cooperativeSettings,
  recordCooperativeMember,
  setCooperativeCharter,
  withdrawCooperativeCharter,
  withdrawCooperativeMember,
} from './cooperative';
import {
  COOP_KINDS,
  EXTERNAL_BASES,
  MEMBER_KINDS,
  USE_MEASURES,
} from 'models/cooperative/cooperative';
import {
  AGENT_APPROVAL,
  APPROVAL_ACTIONS,
  ApprovalStatus,
  POSTABLE_SCHEMAS,
  agentToken,
  decideApproval,
  describeApproval,
  documentContentOf,
  getApproval,
  listApprovalRecords,
  requireApproverToken,
  tokensEqual,
} from './approvals';
import {
  AgentToolError,
  FieldIssue,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from './errors';
import {
  organizationTypeRequestWords,
  organizationTypeSettings,
  setOrganizationType,
} from './organizationType';
import {
  householdTaxStatusSettings,
  setHouseholdTaxStatus,
} from './household';
import {
  householdTaxSetupSettings,
  setHouseholdTaxSetup,
} from './householdTax';
import { householdVatCutSpec, setHouseholdVatCut } from './householdVatCutOwner';
// #139 (task hh5): a landlord's choices for a year; self-contained.
import { landlordYearSettingsBlock, setLandlordYear } from './landlordTax';
import {
  AGENT_APPROVAL_BATCH,
  BATCH_ID,
  BatchStatus,
  decideBatch,
  describeBatch,
  getBatch,
  getBatchItems,
  listBatches,
} from './batches';
import { approvalRead, batchRead } from './approvalRead';
import { decidedWith } from './asking/beside';
import { withAnswersBeside } from './asking/besideView';
import { partiesOf } from './approvalOverview';
import { matchesSearch, searchWords } from './textSearch';
import {
  withLoyaltyPoints,
} from './approvalPointsBack';
import { withBeforeItsBill } from './beforeItsBill';
import { openAtClosing } from './booksCheck';
import { withCostsNothing } from './costsNothing';
import {
  approvalMark,
  assertNotesShown,
  batchMark,
  notesShownSpec,
} from './notesShown';
import { withKeepsCost } from './keepsCost';
import { withDiscountGoes } from './discountGoes';
import { withDateGoes } from './dateGoes';
import { withCashCost } from './notByBank';
import { withDepreciationLeftOut } from './depreciationLeftOut';
import { withPayrollMonth } from './payroll/olderRules';
import { withWriteOffOnto } from './writeOffOnto';
import { withCountsAsPaid } from './countsAsPaid';
import { withOpensOnlyIn } from './opensOnlyIn';
import { withForeignPaidBefore } from './foreignPaidBefore';
import { withHeldTaxNotes } from './heldTaxNotes';
import { withReceiptDiscount } from './approvalReceiptDiscount';
import { withClosedOrder } from './closedOrder';
import { withRestStays } from './restStays';
import { withTaxChosen } from './taxChosen';
import { findingRead, withControlFindings } from './controls/findings';
import { approvalFixedAssetWarnings } from './fixedAssetDraftWarnings';
import { withTaxRates } from './approvalTaxRates';
import { withForeignLines } from './foreignLines';
import { withRateCheck } from './rateCheck';
import { bearerOf } from './http';
import {
  getPeriodLock,
  periodLockHistory,
  setPeriodLock,
} from 'models/closing/periodLock';
import { postUiApproval, postUiBatch, requestFromUi } from './approverPost';
import {
  assertDeciderName,
  listApproverActions,
  purchaseOrderApprovalAbove,
  requiresSecondApprover,
  setPurchaseOrderApprovalAbove,
  setCompanyTimeZone,
  setRequireSecondApprover,
  samePrincipal,
  ownerApproverName,
  setOwnerApproverName,
  agentDraftsFor,
  setAgentDraftsFor,
} from './selfApproval';
import { invokeAgentTool, serialized } from './invoke';
import type {
  ApprovalDetailAnswer,
  NotesShownView,
  ApprovalsListAnswer,
  BatchDetailAnswer,
  BatchesListAnswer,
  InboxAnswer,
  InboxRow,
  PointsSpent,
} from './viewTypes';
import { withdrawApproval } from './withdraw';
import { answerWithdrawal } from './withdrawalAnswers';
import { laterSpec, withdrawSpec } from './withdrawSaid';
import { laterView, withdrawnViewNow } from './withdrawnViews';
import { withdrawView } from './withdrawOffer';
import { InferShape, s } from './spec';
import {
  approverKey,
  produceDonorLetter,
  setContributionValue,
  setDonorSettlementPurpose,
} from './tools/donors';
import { OWNER_ANSWERS } from './householdOwnerAnswers';
import {
  ANSWERS,
  CATEGORIES,
  answerFinding,
  signOffPeriod,
} from './controls/answers';
import { answerRecurring, HOW } from './controls/recurringAnswers';
import { openPeriods } from './recurring/openPeriods';
import {
  answerHouseholdOwnerMoney,
  OWNER_ANSWER_SCHEMAS,
} from './householdOwnerCard';
import { MATCH_ANSWERS, decideFixedAssetMatch } from './fixedAssetMatches';
import { putLinesBack } from './linesPutBack';
import { correctLoyaltyPoints } from './loyaltyCorrection';
import { approvalAddressSettings, setApprovalAddress } from './approvalAddress';
import { noteAct } from './recordedAct';
import { signedRequest } from './signedRequest';
import {
  admittedOwnerBrowser,
  KEY_ITSELF_WORDS,
  OWNER_SIGN_IN_ENDED_WORDS,
} from './ownerPassword';
import {
  isOwnerBrowserShaped,
  OwnerBrowser,
  ownerBrowserOf,
} from './signInUsers';
import { ACKNOWLEDGEABLE } from 'models/fixedAssets/matches';

export interface ApprovalsRequest {
  method: string;
  id?: string;
  action?:
    | 'decide'
    | 'withdraw'
    | 'money'
    | 'request'
    | 'post'
    | 'settings'
    | 'actions';
  query?: Record<string, string | undefined>;
  body: unknown;
  headers: IncomingMessage['headers'];
}

const decideSpec = s.object({
  decision: s.enum(['approve', 'reject'] as const, 'approve posts become possible; reject is final for this content.'),
  approverId: s.string({ max: 200, description: 'Who decides (a person, or a Delegate id).' }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({ max: 2000, description: 'Why; stored with the decision.' }),
  answersShown: s.optional(
    s.array(s.int({ min: 1, max: 1_000_000 }), {
      max: 500,
      description: 'Issue 310: the numbers of the answers the page showed beside it. Without them none count as shown.',
    })
  ),
  notesShown: s.optional(notesShownSpec),
});

export const PERIOD_LOCK_ID = 'period-lock';

const periodLockSpec = s.object({
  lockDate: s.nullable(
    s.date('The last closed day: nothing dated on or before it posts. null removes the lock (a reopening).')
  ),
  reopen: s.optional(
    s.boolean('Required (true) to move the lock back or remove it: that reopens a closed period.')
  ),
  confirm: s.optional(
    s.boolean('true: the lock in force (lockDate) is right although the setting says something else (isUnsure). Nothing opens or closes.')
  ),
  approverId: s.string({ max: 200, description: 'Who closes or reopens (a person, or a Delegate id).' }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({ max: 2000, description: 'Why; recorded in the audit log. At least 10 characters to reopen.' }),
  booksSeen: s.optional(
    s.string({ max: 64, description: 'Issue 361: `seen` of GET /api/view/books-check, to close while a change made outside Pacioli is open. It is kept with the closing. A Delegate is refused then.' })
  ),
});

async function handlePeriodLock(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.method === 'GET') {
    const out = await serialized(async () => ({
      ...(await getPeriodLock(fyo)),
      history: await periodLockHistory(fyo),
    }));
    return { status: 200, payload: { success: true, periodLock: out } };
  }
  if (request.method !== 'POST') {
    throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to read the period lock, POST to change it');
  }
  const input = parse<InferShape<typeof periodLockSpec.shape>>(periodLockSpec, request.body);
  const out = await serialized(async () => {
    const changedOutside =
      input.lockDate && !input.reopen && !input.confirm
        ? await openAtClosing(
            fyo,
            input.lockDate,
            input.booksSeen,
            input.approverKind
          )
        : null;
    const result = await setPeriodLock(fyo, {
      changedOutside,
      lockDate: input.lockDate,
      reopen: input.reopen,
      confirm: input.confirm,
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
    });
    // Issue 360: its audit record is the model's own, so it is said here.
    if (result.changed)
      noteAct('period_lock', {
        from: result.before,
        to: result.after,
        ...(result.action === 'confirm' ? { confirmed: true } : {}),
        ...(changedOutside ? { changedOutside: changedOutside.count } : {}),
      });
    return { result, lock: await getPeriodLock(fyo) };
  });
  return {
    status: 200,
    payload: { success: true, ...out.result, periodLock: out.lock },
  };
}

/**
 * Issue 138 (task vn9): what the owner or a named approver answered about an
 * entry that may be the owner's own money. Posts and approves nothing; no
 * agent tool sets one.
 */
export const HOUSEHOLD_OWNER_ANSWER_ID = 'household-owner-answer';
const householdOwnerAnswerSpec = s.object({
  schemaName: s.enum(OWNER_ANSWER_SCHEMAS),
  name: s.string({ max: 200 }),
  answer: s.enum(
    OWNER_ANSWERS,
    "owner: the owner's own money; business: the business's; undone: take the answer back."
  ),
  approverId: s.string({ max: 200, description: 'Who answers.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({ max: 2000, description: 'Why; recorded.' }),
});

async function handleHouseholdOwnerAnswer(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${HOUSEHOLD_OWNER_ANSWER_ID}/${request.action} does not exist; POST /api/approvals/${HOUSEHOLD_OWNER_ANSWER_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${HOUSEHOLD_OWNER_ANSWER_ID}`
    );
  const input = parse<InferShape<typeof householdOwnerAnswerSpec.shape>>(
    householdOwnerAnswerSpec,
    request.body
  );
  const ownerAnswer = await serialized(() =>
    answerHouseholdOwnerMoney(fyo, input)
  );
  return { status: 200, payload: { success: true, ownerAnswer } };
}

/**
 * Issue 237 round 3 (spec 04 §4.9, §4.11): a person's answer on a control
 * finding, and a period's sign-off. The owner's key or a named approver;
 * the agent's key is refused (FORBIDDEN, as everywhere here) and so is a
 * Delegate. Each is one ApproverAction plus one row, in one transaction.
 */
export const CONTROL_FINDING_ANSWER_ID = 'control-finding-answer';
export const CONTROL_SIGNOFF_ID = 'control-signoff';
/** Issue 293, part 2: when a purchase bill was due, or how it was paid. */
export const PURCHASE_PAYMENT_ANSWER_ID = 'purchase-payment-answer';
const purchasePaymentAnswerSpec = s.object({
  about: s.enum(['dueDate', 'payment'] as const),
  answer: s.enum(
    [...DUE_DATE_ANSWERS, ...PAYMENT_ANSWERS, 'undone'] as const,
    "bank: from the company's own account; cash also when it was paid in at the supplier's bank. undone takes the answer back."
  ),
  bills: s.array(
    s.object({
      invoice: s.string({ max: 140 }),
      day: s.date("The bill's day, as the page showed it."),
      dueDate: s.optional(s.nullable(s.date())),
    }),
    { max: MAX_BILLS }
  ),
  daysAfter: s.optional(s.nullable(s.int({ min: 0, max: 3650 }))),
  payment: s.optional(
    s.nullable(
      s.object({
        schemaName: s.enum(['Payment', 'JournalEntry'] as const),
        name: s.string({ max: 140 }),
      })
    )
  ),
  day: s.optional(s.nullable(s.date('The day it counts from, not after today.'))),
  inWriting: s.optional(
    s.nullable(
      s.boolean(
        'The due date is in a written contract or annex, signed before the bill was due; an annex that moved it, before the old due date.'
      )
    )
  ),
  papers: s.optional(s.nullable(s.string({ max: 2000 }))),
  approverId: s.string({ max: 200, description: 'Who answers.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});

/**
 * Issue 309: a kept comparison with the old books, made again with its own
 * file. It adds a comparison and changes nothing in the books.
 */
export const OLD_BOOKS_AGAIN_ID = 'old-books-again';
const oldBooksAgainSpec = s.object({
  comparison: s.string({ max: 140 }),
  approverId: s.string({ max: 200, description: 'Who compares.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});
async function handleOldBooksAgain(
  fyo: Fyo,
  request: ApprovalsRequest,
  credential: string
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${OLD_BOOKS_AGAIN_ID}/${request.action} does not exist; POST /api/approvals/${OLD_BOOKS_AGAIN_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${OLD_BOOKS_AGAIN_ID}`
    );
  const input = parse<InferShape<typeof oldBooksAgainSpec.shape>>(
    oldBooksAgainSpec,
    request.body
  );
  const comparison = await serialized(async () => {
    await assertDeciderName(fyo, credential, input);
    return await compareAgain(fyo, {
      comparison: input.comparison,
      by: input.approverId.trim(),
      callKey: `again:${randomUUID()}`,
    });
  });
  return { status: 200, payload: { success: true, comparison } };
}

async function handlePurchasePaymentAnswer(
  fyo: Fyo,
  request: ApprovalsRequest,
  credential: string
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${PURCHASE_PAYMENT_ANSWER_ID}/${request.action} does not exist; POST /api/approvals/${PURCHASE_PAYMENT_ANSWER_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${PURCHASE_PAYMENT_ANSWER_ID}`
    );
  const input = parse<InferShape<typeof purchasePaymentAnswerSpec.shape>>(
    purchasePaymentAnswerSpec,
    request.body
  );
  const answered = await serialized(() =>
    answerPurchasePayment(fyo, { ...input, credential })
  );
  return { status: 200, payload: { success: true, ...answered } };
}
const periodShape = {
  fromDate: s.date(),
  toDate: s.date(),
};
const controlFindingAnswerSpec = s.object({
  ...periodShape,
  fingerprint: s.string({ max: 64 }),
  answer: s.enum(
    ANSWERS,
    'dismissed: the finding was checked; undone: take the dismissal back.'
  ),
  category: s.optional(s.nullable(s.enum(CATEGORIES))),
  note: s.string({ max: 2000, description: 'Why; at least 10 characters.' }),
  approverId: s.string({ max: 200, description: 'Who answers.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});
const controlSignOffSpec = s.object({
  ...periodShape,
  note: s.string({ max: 2000, description: 'What was reviewed.' }),
  digest: s.string({
    max: 64,
    description: "The period's digest, as get_control_findings gave it.",
  }),
  approverId: s.string({ max: 200, description: 'Who signs off.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});

async function handleControlFindingWrite(
  fyo: Fyo,
  request: ApprovalsRequest,
  credential: string
): Promise<{ status: number; payload: unknown }> {
  const id = String(request.id);
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${id}/${request.action} does not exist; POST /api/approvals/${id}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${id}`
    );
  if (request.id === CONTROL_FINDING_ANSWER_ID) {
    const input = parse<InferShape<typeof controlFindingAnswerSpec.shape>>(
      controlFindingAnswerSpec,
      request.body
    );
    const answer = await serialized(() =>
      answerFinding(fyo, { ...input, credential }, () =>
        findingRead(fyo, input.fromDate, input.toDate)
      )
    );
    return { status: 200, payload: { success: true, ...answer } };
  }
  const input = parse<InferShape<typeof controlSignOffSpec.shape>>(
    controlSignOffSpec,
    request.body
  );
  const signed = await serialized(() =>
    signOffPeriod(fyo, { ...input, credential }, () =>
      findingRead(fyo, input.fromDate, input.toDate)
    )
  );
  return { status: 200, payload: { success: true, ...signed } };
}

/**
 * Issue 308: a person's word on a recurring document's periods that nobody
 * billed or booked, or on a template's end. As a control finding's answer: the
 * owner's key or a named approver, never a Delegate; and with its own rules
 * only, as that one has its own (controls/recurringAnswers.ts).
 */
export const RECURRING_ANSWER_ID = 'recurring-period-answer';
const recurringAnswerSpec = s.object({
  template: s.string({ max: 140 }),
  periods: s.optional(
    s.array(s.date('A period that nobody billed.'), { min: 1, max: 1000 })
  ),
  stopped: s.optional(
    s.string({ max: 140, description: "The change's AuditRecord." })
  ),
  answer: s.enum(
    ANSWERS,
    'dismissed: nothing is missing, or it was rightly ended; undone: take it back.'
  ),
  how: s.optional(
    s.enum(
      HOW,
      'elsewhere: entered another way; notNeeded: this period needs none.'
    )
  ),
  document: s.optional(
    s.string({ max: 140, description: 'The document it was entered as.' })
  ),
  note: s.optional(
    s.string({
      max: 2000,
      description: 'Why; for notNeeded at least 10 characters.',
    })
  ),
  approverId: s.string({ max: 200, description: 'Who answers.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});

async function handleRecurringAnswer(
  fyo: Fyo,
  request: ApprovalsRequest,
  credential: string
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${RECURRING_ANSWER_ID}/${request.action} does not exist; POST /api/approvals/${RECURRING_ANSWER_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${RECURRING_ANSWER_ID}`
    );
  const input = parse<InferShape<typeof recurringAnswerSpec.shape>>(
    recurringAnswerSpec,
    request.body
  );
  const answer = await serialized(() =>
    answerRecurring(
      fyo,
      { ...input, credential },
      async () =>
        (await openPeriods(fyo, { all: true })).find(
          (t) => t.template === input.template
        ) ?? null
    )
  );
  return { status: 200, payload: { success: true, ...answer } };
}

/**
 * Task fa2 (#246 round 2): a person matches a posted journal entry naming
 * no asset to fixed assets, or takes the match back. The owner's key or a
 * named approver (in their sign-in's name); the agent's key is refused
 * (FORBIDDEN, as everywhere here) and so is a Delegate (NEEDS_PERSON). One
 * ApproverAction plus one FixedAssetMatch row, in one transaction; no
 * journal entry, ledger row or approval is written.
 */
export const FIXED_ASSET_MATCH_ID = 'fixed-asset-match';
const fixedAssetMatchSpec = s.object({
  answer: s.enum(
    MATCH_ANSWERS,
    'matched: the entry is these assets\' depreciation; unmatched: take the match back.'
  ),
  entry: s.string({ max: 200, description: 'The posted journal entry.' }),
  account: s.string({
    max: 200,
    description: 'The accumulated depreciation account the match is on.',
  }),
  fingerprint: s.optional(
    s.string({
      max: 64,
      description:
        "With matched: the entry's fingerprint, as get_fixed_asset_match_candidates gave it.",
    })
  ),
  entryAmount: s.optional(
    s.money({
      signed: true,
      description:
        'With matched: what the entry holds naming no asset on the account, as read (remaining).',
    })
  ),
  allocations: s.optional(
    s.array(
      s.object({
        asset: s.string({ max: 140 }),
        amount: s.money({
          signed: true,
          description:
            'Company currency, exact; negative for a reversal (a debit on the account).',
        }),
      }),
      { min: 1, max: 50 }
    )
  ),
  acknowledge: s.optional(
    s.array(s.enum(ACKNOWLEDGEABLE), { max: 5 })
  ),
  // Optional here, so that a page from before task fa6 gets the rule's own
  // refusal (MATCH_REQUIRED), which says what to do.
  match: s.optional(
    s.string({
      max: 200,
      description:
        'With unmatched, and required there: the id of the match to take back, as get_fixed_asset_match_candidates gave it (matched or lapsed).',
    })
  ),
  note: s.string({
    max: 2000,
    description: 'Why, and what shows it; at least 10 characters.',
  }),
  approverId: s.string({ max: 200, description: 'Who decides.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});

async function handleFixedAssetMatch(
  fyo: Fyo,
  request: ApprovalsRequest,
  credential: string
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${FIXED_ASSET_MATCH_ID}/${request.action} does not exist; POST /api/approvals/${FIXED_ASSET_MATCH_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${FIXED_ASSET_MATCH_ID}`
    );
  const input = parse<InferShape<typeof fixedAssetMatchSpec.shape>>(
    fixedAssetMatchSpec,
    request.body
  );
  const out = await serialized(() =>
    decideFixedAssetMatch(fyo, { ...input, credential })
  );
  return { status: 200, payload: { success: true, ...out } };
}

/** Issue 290: the owner corrects a foreign sale's points (loyaltyCorrection.ts). */
export const LOYALTY_CORRECTION_ID = 'loyalty-points-correction';
const loyaltyCorrectionSpec = s.object({
  sale: s.string({ max: 200, description: 'The posted sales invoice.' }),
  points: s.int({
    min: -Number.MAX_SAFE_INTEGER,
    max: Number.MAX_SAFE_INTEGER,
    description:
      "The points the correction adds or takes, as the customer's points page showed them; another number by now is refused.",
  }),
  currencyWasWhy: s.optional(
    s.boolean(
      'For a sale that earned none, and required there: true when its currency was the reason.'
    )
  ),
  reason: s.string({ max: 2000, description: 'Why.' }),
  approverId: s.string({ max: 200, description: 'The owner.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});

async function handleLoyaltyCorrection(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${LOYALTY_CORRECTION_ID}/${request.action} does not exist; POST /api/approvals/${LOYALTY_CORRECTION_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${LOYALTY_CORRECTION_ID}`
    );
  const input = parse<InferShape<typeof loyaltyCorrectionSpec.shape>>(
    loyaltyCorrectionSpec,
    request.body
  );
  const out = await serialized(() => correctLoyaltyPoints(fyo, input));
  return { status: 200, payload: { success: true, ...out } };
}

/** Issue 384: the owner puts posted invoices' lines back (linesPutBack.ts). */
export const PUT_LINES_BACK_ID = 'put-lines-back';
const putLinesBackSpec = s.object({
  invoices: s.array(
    s.object({
      schemaName: s.enum(['SalesInvoice', 'PurchaseInvoice'] as const),
      name: s.string({ max: 200 }),
    }),
    { min: 1, max: 1000, description: 'The posted invoices, as listed.' }
  ),
  reason: s.string({ max: 2000, description: 'Why.' }),
  approverId: s.string({ max: 200, description: 'The owner.' }),
  approverKind: s.enum(['human', 'delegate'] as const),
});

async function handlePutLinesBack(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action)
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${PUT_LINES_BACK_ID}/${request.action} does not exist; POST /api/approvals/${PUT_LINES_BACK_ID}`
    );
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${PUT_LINES_BACK_ID}`
    );
  const input = parse<InferShape<typeof putLinesBackSpec.shape>>(
    putLinesBackSpec,
    request.body
  );
  const invoices = await serialized(() => putLinesBack(fyo, input));
  // Issue 360: with nothing put back there is nothing to confirm either.
  const changed = invoices.some(({ why }) => !why);
  return { status: 200, payload: { success: true, changed, invoices } };
}

/* #91: the Donors page's two writes. Neither posts nor touches an
 * approval: a value in return (never changes the posting) and a donor
 * letter (records that it was produced). The same functions as the
 * agent's set_contribution_value and print_donor_letter. */
export const CONTRIBUTION_VALUE_ID = 'contribution-value';
export const DONOR_LETTER_ID = 'donor-letter';
export const DONOR_SETTLEMENT_PURPOSE_ID = 'donor-settlement-purpose';

const approverWho = {
  approverId: s.string({
    max: 200,
    description: 'Who (a person, or a Delegate id).',
  }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({
    max: 2000,
    description: 'Why; recorded in the audit log.',
  }),
};

const contributionValueSpec = s.object({
  schemaName: s.enum(['SalesInvoice', 'JournalEntry'] as const),
  name: s.string({ max: 200 }),
  row: s.optional(s.string({ max: 200 })),
  value: s.string({ max: 30 }),
  description: s.optional(s.nullable(s.string({ max: 200 }))),
  ...approverWho,
});

const donorLetterSpec = s.object({
  party: s.string({ max: 200 }),
  year: s.int({ min: 1900, max: 2999 }),
  ...approverWho,
});

const donorSettlementPurposeSpec = s.object({
  invoice: s.string({ max: 200 }),
  sourceType: s.enum(['Payment', 'JournalEntry'] as const),
  sourceName: s.string({ max: 200 }),
  sourceRow: s.string({ max: 200 }),
  purpose: s.enum(['processor_fee', 'forgiven', 'unknown'] as const),
  evidence: s.string({ max: 2000 }),
  ...approverWho,
});

/* #74 (agent r203c, the lead's decisions on ui-dev's request): the owner
 * turns card clearing on from Settings, as Settings' other writes go: the
 * owner only (authorizeOwner), with the owner act; audited (SettingChanged)
 * by set_till_settings itself, whose answer says what was made or reused.
 * Its refusals keep their details.reason (METHOD_IN_OPEN_SESSION,
 * TILL_SESSION_OPEN, NOT_A_CARD_METHOD, the core's). Posts nothing. */
export const CARD_CLEARING_ID = 'card-clearing';

const cardClearingSpec = s.object({
  cardClearing: s.object({
    on: s.boolean('true: card clearing on (off is refused, in words).'),
    method: s.optional(s.string({ max: 60 })),
  }),
  ...approverWho,
});

async function handleCardClearingWrite(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action) {
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${CARD_CLEARING_ID}/${request.action} does not exist; POST /api/approvals/${CARD_CLEARING_ID}`
    );
  }
  if (request.method !== 'POST') {
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${CARD_CLEARING_ID}; the card clearing view is GET /api/view/card-clearing`
    );
  }
  const input = parse<InferShape<typeof cardClearingSpec.shape>>(
    cardClearingSpec,
    request.body
  );
  // invokeAgentTool takes the write queue itself.
  const out = await invokeAgentTool(fyo, 'set_till_settings', {
    idempotencyKey: approverKey(CARD_CLEARING_ID),
    agentId: `${input.approverKind}:${input.approverId}`,
    reason: input.reason,
    cardClearing: input.cardClearing,
  });
  const result = out.result as Record<string, unknown>;
  return {
    status: 200,
    payload: {
      success: true,
      cardClearing: result.cardClearing ?? null,
      till: result.till ?? null,
      auditRecord: result.auditRecord ?? null,
    },
  };
}

/* core2 r169 (#90, r115 follow-up 2; the lead's calls Q3 and the route;
 * Product/UX words-core2-r169 W2): the restriction form. The owner adds a
 * donor restriction or changes one (its purpose, release day, donor, the
 * long-lived mark), and retires or brings one back, as Settings' other
 * writes go: the owner only (authorizeOwner; the agent key, a viewer and a
 * named approver are refused); audited (DonorRestrictionAdded / Changed,
 * by create_ / update_donor_restriction themselves, the owner as the
 * agentId's person); posts nothing. Refusals are the tools' own
 * (PACK_REQUIRED, CONFLICT on name, availableFrom for a time restriction,
 * NOT_FOUND on donor or name). */
export const DONOR_RESTRICTIONS_ID = 'donor-restrictions';

const donorRestrictionCreateSpec = s.object({
  action: s.enum(['create'] as const),
  name: s.string({ max: 140 }),
  purpose: s.string({ max: 1000 }),
  kind: s.optional(s.enum(['Purpose', 'Time'] as const)),
  availableFrom: s.optional(s.date('Time: the day it can be released from.')),
  donor: s.optional(s.string({ max: 200 })),
  longLivedAssets: s.optional(s.boolean('For long-lived assets.')),
  ...approverWho,
});

const donorRestrictionUpdateSpec = s.object({
  action: s.enum(['update'] as const),
  name: s.string({ max: 140 }),
  purpose: s.optional(s.string({ max: 1000 })),
  availableFrom: s.optional(s.date('Time: the new release day.')),
  donor: s.optional(s.string({ max: 200 })),
  longLivedAssets: s.optional(s.boolean('For long-lived assets.')),
  disabled: s.optional(s.boolean('Retire it (true), or bring it back.')),
  ...approverWho,
});

async function handleDonorRestrictionWrite(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action) {
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${DONOR_RESTRICTIONS_ID}/${request.action} does not exist; POST /api/approvals/${DONOR_RESTRICTIONS_ID}`
    );
  }
  if (request.method !== 'POST') {
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${DONOR_RESTRICTIONS_ID}; the list is GET /api/view/donor-restrictions`
    );
  }
  const body = (request.body ?? {}) as Record<string, unknown>;
  const create = body.action === 'create';
  const { action: _action, approverId, approverKind, reason, ...fields } =
    create
      ? parse<InferShape<typeof donorRestrictionCreateSpec.shape>>(
          donorRestrictionCreateSpec,
          body
        )
      : parse<InferShape<typeof donorRestrictionUpdateSpec.shape>>(
          donorRestrictionUpdateSpec,
          body
        );
  // invokeAgentTool takes the write queue itself.
  const out = await invokeAgentTool(
    fyo,
    create ? 'create_donor_restriction' : 'update_donor_restriction',
    {
      idempotencyKey: approverKey(DONOR_RESTRICTIONS_ID),
      agentId: `${approverKind}:${approverId}`,
      reason,
      ...fields,
    }
  );
  const result = out.result as Record<string, unknown>;
  return {
    status: 200,
    payload: {
      success: true,
      restriction: result.restriction ?? null,
      ...(create ? {} : { changed: result.changed ?? null }),
      auditRecord: result.auditRecord ?? null,
    },
  };
}

/* core r138 (#104 P6, routes-104-p6 item 3): an association's units and
 * unit owners from the Settings page, the owner's (authorizeOwner), as the
 * donor restrictions are: { action: "create", name, share?, area?,
 * residential?, unitOwner? } is create_property_unit; { action: "owner",
 * unit, party, fromDate } is record_unit_owner; core r140: { action:
 * "withdraw", unit } withdraws its latest owner (withdrawUnitOwner). Audited by the tools
 * themselves (PropertyUnitAdded, UnitOwnerRecorded), the owner as the
 * agentId's person; posts nothing. The list is GET /api/view/property-units
 * (not /api/view/units: those are units of measure). */
export const PROPERTY_UNITS_ID = 'property-units';

const propertyUnitCreateSpec = s.object({
  action: s.enum(['create'] as const),
  name: s.string({ max: 140 }),
  share: s.optional(s.string({ max: 12 })),
  area: s.optional(s.string({ max: 14 })),
  residential: s.optional(s.boolean('Used as a home. Default true.')),
  unitOwner: s.optional(
    s.object({
      party: s.string({ max: 200 }),
      fromDate: s.date('The first unit owner from this date.'),
    })
  ),
  ...approverWho,
});

const propertyUnitOwnerSpec = s.object({
  action: s.enum(['owner'] as const),
  unit: s.string({ max: 140 }),
  party: s.string({ max: 200 }),
  fromDate: s.date('The new unit owner from this date.'),
  ...approverWho,
});

// core r140 (#104 follow-up, words-104f F1): withdraw the unit's latest
// owner change, the owner's only, audited as UnitOwnerWithdrawn.
const propertyUnitWithdrawSpec = s.object({
  action: s.enum(['withdraw'] as const),
  unit: s.string({ max: 140 }),
  ...approverWho,
});

async function handlePropertyUnitWrite(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action) {
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${PROPERTY_UNITS_ID}/${request.action} does not exist; POST /api/approvals/${PROPERTY_UNITS_ID}`
    );
  }
  if (request.method !== 'POST') {
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${PROPERTY_UNITS_ID}; the list is GET /api/view/property-units`
    );
  }
  const body = (request.body ?? {}) as Record<string, unknown>;
  if (body.action === 'withdraw') {
    const w = parse<InferShape<typeof propertyUnitWithdrawSpec.shape>>(
      propertyUnitWithdrawSpec,
      body
    );
    const out = await serialized(() =>
      withdrawUnitOwner(fyo, {
        unit: w.unit,
        agentId: `${w.approverKind}:${w.approverId}`,
        reason: w.reason,
        key: approverKey(PROPERTY_UNITS_ID),
      })
    );
    return { status: 200, payload: { success: true, ...out } };
  }
  const create = body.action === 'create';
  const { action: _action, approverId, approverKind, reason, ...fields } =
    create
      ? parse<InferShape<typeof propertyUnitCreateSpec.shape>>(
          propertyUnitCreateSpec,
          body
        )
      : parse<InferShape<typeof propertyUnitOwnerSpec.shape>>(
          propertyUnitOwnerSpec,
          body
        );
  // invokeAgentTool takes the write queue itself.
  const out = await invokeAgentTool(
    fyo,
    create ? 'create_property_unit' : 'record_unit_owner',
    {
      idempotencyKey: approverKey(PROPERTY_UNITS_ID),
      agentId: `${approverKind}:${approverId}`,
      reason,
      ...fields,
    }
  );
  return {
    status: 200,
    payload: { success: true, ...(out.result as Record<string, unknown>) },
  };
}

async function handleDonorWrite(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action) {
    throw new AgentToolError(
      'NOT_FOUND',
      `/api/approvals/${String(request.id)}/${request.action} does not exist; POST /api/approvals/${String(request.id)}`
    );
  }
  if (request.method !== 'POST') {
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      `Use POST /api/approvals/${String(request.id)}`
    );
  }
  if (request.id === CONTRIBUTION_VALUE_ID) {
    const input = parse<InferShape<typeof contributionValueSpec.shape>>(
      contributionValueSpec,
      request.body
    );
    const out = await serialized(() =>
      setContributionValue(fyo, input, {
        by: input.approverId,
        reason: input.reason,
        key: approverKey('contribution-value'),
        tool: 'approver:contribution-value',
      })
    );
    return { status: 200, payload: { success: true, contributionValue: out } };
  }
  if (request.id === DONOR_SETTLEMENT_PURPOSE_ID) {
    const input = parse<InferShape<typeof donorSettlementPurposeSpec.shape>>(
      donorSettlementPurposeSpec,
      request.body
    );
    const out = await serialized(() =>
      setDonorSettlementPurpose(fyo, input, {
        by: input.approverId,
        reason: input.reason,
        key: approverKey('donor-settlement-purpose'),
        tool: 'approver:donor-settlement-purpose',
      })
    );
    return { status: 200, payload: { success: true, settlementPurpose: out } };
  }
  const input = parse<InferShape<typeof donorLetterSpec.shape>>(
    donorLetterSpec,
    request.body
  );
  const out = await serialized(() =>
    produceDonorLetter(
      fyo,
      { party: input.party, year: input.year },
      {
        by: input.approverId,
        reason: input.reason,
        key: approverKey('donor-letter'),
        tool: 'approver:donor-letter',
      }
    )
  );
  return { status: 200, payload: { success: true, letter: out } };
}

const documentRef = s.object({
  schemaName: s.enum(POSTABLE_SCHEMAS),
  name: s.string({ max: 200 }),
});

const requestSpec = s.object({
  draftedBy: s.string({
    max: 200,
    description: 'The signed-in person who drafted it in the UI.',
  }),
  // #87 (Product/UX r168): who pressed, when someone asks again for a
  // draft; draftedBy stays the drafter (the second-approver rule).
  askedBy: s.optional(
    s.string({
      max: 200,
      description: 'The signed-in person asking (default: draftedBy).',
    })
  ),
  reason: s.string({
    max: 2000,
    description: 'What it is; shown with the request.',
  }),
  schemaName: s.optional(s.enum(POSTABLE_SCHEMAS)),
  name: s.optional(s.string({ max: 200 })),
  documents: s.optional(s.array(documentRef, { min: 1, max: 5000 })),
});

const postSpec = s.object({
  postedBy: s.string({
    max: 200,
    description: 'The signed-in person posting it.',
  }),
  limit: s.optional(s.int({ min: 1, max: 5000 })),
});

const settingsSpec = s.object({
  requireSecondApprover: s.optional(
    s.boolean('On: nobody approves a draft they made in the UI.')
  ),
  // #53 (lead r52 change A): set here only, never by an agent tool.
  purchaseOrderApprovalAbove: s.optional(
    s.nullable(
      s.money({
        description:
          'A purchase order whose total in the company currency is above this needs a sign-off to be confirmed; 0: every one with a positive total; null: never (clears it).',
      })
    )
  ),
  // Issue 360: where people approve on their own device; the owner's only
  // (agent-tools/approvalAddress.ts).
  approvalAddress: s.optional(
    s.object({
      origin: s.optional(
        s.string({
          max: 300,
          description:
            'The address of the approval pages, such as https://approve.example.com. Its host is the passkeys’ name: under another one, none of them works.',
        })
      ),
      certificate: s.optional(
        s.string({
          max: 200,
          description:
            "The SHA-256 fingerprint of the web server's client certificate. The one before works until somebody has signed in through this one.",
        })
      ),
      endOldCertificate: s.optional(
        s.boolean('true: the certificate before ends now.')
      ),
    })
  ),
  // #84 (lead r90 answer 3): the company's time zone, kept as the IANA name
  // given, in IANA's spelling (`asia/bangkok` → `Asia/Bangkok`), never
  // resolved to an alias (`Asia/Ho_Chi_Minh` stays); null: back to the
  // country's.
  timeZone: s.optional(
    s.nullable(
      s.string({
        max: 64,
        description:
          "The company's IANA time zone (e.g. Asia/Ho_Chi_Minh), for times shown to the owner; null: the country's again.",
      })
    )
  ),
  // #95 (plan-95 §1, lead r93 answer 5): the name the owner's approver
  // key decides as a Human; once set, the key refuses other Human names
  // (APPROVER_NAME_MISMATCH). null clears it.
  ownerApproverName: s.optional(
    s.nullable(
      s.string({
        max: 200,
        description:
          "The name the owner's approver key decides as (a Human); null: as given at each decision.",
      })
    )
  ),
  // #95 P2 (plan-95 §5): whom the company's agent drafts for: "owner" or a
  // live named approver's APC id; null: unknown (as before #95).
  agentDraftsFor: s.optional(
    s.nullable(
      s.string({
        max: 40,
        description:
          'Whom the agent drafts for: "owner" or a named approver\'s sign-in (APC-…); their own approval of an agent\'s request is a self-approval. null: unknown.',
      })
    )
  ),
  // #107/#98 (core r95): the organization's type, the owner's only; it
  // decides the chart (agent-tools/organizationType.ts).
  organizationType: s.optional(
    s.string({
      max: 40,
      description:
        "The organization's type: one of the company's country's (GET organizationTypes) that has a pack. A change of chart is refused once anything is posted or uses an account; with nothing recorded, the chart is replaced by the type's. #116: a change into or out of micro (Circular 58/2026 Art. 4(3)–(4)) takes effect at the next fiscal year's start, or this one's when nothing is posted in it yet; until then GET shows it in organizationTypeChange. #101 r152b: a change into s-corp takes effect from a fiscal year's start, this one's or the next, as organizationTypeFrom says (required there; IRC §1362(b)). #105-1: so does a change into private-foundation, or out of it to nonprofit (organizationTypeFrom required there too; GET foundationFrom gives both days); becoming a private foundation makes its accounts (organizationTypeRequest.foundationAccounts). The reply's organizationTypeRequest says what the request did (tools r144): held (waits for effectiveFrom; the type stays `now`), takenBack, changed, with the words; asking again for the held type changes nothing and says it is already set for that day.",
    })
  ),
  // #101 r152b: into S corporation, the fiscal year's start it takes
  // effect from (agent-tools/organizationType.ts).
  organizationTypeFrom: s.optional(
    s.enum(
      ['thisFiscalYear', 'nextFiscalYear'] as const,
      'With organizationType "s-corp" only (required there): an S election takes effect from the first day of a tax year (IRC §1362(b)), so the change is recorded from the start of this fiscal year or of the next (GET sElectionFrom gives both days). Whether the IRS accepts it for that year is the preparer’s matter. #105-1: also required for a change into "private-foundation", or out of it to "nonprofit": a Form 990-PF covers a whole tax year (GET foundationFrom). A day sent with any other change is refused with details.reason S_ELECTION_FROM_NOT_HERE, whatever the type (the code is kept as clients read it).'
    )
  ),
  // #116 (116-1): a micro-enterprise's tax group, dated
  // (agent-tools/micro.ts); the owner's only.
  microTaxGroup: s.optional(
    s.object({
      vat: s.string({
        max: 40,
        description:
          'revenuePercent or deduction (Circular 58/2026 Art. 4(1), 5–8).',
      }),
      cit: s.string({
        max: 40,
        description: 'revenuePercent or taxableIncome.',
      }),
      effectiveFrom: s.date(
        'The day it takes effect (any day: the tax methods change under tax law); earlier days keep the group before it. The company must be micro on that day.'
      ),
    })
  ),
  // Issue 287: the VAT method of a company whose type or tax group doesn't
  // decide it, dated (agent-tools/vatMethod.ts); the owner's only.
  vatMethod: s.optional(
    s.object({
      method: s.string({
        max: 40,
        description:
          'deduction (return 01/GTGT) or direct (return 04/GTGT; VAT on purchases goes into the cost). VAT Law 48/2024 Art. 11 and 12.',
      }),
      effectiveFrom: s.date(
        'The day it takes effect: the start of the books or the first of a month. Nothing already posted changes.'
      ),
    })
  ),
  // #112: a household business's tax status, dated (agent-tools/household.ts).
  householdTaxStatus: s.optional(
    s.object({
      status: s.string({
        max: 40,
        description:
          'notSubject, revenuePercent or taxableIncome (Circular 152/2025 Art. 4–6).',
      }),
      effectiveFrom: s.date(
        'The day it takes effect; earlier days keep the status before it.'
      ),
      // task hh6 (hh4 follow-up 11): the owner corrects the latest row,
      // entered by mistake, on the day it was recorded.
      correction: s.optional(
        s.boolean(
          'true: corrects the latest row (same effectiveFrom), entered by mistake today; or takes back or replaces one from 2027-01-01, through 2027-04-30, if no 2027 return has been filed with it (#189; Pacioli can’t see whether one was). Its own approver action.'
        )
      ),
    })
  ),
  // Task vn12 (issue 116, piece 4): a micro-enterprise's kinds of business
  // for a year (agent-tools/microRevenueTax.ts); the owner's only.
  microBusinessKinds: s.optional(
    s.object({
      year: s.int({
        min: 1900,
        max: 2999,
        description: 'The calendar year the kinds are for.',
      }),
      lines: s.array(
        s.object({
          businessLine: s.string({
            max: 140,
            description:
              'The business line, as on the items (Item.businessLine).',
          }),
          kind: s.string({
            max: 40,
            description:
              'goods, services, leasing, agents, production, digital or other (regional/vnMicro.ts).',
          }),
        }),
        { max: 200 }
      ),
    })
  ),
  // #216: owner-attested cooperative CIT on revenue, for a calendar year.
  cooperativeRevenueChoice: s.optional(s.object({
    year: s.int({ min: 2025, max: 2999 }),
    eligible: s.nullable(s.boolean('Can record revenue but cannot determine costs and income.')),
    lines: s.array(s.object({
      businessLine: s.string({ max: 140 }), kind: s.string({ max: 40 }),
      exempt: s.boolean('The whole business line is claimed exempt for this year.'),
      exemptReason: s.optional(s.nullable(s.string({ max: 500 }))),
      exemptBasis: s.optional(s.nullable(s.string({ max: 500 }))),
    }), { max: 200 }),
    interest: s.array(s.object({
      date: s.date('Date of 515 voucher.'),
      referenceType: s.string({ max: 100 }),
      referenceName: s.string({ max: 200 }),
    }), { max: 500 }),
  })),
  // #134 (task hh2): a household business's sector groups and allowance
  // spread for a year (agent-tools/householdTax.ts); the owner's only.
  householdTaxSetup: s.optional(
    s.object({
      year: s.int({
        min: 1900,
        max: 2999,
        description:
          'The calendar year (only years in the household tax table: 2026).',
      }),
      lines: s.array(
        s.object({
          businessLine: s.string({
            max: 140,
            description:
              'The business line, as on the items (Item.businessLine).',
          }),
          sectorGroup: s.string({
            max: 40,
            description:
              'goods, services, leasing, agents, production, digital or other (regional/vnHouseholdTax.ts).',
          }),
        }),
        { max: 200 }
      ),
      allowanceMode: s.optional(
        s.nullable(
          s.string({
            max: 20,
            description:
              'lowestTax: the highest PIT rate first, following the revenue all year (no amounts); own: the amounts below. Default: own with amounts, else lowestTax.',
          })
        )
      ),
      allowances: s.optional(
        s.nullable(
          s.array(
            s.object({
              sectorGroup: s.string({ max: 40 }),
              amount: s.money({
                description:
                  'đồng of the 1-billion allowance deducted from this group first (Decree 68/2026 Art. 4(3)); the total at most 1 billion.',
              }),
            }),
            { max: 7 }
          ),
          'The owner’s own amounts (allowanceMode own); empty or null with lowestTax.'
        )
      ),
    })
  ),
  // Task vn12 (#188): a household's revenue invoiced with the temporary VAT
  // cut, for one return period (agent-tools/householdVatCutOwner.ts); the
  // owner's only.
  householdVatCut: s.optional(householdVatCutSpec),
  // #139 (task hh5): a Vietnamese landlord's filing choice and allowance
  // spread for a year (agent-tools/landlordTax.ts); the owner's only.
  landlordYear: s.optional(
    s.object({
      year: s.int({
        min: 1900,
        max: 2999,
        description:
          'The calendar year (only years in the landlord tax table: 2026).',
      }),
      filing: s.string({
        max: 10,
        description:
          'twice (by 31 July and 31 January) or once (by 31 January): Decree 68/2026 Art. 8(3)(d).',
      }),
      allowanceMode: s.optional(
        s.nullable(
          s.string({
            max: 20,
            description:
              "byStartDate: Pacioli's, the leases from the earliest start (no amounts); own: the amounts below. Default: own with amounts, else byStartDate; with neither this nor allowances, the spread already chosen for the year stays.",
          })
        )
      ),
      allowances: s.optional(
        s.nullable(
          s.array(
            s.object({
              lease: s.string({ max: 140 }),
              amount: s.money({
                description:
                  'đồng of the 1-billion allowance this lease deducts (Decree 68/2026 Art. 4(4)(a)); with the tenant-filed leases’ contract amounts, at most 1 billion.',
              }),
            }),
            { max: 200 }
          ),
          'The owner’s own amounts per lease the landlord files for (allowanceMode own).'
        )
      ),
    })
  ),
  // #101 part 1 (tools r152): an S corporation's shareholders, dated
  // (agent-tools/shareholding.ts); the owner's only.
  shareholding: s.optional(
    s.object({
      kind: s.enum(
        SHAREHOLDING_KINDS,
        'issued: shares more for party from date; transferred: shares from `from` to `to`, sold on date (the seller holds them on that day, the buyer from the next); correction: party holds exactly shares from date (0: none).'
      ),
      date: s.date(
        'The day of the issue, sale or correction. The company must be an S corporation on the day the new count is held from.'
      ),
      party: s.optional(
        s.string({ max: 140, description: 'The shareholder (issued, correction).' })
      ),
      from: s.optional(
        s.string({ max: 140, description: 'The seller (transferred).' })
      ),
      to: s.optional(
        s.string({ max: 140, description: 'The buyer (transferred).' })
      ),
      shares: s.int({
        min: 0,
        max: 1_000_000_000,
        description:
          'A whole number of shares: issued or transferred (1 or more), or the count held after a correction (0 or more).',
      }),
    })
  ),
  // #111 P5 (core2 r185): a Vietnamese company's year filing, recorded by
  // the owner (agent-tools/annualFiling.ts); the owner's only.
  annualFiling: s.optional(
    s.object({
      year: s.string({
        max: 4,
        description: 'The calendar year the fiscal year ends in, YYYY.',
      }),
      filing: s.enum(['citFinalization', 'auditedStatements'] as const),
      filedOn: s.date('The day it was filed.'),
    })
  ),
  // #130 (task set2): the CIT return's choices, saved by the owner on the
  // CIT page (agent-tools/citReturnChoices.ts); only the keys given
  // change, null or empty clears one.
  citReturnChoices: s.optional(
    s.object({
      year: s.string({
        max: 4,
        description: 'The tax year the rate and Q1 amount are for, YYYY.',
      }),
      nonDeductibleAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 40 }), { max: 50 }))
      ),
      interestAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 40 }), { max: 50 }))
      ),
      interestIncomeAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 40 }), { max: 50 }))
      ),
      rate: s.optional(s.nullable(s.string({ max: 6 }))),
      priorYearInQ1: s.optional(s.nullable(s.string({ max: 40 }))),
      // #235 round 4: the year's 31 December true-up (get_tax_calendar).
      yearEndTrueUp: s.optional(s.nullable(s.string({ max: 40 }))),
      // Issue 277: what the returns of the five years before showed; the
      // owner's only, never a Delegate's (agent-tools/earlierReturnsEntry.ts).
      earlierReturns: s.optional(
        s.nullable(
          s.object({
            returns: s.array(
              s.object({
                year: s.string({ max: 4 }),
                filed: s.enum(['filed', 'none', 'suspended', 'unknown'] as const),
                c1: s.optional(s.nullable(s.string({ max: 40 }))),
                c2: s.optional(s.nullable(s.string({ max: 40 }))),
                isExempt: s.optional(s.nullable(s.boolean())),
                took: s.optional(
                  s.nullable(
                    s.array(
                      s.object({
                        of: s.string({ max: 5 }),
                        amount: s.string({ max: 40 }),
                      }),
                      { max: 5 }
                    )
                  )
                ),
              }),
              { max: 5 }
            ),
            answers: s.array(
              s.object({
                question: s.string({ max: 20 }),
                answer: s.enum(['yes', 'no', 'unknown'] as const),
              }),
              { max: 6 }
            ),
          })
        )
      ),
    })
  ),
  // #128 (task fc1): Vietnam's foreign contractor choices, saved by the
  // owner on the VAT return and CIT quarters pages
  // (agent-tools/fctChoices.ts); only the keys given change, null or []
  // clears one.
  fctChoices: s.optional(
    s.object({
      year: s.string({
        max: 4,
        description:
          'The year the lists are saved for, YYYY (the contractors carry to later years).',
      }),
      fctContractors: s.optional(
        s.nullable(s.array(s.string({ max: 140 }), { max: 200 }))
      ),
      fctPayments: s.optional(
        s.nullable(s.array(s.string({ max: 140 }), { max: 500 }))
      ),
    })
  ),
  // #109 (task vn11): whether the foreign contractor tax is declared by
  // month, saved by the owner on its return's page
  // (agent-tools/fctDeclareByMonth.ts). The whole answer each time.
  // #235 round 4: how often VAT (Vietnam) or GST (Singapore) is filed, on
  // the return's page (agent-tools/taxFilingFrequency.ts). The whole answer
  // each time; [] clears it.
  // Issue 258: the 8 % VAT rate extended or cut again (Vietnam), with its
  // legal basis (agent-tools/vatCutExtension.ts); the owner's only, never a
  // Delegate's. The whole answer each time; [] takes it back.
  vatCutExtensions: s.optional(vatCutExtensionsInput),
  // Issue 381: the owner's answer about a car over the limit, on the VAT
  // return's page (agent-tools/carLimitOwner.ts).
  vatCarLimit: s.optional(vatCarLimitInput),
  // Issue 403: a VAT return as the owner filed it (agent-tools/vat/setVatFiled.ts).
  vatFiled: s.optional(vatFiledInput),
  // What its [37] and [38] were for, said later (vat/answerVatFiled.ts).
  vatAnswered: s.optional(vatAnsweredInput),
  // Issue 455: [37] and [38] of a return that isn't filed yet.
  vatLines: s.optional(vatLinesInput),
  // Issue 419: an existing account gets its number for VAT.
  vatNumbers: s.optional(vatNumbersInput),
  taxFilingFrequency: s.optional(
    s.object({
      stretches: s.array(
        s.object({
          from: s.string({
            max: 7,
            description: 'The first month of the stretch, YYYY-MM.',
          }),
          months: s.int({
            min: 1,
            max: 6,
            description:
              'The period length in months: Vietnam 1 or 3, Singapore 1, 3 or 6.',
          }),
        }),
        { max: 24 }
      ),
    })
  ),
  fctDeclareByMonth: s.optional(
    s.object({
      periods: s.array(
        s.object({
          from: s.string({
            max: 7,
            description: 'The first month declared by month, YYYY-MM.',
          }),
          stop: s.optional(
            s.nullable(
              s.string({
                max: 7,
                description:
                  'The first month declared for each payment again, YYYY-MM.',
              })
            )
          ),
        }),
        { max: 20 }
      ),
    })
  ),
  // #109/#111 (task vn11): which payment a contractor's tax entry is for,
  // saved by the owner on the payment's return
  // (agent-tools/fctTaxForPayment.ts). payment null takes the link away.
  fctTaxForPayment: s.optional(
    s.object({
      party: s.string({ min: 1, max: 140, description: 'The contractor.' }),
      withholding: s.object({
        schemaName: s.string({ min: 1, max: 40 }),
        name: s.string({ min: 1, max: 140 }),
      }),
      payment: s.nullable(
        s.object({
          schemaName: s.string({ min: 1, max: 40 }),
          name: s.string({ min: 1, max: 140 }),
        })
      ),
    })
  ),
  // Issue 382: goods and services of a contractor under prices of their own
  // (agent-tools/fct/goodsPricedApart.ts); the owner only.
  goodsPricedApart: s.optional(goodsPricedApartInput),
  // #111 (task vn11): the owner sets a foreign contractor's terms on the
  // Foreign contractor tax page (agent-tools/fctTermsOwner.ts); only the
  // keys given change, null clears one; the agent's
  // set_party_foreign_contractor checks the same.
  foreignContractorTerms: s.optional(
    s.object({
      party: s.string({ min: 1, max: 140 }),
      foreignContractor: s.optional(
        s.boolean('true: the company withholds tax when it pays the party.')
      ),
      vatGroup: s.optional(
        s.nullable(s.enum(FCT_VAT_GROUPS, 'The VAT group; null: not decided.'))
      ),
      citLine: s.optional(
        s.nullable(s.enum(FCT_CIT_LINES, 'The CIT line; null: not decided.'))
      ),
      securitiesKind: s.optional(
        s.nullable(
          s.enum(
            SECURITIES_KINDS,
            'Securities or reinsurance, for that CIT line; null: not decided.'
          )
        )
      ),
      priceIncludesTax: s.optional(
        s.nullable(s.boolean('The price includes the taxes; null: not decided.'))
      ),
      treatyCitReliefPercent: s.optional(s.nullable(s.int({}))),
      borneTaxAccount: s.optional(s.nullable(s.string({ max: 200 }))),
    })
  ),
  // #111 (task vn11): the owner marks a related party
  // (agent-tools/relatedPartyOwner.ts); only the keys given change, null
  // clears one. No agent tool writes it.
  relatedParty: s.optional(
    s.object({
      party: s.string({ min: 1, max: 140 }),
      relationship: s.optional(
        s.nullable(
          s.enum(RELATED_PARTY_CHOICES, 'The relationship; null: not related.')
        )
      ),
      also: s.optional(
        s.nullable(
          s.array(s.enum(RELATED_PARTY_CHOICES), {
            max: RELATED_PARTY_CHOICES.length,
            description:
              'The other relationships that also apply (Appendix I ticks each); null or []: none.',
          })
        )
      ),
      since: s.optional(s.nullable(s.date('The first day it was related.'))),
      until: s.optional(s.nullable(s.date('The last day it was related.'))),
      addParty: s.optional(
        s.boolean(
          'true: add the party if there is none by this name (a parent that was never a customer or supplier).'
        )
      ),
    })
  ),
  // #111 (task vn11): documents' VND rates (agent-tools/vndRateOwner.ts).
  vndRates: s.optional(vndRatesSpec),
  // #111 C (task vn11): a fiscal year's rates for its statements in VND
  // (agent-tools/vndStatementRatesOwner.ts); an agent never saves them.
  vndStatementRates: s.optional(vndStatementRatesSpec),
  // #143 (task set4): a US corporation's tax depreciation for a tax year,
  // saved by the owner on the Form 1120 or 1120-S page
  // (agent-tools/taxDepreciationFigures.ts); an empty amount clears it.
  taxDepreciation: s.optional(
    s.object({
      taxYear: s.string({
        max: 4,
        description: 'The tax year, YYYY, as the forms\' taxYear.',
      }),
      // Empty or null clears it; checked in taxDepreciationFigures.ts.
      amount: s.optional(s.nullable(s.string({ min: 0, max: 40 }))),
      source: s.optional(s.nullable(s.string({ min: 0, max: 400 }))),
    })
  ),
  // #172 (task us2): a US sole proprietor's answers on Schedule C's header
  // (line F, the 471(c) inventory treatment, line J), saved by the owner on
  // the Schedule C page (agent-tools/scheduleCChoices.ts); only the keys
  // given change, null clears one.
  scheduleCChoices: s.optional(
    s.object({
      year: s.string({
        max: 4,
        description: 'The tax year, YYYY, as the summary\'s year.',
      }),
      accountingMethod: s.optional(
        s.nullable(s.enum(['cash', 'accrual', 'other'] as const, 'Line F.'))
      ),
      accountingMethodOther: s.optional(
        s.nullable(s.string({ min: 0, max: 60 }))
      ),
      inventory471c: s.optional(
        s.nullable(
          s.enum(['inventory', 'supplies', 'books'] as const, 'Section 471(c).')
        )
      ),
      filed1099: s.optional(
        s.nullable(s.enum(['yes', 'no'] as const, 'Line J.'))
      ),
    })
  ),
  // task n99 (#172 follow-ups): the owner marks a US supplier as a 1099
  // payee, or not, on the Forms 1099 page (agent-tools/payee1099Owner.ts);
  // the agent's set_party_1099 checks the same. The TIN is write-only.
  payee1099: s.optional(
    s.object({
      party: s.string({ min: 1, max: 200 }),
      is1099Payee: s.boolean('true: the supplier needs a 1099.'),
      form: s.optional(
        s.enum(['NEC', 'MISC'] as const, '1099-NEC or 1099-MISC.')
      ),
      box: s.optional(
        s.enum(
          ['1a', '1', '2', '3', '6', '10'] as const,
          'The box on its form.'
        )
      ),
      tin: s.optional(
        s.nullable(
          s.string({ max: 20 }),
          '9 digits (SSN, EIN or ITIN); absent keeps it, null removes it. Never read back.'
        )
      ),
    })
  ),
  // #174 (task us6): the 1099-NEC and 1099-K forms a US sole proprietor
  // received for a year, entered by the owner on the Schedule C page
  // (agent-tools/received1099.ts): add, change (only the keys given; a
  // null note clears it) and remove, by entry id.
  received1099: s.optional(
    s.object({
      year: s.string({ max: 4, description: 'The tax year, YYYY.' }),
      add: s.optional(
        s.array(
          s.object({
            form: s.string({ max: 20, description: '1099-NEC or 1099-K.' }),
            payer: s.string({ min: 0, max: 400 }),
            amount: s.string({ min: 0, max: 40 }),
            note: s.optional(s.nullable(s.string({ min: 0, max: 600 }))),
          }),
          { max: 50 }
        )
      ),
      change: s.optional(
        s.array(
          s.object({
            entry: s.string({ max: 40 }),
            form: s.optional(s.string({ max: 20 })),
            payer: s.optional(s.string({ min: 0, max: 400 })),
            amount: s.optional(s.string({ min: 0, max: 40 })),
            note: s.optional(s.nullable(s.string({ min: 0, max: 600 }))),
          }),
          { max: 50 }
        )
      ),
      remove: s.optional(s.array(s.string({ max: 40 }), { max: 50 })),
    })
  ),
  // #120 CIT slice 2b (task c2b): a Singapore company's account lists for
  // Form C-S Part B (agent-tools/sgCitChoices.ts); only the keys given
  // change, null or [] clears one.
  sgCitChoices: s.optional(
    s.object({
      nonDeductibleAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 200 }), { max: 50 }))
      ),
      nonTaxableAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 200 }), { max: 50 }))
      ),
      separateSourceAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 200 }), { max: 50 }))
      ),
    })
  ),
  // Issue 243 piece 3: add an Equity group to an Indian or Guatemalan chart
  // set up without one (agent-tools/equityGroup.ts); adds only; the owner's
  // only, never a Delegate's.
  addEquityGroup: s.optional(
    s.boolean(
      'true: add an Equity group to an Indian or Guatemalan chart set up without one (adds only; the owner as a Human).'
    )
  ),
  // Issue 241 round 2: one lender's covenant set, whole
  // (agent-tools/covenants.ts); the owner's only, never a Delegate's.
  covenants: s.optional(
    s.object({
      lender: s.string({ min: 1, max: 140 }),
      covenants: s.array(
        s.object({
          measure: s.enum(MEASURES),
          comparator: s.enum(COMPARATORS),
          threshold: s.money({ positive: true }),
          testFrequency: s.enum(FREQUENCIES),
          basis: s.optional(s.enum(BASES)),
        }),
        { max: MEASURES.length }
      ),
      loanAccounts: s.optional(s.array(s.string({ max: 200 }), { max: 50 })),
      interestAccounts: s.optional(
        s.array(s.string({ max: 200 }), { max: 50 })
      ),
      incomeTaxAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 200 }), { max: 50 }))
      ),
      depreciationAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 200 }), { max: 50 }))
      ),
      amortisationAccounts: s.optional(
        s.nullable(s.array(s.string({ max: 200 }), { max: 50 }))
      ),
      nextTwelveMonthsDebtService: s.optional(
        s.nullable(
          s.object({
            amount: s.money({ positive: true }),
            statedOn: s.date(),
          })
        )
      ),
      note: s.optional(s.nullable(s.string({ min: 0, max: 600 }))),
    })
  ),
  // #105-3a (tools): a private foundation's investment value at a month
  // end (agent-tools/investmentValuation.ts); the owner's only.
  investmentValuation: s.optional(
    s.object({
      account: s.string({
        max: 200,
        description:
          'The investment account (by name or number), a leaf under 1400 - Investments other than 1490.',
      }),
      asOf: s.date("The month's last day the value is at."),
      fairValue: s.string({
        max: 20,
        description:
          'The fair value at that day in dollars, from the custodian statement, e.g. "412000.00" (0 or more).',
      }),
      source: s.string({
        min: 0,
        max: 200,
        description:
          'Where the value comes from, e.g. "Custodian A statement, January 2026". Required.',
      }),
    })
  ),
  // #104 P5b (tools): how an account counts on an association's Form
  // 1120-H from a fiscal year on (agent-tools/form1120hCounts.ts); the
  // owner's only.
  form1120hCount: s.optional(
    s.object({
      account: s.string({
        max: 200,
        description:
          'An income or expense account (by name or number), not a group.',
      }),
      fromYear: s.string({
        pattern: /^\d{4}$/,
        patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
        description:
          'The first fiscal year the choice is for (until a later one for the account).',
      }),
      countsAs: s.enum(
        COUNTS_AS,
        "Income: exempt (exempt function income) or other (other income, on `line` 1–7, default 7). Expense: property or notProperty (for the association's property or not), with `line` 9–15 if it's directly connected to the taxable income. default: back to Pacioli's default by number."
      ),
      line: s.optional(
        s.string({
          min: 0,
          max: 2,
          description:
            'The form line: 1–7 for other income; 9–15 for a directly connected expense; none otherwise.',
        })
      ),
      why: s.string({
        min: 0,
        max: 200,
        description:
          "Why, for example your preparer's letter of a date. Required.",
      }),
    })
  ),
  // #105-5 (tools): a figure from a private foundation's preparer for
  // the minimum distribution (agent-tools/form990pfFigures.ts); the
  // owner's only.
  form990pfFigure: s.optional(
    s.object({
      fiscalYear: s.string({
        pattern: /^\d{4}$/,
        patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
        description: 'The fiscal year the figure is for.',
      }),
      kind: s.enum(
        PREPARER_KINDS,
        "opening: what carries into a foundation's first year in Pacioli (`amount`, last year's undistributed income, and `excess`, the extra distributions by year); otherAssets: Part IX line 1c; acquisitionDebt: Part IX line 2."
      ),
      amount: s.string({
        max: 20,
        description: 'In dollars, 0 or more, e.g. "3200.00".',
      }),
      excess: s.optional(
        s.array(
          s.object({
            fromYear: s.string({
              pattern: /^\d{4}$/,
              patternHint: 'a year, e.g. 2022',
              description: 'The year the extra distributions were made in.',
            }),
            amount: s.string({
              max: 20,
              description: 'What is left of them, in dollars, e.g. "1500.00".',
            }),
          }),
          { min: 0, max: 5 }
        )
      ),
      source: s.string({
        min: 0,
        max: 200,
        description:
          "Where the figures come from, e.g. 'Form 990-PF 2025, Part XII'. Required.",
      }),
    })
  ),
  // r152b (Product/UX r152 S2-2): withdraw a shareholder's latest change
  // (named by GET shareholding.changes[].change), latest first, recorded.
  withdrawShareholding: s.optional(
    s.object({
      change: s.string({
        max: 40,
        description:
          'The change to withdraw (its approver action id, from GET shareholding.changes). Only the latest change of every party it touches can be withdrawn: withdraw later ones first. The rows stay in the history, marked withdrawn.',
      }),
    })
  ),
  // #100 P1 (core r115): a partnership's partners from a day, every partner
  // in one change (agent-tools/partners.ts); the owner's only.
  partnerShares: s.optional(
    s.object({
      date: s.date(
        'The first day of this table of partners. The company must be a partnership that day, and the day must come after the latest change recorded.'
      ),
      partners: s.array(
        s.object({
          party: s.string({ max: 140, description: 'The partner (a party).' }),
          profitPercent: s.money({
            description:
              'Their share of profit, a percentage from 0 to 100 with at most two decimals, as a string ("60", "33.33"). The partners add up to 100%.',
          }),
          lossPercent: s.optional(
            s.money({
              description:
                'Their share of losses, when it differs from profit; otherwise the same. The partners add up to 100%.',
            })
          ),
          partnerType: s.enum(
            PARTNER_TYPES,
            'general, limited or llc-member: what the Form 1065 preview says about self-employment, for a US preparer to check.'
          ),
        }),
        { min: 1, max: 100 }
      ),
    })
  ),
  // #100 P1: withdraw the latest partners' change (named by GET
  // partners.changes[].change), recorded.
  withdrawPartnerShares: s.optional(
    s.object({
      change: s.string({
        max: 40,
        description:
          'The change to withdraw (its approver action id, from GET partners.changes). Only the latest can be withdrawn. The rows stay in the history, marked withdrawn.',
      }),
    })
  ),
  // #123 (task p123): how the Form 1065 preview splits a year whose
  // shares change (agent-tools/partnershipAllocation.ts); the owner's only.
  partnershipAllocation: s.optional(
    s.object({
      taxYear: s.string({
        pattern: /^\d{4}$/,
        patternHint: 'a tax year, e.g. 2025',
        description:
          'The tax year: the calendar year, or the fiscal year that begins in it.',
      }),
      method: s.enum(
        ALLOCATION_METHODS,
        'interim-closing (the default: the year split at each change of shares) or proration (by days, only when the partners selected it in writing).'
      ),
      selectedOn: s.optional(
        s.nullable(
          s.date(
            "Proration only: the date of the partners' written selection, by the return's due date with extensions."
          )
        )
      ),
      why: s.string({
        min: 0,
        max: 200,
        description:
          "Where the written selection is kept, or why, e.g. 'partners' consent of 2026-02-10, in the minute book'. Required.",
      }),
    })
  ),
  // #113 C1 (core r139): a cooperative's charter's rules from a day, a whole
  // set each time (agent-tools/cooperative.ts); the owner's only.
  cooperativeCharter: s.optional(
    s.object({
      date: s.date(
        'The day these rules take effect from. The company must be a cooperative that day; one change per day.'
      ),
      kind: s.enum(COOP_KINDS, 'cooperative or union (of cooperatives).'),
      funds: s.optional(
        s.array(
          s.object({
            name: s.string({ max: 120, description: "The fund's name." }),
            fromMembersPercent: s.money({
              description:
                'Its share of income from members, a percentage from 0 to 100 with at most two decimals, as a string ("5", "12.5").',
            }),
            fromOthersPercent: s.money({
              description:
                'Its share of income from others, a percentage as above.',
            }),
            indivisible: s.optional(
              s.boolean('Never divided among members.')
            ),
          }),
          { max: 20 }
        )
      ),
      useSharePercent: s.money({
        description:
          "Of income from members left after the funds, the share paid out by each member's use of the cooperative's products and services; at least 51.",
      }),
      externalBasis: s.enum(
        EXTERNAL_BASES,
        'How income from others is paid out: by capital or by use.'
      ),
      useMeasure: s.enum(
        USE_MEASURES,
        'Use is measured by sales to members or purchases from members.'
      ),
      useMeasureItemGroup: s.optional(
        s.nullable(
          s.string({ max: 140, description: 'Only this item group.' })
        )
      ),
      useMeasureAccount: s.optional(
        s.nullable(s.string({ max: 140, description: 'Only this account.' }))
      ),
      minInternalPercent: s.optional(
        s.nullable(
          s.money({
            description:
              "The charter's lowest share of the year's business that must be with members, a percentage.",
          })
        )
      ),
    })
  ),
  // Issue 265: the accountant's posted entry was the year's distribution;
  // the owner only, never a Delegate's.
  distributionEntry: s.optional(
    s.object({
      fiscalYear: s.string({
        pattern: /^\d{4}$/,
        patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
        description: 'The fiscal year whose distribution it was.',
      }),
      entry: s.string({ max: 140, description: 'The posted journal entry.' }),
    })
  ),
  withdrawDistributionEntry: s.optional(
    s.object({
      change: s.string({
        max: 40,
        description:
          'The statement to take back (its approver action id, from GET /api/view/income-distribution).',
      }),
    })
  ),
  // Issue 265 step 4: what the owner says so a cooperative's year can be
  // split (agent-tools/cooperativeSplit.ts); the owner only.
  cooperativePurposes: s.optional(
    s.array(
      s.object({
        documentType: s.enum(MARKED_DOCUMENTS),
        document: s.string({ max: 140, description: 'The posted document.' }),
        line: s.string({
          max: 140,
          description:
            "The line's row name; on a stock document, the income or expense account its goods were posted to.",
        }),
        purpose: s.enum(PURPOSES, 'What the line was for.'),
        household: s.optional(
          s.string({
            max: 140,
            description:
              "A sale to an official member's household, or a journal entry's income from one: that member.",
          })
        ),
        member: s.optional(
          s.string({
            max: 140,
            description:
              "A journal entry's income for members: the official member it is from. Needed when no line of the entry names them.",
          })
        ),
      }),
      { min: 1, max: 500 }
    )
  ),
  withdrawCooperativePurpose: s.optional(
    s.object({
      documentType: s.enum(MARKED_DOCUMENTS),
      document: s.string({ max: 140 }),
      line: s.string({ max: 140 }),
    })
  ),
  memberAgreement: s.optional(
    s.object({
      party: s.string({ max: 140, description: 'The member.' }),
      began: s.date("The written agreement's first day."),
      ended: s.optional(
        s.nullable(s.date('Its last day, counted; left out while it stands.'))
      ),
    })
  ),
  noMemberAgreement: s.optional(
    s.object({
      party: s.string({ max: 140, description: 'The member.' }),
      fiscalYear: s.string({
        pattern: /^\d{4}$/,
        patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
      }),
    })
  ),
  withdrawMemberAgreement: s.optional(
    s.object({
      change: s.string({
        max: 40,
        description: 'The agreement to take back (its approver action id).',
      }),
    })
  ),
  cooperativeYear: s.optional(
    s.object({
      fiscalYear: s.string({
        pattern: /^\d{4}$/,
        patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
      }),
      kind: s.enum(VALUE_KINDS, 'What is stated; give its field below.'),
      tax: s.optional(
        s.object({
          members: s.string({ max: 40 }),
          others: s.string({ max: 40 }),
          fund: s.string({ max: 40 }),
        })
      ),
      basis: s.optional(
        s.object({
          numerator: s.string({ max: 40 }),
          denominator: s.string({ max: 40 }),
          words: s.string({ max: 200 }),
        })
      ),
      items: s.optional(
        s.array(
          s.object({
            account: s.string({ max: 140 }),
            entry: s.optional(s.string({ max: 140 })),
            side: s.enum([...PURPOSES, 'shared'] as const),
          }),
          { max: 500 }
        )
      ),
      answer: s.optional(s.enum(['yes', 'no'] as const)),
    })
  ),
  withdrawCooperativeYear: s.optional(
    s.object({
      fiscalYear: s.string({ pattern: /^\d{4}$/, patternHint: 'e.g. 2026' }),
      kind: s.enum(VALUE_KINDS),
    })
  ),
  // #113 C1: withdraw the charter's latest change (by day), recorded.
  withdrawCooperativeCharter: s.optional(
    s.object({
      change: s.string({
        max: 40,
        description:
          'The change to withdraw (its approver action id, from GET cooperative.charter.changes). Only the latest can be withdrawn.',
      }),
    })
  ),
  // #113 C1: one change of one member (admit, change kind, record leaving).
  cooperativeMember: s.optional(
    s.object({
      action: s.enum(
        ['admit', 'change', 'leave'] as const,
        'admit, change (their kind) or leave (record leaving: the date is their last day as a member).'
      ),
      party: s.string({ max: 140, description: 'The member (a party).' }),
      kind: s.optional(
        s.enum(
          MEMBER_KINDS,
          'For admit and change: official, associate-capital or associate (without capital).'
        )
      ),
      date: s.date(
        "The day it takes effect; later than the member's latest change."
      ),
    })
  ),
  // #113 C1: withdraw a member's latest change, recorded.
  withdrawCooperativeMember: s.optional(
    s.object({
      change: s.string({
        max: 40,
        description:
          "The change to withdraw (its approver action id, from GET cooperative.members.changes). Only a member's latest can be withdrawn.",
      }),
    })
  ),
  // #101 part 2 (tools r153): figures the owner states for Form 1120-S
  // (agent-tools/sCorpFigures.ts), each recorded; never guessed.
  sCorpOpeningAAA: s.optional(
    s.object({
      fiscalYear: s.string({
        max: 4,
        description:
          'The calendar year the fiscal year begins in, e.g. 2025. The company must be an S corporation on its first day.',
      }),
      amount: s.nullable(
        s.string({ max: 20 }),
        'The AAA at that year\'s start: the previous year\'s closing figure (Schedule M-2 line 8, column (a)), as filed, in dollars and cents (may be negative). null clears it.'
      ),
    })
  ),
  shareholderPayrollCode: s.optional(
    s.object({
      party: s.string({ max: 140, description: 'The shareholder.' }),
      payrollCode: s.nullable(
        s.string({ max: 40 }),
        'Their anonymous employee code from the payroll sheet (never a name), for the no-wages check on get_form_1120s_summary. null clears it.'
      ),
    })
  ),
  // #114 (agent r205): the e-invoice template and series (Vietnam), the
  // owner's path: any time, e-invoicing on or off.
  einvoice: s.optional(
    s.object({
      template: s.optional(
        s.nullable(s.string({ max: 1 }), 'The template (mẫu số), one digit 1–9. null clears it.')
      ),
      series: s.optional(
        s.nullable(s.string({ max: 7 }), 'The series (ký hiệu) without its year, such as CTAA (typed with its year, C27TAA, it is stored as CTAA). null clears it.')
      ),
    })
  ),
  // core r138 (#104 P6): an association's kind (Form 1120-H Item A), the
  // owner's; refused off the association chart (NOT_AN_ASSOCIATION).
  associationKind: s.optional(
    s.enum(
      ['condominium', 'residential'] as const,
      'Settings, Association: "condominium" (Condominium management association) or "residential" (Residential real estate management association).'
    )
  ),
  // #104 P4 (task d104): an association's late-fee rule, the owner's;
  // refused off the association chart (NOT_AN_ASSOCIATION).
  lateFeeRule: s.optional(lateFeeRuleInput),
  // #120 SG5: a Singapore company's UEN and GST registration number, the
  // owner's to set. A value that doesn't look like one is saved with a
  // warning (plan Q7 (a)).
  invoiceNowLegacyIdentity: s.optional(
    s.object({
      party: s.string({ min: 1, max: 200 }),
      legalRegistrationNumber: s.nullable(s.string({ min: 1, max: 100 })),
      isIndividual: s.boolean(),
      // task gstn piece 2: the customer's GST registration number, stored
      // on the sales documents of the call only.
      gstRegistrationNumber: s.optional(
        s.nullable(
          s.string({ max: 20 }),
          "The customer's GST registration number as the sales invoices showed it, such as M21234567K; stored on the sales documents only. Leave it out (or null) when they showed none."
        )
      ),
      documents: s.array(
        s.object({
          schemaName: s.enum(['SalesInvoice', 'PurchaseInvoice'] as const),
          name: s.string({ min: 1, max: 200 }),
        }),
        { min: 1, max: 200 }
      ),
    })
  ),
  // task gn1 (#120): the owner corrects or removes a Singapore party's GST
  // registration number after it has posted invoices (the agent's tool
  // refuses that); nothing posted is rewritten (partyGstCorrection.ts).
  partyGstRegistrationCorrection: s.optional(
    s.object({
      party: s.string({ min: 1, max: 200 }),
      from: s.string({
        min: 1,
        max: 30,
        description:
          'The number on record, as the owner read it; refused if it has changed since.',
      }),
      to: s.nullable(
        s.string({ max: 30 }),
        'The right GST registration number, trimmed and uppercased; null removes it.'
      ),
    })
  ),
  sgIdentifiers: s.optional(
    s.object({
      uen: s.optional(
        s.nullable(s.string({ max: 20 }), "The company's UEN, such as 201888888A. null clears it.")
      ),
      gstRegistrationNumber: s.optional(
        s.nullable(s.string({ max: 20 }), 'The GST registration number, often the UEN, or such as M21234567K (dashes are dropped). null clears it.')
      ),
    })
  ),
  // task set1 (#129): the Company group's tax code (Singapore: the UEN and
  // GST registration number, as sgIdentifiers) and contact details, the
  // owner's; the same rules as the agent's (agent-tools/companyProfile.ts).
  companyTaxCode: s.optional(
    s.object({
      value: s.optional(
        s.nullable(
          s.string({ max: 30 }),
          "The company's tax code, checked by its country's rule (Vietnam's MST, the US EIN, India's GSTIN, Poland's NIP; Singapore's UEN). null clears it."
        )
      ),
      gstRegistrationNumber: s.optional(
        s.nullable(
          s.string({ max: 20 }),
          'Singapore only: the GST registration number. null clears it.'
        )
      ),
    })
  ),
  companyContact: s.optional(s.object({ ...contactFields })),
  // Issue 308: which new control findings the owner's agent tells them of.
  tellOwner: s.optional(
    s.object({
      what: s.enum(
        TELL_CHOICES,
        'off, paidTwice (bills and payments that may be entered or paid twice) or all (also price rises and manual entries). What is open now is set aside and not told.'
      ),
      language: s.optional(
        s.enum(
          TELL_LANGUAGES,
          'The language of the messages; needed the first time.'
        )
      ),
    })
  ),
  approverId: s.string({ max: 200 }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({ max: 2000 }),
});
/** The settings a POST can change: the spec's fields but who and why. */
export const SETTINGS_FIELDS = Object.keys(settingsSpec.shape).filter(
  (f) =>
    !['organizationTypeFrom', 'approverId', 'approverKind', 'reason'].includes(
      f
    )
) as (keyof InferShape<typeof settingsSpec.shape>)[];

const flagOf = (v: string | undefined) =>
  v === undefined
    ? undefined
    : v === '1' || v === 'true'
    ? true
    : v === '0' || v === 'false'
    ? false
    : null;

function selfApprovedFilter(q: Record<string, string | undefined> | undefined) {
  const v = flagOf(q?.selfApproved);
  if (v === null) {
    throw validationError([
      { field: 'selfApproved', message: 'must be 1, 0, true or false' },
    ]);
  }
  return v;
}

const listSpec = s.object({
  status: s.optional(s.enum(['pending', 'approved', 'rejected', 'superseded'] as const)),
  schemaName: s.optional(s.enum(POSTABLE_SCHEMAS)),
  name: s.optional(s.string({ max: 200 })),
  limit: s.optional(s.int({ min: 1, max: 1000 })),
});

/**
 * #77 (lead r130): a route's answer, checked against its declared view
 * type (viewTypes.ts), so a change of shape fails the typecheck.
 */
const answer = <T>(value: T): T => value;

/**
 * Task 70 v2 (Product/UX S3 1 on v1): the Decided tab's filters are the
 * words a decided row's badge can show (shownStatusOf), so each filter
 * finds the rows that say it.
 */
const INBOX_STATUSES = [
  'approved',
  'posted',
  'partly-posted',
  'unused',
  'stale',
  // core r128 (Product/UX S4 on ui r167): stale only through a year-end
  // close (outOfDateOnly); "stale" (Changed since request) leaves it out.
  'out-of-date',
  'unverifiable',
  'asked-again',
  'lapsed',
  'superseded',
  'rejected',
  'invalid',
] as const;

/**
 * The states a newer request for the same document takes over: as the
 * page's StatusBadge (ui/src/lib/statusShown.ts) reads them.
 */
const ASKED_AGAIN_OVER = ['pending', 'approved', 'stale', 'unverifiable'];

/**
 * Task 70 v2: the word a row's badge shows. Its effective status when it
 * differs from the stored one, else the stored one; "asked-again" when a
 * newer request for the same document took over a state that still waited
 * or could post. The same rule as ui/src/lib/statusShown.ts.
 */
export function shownStatusOf(r: StaleWhy & {
  status: string;
  effectiveStatus?: string;
  askedAgainAs?: string | null;
}): string {
  const e = r.effectiveStatus;
  const s = e && e !== r.status ? e : r.status;
  if (r.askedAgainAs && ASKED_AGAIN_OVER.includes(s)) return 'asked-again';
  return s === 'stale' && outOfDateOnly(r) ? 'out-of-date' : s;
}

/** What a view says about why it's stale (viewTypes.ts). */
interface StaleWhy {
  current?: boolean | null;
  postsDifferently?: boolean | null;
  pricingDrift?: string[];
  closingStale?: unknown;
  /** task d113: a cooperative's income distribution out of date. */
  distributionStale?: unknown;
  notCurrent?: {
    schemaName?: string;
    name?: string;
    status: string;
    afterRefused?: boolean;
  }[];
  /** Issue 354: a batch's, by document. */
  staleCauses?: { schemaName: string; name: string; cause: string }[];
  /** Issue 354: a proven cause; those in UNEDITED say nobody edited it. */
  staleCause?: string;
}

/** Issue 354: the causes that say nobody edited the draft. */
const UNEDITED = [
  'ASKED_BEFORE_NUMBERS',
  'ASKED_BEFORE_DATE',
  'ASKED_BEFORE_GOODS_BATCH',
  'ASKED_BEFORE_ORIGIN',
  'ASKED_BEFORE_REMITTANCE',
  'CUSTOMER_EXEMPTION_CHANGED',
  'EXEMPTION_ASKED_AGAIN',
  'ACCOUNT_RATE_MOVED',
  'RETURN_COST_NEW',
  'RETURN_VALUE_NEW',
  'RETURN_GOODS_MOVED',
  'LESS_LEFT_COUNTED',
  'LESS_LEFT_POSTED',
  'LEFT_COUNTED_ANEW',
  'REST_COUNTED_SINCE',
  'REST_COUNTED_UPDATED',
  'REST_COUNTED_MOVED',
  'SHIPPED_AFTER_CUT',
];
const isUnedited = (cause: string | undefined) =>
  UNEDITED.includes(String(cause));

/**
 * core r128 (Product/UX S4 on ui r167): stale only through a year-end
 * close gone out of date (core r125/r126): a single whose draft still
 * matches, posts the same and kept its prices, with `closingStale`; a
 * batch whose every out-of-date item is a close ('close out of date',
 * core r125b). Issue 354: and a single nobody edited, whose cause is known
 * (staleCause.ts), or a batch of only such ones. Anything else stale is
 * "Changed since request".
 */
export function outOfDateOnly(r: StaleWhy): boolean {
  // One after an entry that can't post is still covered: only a waiting
  // batch's list has it, and its badge says "Can't post".
  const out = r.notCurrent?.filter((i) => !i.afterRefused) ?? [];
  if (r.notCurrent?.length)
    return (
      out.length > 0 &&
      out.every(
        (i) =>
          i.status === 'close out of date' ||
          isUnedited(
            r.staleCauses?.find(
              (c) => c.schemaName === i.schemaName && c.name === i.name
            )?.cause
          )
      )
    );
  if (isUnedited(r.staleCause)) return true;
  return (
    // task d113: an income distribution whose books moved is out of date
    // the same way (its rows are as requested; posting would refuse it).
    (!!r.closingStale || !!r.distributionStale) &&
    r.current !== false &&
    !r.postsDifferently &&
    !r.pricingDrift?.length
  );
}

const allSpec = s.object({
  order: s.optional(s.enum(['asc', 'desc'] as const)),
  limit: s.optional(s.int({ min: 0, max: 500, description: 'Default 50; 0 gives the counts only.' })),
  offset: s.optional(s.int({ min: 0, max: 1_000_000 })),
  // Task 70 (lead's decisions): the Decided tab's one filter.
  status: s.optional(
    s.enum(INBOX_STATUSES, "the word a decided row's badge shows")
  ),
  // Task 70: the #53 action filter, on the server so paging stays right.
  action: s.optional(s.enum(APPROVAL_ACTIONS)),
  // Task ls1 (#148): part of a document's number or party, or the
  // request's id; capitals and accents ignored (textSearch).
  search: s.optional(s.string({ max: 200 })),
});

/**
 * Task 70: where a request stands in the inbox, from its stored status
 * alone. A pending batch another has superseded waits for no one, and was
 * never decided: superseded, as a superseded single is.
 */
type InboxPlace = 'waiting' | 'approved' | 'rejected' | 'superseded';
function placeOf(status: string, supersededBy?: string | null): InboxPlace {
  if (status === 'pending') return supersededBy ? 'superseded' : 'waiting';
  if (status === 'approved' || status === 'rejected' || status === 'superseded')
    return status;
  return 'superseded';
}

/**
 * Task 70 (lead's decisions: "a cheap waiting count from the server for the
 * navigation"): what waits for a decision, from two reads of names and
 * statuses only. No record is loaded or described. The same rule as
 * `waits` in listAll: pending, and for a batch not superseded.
 */
export async function countWaiting(fyo: Fyo): Promise<number> {
  const singles = (await fyo.db.getAllRaw(AGENT_APPROVAL, {
    fields: ['name'],
    filters: { status: 'pending' },
  })) as unknown[];
  const batches = (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH, {
    fields: ['name', 'supersededBy'],
    filters: { status: 'pending' },
  })) as { supersededBy?: string | null }[];
  return singles.length + batches.filter((b) => !b.supersededBy).length;
}

/**
 * #70 (lead r128; Product/UX S2-1, S2-3): single approvals and batches in
 * one list, by when they were asked (`order` asc or desc, default desc),
 * paged with `limit` (default 50) and `offset`. `total` counts the rows
 * before paging. `waitingCount` counts what waits for a decision, whatever
 * the filter: pending, and for a batch not superseded.
 *
 * - `waiting=1`: those rows only; `waiting=0` (task 70, the Decided tab):
 *   every row that doesn't wait (approved, rejected, superseded).
 * - `decided=1`: approved or rejected.
 * - `status` (task 70 v2): the word the row's badge shows (shownStatusOf:
 *   approved, posted, partly-posted, unused, stale, unverifiable,
 *   asked-again, lapsed, superseded, rejected or invalid).
 * - `action` (task 70, #53): submit, cancel or confirm.
 * - `selfApproved` as on the other lists.
 * - `search` (task ls1, #148): every word in the request's id, or in a
 *   document's number or party as signed (the snapshots, never the live
 *   document), capitals and accents ignored. It only drops rows, so a
 *   sign-in finds nothing it doesn't already list; `waitingCount` ignores
 *   it, and a search never takes the counts-only answer below.
 *
 * Each row is as the old lists give it, with `kind` 'single' or 'batch' and
 * `overview`. Only the page's rows are described, and with `status` every
 * row the other filters keep, since the badge's word needs it.
 *
 * `limit=0` with `waiting=1` and no other filter is the navigation's count:
 * countWaiting only, nothing loaded.
 */
async function listAll(
  fyo: Fyo,
  q: Record<string, string | undefined>
): Promise<InboxAnswer> {
  const waiting = flagOf(q.waiting);
  const decided = flagOf(q.decided);
  const issues: FieldIssue[] = [];
  if (waiting === null) issues.push({ field: 'waiting', message: 'must be 1, 0, true or false' });
  if (decided === null) issues.push({ field: 'decided', message: 'must be 1, 0, true or false' });
  if (waiting && decided)
    issues.push({ field: 'decided', message: 'ask for waiting or decided, not both' });
  if (issues.length) throw validationError(issues);
  const opts = parse<InferShape<typeof allSpec.shape>>(allSpec, {
    ...(q.order ? { order: q.order } : {}),
    // verifier-2 r101 note 2: an empty value is no value (not 0).
    ...(q.limit !== undefined && q.limit !== '' ? { limit: Number(q.limit) } : {}),
    ...(q.offset !== undefined && q.offset !== '' ? { offset: Number(q.offset) } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.action ? { action: q.action } : {}),
    // Task ls1: a blank search is no search (an emptied box's address).
    ...(q.search?.trim() ? { search: q.search } : {}),
  });
  const words = searchWords(opts.search);
  const selfApproved = selfApprovedFilter(q);
  const limit = opts.limit ?? 50;
  const offset = opts.offset ?? 0;

  return await serialized(async () => {
    const waitingCount = await countWaiting(fyo);
    if (
      limit === 0 &&
      waiting === true &&
      selfApproved === undefined &&
      !opts.status &&
      !opts.action &&
      !words.length
    ) {
      return { count: 0, total: waitingCount, waitingCount, offset, limit, requests: [] };
    }
    type Row = {
      id: string;
      requestedAt: string;
      status: string;
      place: InboxPlace;
      action: string;
      batch: boolean;
      describe: () => Promise<InboxRow>;
      /** Task ls1: whether the search finds it (signed content only). */
      found: () => Promise<boolean>;
    };
    /** Described once: the filter and the page share it. */
    const once = (f: () => Promise<InboxRow>) => {
      let p: Promise<InboxRow> | null = null;
      return () => (p ??= f());
    };
    const rows: Row[] = [];
    // #87 S3-4: each request's siblings (same document and action), from
    // one read of every request, so a row knows a newer one was asked for.
    const all = await listApprovalRecords(fyo);
    const byDoc = new Map<string, typeof all>();
    for (const r of all) {
      const k = `${r.schemaName}\u0000${r.name}\u0000${r.action}`;
      byDoc.set(k, [...(byDoc.get(k) ?? []), r]);
    }
    const shown =
      selfApproved === undefined
        ? all
        : await listApprovalRecords(fyo, { selfApproved });
    for (const r of shown) {
      rows.push({
        id: r.id,
        requestedAt: r.requestedAt ?? '',
        status: r.status,
        place: placeOf(r.status),
        action: r.action ?? 'submit',
        batch: false,
        found: () =>
          Promise.resolve(
            matchesSearch(words, [
              r.id,
              r.name,
              // A cancel's or confirm's content wraps the document as signed.
              ...partiesOf(documentContentOf(r.snapshot) ?? {}),
            ])
          ),
        describe: once(async () => ({
          kind: 'single' as const,
          ...(await describeApproval(fyo, r, {
            checkPosting: false,
            // #86 S3-3 (Product/UX r168): a drifted single lists as
            // changed, like its page and a batch with a drifted item.
            checkPricing: true,
            // core r126 (#118): and a stale year-end close lists stale.
            checkClosing: true,
            siblings:
              byDoc.get(`${r.schemaName}\u0000${r.name}\u0000${r.action}`) ??
              [],
          })),
        })),
      });
    }
    for (const b of await listBatches(fyo, { selfApproved })) {
      rows.push({
        id: b.id,
        requestedAt: b.requestedAt ?? '',
        status: b.status,
        place: placeOf(b.status, b.supersededBy),
        action: b.action ?? 'submit',
        batch: true,
        // Its id, then each item as signed: its number and parties (the
        // items are read only when the id alone doesn't match).
        found: async () =>
          matchesSearch(words, [b.id]) ||
          matchesSearch(
            words,
            [b.id].concat(
              ...(await getBatchItems(fyo, b.id)).map((i) => [
                i.name,
                ...partiesOf(documentContentOf(i.snapshot) ?? {}),
              ])
            )
          ),
        describe: once(() =>
          describeBatch(fyo, b, {
            checkCurrent: b.status === 'pending' ? 'quick' : false,
          })
        ),
      });
    }
    const seq = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);
    rows.sort(
      (a, b) =>
        a.requestedAt.localeCompare(b.requestedAt) ||
        seq(a.id) - seq(b.id) ||
        a.id.localeCompare(b.id)
    );
    if (opts.order !== 'asc') rows.reverse();
    let kept = rows.filter(
      (r) =>
        (waiting === undefined || (r.place === 'waiting') === waiting) &&
        (!decided || r.status === 'approved' || r.status === 'rejected') &&
        (!opts.action || r.action === opts.action)
    );
    if (words.length) {
      // Task ls1 (#148): before `status`, so only the rows found are
      // described for the badge's word.
      const out: Row[] = [];
      for (const r of kept) if (await r.found()) out.push(r);
      kept = out;
    }
    const status = opts.status;
    if (status) {
      // Task 70 v2 (S3 1): by the word the row's badge shows, which needs
      // each row described (once: the page reuses it).
      const out: Row[] = [];
      for (const r of kept) {
        const d = (await r.describe()) as Parameters<typeof shownStatusOf>[0];
        if (shownStatusOf(d) === status) out.push(r);
      }
      kept = out;
    }
    const requests = [];
    for (const r of kept.slice(offset, offset + limit)) requests.push(await r.describe());
    return {
      count: requests.length,
      total: kept.length,
      waitingCount,
      offset,
      limit,
      requests,
    };
  });
}

/**
 * #95 (plan-95): who a request on the approver surface is from.
 * - `owner`: the company's approver key (today's token). It makes and
 *   revokes credentials and changes settings; decisions are signed with it.
 *   Issue 414: with `browser` it is the owner's password instead, let through
 *   for this one route (server/ownerPasswordMay.ts).
 * - `approver`: a named approver's own sign-in (`pacioli-approver-…`).
 * - `viewer`: a viewer's own sign-in (`pacioli-viewer-…`), reads only.
 */
export type ApproverWho =
  | { kind: 'owner'; browser?: OwnerBrowser }
  /** Issue 414: `browser` (SIB-…) if they gave their password there. */
  | { kind: 'approver'; id: string; fullName: string; browser?: string };
export type ReaderWho =
  | ApproverWho
  | { kind: 'viewer'; id: string; fullName: string };

/**
 * #95 (plan-95 §2, lead r93 answer 2): the views a viewer reads, and
 * nothing else: an allow-list, never a block-list of writes. A route that
 * isn't named here refuses a viewer (VIEWER_NOT_ALLOWED), including any
 * added later. `approvals` and `approvals/:id` are the approvals list and
 * one approval or batch; `whoami` says who signed in.
 */
export const VIEWER_VIEWS: ReadonlySet<string> = new Set([
  // Statements
  'company',
  'trial-balance',
  'old-books',
  'ledger',
  'general-ledger',
  'profit-and-loss',
  'balance-sheet',
  'cash-flow',
  // Issue 239 round 4 (Product/UX S3-4): read like the statements.
  'cash-bridge',
  'why',
  'changes-in-equity',
  'statutory-forms',
  'statutory-form',
  // #111 C2 (task vn11): what the year's statements in VND need, as names
  // and saved rates (Product/UX 18 S4: a viewer tells the owner).
  'vnd-statement-rates',
  // #108 part 3 (lead core2-task r123): the accounting books repeat the
  // ledgers and F01 a viewer reads already. Their PDF stays the approver's.
  'accounting-books',
  'accounting-book',
  // agent r191: which types have been in force, for the Reports link.
  'organization-types',
  // task 112b (the lead's decision, 2026-12-09): a household's page reads
  // like the other books. Its PDF (accounting-book.pdf) and the tax status
  // (settings) stay the approver's and the owner's.
  'household',
  // #139 (task hh5): a landlord's page, read-only, no owner's form.
  'landlord',
  'period-close',
  // Issue 237 round 3 (Product/UX 237 r3 S3-4): the findings page, read only;
  // dismissing and signing off stay the owner's and named approvers'.
  'control-findings',
  // Issue 361: what stands above these figures while it is open, for the
  // accountant who only looks. Comparing and accepting are the owner's.
  'books-check',
  // Supporting
  'accounts',
  'dimensions',
  'budgets',
  'budget-variance',
  'project-comparison',
  'fixed-assets',
  // Task fa2 (#246 round 2): read only; matching stays the owner's and
  // named approvers'.
  'fixed-asset-matches',
  'allocations',
  'document',
  'vat-invoices',
  // #109 (lead r182 addendum): the tax pages read like the VAT lists.
  'vat-return',
  // Issue 287: posted purchases whose VAT is in the wrong place.
  'purchase-vat',
  // Issue 403: customs declarations, their slips and returns.
  'customs',
  'pit-return',
  'cit-quarters',
  'cit-return',
  // #130 (task set2): the CIT return's saved choices, for its form.
  'cit-return-choices',
  'cooperative-revenue-tax',
  // #109 part 4 (task 109q): read with a body, as pit-return.
  'pit-finalisation',
  'fct-return',
  // #111 (task vn11): the marked contractors and their terms only.
  'foreign-contractors',
  'gst-register',
  'gstr-1',
  // #120 SG7: Singapore's GST F5 return, read like the other tax pages.
  'gst-f5',
  // #235 round 4: how often VAT or GST is filed, read with its return.
  'tax-filing',
  // task 99 v2 (lead's decision, 2026-12-09): the US tax previews read
  // like the other tax pages.
  'form-990-summary',
  // #105-4: a private foundation's excise tax, read as the Form 990 summary.
  'form-990pf-excise-tax',
  // #105-3a: a private foundation's month-end investment values.
  'investment-values',
  // #105-5: a private foundation's minimum distribution.
  'form-990pf-distribution',
  // #105-6: a private foundation's Form 990-PF summary.
  'form-990pf-summary',
  // #105-2c (plan-105 §2): a private foundation's grants, read.
  'grants',
  // #104 P5: a homeowners' association's Form 1120-H preview.
  'form-1120h-preview',
  'schedule-c-summary',
  // #177 (task us3, lead): Schedule SE's preview, as Schedule C's.
  'schedule-se-preview',
  // #102 part 2 (core2 r139e, lead): the Form 1120 summary, as Schedule C's.
  'form-1120-summary',
  // #101 part 2 (tools r154, lead): the Form 1120-S summary, as the 1120's.
  'form-1120s-summary',
  // #100 P5 (tools r170, lead): the Form 1065 summary, as the 1120-S's.
  'form-1065-summary',
  // #103 round 4 (task 103p, lead's acceptance of PLAN): US payroll tax
  // previews. No person in any: 941 totals, dues by date, agency balances
  // with deposits by date and amount only (the view drops the voucher).
  'payroll-liabilities',
  'deposit-schedule',
  'form-941',
  // #103 (core r104): the year's Form 940 and the W-3's totals; the view
  // drops each W-2 by code (nothing per person).
  'form-940',
  'w2-totals',
  'bank',
  'bank-lines',
  // #74 (agent r203c, the lead's decision): read as bank-lines is.
  'card-clearing',
  'stock-ledger',
  'stock-balance',
  'stock-value-tie',
  'overdue',
  // Issue 236 round 3 (Product/UX S4): read by the same sign-ins as Overdue.
  'collections',
  'collections-party',
  'received-not-billed',
  // #91 (lead, core-r93-95-calls-answer note 3): a nonprofit's board reads
  // its donors. GET only; #91's approver POSTs stay refused.
  'donors',
  'donor-check',
  // #90 (lead core2-task r117 item 4): and its donor restrictions, what's
  // left of each. GET only; the release draft stays refused.
  'donor-restrictions',
  // core2 r182 (#104 P6): an association's board reads its reserve.
  'reserve-components',
  // core r138 (#104 P6): and its funds, units and unit ledgers. GET only;
  // POST /api/approvals/property-units stays the owner's.
  'funds',
  'property-units',
  'unit-ledger',
  // task k113 (issue 113 C7): a cooperative's business with members, a
  // report like the others (the invoices' names, no one's capital).
  'member-business',
  // task k113 (Product/UX S2-1): and its members register, facts only (a
  // supervisory board member reads it); the changes stay the owner's.
  'coop-members',
  // task d113 (issue 113 C7 part 2): and its year's income distribution,
  // facts only (the supervisory board reads it); drafting is the agent's.
  'income-distribution',
  // task u104 (#104 P6): the schedules and delinquent units, read as the
  // units are (the board reads them).
  'assessment-schedules',
  'delinquent-units',
  // #114 round 3 (lead answer to tools r132): where each e-invoice stands.
  // Read-only, and never the provider's account. preview_einvoice (the
  // request as it would be sent) stays the agent's and the owner's.
  'einvoices',
  // Approvals
  'approvals',
  'approvals/:id',
  'whoami',
  // The page's sign-in (GET /api/session): the company, the role.
  'session',
]);

export const VIEWER_NOT_ALLOWED_WORDS =
  'A viewer sign-in only reads the books: statements, ledgers, budgets and the approvals list. Deciding, posting, drafting and settings need an approver.';

/**
 * The credential behind a request on the approver surface (deny by
 * default: each surface then says what it lets through).
 */
export function authorizeCredential(headers: IncomingMessage['headers']): {
  token: string;
  who: ReaderWho;
} {
  // #65 (plan-65 C): deny by default. A cashier's sign-in reaches only the
  // routes that ask authorizeTill; every other approver route refuses it,
  // including any added later.
  if (isCashierShaped(bearerOf(headers))) {
    throw new AgentToolError(
      'CASHIER_NOT_ALLOWED',
      'A cashier sign-in can only use the till. Anything else needs the approver.'
    );
  }
  // #46 (lead r50 item 2): one rule for every company. requireApproverToken
  // reads the request's company's token (main's is the env) and refuses a
  // missing, short (MIN_TOKEN_LENGTH) or agent-equal one the same way.
  // #95: named approvers and viewers need it too: decisions are signed
  // with the company's key whoever decides.
  const token = requireApproverToken();
  // Issue 360: a request that the person's passkey confirmed, run again.
  const signed = signedRequest(headers);
  if (signed) return { token, who: signed.who };
  const bearer = bearerOf(headers);
  if (!bearer) {
    throw new AgentToolError(
      'UNAUTHORIZED',
      'The approver surface needs Authorization: Bearer <PACIOLI_APPROVER_TOKEN>.'
    );
  }

  // Issue 414: the owner's own browser. It has to count now, and the server
  // has to have let it through for this route: else it needs the key itself.
  if (isOwnerBrowserShaped(bearer)) {
    if (!ownerBrowserOf(currentCompany()?.fyo(), bearer, token))
      throw new AgentToolError(
        'OWNER_SIGN_IN_ENDED',
        OWNER_SIGN_IN_ENDED_WORDS
      );
    const browser = admittedOwnerBrowser(headers);
    if (!browser) throw new AgentToolError('KEY_ITSELF', KEY_ITSELF_WORDS);
    return { token, who: { kind: 'owner', browser } };
  }

  // #95: a named approver's or a viewer's own sign-in: a live credential
  // of the request's company, or refused.
  const shape = personShapeOf(bearer);
  if (shape) {
    const found = signInOf(currentCompany()?.fyo(), bearer, token);
    if (found && !found.isSigned)
      throw new AgentToolError(
        'SIGN_IN_UNVERIFIED',
        SIGN_IN_UNVERIFIED_WORDS
      );
    const person = found?.person;
    if (!person) {
      throw shape === 'viewer'
        ? new AgentToolError(
            'VIEWER_TOKEN_INVALID',
            "This viewer sign-in was revoked or isn't known: ask the owner for a new one."
          )
        : new AgentToolError(
            'APPROVER_TOKEN_INVALID',
            "This approver sign-in was revoked or isn't known: ask the owner for a new one."
          );
    }
    const { kind, id, fullName } = person;
    const browser = found?.browser;
    return {
      token,
      who:
        kind === 'approver' && browser
          ? { kind, id, fullName, browser }
          : { kind, id, fullName },
    };
  }

  const agent = agentToken();
  if (agent && tokensEqual(bearer, agent)) {
    throw new AgentToolError(
      'FORBIDDEN',
      'Agent credentials cannot decide approvals. Only the approver token is accepted here.'
    );
  }

  if (!tokensEqual(bearer, token)) {
    throw new AgentToolError('UNAUTHORIZED', 'Invalid approver token.');
  }

  return { token, who: { kind: 'owner' } };
}

function viewerRefused(route: string): AgentToolError {
  return new AgentToolError('VIEWER_NOT_ALLOWED', VIEWER_NOT_ALLOWED_WORDS, {
    route,
  });
}

/** The owner or a named approver (a viewer: VIEWER_NOT_ALLOWED). */
export function authorizeApproverWho(
  headers: IncomingMessage['headers'],
  route = 'approver'
): { token: string; who: ApproverWho } {
  const { token, who } = authorizeCredential(headers);
  if (who.kind === 'viewer') throw viewerRefused(route);
  return { token, who };
}

/**
 * The approver surface: the owner or a named approver. A viewer is
 * refused (VIEWER_NOT_ALLOWED), as a cashier is.
 */
export function authorizeApprover(headers: IncomingMessage['headers']): string {
  return authorizeApproverWho(headers).token;
}

/**
 * #95 (plan-95 §4): the owner's routes alone (credentials, settings, the
 * period lock, companies, the agent key, cashiers): a named approver gets
 * OWNER_ONLY, a viewer VIEWER_NOT_ALLOWED.
 */
export function authorizeOwner(
  headers: IncomingMessage['headers'],
  route = 'owner'
): string {
  const { token, who } = authorizeApproverWho(headers, route);
  if (who.kind !== 'owner') {
    throw new AgentToolError(
      'OWNER_ONLY',
      "Only the owner (the company's approver key) does this: making or revoking sign-ins, settings, the period lock, companies, the agent key and cashiers. Your approver sign-in decides, posts and drafts.",
      { route }
    );
  }
  return token;
}

/**
 * #95: a read. The owner and a named approver read every view; a viewer
 * only those in VIEWER_VIEWS.
 */
export function authorizeReader(
  headers: IncomingMessage['headers'],
  route: string
): { token: string; who: ReaderWho } {
  // task 99 v2 (verifier note 3): the agent key on a view is told where it
  // reads, not that it "cannot decide approvals".
  const agent = agentToken();
  const bearer = bearerOf(headers);
  if (agent && bearer && tokensEqual(bearer, agent)) {
    throw new AgentToolError(
      'FORBIDDEN',
      'The agent key does not open views: they are for the owner, approvers and viewers. The agent reads the same figures with the agent tools.'
    );
  }
  const out = authorizeCredential(headers);
  if (out.who.kind === 'viewer' && !VIEWER_VIEWS.has(route))
    throw viewerRefused(route);
  return out;
}

/**
 * #95 (lead r93 answer 3): a viewer's or a named approver's read is
 * recorded before it is answered (the owner key's isn't).
 */
export async function recordReadBy(
  fyo: Fyo,
  who: ReaderWho,
  read: {
    route: string;
    path: string;
    query?: Record<string, string | undefined> | null;
  }
): Promise<void> {
  if (who.kind === 'owner') return;
  await recordCredentialRead(fyo, { kind: who.kind, id: who.id }, read);
}

/** Who a till request is from: the approver, or one of the company's cashiers. */
export type TillCredential =
  /** Issue 199: `who`: the owner's key or a named approver's sign-in. */
  | { kind: 'approver'; who?: ApproverWho }
  | { kind: 'cashier'; cashier: CashierIdentity };

/**
 * #65: the till's own check. A live cashier of the request's company is a
 * cashier; anything else is the approver's check (so the agent token is
 * refused as there, and a cashier's revoked or unknown sign-in is 401).
 */
export function authorizeTill(
  headers: IncomingMessage['headers']
): TillCredential {
  const bearer = bearerOf(headers);
  if (isCashierShaped(bearer)) {
    const company = currentCompany();
    const cashier = liveCashierOf(
      company?.fyo(),
      bearer,
      company?.approverToken()?.trim()
    );
    if (!cashier) {
      throw new AgentToolError(
        'CASHIER_TOKEN_INVALID',
        "This cashier sign-in was revoked or isn't known: ask the approver for a new one."
      );
    }
    return { kind: 'cashier', cashier };
  }
  return { kind: 'approver', who: authorizeApproverWho(headers).who };
}

function parse<T>(spec: { parse: (v: unknown, p: string, i: FieldIssue[]) => unknown }, value: unknown): T {
  const issues: FieldIssue[] = [];
  const out = spec.parse(value ?? {}, '', issues);
  if (!out || issues.length) {
    throw validationError(issues);
  }
  return out as T;
}

/** #95: the route a request on /api/approvals is, for the allow-list and the record. */
function approvalsRouteOf(request: ApprovalsRequest): string {
  if (request.id === PERIOD_LOCK_ID) return 'approvals/period-lock';
  if (
    request.action === 'decide' ||
    request.action === 'withdraw' ||
    request.action === 'money' ||
    request.action === 'post'
  )
    return `approvals/:id/${request.action}`;
  if (request.action) return `approvals/${request.action}`;
  return request.id ? 'approvals/:id' : 'approvals';
}

function approvalsPathOf(request: ApprovalsRequest): string {
  if (request.action && !request.id) return `/api/approvals/${request.action}`;
  return `/api/approvals${request.id ? `/${request.id}` : ''}${
    request.action ? `/${request.action}` : ''
  }`;
}

/**
 * #95 (plan-95 §4): a named approver acts as the person on their sign-in.
 * The names a body gives for them (approverId, draftedBy, askedBy,
 * postedBy) must be that name or left out; they are then that name. The
 * kind is human. The owner key's requests are untouched here (its name
 * rule is at the decision, decideApproval / decideBatch).
 */
function withOwnName(
  request: ApprovalsRequest,
  who: ReaderWho
): ApprovalsRequest {
  if (who.kind !== 'approver' || request.method !== 'POST') return request;
  if (!request.body || typeof request.body !== 'object') return request;
  const body = { ...(request.body as Record<string, unknown>) };
  for (const field of ['approverId', 'draftedBy', 'askedBy', 'postedBy']) {
    const given = body[field];
    if (given === undefined || given === null || given === '') continue;
    if (typeof given !== 'string' || !samePrincipal(given, who.fullName)) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${field}: your approver sign-in is ${who.fullName}'s; give that name or leave ${field} out.`,
        {
          field,
          issues: [
            { field, message: `must be ${who.fullName} (your sign-in's name)` },
          ],
        }
      );
    }
  }
  const ownerAnswer =
    request.id === HOUSEHOLD_OWNER_ANSWER_ID ||
    request.id === CONTROL_FINDING_ANSWER_ID ||
    request.id === CONTROL_SIGNOFF_ID ||
    request.id === RECURRING_ANSWER_ID ||
    request.id === PURCHASE_PAYMENT_ANSWER_ID ||
    request.id === OLD_BOOKS_AGAIN_ID ||
    request.id === FIXED_ASSET_MATCH_ID;
  if (
    request.action === 'decide' ||
    request.action === 'withdraw' ||
    request.action === 'money' ||
    ownerAnswer
  ) {
    if (body.approverKind !== undefined && body.approverKind !== 'human') {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        "approverKind: a named approver's sign-in decides as a Human; a Delegate decides with the owner's approver key.",
        {
          field: 'approverKind',
          issues: [{ field: 'approverKind', message: 'must be human' }],
        }
      );
    }
    body.approverId = who.fullName;
    body.approverKind = 'human';
  }
  if (request.action === 'request') {
    body.draftedBy = who.fullName;
    if (body.askedBy !== undefined) body.askedBy = who.fullName;
  }
  if (request.action === 'post') body.postedBy = who.fullName;
  return { ...request, body };
}

/**
 * Task small75: a browser puts `Origin` on every POST, a program doesn't. So an
 * approval with one comes from a page, which has a mark to send, also where
 * somebody decides there for a Delegate.
 */
const fromPage = (request: ApprovalsRequest) => request.headers.origin !== undefined;
/** Task small75: a read with the mark of its notes, while it waits. */
async function marked<T extends object>(
  of: { status: string } | null,
  reading: Promise<T>,
  mark: (read: T) => NotesShownView
): Promise<T & { notesShown?: NotesShownView }> {
  const read = await reading;
  return of?.status === 'pending' ? { ...read, notesShown: mark(read) } : read;
}
/** Issue 310: a Delegate decides with the owner's key; a person saw nothing. */
const shownToPerson = (input: { approverKind: string }, shown: number[] | null | undefined) =>
  input.approverKind === 'human' ? shown : null;

/** #95: the credential a decision records: `owner`, or the APC id. */
export function credentialOf(who: ReaderWho): string {
  return who.kind === 'owner' ? 'owner' : who.id;
}
/** Issue 414: the browser (SIB-…) it is done in, if they gave a password. */
export const deviceOf = (who: ReaderWho): string | null =>
  who.kind === 'owner'
    ? who.browser?.id ?? null
    : who.kind === 'approver'
    ? who.browser ?? null
    : null;

export async function handleApprovalsRequest(
  request: ApprovalsRequest,
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<{ status: number; payload: unknown }> {
  try {
    // #95 (plan-95 §2, §4): who it is, then what that credential may do
    // here. A viewer reads the list and one approval or batch, nothing
    // else; the settings' changes and the period lock are the owner's.
    const route = approvalsRouteOf(request);
    const { token, who } = authorizeCredential(request.headers);
    if (
      who.kind === 'viewer' &&
      !(request.method === 'GET' && VIEWER_VIEWS.has(route))
    ) {
      throw viewerRefused(route);
    }
    if (
      who.kind === 'approver' &&
      request.method !== 'GET' &&
      (request.action === 'settings' ||
        request.id === PERIOD_LOCK_ID ||
        request.id === CARD_CLEARING_ID ||
        request.id === DONOR_RESTRICTIONS_ID ||
        request.id === DONOR_SETTLEMENT_PURPOSE_ID ||
        request.id === PROPERTY_UNITS_ID ||
        request.id === LOYALTY_CORRECTION_ID ||
        request.id === PUT_LINES_BACK_ID)
    ) {
      authorizeOwner(request.headers, route);
    }
    // Issue 419: with a choice this read tries the act, and undoes it.
    if (request.method === 'GET' && request.action === 'settings')
      refuseTrialToOthers(who.kind, request.query);
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
    }
    // #95 (lead r93 answer 3): a viewer's or a named approver's read is
    // recorded before it is answered.
    if (request.method === 'GET') {
      await recordReadBy(fyo, who, {
        route,
        path: approvalsPathOf(request),
        query: request.query,
      });
    }
    // #95 (plan-95 §4): what a named approver says about themselves is
    // their sign-in's name.
    request = withOwnName(request, who);

    if (
      request.action === 'request' ||
      request.action === 'settings' ||
      request.action === 'actions'
    ) {
      return await handleDrafting(fyo, request);
    }

    if (request.id && request.action === 'withdraw') {
      return await handleWithdraw(fyo, request, who);
    }
    if (request.id && request.action === 'money') {
      return await handleMoneyLater(fyo, request, who);
    }

    if (request.id && BATCH_ID.test(request.id)) {
      return await handleBatch(fyo, request, token, who);
    }

    if (request.id === CARD_CLEARING_ID) {
      return await handleCardClearingWrite(fyo, request);
    }

    if (request.id === DONOR_RESTRICTIONS_ID) {
      return await handleDonorRestrictionWrite(fyo, request);
    }

    if (request.id === PROPERTY_UNITS_ID) {
      return await handlePropertyUnitWrite(fyo, request);
    }

    if (request.id === HOUSEHOLD_OWNER_ANSWER_ID) {
      return await handleHouseholdOwnerAnswer(fyo, request);
    }

    if (
      request.id === CONTROL_FINDING_ANSWER_ID ||
      request.id === CONTROL_SIGNOFF_ID
    ) {
      return await handleControlFindingWrite(fyo, request, credentialOf(who));
    }

    if (request.id === RECURRING_ANSWER_ID) {
      return await handleRecurringAnswer(fyo, request, credentialOf(who));
    }

    if (request.id === PURCHASE_PAYMENT_ANSWER_ID) {
      return await handlePurchasePaymentAnswer(fyo, request, credentialOf(who));
    }

    if (request.id === OLD_BOOKS_AGAIN_ID) {
      return await handleOldBooksAgain(fyo, request, credentialOf(who));
    }

    if (request.id === PUT_LINES_BACK_ID) {
      return await handlePutLinesBack(fyo, request);
    }

    if (request.id === LOYALTY_CORRECTION_ID) {
      return await handleLoyaltyCorrection(fyo, request);
    }

    if (request.id === FIXED_ASSET_MATCH_ID) {
      return await handleFixedAssetMatch(fyo, request, credentialOf(who));
    }

    if (
      request.id === CONTRIBUTION_VALUE_ID ||
      request.id === DONOR_SETTLEMENT_PURPOSE_ID ||
      request.id === DONOR_LETTER_ID
    ) {
      return await handleDonorWrite(fyo, request);
    }

    if (request.id === PERIOD_LOCK_ID) {
      // /api/approvals/period-lock only: not /period-lock/decide or /post
      // (verifier-2, s08 r5 note 2).
      if (request.action) {
        throw new AgentToolError(
          'NOT_FOUND',
          `/api/approvals/period-lock/${request.action} does not exist; GET or POST /api/approvals/period-lock`
        );
      }
      return await handlePeriodLock(fyo, request);
    }

    if (request.action === 'post') {
      if (request.method !== 'POST') {
        throw new AgentToolError(
          'METHOD_NOT_ALLOWED',
          'Use POST to post an approval'
        );
      }
      const input = parse<InferShape<typeof postSpec.shape>>(
        postSpec,
        request.body
      );
      const id = request.id!;
      // #95 S3-1: a named approver's sign-in still live in the queue. r94
      // (agent-dev's reread S4-1): the sign-in itself, as the batch post
      // takes it, not one carried on the request by withOwnName.
      const live = credentialOf(who);
      const out = await serialized(async () => {
        await assertCredentialLive(fyo, live, deviceOf(who));
        return postUiApproval(fyo, id, input.postedBy);
      });
      return { status: 200, payload: { success: true, ...out } };
    }

    if (request.method === 'GET' && !request.id && request.query?.kind === 'all') {
      return { status: 200, payload: { success: true, ...(await listAll(fyo, request.query)) } };
    }

    if (request.method === 'GET' && !request.id && request.query?.kind === 'batch') {
      const status = request.query.status;
      if (status && !['pending', 'approved', 'rejected'].includes(status)) {
        throw validationError([{ field: 'status', message: 'must be one of pending, approved, rejected' }]);
      }
      const batches = await serialized(async () => {
        const out = [];
        for (const b of await listBatches(fyo, {
          status: status as BatchStatus | undefined,
          selfApproved: selfApprovedFilter(request.query),
          limit: Number(request.query?.limit) || 100,
        })) {
          // A pending batch says whether its drafts are still what was
          // requested (`notCurrent`, `effectiveStatus: 'stale'`), as the
          // detail does, with the cheap check.
          out.push(
            await describeBatch(fyo, b, {
              checkCurrent: b.status === 'pending' ? 'quick' : false,
            })
          );
        }
        return out;
      });
      return {
        status: 200,
        payload: {
          success: true,
          ...answer<BatchesListAnswer>({ count: batches.length, batches }),
        },
      };
    }

    if (request.action === 'decide') {
      if (request.method !== 'POST') {
        throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use POST to decide an approval');
      }
      const { answersShown, notesShown, ...input } = parse<InferShape<typeof decideSpec.shape>>(decideSpec, request.body);
      const id = request.id!;
      const out = await serialized(() =>
        decidedWith(
          fyo,
          id,
          { by: credentialOf(who), shown: shownToPerson(input, answersShown) },
          input.decision === 'approve',
          async () => {
            if (input.decision === 'approve')
              await assertNotesShown(fyo, id, {
                mark: notesShown,
                page: fromPage(request),
              });
            return decideApproval(
              fyo,
              id,
              input,
              token,
              credentialOf(who),
              undefined,
              deviceOf(who)
            );
          }
        )
      );
      return {
        status: 200,
        payload: {
          success: true,
          ...answer<ApprovalDetailAnswer>({
            replayed: out.replayed,
            approval: await serialized(async () => ({
              ...(await describeApproval(fyo, out.record)),
              ...(await withTaxRates(fyo, out.record)),
              ...withForeignLines(fyo, out.record),
              // Issue 378: its rate beside the books'; display only.
              ...(await withRateCheck(fyo, out.record)),
              // Issues 201, 197: what it does to loyalty points, likewise.
              ...(await withLoyaltyPoints(fyo, out.record)),
              ...(await withCostsNothing(fyo, out.record)),
              // Issue 326: a bill entered earlier and dated later; not signed.
              ...(await withBeforeItsBill(fyo, out.record)),
              // Issue 281: the later documents a cancel leaves at their cost.
              ...(await withKeepsCost(fyo, out.record)),
              // Issue 335: its discount can't be entered again.
              ...(await withDiscountGoes(fyo, out.record)),
              // Issue 345: its date is taken once it is cancelled.
              ...(await withDateGoes(fyo, out.record)),
              // Issue 293: bills it pays in cash; live, not signed.
              ...(await withCashCost(fyo, out.record)),
              // Issues 245, 250: display only.
              ...(await withWriteOffOnto(fyo, out.record)),
              ...(await withCountsAsPaid(fyo, out.record)),
              ...(await withOpensOnlyIn(fyo, out.record)),
              ...(await withForeignPaidBefore(fyo, out.record)),
              ...(await withHeldTaxNotes(fyo, out.record)),
              ...(await withDepreciationLeftOut(fyo, out.record)),
              ...(await withPayrollMonth(fyo, out.record)),
              // Issue 221: why a purchase invoice posts to stock and 632.
              ...(await withReceiptDiscount(fyo, out.record)),
              ...(await withRestStays(fyo, out.record)),
              ...(await withClosedOrder(fyo, out.record)),
              ...(await withTaxChosen(fyo, out.record)),
              // Issue 237: open control findings; information only.
              ...(await withControlFindings(fyo, out.record)),
              // Task fa3 (#246): depreciation booked twice, read after the
              // decision is recorded; live, not signed.
              ...(await approvalFixedAssetWarnings(fyo, out.record)),
            })),
          }),
        },
      };
    }

    if (request.method !== 'GET') {
      throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to read approvals');
    }

    if (request.id) {
      const id = request.id;
      const record = await serialized(() => getApproval(fyo, id));
      if (!record) {
        throw new AgentToolError('NOT_FOUND', `Approval "${id}" does not exist`, { field: 'id' });
      }
      return {
        status: 200,
        payload: {
          success: true,
          ...answer<ApprovalDetailAnswer>({
            approval: await serialized(async () => ({
              ...(await marked(record, approvalRead(fyo, record), approvalMark)),
              ...(await offered(fyo, id, who)),
              // Issue 310: what people answered; never part of what is signed.
              ...(await withAnswersBeside(fyo, [record], who)),
            })),
          }),
        },
      };
    }

    const q = request.query ?? {};
    const filters = parse<InferShape<typeof listSpec.shape>>(listSpec, {
      ...(q.status ? { status: q.status } : {}),
      ...(q.schemaName ? { schemaName: q.schemaName } : {}),
      ...(q.name ? { name: q.name } : {}),
      ...(q.limit ? { limit: Number(q.limit) } : {}),
    });
    const approvals = await serialized(async () => {
      const records = await listApprovalRecords(fyo, {
        status: filters.status as ApprovalStatus | undefined,
        schemaName: filters.schemaName,
        name: filters.name,
        selfApproved: selfApprovedFilter(q),
        limit: filters.limit ?? 100,
      });
      const out = [];
      // agent-dev r13 note 1: the list skips the posting check (the detail does it).
      // #86 S3-3 (Product/UX on 0be1c0da, lead r171): the Approvals page and
      // Home read this list, so a drifted single is stale here too, as in
      // kind=all (drift is worked out only for open pricing-dependent sales
      // invoices).
      // Verifier r124 note 1: each document's requests are read once, for
      // every row of it (all statuses and actions: a status filter must not
      // hide a newer or earlier request), not once per row.
      const byDoc = new Map<
        string,
        Awaited<ReturnType<typeof listApprovalRecords>>
      >();
      for (const r of records) {
        const key = `${r.schemaName}\u0000${r.name}`;
        let siblings = byDoc.get(key);
        if (!siblings) {
          siblings = await listApprovalRecords(fyo, {
            schemaName: r.schemaName,
            name: r.name,
          });
          byDoc.set(key, siblings);
        }
        out.push(
          await describeApproval(fyo, r, {
            checkPosting: false,
            checkPricing: true,
            // core r126 (#118): and a stale year-end close lists stale.
            checkClosing: true,
            siblings,
          })
        );
      }
      return out;
    });
    return {
      status: 200,
      payload: {
        success: true,
        ...answer<ApprovalsListAnswer>({ count: approvals.length, approvals }),
      },
    };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      payload: { success: false, error: e.message, code: e.code, details: e.details ?? null },
    };
  }
}

async function handleDrafting(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.action === 'request') {
    if (request.method !== 'POST') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'Use POST to request an approval'
      );
    }
    const input = parse<InferShape<typeof requestSpec.shape>>(
      requestSpec,
      request.body
    );
    const out = await serialized(() => requestFromUi(fyo, input));
    return {
      status: out.created ? 201 : 200,
      payload: { success: true, ...out },
    };
  }

  if (request.action === 'actions') {
    if (request.method !== 'GET') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'Use GET to read the approver actions'
      );
    }
    const limit = Math.min(
      Math.max(Number(request.query?.limit) || 100, 1),
      1000
    );
    const actions = await serialized(() => listApproverActions(fyo, limit));
    return {
      status: 200,
      payload: { success: true, count: actions.length, actions },
    };
  }

  if (request.method === 'GET') {
    return {
      status: 200,
      payload: {
        success: true,
        settings: await serialized(async () => ({
          requireSecondApprover: await requiresSecondApprover(fyo),
          purchaseOrderApprovalAbove: await purchaseOrderApprovalAbove(fyo),
          ...(await approvalAddressSettings(fyo)),
          ...(await companyTimeZone(fyo)),
          ownerApproverName: await ownerApproverName(fyo),
          agentDraftsFor: await agentDraftsFor(fyo),
          ...(await organizationTypeSettings(fyo)),
          ...(await microTaxGroupSettings(fyo, await companyToday(fyo))),
          ...(await vatMethodSettings(fyo, await companyToday(fyo))),
          ...(await microBusinessKindsSettings(fyo, await companyToday(fyo))),
          ...(await cooperativeRevenueChoiceSettings(fyo, await companyToday(fyo))),
          ...(await householdTaxStatusSettings(fyo, await companyToday(fyo))),
          ...(await householdTaxSetupSettings(fyo, await companyToday(fyo))),
          ...(await landlordYearSettingsBlock(fyo, await companyToday(fyo))),
          ...(await shareholdingSettings(fyo, await companyToday(fyo))),
          ...(await partnerSettings(fyo, await companyToday(fyo))),
          ...(await cooperativeSettings(fyo, await companyToday(fyo))),
          ...(await sCorpFiguresSettings(fyo, await companyToday(fyo))),
          // #114 (agent r205): null outside Vietnam.
          einvoice: await einvoiceSettings(fyo),
          // core r138 (#104 P6): only for an association.
          ...(await associationSettings(fyo)),
          // #105-5: only once a preparer's figure is recorded.
          ...(await form990pfFigureSettings(fyo)),
          // #120 SG5: only for a Singapore company.
          ...(await sgIdentifierSettings(fyo)),
          // core2 r185b (verifier-2 r185 S3-1): the year filings, for the
          // page's "Filings" (Vietnam only).
          ...(await annualFilingSettings(fyo)),
          // task set1 (#129): what the company is, for the Company group.
          ...(await companyProfileSettings(fyo)),
          // #130 (task set2): the CIT return's saved choices (Vietnam only).
          ...(await citReturnChoiceSettings(fyo)),
          // #143 (task set4): US C and S corporations' tax depreciation.
          ...(await taxDepreciationSettings(fyo, await companyToday(fyo))),
          // #172 (task us2): a US sole proprietor only.
          ...(await scheduleCChoiceSettings(fyo)),
          // #120 CIT 2b (task c2b): Form C-S account lists (Singapore only).
          ...(await sgCitChoiceSettings(fyo)),
          // Issue 241 round 2: every covenant set in force.
          ...(await covenantSettings(fyo)),
          // Issue 258: the 8 % VAT rate's end and what is on it (Vietnam).
          ...(await vatCutSettings(fyo)),
          // Issue 308: which new findings the owner is told of.
          ...(await tellOwnerSettings(fyo)),
          // core r116: a proposed pair (einvoiceTemplate, einvoiceSeries in
          // the query; an empty one clears), nothing saved; only when asked.
          ...(await einvoicePreviewOf(fyo, request.query)),
          // Issue 287: what a proposed VAT method would change of what is
          // there (vatMethod, vatMethodFrom in the query), nothing saved.
          ...(await vatMethodPreviewOf(
            fyo,
            request.query,
            await companyToday(fyo)
          )),
          // Issue 419: which accounts can get a number for VAT, or what the
          // owner's choice would change (vatNumbers), nothing saved.
          ...(await vatNumbersAsked(fyo, request.query)),
        })),
        // agent r208 (Product/UX r156 S3-3): party names for suggestions,
        // only when asked (?parties=<text>; empty text: the first names).
        ...(typeof request.query?.parties === 'string'
          ? { parties: await ownerPartyList(fyo, request.query.parties) }
          : {}),
      },
    };
  }
  if (request.method !== 'POST') {
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      'Use GET or POST for the approval settings'
    );
  }
  const input = parse<InferShape<typeof settingsSpec.shape>>(
    settingsSpec,
    request.body
  );
  // Sweep 12-19 (Q439 FU 7, Q617 FU 2): the settings are the spec's own
  // fields, so the refusal names every one (it left out landlordYear and
  // invoiceNowLegacyIdentity) and a new one can't be missed.
  const hasSetting = SETTINGS_FIELDS.some((f) =>
    f === 'addEquityGroup' ? input[f] === true : input[f] !== undefined
  );
  if (!hasSetting) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `Give ${SETTINGS_FIELDS.slice(0, -1).join(', ')} or ${
        SETTINGS_FIELDS[SETTINGS_FIELDS.length - 1]
      }`,
      { field: 'requireSecondApprover' }
    );
  }
  // #84: checked before anything is written (an IANA name the runtime knows).
  let timeZone = input.timeZone;
  if (typeof input.timeZone === 'string')
    timeZone = timeZoneName(input.timeZone);
  if (timeZone === null && input.timeZone !== null) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `timeZone: "${String(input.timeZone)}" ${
        timeZoneRefusal(input.timeZone) ?? 'is not an IANA time zone'
      }`,
      { field: 'timeZone' }
    );
  }
  // Issue 241: a lender's covenants are the owner's agreement; the body
  // accepts a Delegate, so this key refuses one before anything is written.
  if (input.covenants !== undefined && input.approverKind === 'delegate')
    throw delegateRefused();
  // Issue 258: a tax rate's legal end is the owner's to record, as a Human.
  if (input.vatCutExtensions !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "vatCutExtensions: only the owner records an extension of the 8% VAT rate, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 382: how a contract prices goods and services is the owner's to say.
  if (input.goodsPricedApart !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "goodsPricedApart: only the owner says whether a contractor's goods and services are priced separately, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 381: a car's VAT is the owner's to answer for, as a Human.
  if (input.vatCarLimit !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "vatCarLimit: only the owner answers about a car over the VAT limit, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 403: what was filed is the owner's to say, as a Human.
  if (input.vatFiled !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "vatFiled: only the owner records what was filed, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  if (input.vatAnswered !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "vatAnswered: only the owner says what a filed return had, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  if (input.vatLines !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "vatLines: only the owner states [37] and [38], with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  if (input.vatNumbers !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "vatNumbers: only the owner gives an account its number, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 265: which entry was the year's distribution is the owner's to say.
  if (
    (input.distributionEntry !== undefined ||
      input.withdrawDistributionEntry !== undefined) &&
    input.approverKind === 'delegate'
  )
    throw new AgentToolError(
      'OWNER_ONLY',
      "distributionEntry: only the owner says which entry was the year's distribution, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 265 step 4: how a cooperative's income is split is the owner's to
  // say, with their accountant.
  const splitKey = COOPERATIVE_SPLIT_KEYS.find((k) => input[k] !== undefined);
  if (splitKey && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      `${splitKey}: only the owner says what a cooperative's split goes by, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.`,
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 243 piece 3: a change to the chart is the owner's, as a Human.
  if (input.addEquityGroup === true && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "addEquityGroup: only the owner adds an Equity group to the chart, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  // Issue 308: what the owner is told of is theirs to choose, as a Human.
  if (input.tellOwner !== undefined && input.approverKind === 'delegate')
    throw new AgentToolError(
      'OWNER_ONLY',
      "tellOwner: only the owner chooses which new findings they are told of, with the owner's approver key as a Human; a Delegate can't. Nothing was changed.",
      { field: 'approverKind', route: 'settings' }
    );
  const openNow = input.tellOwner && (await openBefore(fyo, input.tellOwner));
  const who = {
    approverId: input.approverId,
    approverKind: input.approverKind,
    reason: input.reason,
  };
  // One write queue turn and one transaction for both (lead r58, agent-dev's
  // note 3): if the second write fails, the first is undone with it.
  const out = await serialized(() => withDbTransaction(fyo, async () => {
    const second =
      input.requireSecondApprover === undefined
        ? null
        : await setRequireSecondApprover(fyo, {
            value: input.requireSecondApprover,
            ...who,
          });
    const threshold =
      input.purchaseOrderApprovalAbove === undefined
        ? null
        : await setPurchaseOrderApprovalAbove(fyo, {
            value: input.purchaseOrderApprovalAbove,
            ...who,
          });
    const address =
      input.approvalAddress === undefined
        ? null
        : await setApprovalAddress(fyo, input.approvalAddress, who);
    const zone =
      timeZone === undefined
        ? null
        : await setCompanyTimeZone(fyo, { value: timeZone, ...who });
    // Issue 414: not a name that a viewer or cashier signs in with.
    if (typeof input.ownerApproverName === 'string')
      await assertOwnerNameFree(
        fyo,
        input.ownerApproverName,
        'ownerApproverName'
      );
    const ownerName =
      input.ownerApproverName === undefined
        ? null
        : await setOwnerApproverName(fyo, {
            value: input.ownerApproverName,
            ...who,
          });
    const draftsFor =
      input.agentDraftsFor === undefined
        ? null
        : await setAgentDraftsFor(fyo, {
            value: input.agentDraftsFor,
            ...who,
          });
    const orgType =
      input.organizationType === undefined
        ? null
        : await setOrganizationType(fyo, {
            value: input.organizationType,
            ...(input.organizationTypeFrom
              ? { from: input.organizationTypeFrom }
              : {}),
            ...who,
          });
    // After the type: a company made micro in the same request may set its
    // group with it (from the day the type takes effect).
    const taxGroup =
      input.microTaxGroup === undefined
        ? null
        : await setMicroTaxGroup(fyo, { ...input.microTaxGroup, ...who });
    // Issue 287: after the type, as the group is.
    const vatMethod =
      input.vatMethod === undefined
        ? null
        : await setVatMethod(fyo, { ...input.vatMethod, ...who });
    // Task vn12 (issue 116, piece 4): after the type, as the group is.
    const businessKinds =
      input.microBusinessKinds === undefined
        ? null
        : await setMicroBusinessKinds(fyo, {
            ...input.microBusinessKinds,
            ...who,
          });
    const cooperativeRevenueChoice = input.cooperativeRevenueChoice === undefined
      ? null : await setCoopRevenueChoice(fyo, { ...input.cooperativeRevenueChoice, ...who });
    // After the type: a company made a household in the same request may
    // set its status with it.
    const taxStatus =
      input.householdTaxStatus === undefined
        ? null
        : await setHouseholdTaxStatus(fyo, {
            ...input.householdTaxStatus,
            ...who,
          });
    // #134: after the status (the same request may make it a household).
    const taxSetup =
      input.householdTaxSetup === undefined
        ? null
        : await setHouseholdTaxSetup(fyo, {
            ...input.householdTaxSetup,
            ...who,
          });
    // #188: after the sector groups its amounts are for.
    const vatCut =
      input.householdVatCut === undefined
        ? null
        : await setHouseholdVatCut(fyo, { ...input.householdVatCut, ...who });
    // #139: after the type (the same request may make it a landlord).
    const landlordYear =
      input.landlordYear === undefined
        ? null
        : await setLandlordYear(fyo, { ...input.landlordYear, ...who });
    // After the type: a company made an S corporation in the same request
    // may record its shareholders with it.
    const shares =
      input.shareholding === undefined
        ? null
        : await setShareholding(fyo, { ...input.shareholding, ...who });
    // r152b: a withdrawal, after any change in the same request.
    const withdrawn =
      input.withdrawShareholding === undefined
        ? null
        : await withdrawShareholding(fyo, {
            ...input.withdrawShareholding,
            ...who,
          });
    // #100 P1: after the type (the same request may make the company a
    // partnership first), then a withdrawal.
    const partnerShares =
      input.partnerShares === undefined
        ? null
        : await setPartnerShares(fyo, { ...input.partnerShares, ...who });
    const partnersWithdrawn =
      input.withdrawPartnerShares === undefined
        ? null
        : await withdrawPartnerShares(fyo, {
            ...input.withdrawPartnerShares,
            ...who,
          });
    // #123: after the type and the partners (one POST may do all three).
    const allocation =
      input.partnershipAllocation === undefined
        ? null
        : await setPartnershipAllocation(fyo, {
            ...input.partnershipAllocation,
            ...who,
          });
    // #113 C1: after the type (the same request may make the company a
    // cooperative first); the charter, then a member, then withdrawals.
    const charter =
      input.cooperativeCharter === undefined
        ? null
        : await setCooperativeCharter(fyo, {
            ...input.cooperativeCharter,
            ...who,
          });
    const member =
      input.cooperativeMember === undefined
        ? null
        : await recordCooperativeMember(fyo, {
            ...input.cooperativeMember,
            ...who,
          });
    const charterWithdrawn =
      input.withdrawCooperativeCharter === undefined
        ? null
        : await withdrawCooperativeCharter(fyo, {
            ...input.withdrawCooperativeCharter,
            ...who,
          });
    const memberWithdrawn =
      input.withdrawCooperativeMember === undefined
        ? null
        : await withdrawCooperativeMember(fyo, {
            ...input.withdrawCooperativeMember,
            ...who,
          });
    // Issue 265: after the type; a withdrawal first, so one may replace it.
    const entryWithdrawn =
      input.withdrawDistributionEntry === undefined
        ? null
        : await withdrawDistributionEntry(fyo, {
            ...input.withdrawDistributionEntry,
            ...who,
          });
    const entryNamed =
      input.distributionEntry === undefined
        ? null
        : await nameDistributionEntry(fyo, {
            ...input.distributionEntry,
            ...who,
          });
    // Issue 265 step 4: a withdrawal first, so one may replace it.
    const cooperativeSplit = await saveCooperativeSplit(fyo, input, who);
    const splitSaved = Object.values(cooperativeSplit ?? {}).filter((x) => x.changed);
    // #101 part 2: after the type and shareholding (same request may make
    // the company an S corporation first).
    const openingAAA =
      input.sCorpOpeningAAA === undefined
        ? null
        : await setOpeningAAA(fyo, { ...input.sCorpOpeningAAA, ...who });
    const payrollCode =
      input.shareholderPayrollCode === undefined
        ? null
        : await setShareholderPayrollCode(fyo, {
            ...input.shareholderPayrollCode,
            ...who,
          });
    // #114 (agent r205): the owner's e-invoice template and series.
    const einvoice =
      input.einvoice === undefined
        ? null
        : await setEInvoiceSymbol(fyo, input.einvoice, { kind: 'owner', ...who });
    // #105-3a: after the type (a change into the foundation in force).
    const valuation =
      input.investmentValuation === undefined
        ? null
        : await setInvestmentValuation(fyo, {
            ...input.investmentValuation,
            ...who,
          });
    // #111 P5 (core2 r185): a Vietnamese company's year filing.
    const filing =
      input.annualFiling === undefined
        ? null
        : await setAnnualFiling(fyo, { ...input.annualFiling, ...who });
    // #130 (task set2): the CIT return's choices.
    const citChoices =
      input.citReturnChoices === undefined
        ? null
        : await setCitReturnChoices(fyo, { ...input.citReturnChoices, ...who });
    // #128 (task fc1): the foreign contractor choices.
    const fctChoices =
      input.fctChoices === undefined
        ? null
        : await setFctChoices(fyo, { ...input.fctChoices, ...who });
    // #109 (task vn11): the contractor tax, declared by month or not.
    const fctByMonth =
      input.fctDeclareByMonth === undefined
        ? null
        : await setFctDeclareByMonth(fyo, input.fctDeclareByMonth, who);
    // #235 round 4: how often VAT or GST is filed.
    const filingFrequency =
      input.taxFilingFrequency === undefined
        ? null
        : await setTaxFilingFrequency(fyo, input.taxFilingFrequency, who);
    // Issue 308: the morning message.
    const telling =
      input.tellOwner && openNow
        ? await setTellOwner(fyo, input.tellOwner, openNow, who)
        : null;
    // Issue 258: the 8 % VAT rate's extensions.
    const vatCutSet =
      input.vatCutExtensions === undefined
        ? null
        : await setVatCutExtensions(fyo, input.vatCutExtensions, who);
    // Issue 381: a car over the VAT limit.
    const carLimit =
      input.vatCarLimit === undefined
        ? null
        : await setCarLimit(fyo, input.vatCarLimit, who, () => {
            authorizeOwner(request.headers, 'settings');
          });
    // Issue 403: a VAT return as it was filed.
    const vatFiled =
      input.vatFiled === undefined
        ? null
        : await setVatFiled(fyo, input.vatFiled, who, () => {
            authorizeOwner(request.headers, 'settings');
          });
    const vatAnswered =
      input.vatAnswered === undefined
        ? null
        : await answerVatFiled(fyo, input.vatAnswered, who, () => {
            authorizeOwner(request.headers, 'settings');
          });
    const vatLines =
      input.vatLines === undefined
        ? null
        : await setVatLines(fyo, input.vatLines, who, () => {
            authorizeOwner(request.headers, 'settings');
          });
    // Issue 419: accounts get their numbers, and the last return its record.
    const vatNumbers =
      input.vatNumbers === undefined
        ? null
        : await giveVatNumbers(fyo, input.vatNumbers, who, () => {
            authorizeOwner(request.headers, 'settings');
          });
    // #109/#111 (task vn11): which payment a contractor's tax entry is for.
    const fctTaxLink =
      input.fctTaxForPayment === undefined
        ? null
        : await setFctTaxForPayment(fyo, input.fctTaxForPayment, who);
    // Issue 382: a contractor's goods and services priced separately.
    const goodsApart =
      input.goodsPricedApart === undefined
        ? null
        : await setGoodsPricedApart(fyo, input.goodsPricedApart, who);
    // #111 (task vn11): a foreign contractor's terms.
    const fctTerms =
      input.foreignContractorTerms === undefined
        ? null
        : await setFctTermsByOwner(fyo, input.foreignContractorTerms, who);
    // #111 (task vn11): a related party.
    const related =
      input.relatedParty === undefined
        ? null
        : await setRelatedPartyByOwner(fyo, input.relatedParty, who);
    // #111 (task vn11): documents' VND rates.
    const vndRates =
      input.vndRates === undefined
        ? null
        : await recordVndRatesByOwner(fyo, input.vndRates, who);
    // #111 C (task vn11): a fiscal year's rates for its statements in VND.
    const statementRates =
      input.vndStatementRates === undefined
        ? null
        : await setVndStatementRatesByOwner(fyo, input.vndStatementRates, who);
    // #143 (task set4): a US corporation's tax depreciation for a year.
    const taxDep =
      input.taxDepreciation === undefined
        ? null
        : await setTaxDepreciation(fyo, { ...input.taxDepreciation, ...who });
    // #172 (task us2): Schedule C's header answers.
    const scheduleC =
      input.scheduleCChoices === undefined
        ? null
        : await setScheduleCChoices(fyo, {
            ...input.scheduleCChoices,
            ...who,
          });
    // task n99: the owner marks a 1099 payee.
    const payee1099 =
      input.payee1099 === undefined
        ? null
        : await setPayee1099ByOwner(fyo, input.payee1099, who);
    // #174 (task us6): the 1099 forms received.
    const received =
      input.received1099 === undefined
        ? null
        : await saveReceived1099(fyo, input.received1099, {
            kind: 'owner',
            ...who,
          });
    // #120 CIT 2b (task c2b): Singapore's Form C-S account lists.
    const sgCit =
      input.sgCitChoices === undefined
        ? null
        : await setSgCitChoices(fyo, { ...input.sgCitChoices, ...who });
    // Issue 241 round 2: one lender's covenant set.
    const covenantSet =
      input.covenants === undefined
        ? null
        : await setCovenants(fyo, { ...input.covenants, ...who });
    // Issue 243 piece 3: the owner adds an Equity group (adds only).
    const equityGroup =
      input.addEquityGroup !== true ? null : await addEquityGroup(fyo, who);
    // core r138 (#104 P6): the owner's association kind.
    const kind =
      input.associationKind === undefined
        ? null
        : await setAssociationKind(fyo, input.associationKind, who);
    // #104 P4 (task d104): the owner's late-fee rule (set_late_fee_rule).
    const lateFee =
      input.lateFeeRule === undefined
        ? null
        : await setLateFeeRule(fyo, input.lateFeeRule, who);
    // #104 P5b: after the type and the kind (an association in the year;
    // verifier-2 r188: one POST may set the kind and record a choice).
    const count =
      input.form1120hCount === undefined
        ? null
        : await setForm1120HCount(fyo, {
            ...input.form1120hCount,
            ...who,
          });
    // #105-5: after the type (a foundation in the year).
    const figure =
      input.form990pfFigure === undefined
        ? null
        : await setForm990pfFigure(fyo, {
            ...input.form990pfFigure,
            ...who,
          });
    // #120: the owner's explicit historical identity confirmation, then company IDs.
    const legacyIdentity =
      input.invoiceNowLegacyIdentity === undefined
        ? null
        : await confirmInvoiceNowLegacyIdentity(
            fyo,
            input.invoiceNowLegacyIdentity,
            who
          );
    // task gn1: the owner's correction of a party's GST number.
    const partyGst =
      input.partyGstRegistrationCorrection === undefined
        ? null
        : await correctPartyGstRegistrationNumber(
            fyo,
            input.partyGstRegistrationCorrection,
            who
          );
    const sgIds =
      input.sgIdentifiers === undefined
        ? null
        : await setSgIdentifiers(fyo, input.sgIdentifiers, who);
    // task set1 (#129): the Company group's rows.
    const taxCode =
      input.companyTaxCode === undefined
        ? null
        : await setCompanyTaxCode(fyo, input.companyTaxCode, who);
    const contact =
      input.companyContact === undefined
        ? null
        : await setCompanyContactByOwner(fyo, input.companyContact, who);
    return {
      settings: {
        requireSecondApprover: await requiresSecondApprover(fyo),
        purchaseOrderApprovalAbove: await purchaseOrderApprovalAbove(fyo),
        ...(await approvalAddressSettings(fyo)),
        ...(await companyTimeZone(fyo)),
        ownerApproverName: await ownerApproverName(fyo),
        agentDraftsFor: await agentDraftsFor(fyo),
        ...(await organizationTypeSettings(fyo)),
        ...(await microTaxGroupSettings(fyo, await companyToday(fyo))),
        ...(await vatMethodSettings(fyo, await companyToday(fyo))),
        ...(await microBusinessKindsSettings(fyo, await companyToday(fyo))),
        ...(await cooperativeRevenueChoiceSettings(fyo, await companyToday(fyo))),
        ...(await householdTaxStatusSettings(fyo, await companyToday(fyo))),
        ...(await householdTaxSetupSettings(fyo, await companyToday(fyo))),
        ...(await landlordYearSettingsBlock(fyo, await companyToday(fyo))),
        ...(await shareholdingSettings(fyo, await companyToday(fyo))),
        ...(await partnerSettings(fyo, await companyToday(fyo))),
        ...(await cooperativeSettings(fyo, await companyToday(fyo))),
        ...(await sCorpFiguresSettings(fyo, await companyToday(fyo))),
        // #114 (agent r205): null outside Vietnam.
        einvoice: await einvoiceSettings(fyo),
        // core r138 (#104 P6): only for an association.
        ...(await associationSettings(fyo)),
        ...(await form990pfFigureSettings(fyo)),
        // #120 SG5: only for a Singapore company.
        ...(await sgIdentifierSettings(fyo)),
        // #111 P5 (core2 r185): Vietnam only.
        ...(await annualFilingSettings(fyo)),
        // task set1 (#129): what the company is.
        ...(await companyProfileSettings(fyo)),
        // #130 (task set2): Vietnam only.
        ...(await citReturnChoiceSettings(fyo)),
        // #143 (task set4): US C and S corporations only.
        ...(await taxDepreciationSettings(fyo, await companyToday(fyo))),
        // #172 (task us2): a US sole proprietor only.
        ...(await scheduleCChoiceSettings(fyo)),
        // #120 CIT 2b (task c2b): Singapore only.
        ...(await sgCitChoiceSettings(fyo)),
        // Issue 241 round 2.
        ...(await covenantSettings(fyo)),
      },
      // tools r144: what the type request did: held for a day, taken back,
      // already set, or changed today, with the words.
      ...(orgType
        ? {
            organizationTypeRequest: await organizationTypeRequestWords(
              fyo,
              orgType
            ),
          }
        : {}),
      // r152b: what the shareholding request did, in words.
      ...(businessKinds ? { microBusinessKindsRequest: businessKinds } : {}),
      ...(cooperativeRevenueChoice ? { cooperativeRevenueChoiceRequest: cooperativeRevenueChoice } : {}),
      ...(taxSetup ? { householdTaxSetupRequest: taxSetup } : {}),
      ...(vatCut ? { householdVatCutRequest: vatCut } : {}),
      ...(landlordYear ? { landlordYearRequest: landlordYear } : {}),
      ...(shares ? { shareholdingRequest: shares } : {}),
      ...(withdrawn ? { withdrawShareholdingRequest: withdrawn } : {}),
      // #100 P1: what the partners request did, in words.
      ...(partnerShares ? { partnerSharesRequest: partnerShares } : {}),
      ...(partnersWithdrawn
        ? { withdrawPartnerSharesRequest: partnersWithdrawn }
        : {}),
      // #123: what the allocation method request did, in words.
      ...(allocation ? { partnershipAllocationRequest: allocation } : {}),
      // #113 C1: what the cooperative's requests did, in words.
      ...(charter ? { cooperativeCharterRequest: charter } : {}),
      ...(member ? { cooperativeMemberRequest: member } : {}),
      ...(charterWithdrawn
        ? { withdrawCooperativeCharterRequest: charterWithdrawn }
        : {}),
      ...(memberWithdrawn
        ? { withdrawCooperativeMemberRequest: memberWithdrawn }
        : {}),
      // Issue 265: what the distribution entry's request did, in words.
      ...(entryNamed ? { distributionEntryRequest: entryNamed } : {}),
      ...(entryWithdrawn
        ? { withdrawDistributionEntryRequest: entryWithdrawn }
        : {}),
      // Issue 265 step 4: what each did, in words, by its key.
      ...(cooperativeSplit
        ? { cooperativeSplitRequest: cooperativeSplit }
        : {}),
      // #105-3a: what the investment value request did, in words.
      ...(valuation ? { investmentValuationRequest: valuation } : {}),
      // #104 P5b: what the Form 1120-H choice did, in words.
      ...(count ? { form1120hCountRequest: count } : {}),
      // #105-5: what the preparer's figure did, in words.
      ...(figure ? { form990pfFigureRequest: figure } : {}),
      ...(openingAAA ? { sCorpOpeningAAARequest: openingAAA } : {}),
      ...(payrollCode ? { shareholderPayrollCodeRequest: payrollCode } : {}),
      ...(einvoice ? { einvoiceRequest: einvoice } : {}),
      ...(kind ? { associationKindRequest: kind } : {}),
      ...(lateFee ? { lateFeeRuleRequest: lateFee } : {}),
      ...(sgIds ? { sgIdentifiersRequest: sgIds } : {}),
      ...(legacyIdentity ? { invoiceNowLegacyIdentityRequest: legacyIdentity } : {}),
      ...(partyGst ? { partyGstRegistrationCorrectionRequest: partyGst } : {}),
      ...(filing ? { annualFilingRequest: filing } : {}),
      ...(taxCode ? { companyTaxCodeRequest: taxCode } : {}),
      ...(contact ? { companyContactRequest: contact } : {}),
      ...(citChoices ? { citReturnChoicesRequest: citChoices } : {}),
      ...(fctChoices ? { fctChoicesRequest: fctChoices } : {}),
      ...(fctByMonth ? { fctDeclareByMonthRequest: fctByMonth } : {}),
      ...(filingFrequency ? { taxFilingFrequencyRequest: filingFrequency } : {}),
      ...(vatCutSet ? { vatCutExtensionsRequest: vatCutSet } : {}),
      ...(carLimit ? { vatCarLimitRequest: carLimit } : {}),
      ...(vatFiled ? { vatFiledRequest: vatFiled } : {}),
      ...(vatAnswered ? { vatAnsweredRequest: vatAnswered } : {}),
      ...(vatLines ? { vatLinesRequest: vatLines } : {}),
      ...(vatNumbers ? { vatNumbersRequest: vatNumbers } : {}),
      ...(fctTaxLink ? { fctTaxForPaymentRequest: fctTaxLink } : {}),
      ...(goodsApart ? { goodsPricedApartRequest: goodsApart } : {}),
      ...(fctTerms ? { foreignContractorTermsRequest: fctTerms } : {}),
      ...(related ? { relatedPartyRequest: related } : {}),
      ...(vndRates ? { vndRatesRequest: vndRates } : {}),
      ...(statementRates
        ? { vndStatementRatesRequest: statementRates }
        : {}),
      ...(taxDep ? { taxDepreciationRequest: taxDep } : {}),
      ...(scheduleC ? { scheduleCChoicesRequest: scheduleC } : {}),
      ...(payee1099 ? { payee1099Request: payee1099 } : {}),
      ...(received ? { received1099Request: received } : {}),
      ...(sgCit ? { sgCitChoicesRequest: sgCit } : {}),
      ...(covenantSet ? { covenantsRequest: covenantSet } : {}),
      ...(equityGroup ? { addEquityGroupRequest: equityGroup } : {}),
      ...(telling ? { tellOwnerRequest: telling } : {}),
      changed: Boolean(
        second?.changed ||
          threshold?.changed ||
          address?.changed ||
          zone?.changed ||
          ownerName?.changed ||
          draftsFor?.changed ||
          orgType?.changed ||
          taxGroup?.changed ||
          vatMethod?.changed ||
          // Sweep 12-19 item 40: a kinds-only save said false.
          businessKinds?.changed ||
          cooperativeRevenueChoice?.changed ||
          taxStatus?.changed ||
          taxSetup?.changed ||
          vatCut?.changed ||
          landlordYear?.changed ||
          shares?.changed ||
          withdrawn?.changed ||
          partnerShares?.changed ||
          partnersWithdrawn?.changed ||
          allocation?.changed ||
          charter?.changed ||
          member?.changed ||
          charterWithdrawn?.changed ||
          memberWithdrawn?.changed ||
          entryNamed?.changed ||
          entryWithdrawn?.changed ||
          openingAAA?.changed ||
          payrollCode?.changed ||
          einvoice?.changed ||
          kind?.changed ||
          lateFee?.changed ||
          // #104 P5b, and 105-3a's value (a value-only POST said false).
          valuation?.changed ||
          count?.changed ||
          figure?.changed ||
          sgIds?.changed ||
          legacyIdentity?.changed ||
          partyGst?.changed ||
          filing?.changed ||
          taxCode?.changed ||
          contact?.changed ||
          citChoices?.changed ||
          fctChoices?.changed ||
          fctByMonth?.changed ||
          filingFrequency?.changed ||
          vatCutSet?.changed ||
          vatFiled?.changed ||
          vatAnswered?.changed ||
          vatLines?.changed ||
          goodsApart?.changed ||
          splitSaved.length > 0 ||
          fctTaxLink?.changed ||
          carLimit?.changed ||
          vatNumbers?.changed ||
          fctTerms?.changed ||
          related?.changed ||
          vndRates?.changed ||
          statementRates?.changed ||
          taxDep?.changed ||
          scheduleC?.changed ||
          payee1099?.changed ||
          received?.changed ||
          sgCit?.changed ||
          covenantSet?.changed ||
          equityGroup?.changed ||
          telling?.changed
      ),
      // The first action recorded (as before when only one is given).
      actionId:
        second?.actionId ??
        threshold?.actionId ??
        address?.actionId ??
        zone?.actionId ??
        ownerName?.actionId ??
        draftsFor?.actionId ??
        orgType?.actionId ??
        taxGroup?.actionId ??
        vatMethod?.actionId ??
        businessKinds?.actionId ??
        cooperativeRevenueChoice?.actionId ??
        taxStatus?.actionId ??
        taxSetup?.actionId ??
        vatCut?.actionId ??
        landlordYear?.actionId ??
        shares?.actionId ??
        withdrawn?.actionId ??
        partnerShares?.actionId ??
        partnersWithdrawn?.actionId ??
        allocation?.actionId ??
        charter?.actionId ??
        member?.actionId ??
        charterWithdrawn?.actionId ??
        memberWithdrawn?.actionId ??
        entryNamed?.actionId ??
        entryWithdrawn?.actionId ??
        openingAAA?.actionId ??
        payrollCode?.actionId ??
        // agent r208 (verifier r154 S4-1): an einvoice-only POST too.
        einvoice?.actionId ??
        kind?.actionId ??
        lateFee?.actionId ??
        valuation?.actionId ??
        count?.actionId ??
        figure?.actionId ??
        sgIds?.actionId ??
        legacyIdentity?.actionId ??
        partyGst?.actionId ??
        filing?.actionId ??
        taxCode?.actionId ??
        contact?.actionId ??
        citChoices?.actionId ??
        fctChoices?.actionId ??
        fctByMonth?.actionId ??
        filingFrequency?.actionId ??
        vatNumbers?.actionId ??
        vatCutSet?.actionId ??
        vatFiled?.actionId ??
        vatAnswered?.actionId ??
        vatLines?.actionId ??
        goodsApart?.actionId ??
        splitSaved[0]?.actionId ??
        fctTerms?.actionId ??
        related?.actionId ??
        statementRates?.actionId ??
        taxDep?.actionId ??
        scheduleC?.actionId ??
        payee1099?.actionId ??
        received?.actionId ??
        sgCit?.actionId ??
        covenantSet?.actionId ??
        equityGroup?.actionId ??
        telling?.actionId ??
        null,
      actionIds: [
        second?.actionId,
        threshold?.actionId,
        address?.actionId,
        zone?.actionId,
        ownerName?.actionId,
        draftsFor?.actionId,
        orgType?.actionId,
        taxGroup?.actionId,
        vatMethod?.actionId,
        businessKinds?.actionId,
        cooperativeRevenueChoice?.actionId,
        taxStatus?.actionId,
        taxSetup?.actionId,
        vatCut?.actionId,
        landlordYear?.actionId,
        shares?.actionId,
        withdrawn?.actionId,
        partnerShares?.actionId,
        partnersWithdrawn?.actionId,
        allocation?.actionId,
        charter?.actionId,
        member?.actionId,
        charterWithdrawn?.actionId,
        memberWithdrawn?.actionId,
        entryNamed?.actionId,
        entryWithdrawn?.actionId,
        openingAAA?.actionId,
        payrollCode?.actionId,
        einvoice?.actionId,
        kind?.actionId,
        lateFee?.actionId,
        valuation?.actionId,
        count?.actionId,
        figure?.actionId,
        sgIds?.actionId,
        legacyIdentity?.actionId,
        partyGst?.actionId,
        filing?.actionId,
        taxCode?.actionId,
        contact?.actionId,
        citChoices?.actionId,
        fctChoices?.actionId,
        fctByMonth?.actionId,
        filingFrequency?.actionId,
        vatNumbers?.actionId,
        vatCutSet?.actionId,
        vatFiled?.actionId,
        vatAnswered?.actionId,
        vatLines?.actionId,
        goodsApart?.actionId,
        ...splitSaved.map((x) => x.actionId),
        fctTerms?.actionId,
        related?.actionId,
        statementRates?.actionId,
        taxDep?.actionId,
        scheduleC?.actionId,
        payee1099?.actionId,
        received?.actionId,
        sgCit?.actionId,
        covenantSet?.actionId,
        equityGroup?.actionId,
        telling?.actionId,
      ].filter((id): id is string => Boolean(id)),
    };
  }));
  return {
    status: 200,
    payload: { success: true, ...out },
  };
}

/** Issue 268: what this reader can withdraw of it; a viewer nothing. */
async function offered(
  fyo: Fyo,
  id: string,
  who: ReaderWho
): ReturnType<typeof withdrawView> {
  if (who.kind === 'viewer') return {};
  return withdrawView(fyo, id, credentialOf(who));
}

/** Issue 268: the answer is the withdrawal; its page reads the approval anew. */
async function handleWithdraw(
  fyo: Fyo,
  request: ApprovalsRequest,
  who: ReaderWho
): Promise<{ status: number; payload: unknown }> {
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      'Use POST to withdraw an approval'
    );
  const input = parse<InferShape<typeof withdrawSpec.shape>>(
    withdrawSpec,
    request.body
  );
  const { withdrawal, replayed } = await serialized(() =>
    withdrawApproval(
      fyo,
      request.id!,
      input,
      credentialOf(who),
      undefined,
      deviceOf(who)
    )
  );
  return {
    status: 200,
    payload: {
      ...{ success: true, replayed },
      withdrawn: await withdrawnViewNow(fyo, withdrawal),
    },
  };
}

/** Issue 268: what a person says later of a withdrawn payment's money. */
async function handleMoneyLater(
  fyo: Fyo,
  request: ApprovalsRequest,
  who: ReaderWho
): Promise<{ status: number; payload: unknown }> {
  if (request.method !== 'POST')
    throw new AgentToolError(
      'METHOD_NOT_ALLOWED',
      'Use POST to say whether the money was sent'
    );
  const { withdrawal, ...input } = parse<InferShape<typeof laterSpec.shape>>(
    laterSpec,
    request.body
  );
  const { answer, replayed } = await serialized(() =>
    answerWithdrawal(
      fyo,
      withdrawal,
      { ...input, approval: request.id! },
      credentialOf(who),
      undefined,
      deviceOf(who)
    )
  );
  return {
    status: 200,
    payload: { success: true, replayed, later: laterView(answer) },
  };
}

async function handleBatch(
  fyo: Fyo,
  request: ApprovalsRequest,
  token: string,
  who: ReaderWho
): Promise<{ status: number; payload: unknown }> {
  const id = request.id!;
  const credential = credentialOf(who);
  if (request.action === 'post') {
    if (request.method !== 'POST') {
      throw new AgentToolError(
        'METHOD_NOT_ALLOWED',
        'Use POST to post an approval batch'
      );
    }
    const input = parse<InferShape<typeof postSpec.shape>>(
      postSpec,
      request.body
    );
    // #95 S3-1: a named approver's sign-in still live in the queue.
    const out = await serialized(async () => {
      await assertCredentialLive(fyo, credential, deviceOf(who));
      return postUiBatch(fyo, id, input.postedBy, input.limit);
    });
    return { status: 200, payload: { success: true, ...out } };
  }
  if (request.action === 'decide') {
    if (request.method !== 'POST') {
      throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use POST to decide an approval batch');
    }
    const { answersShown, notesShown, ...input } = parse<InferShape<typeof decideSpec.shape>>(decideSpec, request.body);
    const out = await serialized(() =>
      decidedWith(
        fyo,
        id,
        { by: credential, shown: shownToPerson(input, answersShown) },
        input.decision === 'approve',
        async () => {
          if (input.decision === 'approve')
            await assertNotesShown(fyo, id, {
              mark: notesShown,
              page: fromPage(request),
            });
          return decideBatch(
            fyo,
            id,
            input,
            token,
            credential,
            undefined,
            deviceOf(who)
          );
        }
      )
    );
    return {
      status: 200,
      payload: {
        success: true,
        ...answer<BatchDetailAnswer>({
          replayed: out.replayed,
          batch: await serialized(() =>
            // Task fa3: read after the decision is recorded.
            describeBatch(fyo, out.batch, { fixedAssetWarnings: true })
          ),
        }),
      },
    };
  }

  if (request.method !== 'GET') {
    throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to read an approval batch');
  }
  const batch = await serialized(() => getBatch(fyo, id));
  if (!batch) throw new AgentToolError('NOT_FOUND', `Approval batch "${id}" does not exist`, { field: 'id' });
  const flag = (v: string | undefined) => v === '1' || v === 'true';
  const snapshots = flag(request.query?.snapshots);
  return {
    status: 200,
    payload: {
      success: true,
      ...answer<BatchDetailAnswer>({
      batch: await serialized(async () => ({
        // The mark is of its page's read, the only one with all the notes.
        ...(await marked(
          snapshots ? batch : null,
          batchRead(fyo, batch, {
            items: flag(request.query?.items),
            snapshots,
          }),
          batchMark
        )),
        ...(await offered(fyo, id, who)),
        // Issue 310: what people answered about its documents.
        ...(await withAnswersBeside(fyo, await getBatchItems(fyo, batch.id), who)),
      })),
      }),
    },
  };
}

/** core r116: settings.einvoicePreview, only when the query proposes a pair. */
async function einvoicePreviewOf(
  fyo: Fyo,
  query: Record<string, string | undefined> | null | undefined
) {
  const q = query ?? {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(q, k);
  if (!has('einvoiceTemplate') && !has('einvoiceSeries')) return {};
  const value = (k: string) => (has(k) ? String(q[k] ?? '') : undefined);
  return {
    einvoicePreview: await einvoicePreview(fyo, {
      template: value('einvoiceTemplate'),
      series: value('einvoiceSeries'),
    }),
  };
}
