/**
 * Pacioli: the posting gate (Spike 03 / WP1.4).
 *
 * Every write that makes a ledger-posting document submitted or cancelled
 * asks the gate registered on its `Fyo` instance whether this exact content
 * may post. The check runs inside `Doc._insert` / `Doc._update` after the
 * formulas and validations of `_preSync` (and after naming), immediately
 * before the row is written, so the content asked about is the content
 * written. `LedgerPosting.post()` / `postReverse()` then refuse a document
 * whose current content was not authorised for that action, so a direct
 * `new LedgerPosting(doc).post()` does not post either.
 *
 * Fail closed:
 * - the company requires approval (AccountingSettings.requirePostingApproval;
 *   required unless the stored value is explicitly off, which the model does
 *   not allow) and no gate is registered → refused;
 * - the gate throws or returns anything but `{ allow: true, ref }` → refused.
 *
 * Nothing is written when a posting is refused: the check runs before the
 * document row is written, and `beforeSubmit` / `beforeCancel` of the posting
 * types only validate.
 *
 * The interface is agreed with agent-dev in team/core-dev/notes.md.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { getPeriodLock } from 'models/closing/periodLock';
import {
  PARTNERS_YEAR_CLOSED,
  partnersYearClosedFor,
} from 'models/closing/partnersYearClosed';
import {
  ACCOUNT_DISABLED,
  disabledAccountsMessage,
  disabledPostingAccounts,
} from './disabledAccounts';
import { hasApprovalRules } from './approvalRulesNamed';
import { ModelNameEnum } from 'models/types';
import {
  contentHashOf,
  postingContent,
  postingContentHash,
  PostingContent,
} from './postingContent';

/** Document types whose submit or cancel writes accounting ledger entries. */
export const POSTING_SCHEMAS: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  // Pacioli (#18, lead core2-task r7): a stock movement changes the stock
  // ledger (and, for a receipt or an issue, the books), so it is gated too.
  ModelNameEnum.StockMovement,
];

/**
 * `submit` posts, `cancel` posts the reversal. Pacioli (#53): `confirm`
 * confirms a purchase order above the sign-off threshold; it posts nothing
 * and is asked only by checkConfirmGate (models/baseModels/Order/
 * orderActions.ts), never for POSTING_SCHEMAS.
 */
export type PostingAction = 'submit' | 'cancel' | 'confirm';

export interface PostingRequest {
  /** `submit` posts the document; `cancel` posts its reversal. */
  action: PostingAction;
  schemaName: string;
  name: string;
  /** Normalised posting content (models/posting/postingContent.ts). */
  content: PostingContent;
  /** sha256 of the canonical JSON of `content`. */
  contentHash: string;
  /**
   * Set when the core posts this document as part of another document's
   * authorised posting (an invoice's automatic payment or stock transfer,
   * which the invoice's content covers through `makeAutoPayment` /
   * `makeAutoStockTransfer`). Only the core sets it, and only while the
   * parent's posting is authorised.
   */
  derivedFrom: {
    schemaName: string;
    name: string;
    action: PostingAction;
    contentHash: string;
    ref: string;
  } | null;
  /** The instance about to be written. Read it; do not change it. */
  doc: Doc;
  /**
   * #53, `confirm` only: whether the sign-off threshold requires an
   * approval. When false the gate allows the confirm either way, naming a
   * current approval if there is one (it is then used, lead r52 D4).
   */
  required?: boolean;
}

export type PostingDecision =
  | {
      allow: true;
      /** What authorises it, e.g. an approval id. Recorded by the core. */
      ref: string;
    }
  | {
      allow: false;
      /** Machine-readable, e.g. APPROVAL_REQUIRED. */
      code: string;
      message: string;
      /** Issue 383: more about a refused confirm, for who asked. */
      details?: Record<string, unknown>;
    };

