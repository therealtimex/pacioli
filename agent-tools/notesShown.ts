/**
 * Task small75: an approval is given on the notes that were shown.
 *
 * What is signed is compared at every decision; the notes beside it, such as
 * "These goods may have been entered already", are not signed. So a page that
 * was read before a note came would let its document through. Every read that
 * somebody decides from has a mark of its notes (`notesShown`). An approval
 * that carries one is taken only while they are still the same.
 *
 * - It only ever refuses more. A rejection isn't checked, nor a decision that
 *   was taken already.
 * - A program that sends no mark decides as before. A page has to send one:
 *   one from before an update says so once, and is read again.
 * - A mark is no secret and proves nothing about who read what: it says which
 *   notes the answer had.
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { approvalRead, batchRead } from './approvalRead';
import { getApproval } from './approvals';
import { getBatch, MAX_BATCH_DOCUMENTS } from './batches';
import { AgentToolError, FieldIssue, validationError } from './errors';
import { composeText, s } from './spec';
import { canonical } from './store';
import type {
  ApprovalView,
  BatchItemView,
  BatchView,
  NotesShownView,
} from './viewTypes';

/**
 * Whether a field of a read is a note, which the mark covers. Every field has
 * its line, so a new one doesn't compile until somebody has chosen; one that
 * the types don't know counts as a note.
 *
 * `not`: what is signed or made from it; what a decision compares by itself
 * (the state, the content, who may decide under the rules); what is so only
 * once it is decided; and times.
 */
type Kinds<T> = Record<keyof T, 'note' | 'not'>;

const OF_RULES = {
  // A decision reads the rules and the sign-ins again.
  rulesApply: 'not',
  counted: 'not',
  whoCanApprove: 'not',
  madeIt: 'not',
  signInsChanged: 'not',
  rulesNotMet: 'not',
  rulesNotMetCode: 'not',
  rulesNotMetReason: 'not',
  rulesUnverified: 'not',
} as const;

