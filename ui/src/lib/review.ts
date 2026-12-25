/**
 * Task 70b (#70 part 2): reviewing and deciding a request.
 *
 * - One-tap reasons: the phrase shown is the reason recorded, word for word
 *   (the server still requires a reason; nothing about it changes).
 * - The status line after deciding: who decided and when, then how far
 *   posting got, in plain words (no tool names).
 * - Next: the oldest other request waiting, from the inbox's own query.
 */
import type { Decision } from './view';
import { amt } from './format';

/** Approve's one-tap reasons (keys); their words are what is recorded. */
export const QUICK_APPROVE = ['decide.quick.checked', 'decide.quick.bank'];
/**
 * v2 (Product/UX S4 1): the ones offered for this request. "Matches the
 * bank statement" only where money moved (a payment, a bank line); none
 * when Approve isn't offered.
 */
export function quickApproveFor(r: {
  approveOffered: boolean;
  moneyMoved: boolean;
}): string[] {
  if (!r.approveOffered) return [];
  return r.moneyMoved ? QUICK_APPROVE : ['decide.quick.checked'];
}
/** A cancel request's Keep this document (a rejection): its one-tap reason. */
export const QUICK_KEEP = 'decide.quick.keep';

type Tr = (key: string, params?: Record<string, string | number>) => string;

/**
 * Whether `reason` is only one of Approve's one-tap phrases (in any of the
 * words `t` gives now): Reject asks for a reason of the decider's own.
 */
export function isQuickApproveReason(t: Tr, reason: string): boolean {
  const r = reason.trim();
  return QUICK_APPROVE.some((k) => t(k) === r);
}

/**
 * The status line's first part: "Approved by you at 16:52", or by someone
 * else ("Approved by Mai Tran at …"); a Delegate's decision by its id. A
 * cancel request rejected is the invoice kept (v2, Product/UX S2): "You
 * kept the invoice at … (the cancellation was rejected)".
 */
export function decidedWords(
  t: Tr,
  d: Pick<Decision, 'decision' | 'approverId' | 'approverKind' | 'decidedAt'>,
  me: string,
  at: (iso: string) => string,
  action?: string
): string {
  const mine =
    d.approverKind !== 'delegate' && me.trim() !== '' && d.approverId === me;
  const verb =
    d.decision !== 'reject'
      ? 'approved'
      : action === 'cancel'
      ? 'kept'
      : 'rejected';
  return mine
    ? t(`after.${verb}ByYou`, { at: at(d.decidedAt) })
    : t(`after.${verb}By`, { who: d.approverId, at: at(d.decidedAt) });
}

/**
 * Its second part, for an approval: how far posting got.
 * - A batch: "Posted 2 of 5"; nothing yet: "Your agent posts it next".
 * - A single: "Posted" ("Cancelled" for a cancel, "Confirmed" for an order's
 *   confirmation, which posts nothing), else the agent's next step.
 * - Drafted in the UI (posted from the page) or not live (stale, lapsed,
 *   unused, superseded, held back by the approval rules…): nothing here;
 *   the page's own notes say why.
 */
export function postingWords(
  t: Tr,
  r: {
    action?: string;
    batch: boolean;
    posted: number;
    documents: number;
    effectiveStatus: string;
    draftedBy?: string | null;
    /**
     * ui r187 (Product/UX S3): approved, but a line is on the other side's
     * VAT template, so it can't post (said in the page's alert).
     */
    cantPost?: boolean;
    /** Issue 359: the approval rules hold it back; their card says so. */
    held?: boolean;
    /** Issue 383: a batch: some of it doesn't post, the others do. */
    others?: boolean;
  }
): string {
  if (r.batch && r.posted > 0)
    return t('batch.posted', { posted: r.posted, documents: r.documents });
  const [done, next] =
    r.action === 'cancel'
      ? ['after.cancelledOne', 'after.agentCancelNext']
      : r.action === 'confirm'
      ? ['after.confirmedOne', 'after.agentConfirmNext']
      : ['after.postedOne', r.others ? 'after.agentOthers' : 'after.agentNext'];
  if (!r.batch && r.posted > 0) return t(done);
  if (r.draftedBy) return '';
  if (r.effectiveStatus !== 'approved') return '';
  if (r.cantPost) return t('vatSide.cantPost');
  if (r.held) return '';
  return t(next);
}

/**
 * v2 (Product/UX S2): where a cancel request stands. To cancel while it
 * waits and after approval until the agent cancels; Cancelled once it is;
 * Kept once rejected (Keep this document).
 */
export type CancelState = 'toCancel' | 'cancelled' | 'kept';
export function cancelState(r: {
  decision: { decision: string } | null;
  posted: unknown;
}): CancelState {
  if (r.decision?.decision === 'reject') return 'kept';
  return r.decision && r.posted ? 'cancelled' : 'toCancel';
}

/** The oldest waiting request other than `current`, or null. */
export function nextWaiting<T extends { id: string }>(
  rows: T[],
  current: string
): T | null {
  return rows.find((r) => r.id !== current) ?? null;
}

/** An amount with its currency after it, as the inbox shows totals. */
export const money = (amount: string, currency: string) =>
  `${amt(amount, currency)} ${currency}`;
