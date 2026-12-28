/**
 * #69 D1 (ui r124): how an invoice came to owe what it owes, and what
 * happened to it, from the document view (agent-tools/VIEW.md, "One
 * document"). Read only: nothing here decides or posts.
 *
 * - `settlementsOf`: the posted payments, credit notes, journal lines,
 *   revaluations and loyalty points, oldest first; what is still owed; the
 *   due date and days overdue; the drafts that wait to settle it, each with
 *   its approval.
 * - `historyOf`: drafted, each approval asked (with its effective status,
 *   so an unused or lapsed one says so), decided, posted.
 */
import type {
  DocumentApprovalRow,
  DocumentBatchRow,
  HistoryEventView,
  OpenAmountsInDoubt,
  SettlementView,
  WaitingSettlementView,
} from '../../../agent-tools/viewTypes';

export type { HistoryEventView, SettlementView, WaitingSettlementView };

const KINDS = [
  'payment',
  'creditNote',
  'journal',
  'revaluation',
  'loyalty',
] as const;
export type SettlementKind = typeof KINDS[number];

/** A settlement's kind in words; one the UI doesn't know: null (shown as given). */
export function settlementKindKey(kind: string): string | null {
  return (KINDS as readonly string[]).includes(kind)
    ? `settle.kind.${kind}`
    : null;
}

/**
 * What a waiting draft's link says: "Review the payment", "Review the
 * credit note"… A kind the UI doesn't know: "Review the approval".
 */
export function reviewKey(kind: string): string {
  return ['payment', 'creditNote', 'journal', 'revaluation'].includes(kind)
    ? `settle.review.${kind}`
    : 'settle.review.approval';
}

/**
 * Lead r129 (Product/UX S2 on D1): a waiting draft's own state, under the
 * list's "Not posted yet:". Pending: waiting for your approval, with the
 * review link; approved: the agent posts it next; rejected: said; another
 * status the UI doesn't name: its badge. Approved, rejected and another
 * status link to the approval. No approval (`approval: null`: never asked,
 * or its approval was rejected, VIEW.md): "No approval open", no link.
 */
export interface WaitingState {
  /** The row's words; null: another status (its badge says it). */
  key: string | null;
  /** Which link: review the draft's approval, see it, or none. */
  link: 'review' | 'see' | null;
}

export function waitingState(w: {
  approval: { status: string } | null;
}): WaitingState {
  const status = w.approval?.status;
  if (!status) return { key: 'settle.noApproval', link: null };
  if (status === 'pending')
    return { key: 'settle.waitingPending', link: 'review' };
  if (status === 'approved')
    return { key: 'settle.waitingApproved', link: 'see' };
  if (status === 'rejected')
    return { key: 'settle.waitingRejected', link: 'see' };
  return { key: null, link: 'see' };
}