export const APPROVAL_FIELDS: Kinds<ApprovalView> = {
  ...OF_RULES,
  notesShown: 'not',
  // Issue 310: they have their own check, by number.
  answersBeside: 'not',
  id: 'not',
  schemaName: 'not',
  name: 'not',
  action: 'not',
  status: 'not',
  effectiveStatus: 'not',
  current: 'not',
  snapshotValid: 'not',
  contentHash: 'not',
  currentContentHash: 'not',
  documentStatus: 'not',
  requestedBy: 'not',
  requestReason: 'not',
  requestKey: 'not',
  requestedAt: 'not',
  draftedBy: 'not',
  draftedFor: 'not',
  draftedForName: 'not',
  askedBy: 'not',
  askedAgain: 'not',
  askedAgainAs: 'not',
  selfApproved: 'not',
  decision: 'not',
  posted: 'not',
  lapsed: 'not',
  unused: 'not',
  // An agent that tries to post too early must not stop the owner.
  submitRefusals: 'not',
  snapshot: 'not',
  posting: 'not',
  postingChecked: 'not',
  imbalance: 'not',
  roundedApart: 'not',
  overview: 'not',
  order: 'not',
  cancels: 'not',
  distributionChecks: 'not',
  taxRates: 'not',
  // Worked out from the draft as it is, not signed.
  afterTaxDiscount: 'note',
  foreignLines: 'not',
  exchangeGain: 'not',
  exchangeLoss: 'not',
  // The draft isn't what was asked for any more: refused by its content.
  postsDifferently: 'not',
  staleCause: 'not',
  staleDates: 'not',
  staleExemption: 'not',
  staleCustomer: 'not',
  staleLeft: 'not',
  staleRest: 'not',
  closingStale: 'not',
  distributionStale: 'not',
  fixedAssetWarningsCheckedAt: 'not',

  rejectedBefore: 'note',
  needsPerson: 'note',
  overruled: 'note',
  // Issue 268: of what was approved before, or who may stop it.
  withdrawn: 'not',
  withdraw: 'not',
  withdrawStates: 'not',
  moneyLater: 'not',
  afterWithdrawal: 'note',
  withdrawnNearby: 'note',
  postsToDisabled: 'note',
  cantPost: 'note',
  pricingDrift: 'note',
  pricingDriftFacts: 'note',
  restrictionRelease: 'note',
  einvoice: 'note',
  budget: 'note',
  replacement: 'note',
  settles: 'note',
  refundChecks: 'note',
  claimReceipts: 'note',
  rateCheck: 'note',
  rateCheckUnavailable: 'note',
  pointsBack: 'note',
  pointsSpent: 'note',
  costsNothing: 'note',
  beforeItsBill: 'note',
  keepsCost: 'note',
  keepsCostCount: 'note',
  keepsCostOff: 'note',
  keepsCostNote: 'note',
  keepsCostAt: 'note',
  discountGoes: 'note',
  dateGoes: 'note',
  cashCost: 'note',
  writeOffOnto: 'note',
  countsAsPaid: 'note',
  opensOnlyIn: 'note',
  foreignPaidBefore: 'note',
  heldTaxNotes: 'note',
  depreciationLeftOut: 'note',
  payrollMonth: 'note',
  receiptDiscount: 'note',
  averageRest: 'note',
  returnPrice: 'note',
  beforeReturn: 'note',
  restStays: 'note',
  usedStays: 'note',
  closedOrder: 'note',
  controlFindings: 'note',
  controlFindingsUnavailable: 'note',
  taxChosen: 'note',
  fixedAssetWarnings: 'note',
  fixedAssetWarningsUnavailable: 'note',
  customerAccountingNotOverThreshold: 'note',
  vatCut: 'note',
  itemTaxNow: 'note',
  vatNotDeclared: 'note',
  vatCutLeft: 'note',
  returnNote: 'note',
  vatNotDeducted: 'note',
  vatOnDirectSale: 'note',
  prepaidLines: 'note',
  deferredLines: 'note',
  allocationMonths: 'note',
  returnedMonths: 'note',
  partOfInvoice: 'note',
  vatInCost: 'note',
  keptVat: 'note',
  freeGoods: 'note',
  otherPrice: 'note',
  orderVat: 'note',
  contractorVat: 'note',
  billedAgain: 'note',
  billedTwice: 'note',
  maybeTwice: 'note',
  leavesOut: 'note',
  moreThanLeft: 'note',
  creditedBeforeSent: 'note',
  datedAsInvoice: 'note',
  exemptionMoved: 'note',
  taxLeftOut: 'note',
  exemptTaxed: 'note',
  goodsBack: 'note',
  fctGoods: 'note',
  distributionSplit: 'note',
  memberAgreement: 'note',
  openingBeside: 'note',
  // Issue 403: an entry of theirs can be cancelled, and papers come to name one.
  customs: 'note',
  forCustoms: 'note',
};

export const ITEM_FIELDS: Kinds<BatchItemView> = {
  id: 'not',
  position: 'not',
  schemaName: 'not',
  name: 'not',
  contentHash: 'not',
  posted: 'not',
  snapshot: 'not',
  importSource: 'not',
  taxRates: 'not',
  // Worked out from the draft as it is, not signed.
  afterTaxDiscount: 'note',
  foreignLines: 'not',
  exchangeGain: 'not',
  exchangeLoss: 'not',
  isReturn: 'not',
  date: 'not',
  party: 'not',
  total: 'not',
  currency: 'not',
  payment: 'not',
  supplierCredit: 'not',
  fixedAssetWarningsCheckedAt: 'not',

  postedElsewhere: 'note',
  wontPost: 'note',
  settles: 'note',
  refundChecks: 'note',
  claimReceipts: 'note',
  rateCheck: 'note',
  rateCheckUnavailable: 'note',
  pointsBack: 'note',
  pointsSpent: 'note',
  costsNothing: 'note',
  beforeItsBill: 'note',
  keepsCost: 'note',
  keepsCostCount: 'note',
  keepsCostOff: 'note',
  keepsCostNote: 'note',
  keepsCostAt: 'note',
  receiptDiscount: 'note',
  averageRest: 'note',
  returnPrice: 'note',
  beforeReturn: 'note',
  restStays: 'note',
  usedStays: 'note',
  closedOrder: 'note',
  controlFindings: 'note',
  controlFindingsUnavailable: 'note',
  taxChosen: 'note',
  fixedAssetWarnings: 'note',
  fixedAssetWarningsUnavailable: 'note',
};