export interface PostingGate {
  /** Short stable name, e.g. "agent-approvals". */
  readonly id: string;
  check(request: PostingRequest, fyo: Fyo): Promise<PostingDecision>;
  /**
   * #53: the confirm the gate allowed with `ref` was written (same
   * transaction): mark the approval used.
   */
  confirmed?(
    fyo: Fyo,
    ref: string,
    by: { agentId: string; key: string }
  ): Promise<void>;
  /**
   * Issue 384: whether the owner can put the lines of this posted invoice
   * back to what was approved. Asked by a return of it; it allows nothing.
   */
  canPutLinesBack?(invoice: Doc): Promise<boolean>;
  /**
   * #53: an order was cancelled or deleted (same transaction): its open
   * `confirm` approvals lapse.
   */
  orderClosed?(
    fyo: Fyo,
    order: { schemaName: string; name: string },
    how: 'cancelled' | 'deleted'
  ): Promise<void>;
  /**
   * Issue 359: whether an approval rule asks for a sign-off of this purchase
   * order as it is in memory, whatever the threshold says.
   */
  signOffAsked?(fyo: Fyo, order: Doc): Promise<boolean>;
}

/**
 * Issue 359: whether an approval rule asks for a sign-off of `order`. The
 * rules are the gate's; without one, any rule at all counts.
 */
export async function ruleAsksSignOff(order: Doc): Promise<boolean> {
  const gate = getPostingGate(order.fyo);
  return gate?.signOffAsked
    ? await gate.signOffAsked(order.fyo, order)
    : await hasApprovalRules(order.fyo);
}

export class PostingRefusedError extends ValidationError {
  code: string;
  schemaName: string;
  documentName: string;
  action: PostingAction;
  contentHash: string | null;
  gateId: string | null;
  /** More about the refusal, e.g. PERIOD_LOCKED's lockDate and date. */
  extra: Record<string, unknown>;