export interface Settlements {
  rows: SettlementView[];
  waiting: WaitingSettlementView[];
  /** Positive, in the company currency; null: a draft (it owes nothing yet). */
  stillOwed: string | null;
  /** A foreign invoice: what is still owed in its own currency. */
  foreignOwed: string | null;
  /** false: the rows don't add up to what is still owed (said, not hidden). */
  owedTies: boolean | null;
  daysOverdue: number | null;
  /** Issue 416: it isn't certain how much money moved for it. */
  inDoubt: OpenAmountsInDoubt | null;
  dueDate: string | null;
  /** A credit note: what it took off its original; what it owes is owed back. */
  creditNote: { original: string; applied: string } | null;
  isCreditNote: boolean;
  /**
   * A foreign invoice: its currency. Its rows carry `foreignAmount`; the
   * view names the company currency (`companyCurrency`) on it.
   */
  foreignCurrency: string | null;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/**
 * The settlement fields of an invoice's document view (#69), or null for a
 * document without them (not an invoice, or a server before #69: the page
 * then keeps the journal entries that settle it, as before).
 */
export function settlementsOf(
  doc: Record<string, unknown> | null | undefined,
  companyCurrency: string | null
): Settlements | null {
  if (!doc || !Array.isArray(doc.settlements)) return null;
  const rows = (doc.settlements as SettlementView[]).filter(
    (r) => r && typeof r.amount === 'string'
  );
  const waiting = Array.isArray(doc.waitingPayments)
    ? (doc.waitingPayments as WaitingSettlementView[]).filter(
        (r) => r && typeof r.name === 'string'
      )
    : [];
  const applied = doc.appliedToOriginal as
    | { name?: unknown; amount?: unknown }
    | null
    | undefined;
  const currency = str(doc.currency);
  const company = str(doc.companyCurrency) ?? companyCurrency;
  const foreign =
    currency !== null &&
    ((company !== null && currency !== company) ||
      [...rows, ...waiting].some((r) => r.foreignAmount !== undefined));
  return {
    rows,
    waiting,
    stillOwed: str(doc.stillOwed),
    foreignOwed: foreign ? str(doc.foreignOutstanding) : null,
    owedTies: typeof doc.owedTies === 'boolean' ? doc.owedTies : null,
    daysOverdue:
      typeof doc.daysOverdue === 'number' && doc.daysOverdue > 0
        ? doc.daysOverdue
        : null,
    inDoubt: (doc.openAmountsInDoubt as OpenAmountsInDoubt) ?? null,
    dueDate: str(doc.dueDate),
    creditNote:
      applied && str(applied.name) && str(applied.amount)
        ? { original: String(applied.name), applied: String(applied.amount) }
        : null,
    isCreditNote: 'appliedToOriginal' in doc || doc.isReturn === true,
    foreignCurrency: foreign ? currency : null,
  };
}

/** A history line, with the approval or batch it names (when the view lists it). */
export interface HistoryRow extends HistoryEventView {
  /** `single`: an APR; `batch`: an APB; null: drafted, or one not listed. */
  refKind: 'single' | 'batch' | null;
  /** A single approval's action (submit, cancel, confirm). */
  action: string | null;
  /** The decision as recorded, for its Human/Delegate label. */
  decision: { approverKind: string; approverId: string } | null;
  /** A batch: this document's place in it. */
  position: number | null;
  itemCount: number | null;
  /** An unused approval: why (agent-tools' `unused`). */
  unused: DocumentApprovalRow['unused'] | null;
}

const EVENTS = [
  'drafted',
  'requested',
  'approved',
  'rejected',
  'posted',
  'cancelled',
  'confirmed',
];

/**
 * A history event in words; one the UI doesn't know: null (shown as given).
 * #87 (Product/UX r168): a request asked again in the UI says so.
 */
export function historyEventKey(event: string, again = false): string | null {
  if (event === 'requested' && again) return 'history.requestedAgain';
  return EVENTS.includes(event) ? `history.${event}` : null;
}

/**
 * Lead r129 (Product/UX S3.1): on a history's "requested" line, the
 * approval's status badge only when the later lines don't tell it: still
 * pending, never used, lapsed or stale. Approved, rejected and posted are
 * their own lines below.
 */
const UNTOLD = ['pending', 'unused', 'lapsed', 'stale', 'unverifiable'];
export function historyShowsStatus(status: string | null | undefined): boolean {
  return Boolean(status && UNTOLD.includes(status));
}

/**
 * Lead r129 (S3.1): an unused approval's why without its "Not used: "
 * lead (the badge beside it says so). Every language writes the unused
 * sentences as the badge's word, ": ", then the sentence (pinned); one that
 * doesn't is shown whole.
 */
export function withoutStatusLead(sentence: string, badge: string): string {
  const lead = `${badge}: `;
  if (!badge || !sentence.startsWith(lead)) return sentence;
  const rest = sentence.slice(lead.length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * The view's `history` (oldest first, as the server orders it), each line
 * with its approval or batch; null when the view has none (a server before
 * #69: the page keeps its list of approvals).
 */
export function historyOf(payload: {
  history?: unknown;
  approvals?: unknown;
  batches?: unknown;
}): HistoryRow[] | null {
  if (!Array.isArray(payload.history)) return null;
  const approvals = (
    Array.isArray(payload.approvals) ? payload.approvals : []
  ) as Partial<DocumentApprovalRow>[];
  const batches = (
    Array.isArray(payload.batches) ? payload.batches : []
  ) as Partial<DocumentBatchRow>[];
  return (payload.history as HistoryEventView[])
    .filter((e) => e && typeof e.event === 'string')
    .map((e) => {
      const a = e.ref ? approvals.find((x) => x.id === e.ref) : undefined;
      const b = !a && e.ref ? batches.find((x) => x.id === e.ref) : undefined;
      const decided = e.event === 'approved' || e.event === 'rejected';
      const rec = a?.decision ?? b?.decision ?? null;
      const decision =
        decided && rec && rec.approverKind && rec.approverId
          ? { approverKind: rec.approverKind, approverId: rec.approverId }
          : null;
      return {
        ...e,
        refKind: a ? 'single' : b ? 'batch' : null,
        action: a?.action ?? null,
        decision,
        position: typeof b?.position === 'number' ? b.position : null,
        itemCount: typeof b?.itemCount === 'number' ? b.itemCount : null,
        unused: e.event === 'requested' ? a?.unused ?? null : null,
      };
    });
}