export const BATCH_FIELDS: Kinds<BatchView> = {
  ...OF_RULES,
  notesShown: 'not',
  answersBeside: 'not',
  // Each document's own fields, by ITEM_FIELDS.
  items: 'not',
  id: 'not',
  kind: 'not',
  action: 'not',
  status: 'not',
  effectiveStatus: 'not',
  batchHash: 'not',
  integrity: 'not',
  documents: 'not',
  posted: 'not',
  overview: 'not',
  requestedBy: 'not',
  requestReason: 'not',
  requestKey: 'not',
  requestedAt: 'not',
  draftedBy: 'not',
  alsoMadeBy: 'not',
  countedBy: 'not',
  needsSecondApprover: 'not',
  draftedFor: 'not',
  draftedForName: 'not',
  askedAgain: 'not',
  selfApproved: 'not',
  supersededBy: 'not',
  decision: 'not',
  lapsed: 'not',
  submitRefusals: 'not',
  stillRefused: 'not',
  notCurrent: 'not',
  staleCauses: 'not',
  staleBecause: 'not',
  roundedApart: 'not',
  // Counts of what stands at the documents.
  controlFindings: 'not',
  controlFindingsNotChecked: 'not',
  fixedAssetWarningsIn: 'not',
  fixedAssetWarningsUnavailableIn: 'not',

  // A till session's has more than what is signed.
  summary: 'note',
  postedElsewhere: 'note',
  openedWith: 'note',
  overruled: 'note',
  // Issue 268: of what was approved before, or who may stop it.
  withdrawn: 'not',
  withdraw: 'not',
  withdrawStates: 'not',
  moneyLater: 'not',
  afterWithdrawal: 'note',
  withdrawnNearby: 'note',
  leftOut: 'note',
  rejectedBefore: 'note',
  needsPerson: 'note',
  pricesPaid: 'note',
  changedWhileOpen: 'note',
  couponsShort: 'note',
  postsToDisabled: 'note',
  cantPost: 'note',
  vatCuts: 'note',
  itemTaxesNow: 'note',
  vatsNotDeclared: 'note',
  beforeItsBill: 'note',
  vatCutsLeft: 'note',
  returnNotes: 'note',
  vatsNotDeducted: 'note',
  vatsOnDirectSales: 'note',
  billsWithPrepaidLines: 'note',
  invoicesWithDeferredLines: 'note',
  allocationMonths: 'note',
  returnedMonths: 'note',
  partsOfInvoices: 'note',
  vatsInCost: 'note',
  keptVats: 'note',
  freeGoodsOf: 'note',
  otherPrices: 'note',
  orderVats: 'note',
  contractorVats: 'note',
  billedAgains: 'note',
  billedTwices: 'note',
  maybeTwices: 'note',
  leavesOuts: 'note',
  moreThanLefts: 'note',
  creditedBeforeSents: 'note',
  datedAsInvoices: 'note',
  opensOnlyIn: 'note',
  exemptionsMoved: 'note',
  taxesLeftOut: 'note',
  exemptsTaxed: 'note',
  goodsBacks: 'note',
  fctGoods: 'note',
  distributionSplits: 'note',
  memberAgreementsMissing: 'note',
  openingsBeside: 'note',
  controlFindingsUnavailable: 'note',
};

/* ---- the mark ---- */

type Notes = Record<string, unknown>;

/** Lists at every depth in one order: the file gives rows in any. */
function inOrder(value: unknown): unknown {
  if (Array.isArray(value)) {
    const all = value
      .map(inOrder)
      .map((v): [string, unknown] => [canonical(v) ?? '', v]);
    return all
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, v]) => v);
  }
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, inOrder(v)])
    );
  return value;
}
/** Nothing to read: a field that is there and empty is as one left out. */
const saysNothing = (value: unknown) =>
  value === null ||
  value === undefined ||
  value === false ||
  (Array.isArray(value) && !value.length);