  constructor(args: {
    code: string;
    message: string;
    schemaName: string;
    name: string;
    action: PostingAction;
    contentHash: string | null;
    gateId: string | null;
    extra?: Record<string, unknown>;
  }) {
    super(args.message);
    this.name = 'PostingRefusedError';
    this.code = args.code;
    this.schemaName = args.schemaName;
    this.documentName = args.name;
    this.action = args.action;
    this.contentHash = args.contentHash;
    this.gateId = args.gateId;
    this.extra = args.extra ?? {};
    this.more = {
      ...this.extra,
      code: args.code,
      schemaName: args.schemaName,
      name: args.name,
      action: args.action,
      contentHash: args.contentHash,
      gateId: args.gateId,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

const gates = new WeakMap<Fyo, PostingGate>();

/**
 * Register the posting gate of `fyo`. A gate can be registered once per Fyo
 * instance; registering a different one throws, so nothing loaded later can
 * swap it out.
 */
export function registerPostingGate(fyo: Fyo, gate: PostingGate): void {
  if (!gate || typeof gate.check !== 'function' || !gate.id) {
    throw new Error('registerPostingGate: a gate needs an id and a check()');
  }

  const existing = gates.get(fyo);
  if (existing && existing !== gate) {
    throw new Error(
      `registerPostingGate: gate "${existing.id}" is already registered on this instance`
    );
  }

  gates.set(fyo, gate);
}

export function getPostingGate(fyo: Fyo): PostingGate | null {
  return gates.get(fyo) ?? null;
}

export function isPostingSchema(schemaName: string): boolean {
  return POSTING_SCHEMAS.includes(schemaName);
}

/**
 * Whether the company requires an approval to post. True unless the stored
 * setting is explicitly off (fail closed for files that predate it).
 */
export async function requiresPostingApproval(fyo: Fyo): Promise<boolean> {
  const values = await fyo.db.getSingleValues({
    fieldname: 'requirePostingApproval',
    parent: ModelNameEnum.AccountingSettings,
  });

  if (!values.length) {
    return true;
  }

  const value = values[0].value;
  return !(value === false || value === 0 || value === '0');
}

/* ------------------------------------------------------------------ */
/* Check and authorisation                                             */
/* ------------------------------------------------------------------ */

interface Authorisation {
  action: PostingAction;
  contentHash: string;
  ref: string;
  gateId: string | null;
}

/** The live permissions: what the ledger's guard reads. */
const authorised = new WeakMap<Doc, Authorisation>();
/** Child to parent, and back: a link ends with its parent's act. */
const derived = new WeakMap<Doc, Doc>();
const derivedOf = new WeakMap<Doc, Doc[]>();
/** How many acts (submit, cancel) of a document are under way. */
const acting = new WeakMap<Doc, number>();

/** What allowed a posting, for who tells it afterwards. It permits nothing. */
export type PostingAllowedBy = Readonly<
  Pick<Authorisation, 'action' | 'ref' | 'gateId'>
>;
const allowedBy = new WeakMap<Doc, PostingAllowedBy>();

function permit(doc: Doc, auth: Authorisation) {
  authorised.set(doc, auth);
  const { action, ref, gateId } = auth;
  allowedBy.set(doc, { action, ref, gateId });
}

/**
 * Issue 303: runs a document's submit or cancel, the undo of a failed one
 * included. The permission that the gate gives in it ends with it, whether it
 * returns or throws; it used to stay with the instance. So does the link of
 * what is posted for the document (`derivePosting`): that is posted inside,
 * while the permission lives. If the same instance is submitted twice at once,
 * the first to end ends it for both.
 */
export async function inPostingAct<T>(
  doc: Doc,
  act: () => Promise<T>
): Promise<T> {
  const under = acting.get(doc) ?? 0;
  // What is told afterwards is told of this act only.
  if (!under) allowedBy.delete(doc);
  acting.set(doc, under + 1);
  try {
    return await act();
  } finally {
    acting.set(doc, (acting.get(doc) ?? 1) - 1);
    authorised.delete(doc);
    for (const child of derivedOf.get(doc) ?? [])
      if (derived.get(child) === doc) derived.delete(child);
    derivedOf.delete(doc);
  }
}

/**
 * The same for a save that isn't part of a submit or a cancel (the flag set by
 * hand, then `sync()`): what it was given ends with it.
 */
export function endPermissionOfSave(doc: Doc): void {
  if (!acting.get(doc)) authorised.delete(doc);
}

/**
 * Mark `child` as posted on behalf of `parent` (an invoice's automatic
 * payment or stock transfer). The gate sees `derivedFrom` only if `parent`
 * is authorised at the time `child` is checked. Only inside the parent's
 * submit or cancel (issue 303): it throws outside.
 */
export function derivePosting(child: Doc, parent: Doc): void {
  if (!acting.get(parent))
    throw new Error(
      `${parent.schemaName} ${String(
        parent.name
      )}: nothing is posted for it outside its own submit or cancel`
    );
  derived.set(child, parent);
  derivedOf.set(parent, [...(derivedOf.get(parent) ?? []), child]);
}

/** What the last gate check of `doc` allowed it by, if it did. */
export function postingAllowedBy(doc: Doc): PostingAllowedBy | null {
  return allowedBy.get(doc) ?? null;
}

function refuse(
  doc: Doc,
  action: PostingAction,
  code: string,
  message: string,
  contentHash: string | null,
  gateId: string | null,
  extra?: Record<string, unknown>
): never {
  authorised.delete(doc);
  allowedBy.delete(doc);
  throw new PostingRefusedError({
    code,
    message,
    schemaName: doc.schemaName,
    name: String(doc.name ?? ''),
    action,
    contentHash,
    gateId,
    extra,
  });
}

/**
 * Ask the gate whether `doc` may post `action` with its current content.
 * Throws PostingRefusedError if not; records the authorisation if so, until
 * the act that asked ends.
 * Called by Doc._insert / Doc._update, whose sync() ends what it gives. For
 * them and the specs only (testPermissionEnds303 holds that).
 */
export async function checkPostingGate(
  doc: Doc,
  action: PostingAction
): Promise<void> {
  const fyo = doc.fyo;
  const label = `${doc.schemaName} ${String(doc.name ?? '')}`;
  let content: PostingContent;
  let contentHash: string;
  try {
    content = postingContent(doc);
    contentHash = contentHashOf(content);
  } catch (error) {
    refuse(
      doc,
      action,
      'POSTING_CONTENT_ERROR',
      `${label}: its posting content could not be read (${String(
        (error as Error)?.message ?? error
      )}), so it was not posted.`,
      null,
      null
    );
  }

  // Pacioli (Spike 08 r3, #35): nothing dated in a closed period posts or
  // is cancelled, whatever approvals exist, with or without a gate.
  const { lockDate } = await getPeriodLock(fyo);
  const date = typeof content.date === 'string' ? content.date : null;
  // core r118 (Product/UX's r117 S4): PERIOD_LOCKED and ACCOUNT_DISABLED
  // reach the owner at the approve step, so they name the document's type as
  // the owner reads it ("Journal Entry JV-1007"); the agent-facing
  // refusals keep `label`.
  const shown = `${doc.schema?.label ?? doc.schemaName} ${String(
    doc.name ?? ''
  )}`;
  if (lockDate && date && date <= lockDate) {
    refuse(
      doc,
      action,
      'PERIOD_LOCKED',
      `${shown} is dated ${date}, and the books are closed up to ${lockDate}: it was not ${
        action === 'submit' ? 'posted' : 'cancelled'
      }. An approver can reopen the period, with a reason. Nothing was posted.`,
      contentHash,
      null,
      { lockDate, date }
    );
  }

  // Pacioli (core r117, #100): nothing that changes what a posted
  // partnership close moved posts, or is cancelled, inside that closed year.
  if (action === 'submit' || action === 'cancel') {
    const closed = await partnersYearClosedFor(doc, action, date);
    if (closed) {
      refuse(
        doc,
        action,
        PARTNERS_YEAR_CLOSED,
        `${closed.words} Nothing was ${
          action === 'submit' ? 'posted' : 'cancelled'
        }.`,
        contentHash,
        null,
        { date: closed.date, closedYears: closed.closedYears }
      );
    }
  }

  // Pacioli (core-task r9, follow-ups queue item 1): nothing posts to a
  // disabled account, whatever approvals exist. A cancel reverses entries
  // already there, so it is not refused.
  if (action === 'submit') {
    const disabled = await disabledPostingAccounts(doc);
    if (disabled.length) {
      refuse(
        doc,
        action,
        ACCOUNT_DISABLED,
        disabledAccountsMessage(shown, disabled),
        contentHash,
        null,
        { accounts: disabled }
      );
    }
  }

  const gate = getPostingGate(fyo);
  if (!gate) {
    // Issue 359: or it has approval rules, whatever the setting says.
    if ((await requiresPostingApproval(fyo)) || (await hasApprovalRules(fyo))) {
      refuse(
        doc,
        action,
        'POSTING_GATE_MISSING',
        `${label} was not ${
          action === 'submit' ? 'submitted' : 'cancelled'
        }: this company requires an approval to post to the ledger, and no posting gate is registered in this app. Nothing was posted.`,
        contentHash,
        null
      );
    }

    permit(doc, {
      action,
      contentHash,
      ref: 'approval-not-required',
      gateId: null,
    });
    return;
  }

  const parent = derived.get(doc);
  const parentAuth = parent ? authorised.get(parent) : undefined;
  const derivedFrom =
    parent && parentAuth
      ? {
          schemaName: parent.schemaName,
          name: String(parent.name),
          action: parentAuth.action,
          contentHash: parentAuth.contentHash,
          ref: parentAuth.ref,
        }
      : null;

  const request: PostingRequest = {
    action,
    schemaName: doc.schemaName,
    name: String(doc.name ?? ''),
    content,
    contentHash,
    derivedFrom,
    doc,
  };

  let decision: PostingDecision;
  try {
    decision = await gate.check(request, fyo);
  } catch (error) {
    refuse(
      doc,
      action,
      'POSTING_GATE_ERROR',
      `${label}: the posting gate "${gate.id}" failed (${String(
        (error as Error)?.message ?? error
      )}). Nothing was posted.`,
      contentHash,
      gate.id
    );
  }

  if (!decision || decision.allow !== true) {
    const code =
      decision && decision.allow === false && decision.code
        ? decision.code
        : 'POSTING_REFUSED';
    const message =
      decision && decision.allow === false && decision.message
        ? decision.message
        : `${label}: the posting gate "${gate.id}" did not allow it. Nothing was posted.`;
    refuse(doc, action, code, message, contentHash, gate.id);
  }

  if (typeof decision.ref !== 'string' || !decision.ref) {
    refuse(
      doc,
      action,
      'POSTING_REFUSED',
      `${label}: the posting gate "${gate.id}" allowed it without a reference. Nothing was posted.`,
      contentHash,
      gate.id
    );
  }

  permit(doc, {
    action,
    contentHash,
    ref: decision.ref,
    gateId: gate.id,
  });
}

/**
 * Throw unless `doc`, with its current content, passed the gate for `action`.
 * Used by LedgerPosting before it writes ledger entries.
 */
export function assertPostingAuthorised(doc: Doc, action: PostingAction) {
  const auth = authorised.get(doc);
  const label = `${doc.schemaName} ${String(doc.name ?? '')}`;
  if (!auth || auth.action !== action) {
    throw new PostingRefusedError({
      code: 'POSTING_NOT_AUTHORISED',
      message: `${label}: ledger entries can only be written by ${
        action === 'submit' ? 'submitting' : 'cancelling'
      } the document through the posting gate. Nothing was posted.`,
      schemaName: doc.schemaName,
      name: String(doc.name ?? ''),
      action,
      contentHash: null,
      gateId: null,
    });
  }

  const now = postingContentHash(doc);
  if (now !== auth.contentHash) {
    throw new PostingRefusedError({
      code: 'POSTING_CONTENT_CHANGED',
      message: `${label} changed after the posting gate allowed it (allowed ${auth.contentHash.slice(
        0,
        12
      )}…, now ${now.slice(0, 12)}…). Nothing was posted.`,
      schemaName: doc.schemaName,
      name: String(doc.name ?? ''),
      action,
      contentHash: now,
      gateId: auth.gateId,
    });
  }
}

/**
 * The posting transition a write of `doc` makes, given the stored flags
 * (`null` for a row not yet inserted).
 */
export function postingTransition(
  doc: Doc,
  stored: { submitted: boolean; cancelled: boolean } | null
): PostingAction | null {
  if (!isPostingSchema(doc.schemaName)) {
    return null;
  }

  if (doc.cancelled && !stored?.cancelled) {
    return 'cancel';
  }

  if (doc.submitted && !stored?.submitted) {
    return 'submit';
  }

  return null;
}

/** The ref a gate gives a confirm it allows without an approval. */
export const SIGN_OFF_NOT_REQUIRED = 'sign-off-not-required';

/**
 * Pacioli (#53, lead r52 D2): ask the gate whether `doc` (a purchase order)
 * may be confirmed with `content` (its orderContent). Returns the approval
 * that allows it, or null when none was needed and none is current.
 * Fail closed: when the sign-off is `required` and no gate is registered,
 * or the gate fails or refuses, it throws PostingRefusedError and nothing
 * is written. Not required and no gate: null, as before #53.
 */
export async function checkConfirmGate(
  doc: Doc,
  content: PostingContent,
  required: boolean
): Promise<string | null> {
  const action: PostingAction = 'confirm';
  const label = `${doc.schemaName} ${String(doc.name ?? '')}`;
  const contentHash = contentHashOf({ action, document: content });
  const gate = getPostingGate(doc.fyo);
  if (!gate) {
    const rules = !required && (await hasApprovalRules(doc.fyo));
    if (!required && !rules) {
      return null;
    }
    refuse(
      doc,
      action,
      'POSTING_GATE_MISSING',
      `${label} was not confirmed: ${
        rules
          ? 'this company has approval rules'
          : 'its total is above the purchase order sign-off threshold, which needs an approval'
      }, and no approval gate is registered in this app.`,
      contentHash,
      null
    );
  }
  let decision: PostingDecision;
  try {
    decision = await gate.check(
      {
        action,
        schemaName: doc.schemaName,
        name: String(doc.name ?? ''),
        content,
        contentHash,
        derivedFrom: null,
        doc,
        required,
      },
      doc.fyo
    );
  } catch (error) {
    refuse(
      doc,
      action,
      'POSTING_GATE_ERROR',
      `${label}: the approval gate "${gate.id}" failed (${String(
        (error as Error)?.message ?? error
      )}). It was not confirmed.`,
      contentHash,
      gate.id
    );
  }
  if (!decision || decision.allow !== true || !decision.ref) {
    refuse(
      doc,
      action,
      decision && decision.allow === false && decision.code
        ? decision.code
        : 'POSTING_REFUSED',
      decision && decision.allow === false && decision.message
        ? decision.message
        : `${label}: the approval gate "${gate.id}" did not allow the confirm.`,
      contentHash,
      gate.id,
      decision && decision.allow === false ? decision.details : undefined
    );
  }
  return decision.ref === SIGN_OFF_NOT_REQUIRED ? null : decision.ref;
}
