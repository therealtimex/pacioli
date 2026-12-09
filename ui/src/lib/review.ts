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
/** A cancel request's Keep the invoice (a rejection): its one-tap reason. */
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
 * else ("Approved by Mai Tran at …"); a Delegate's decision by its id.
 */
export function decidedWords(
  t: Tr,
  d: Pick<Decision, 'decision' | 'approverId' | 'approverKind' | 'decidedAt'>,
  me: string,
  at: (iso: string) => string
): string {
  const mine =
    d.approverKind !== 'delegate' && me.trim() !== '' && d.approverId === me;
  const verb = d.decision === 'reject' ? 'rejected' : 'approved';
  return mine
    ? t(`after.${verb}ByYou`, { at: at(d.decidedAt) })
    : t(`after.${verb}By`, { who: d.approverId, at: at(d.decidedAt) });
}

/**
 * Its second part, for an approval: how far posting got.
 * - A batch: "Posted 2 of 5"; nothing yet: "Your agent posts it next".
 * - A single: "Posted" ("Cancelled" for a cancel), else the agent's next step.
 * - Drafted in the UI (posted from the page) or not live (stale, lapsed,
 *   unused, superseded…): nothing here; the page's own notes say why.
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
  }
): string {
  if (r.batch && r.posted > 0)
    return t('batch.posted', { posted: r.posted, documents: r.documents });
  if (!r.batch && r.posted > 0)
    return t(r.action === 'cancel' ? 'after.cancelledOne' : 'after.postedOne');
  if (r.draftedBy) return '';
  if (r.effectiveStatus !== 'approved') return '';
  return t(r.action === 'cancel' ? 'after.agentCancelNext' : 'after.agentNext');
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