function notesOf(read: object, fields: Record<string, 'note' | 'not'>): Notes {
  return Object.fromEntries(
    Object.entries(read).filter(
      ([k, v]) =>
        !(
          Object.prototype.hasOwnProperty.call(fields, k) && fields[k] === 'not'
        ) && !saysNothing(v)
    )
  );
}
/** As it goes over the wire, so that a read and its answer agree. */
const markOf = (notes: Notes): string =>
  Object.keys(notes).length
    ? createHash('sha256')
        .update(canonical(inOrder(JSON.parse(JSON.stringify(notes)))))
        .digest('hex')
        .slice(0, 16)
    : '';

const ownMark = (notes: Notes): NotesShownView => {
  const fields = Object.keys(notes).sort();
  return { own: markOf(notes), ...(fields.length ? { fields } : {}) };
};

/** The mark of one approval's notes, as `approvalRead` gives them. */
export function approvalMark(read: ApprovalView): NotesShownView {
  return ownMark(notesOf(read, APPROVAL_FIELDS));
}

/**
 * The mark of a batch's notes, as `batchRead` gives them with its documents'
 * contents. What a batch lists by document is put to that document, so that a
 * refusal names those whose notes are others now.
 */
export function batchMark(read: BatchView): NotesShownView {
  const items = read.items ?? [];
  const byName = new Map<string, BatchItemView[]>();
  for (const i of items) byName.set(i.name, [...(byName.get(i.name) ?? []), i]);
  const itsNotes = new Map<BatchItemView, Notes>(
    items.map((i) => [i, notesOf(i, ITEM_FIELDS)])
  );
  const itemOf = (row: unknown): BatchItemView | undefined => {
    const { schemaName, name } = (row ?? {}) as Partial<BatchItemView>;
    const named = byName.get(String(name)) ?? [];
    const of = schemaName
      ? named.filter((i) => i.schemaName === schemaName)
      : named;
    return of.length === 1 ? of[0] : undefined;
  };
  const own: Notes = {};
  for (const [field, value] of Object.entries(notesOf(read, BATCH_FIELDS))) {
    const rest: unknown[] = [];
    if (Array.isArray(value))
      for (const row of value) {
        const item = itemOf(row);
        if (!item) {
          rest.push(row);
          continue;
        }
        const notes = itsNotes.get(item)!;
        const key = `batch.${field}`;
        notes[key] = [...((notes[key] as unknown[]) ?? []), row];
      }
    if (!Array.isArray(value)) own[field] = value;
    else if (rest.length) own[field] = rest;
  }
  return {
    ...ownMark(own),
    documents: [...itsNotes]
      .filter(([, notes]) => Object.keys(notes).length)
      .map(([{ schemaName, name }, notes]) => ({
        schemaName,
        name,
        mark: markOf(notes),
      })),
  };
}

const isBatch = (id: string) => id.startsWith('APB-');

/**
 * The mark of what an approver is shown of it now; null once it is decided, or
 * when it isn't there.
 */
export async function notesNow(
  fyo: Fyo,
  id: string
): Promise<NotesShownView | null> {
  if (isBatch(id)) {
    const batch = await getBatch(fyo, id);
    return batch?.status === 'pending'
      ? batchMark(await batchRead(fyo, batch, { items: true, snapshots: true }))
      : null;
  }
  const record = await getApproval(fyo, id);
  return record?.status === 'pending'
    ? approvalMark(await approvalRead(fyo, record))
    : null;
}

/** For a read that somebody may decide from: `{ notesShown }`, or nothing. */
export async function withNotesShown(
  fyo: Fyo,
  id: string
): Promise<{ notesShown?: NotesShownView }> {
  const notesShown = await notesNow(fyo, id);
  return notesShown ? { notesShown } : {};
}

/* ---- the check ---- */

/** As it comes back with an approval. */
export const notesShownSpec = s.object(
  {
    // Empty: nothing stood beside it.
    own: s.string({ min: 0, max: 64 }),
    // Said for the reader; not compared.
    fields: s.optional(s.array(s.string({ max: 140 }), { max: 200 })),
    documents: s.optional(
      s.array(
        s.object({
          schemaName: s.string({ max: 140 }),
          name: s.string({ max: 1000 }),
          mark: s.string({ max: 64 }),
        }),
        { max: MAX_BATCH_DOCUMENTS }
      )
    ),
  },
  'The `notesShown` of the read this was decided from, as it was given. An approval is refused (NOTES_CHANGED) when the notes are others by now. Without it nothing is compared, except for a page, which has to send it (NOTES_NOT_SHOWN).'
);

