/**
 * Task os1 (ga1 FU 1; docs/design.md, Notices): an approval's or a batch's
 * page has at most one stop. It lists every reason the request can't go
 * ahead, most serious first, in this order. The page works out which apply
 * (the same conditions its separate boxes had); this only orders them.
 *
 * It changes how the reasons show, never whether the gate refuses: Approve
 * is still offered or withheld by `approvalApproveBlockers` and
 * `batchApproveBlockers` (lib/view.ts), and the server decides.
 */

export const STOP_ORDER = [
  /** The record was changed outside Pacioli: nothing shown can be trusted. */
  'integrity',
  /** A batch's totals don't balance. */
  'unbalanced',
  /** A document doesn't balance as it would post. */
  'unbalancedDocs',
  /** It posts nothing, whatever is fixed. */
  'lapsed',
  /** Issue 414: it posts nothing until the owner confirms its approver. */
  'waitsForOwner',
  /** A newer request replaced the batch. */
  'superseded',
  /** A line is on the other side's VAT template. */
  'vatWrongSide',
  /** The draft changed since the request (or its pricing). */
  'changed',
  /** A year-end close or an income distribution is out of date. */
  'closeStale',
  /** Issue 327: a till's coupon has too few uses left for its sales. */
  'couponsShort',
  /** Issue 215: posting would refuse it now (the goods are gone). */
  'cantPost',
  /** An account it posts to is disabled: enabling it fixes this. */
  'postsToDisabled',
  /** Any other reason Approve is not offered (DecidePanel's list). */
  'approveBlocked',
] as const;

export type StopReason = typeof STOP_ORDER[number];

/** The reasons that apply, in STOP_ORDER. */
export function stopReasons(
  present: Partial<Record<StopReason, unknown>>
): StopReason[] {
  return STOP_ORDER.filter((r) => Boolean(present[r]));
}

/**
 * Which of the decide panel's reasons (`block.*` keys) a stop item already
 * says. The rest are listed in the stop under "Approve is not offered:", so
 * the stop never says less than the panel.
 */
const SAID_BY: Record<string, StopReason> = {
  'block.snapshot': 'integrity',
  'block.integrity': 'integrity',
  'block.unbalancedDoc': 'unbalancedDocs',
  'block.unbalancedDocs': 'unbalancedDocs',
  'block.vatWrongSide': 'vatWrongSide',
  'block.notCurrent': 'changed',
  'block.stale': 'changed',
  'block.pricingDrift': 'changed',
  'block.closingStale': 'closeStale',
  'block.distributionStale': 'closeStale',
  'block.couponsShort': 'couponsShort',
  'block.cantPost': 'cantPost',
  'block.postsToDisabled': 'postsToDisabled',
};

/**
 * The decide panel's reasons no shown stop item says. `notSaid`: reasons
 * whose item shows but whose sentence is another one's (verifier os1 v1
 * FU 1: a single approval's "changed" item says the draft posts
 * differently or its pricing changed, one of them, never both).
 */
export function blockersLeft(
  blockers: string[],
  shown: Partial<Record<StopReason, unknown>>,
  notSaid: string[] = []
): string[] {
  return blockers.filter((b) => {
    const by = SAID_BY[b];
    return !by || !shown[by] || notSaid.includes(b);
  });
}

/**
 * Which of the panel's reasons a single approval's signed-posting item
 * doesn't say, by its state (SignedPostingStop shows one state's words).
 */
export function signedNotSaid(state: string): string[] {
  if (state === 'differs') return ['block.pricingDrift'];
  if (state === 'pricing') return ['block.stale'];
  if (state === 'closing') return ['block.stale', 'block.distributionStale'];
  if (state === 'distribution') return ['block.stale', 'block.closingStale'];
  return [];
}