export function readNotesShown(value: unknown): NotesShownView | undefined {
  if (value === undefined || value === null) return undefined;
  const issues: FieldIssue[] = [];
  const mark = notesShownSpec.parse(value, 'notesShown', issues);
  if (!mark || issues.length) throw validationError(issues);
  return mark;
}

export interface FromReader {
  /** The mark of what they were shown; none: they sent none. */
  mark?: NotesShownView | null;
  /** It comes from a page, which always has one. */
  page: boolean;
}
/** As a text comes in: composed, and without spaces around it. */
const keyOf = (d: { schemaName: string; name: string }) =>
  composeText(`${d.schemaName}\0${d.name.trim()}`);
const NAMED = 20;
/** What a program must not make of a refusal: the yes was to other notes. */
const WHO_AGAIN =
  'The decision was taken on other notes: whoever took it, a person or a Delegate, decides again on the new read. A program never sends the same approval again with the new mark by itself.';
const HOW =
  'A program sends the `notesShown` of the read it decided from: GET /api/approvals/:id (a batch with ?snapshots=1), get_approval, or get_batch_approval with checkCurrent.';

const OPENED_BEFORE: Record<string, string> = {
  vn: 'Trang này được mở trước khi Pacioli được cập nhật. Hãy tải lại trang trong trình duyệt và đọc lại trước khi duyệt. Chưa có gì được duyệt.',
  pl: 'Tę stronę otwarto przed aktualizacją Pacioli. Odśwież ją w przeglądarce i przeczytaj ponownie, zanim zatwierdzisz. Niczego nie zatwierdzono.',
};
/**
 * To a person: a page from before the update shows these words as they are, in
 * no language of its own. So they come in the company's too.
 */
function openedBefore(fyo: Fyo): string {
  const own = OPENED_BEFORE[fyo.singles.SystemSettings?.countryCode ?? ''];
  const en =
    'This page was opened before Pacioli was updated. Reload it in your browser and read it again before you approve. Nothing was approved.';
  return own ? `${en} ${own}` : en;
}

/**
 * Before an approval is recorded: refused when the notes aren't those that
 * were shown. Called in the same turn of the company's queue as the decision.
 */
export async function assertNotesShown(
  fyo: Fyo,
  id: string,
  { mark, page }: FromReader
): Promise<void> {
  if (!mark && !page) return;
  const now = await notesNow(fyo, id);
  // Decided already: the decision answers for itself.
  if (!now) return;
  if (!mark)
    throw new AgentToolError('CONFLICT', openedBefore(fyo), {
      reason: 'NOTES_NOT_SHOWN',
      field: 'notesShown',
      forPrograms: `${HOW} This approval came with an Origin, as from a page, and without it.`,
    });
  const was = new Map((mark.documents ?? []).map((d) => [keyOf(d), d]));
  const is = new Map((now.documents ?? []).map((d) => [keyOf(d), d]));
  const changed = [...new Map([...was, ...is])]
    .filter(([k]) => was.get(k)?.mark !== is.get(k)?.mark)
    .map(([, { schemaName, name }]) => ({ schemaName, name }));
  const own = mark.own !== now.own;
  if (!own && !changed.length) return;
  throw new AgentToolError(
    'CONFLICT',
    `What Pacioli says beside ${
      changed.length
        ? changed
            .slice(0, NAMED)
            .map((d) => d.name)
            .join(', ') +
          (changed.length > NAMED ? ` and ${changed.length - NAMED} more` : '')
        : id
    } has changed since this was read. Read it again before you approve. Nothing was approved. ${WHO_AGAIN} ${HOW}`,
    {
      reason: 'NOTES_CHANGED',
      field: 'notesShown',
      ...(changed.length
        ? { documents: changed.slice(0, NAMED), count: changed.length }
        : {}),
      ...(own ? { own: true } : {}),
    }
  );
}
