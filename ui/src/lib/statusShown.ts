/**
 * The word an approval's badge shows (StatusBadge), as a pure function, so
 * the inbox can choose its lines by it too (task 70 v2, Product/UX S3 1 and
 * S3 5 on v1). The server's filter reads rows by the same rule
 * (agent-tools/approverHttp.ts shownStatusOf, where Asked again is
 * `asked-again`).
 *
 * - The effective status when it differs from the stored one, else the
 *   stored one.
 * - #87 S3-4 (lead r171, S4-1 in History): a newer request for the same
 *   document takes over a state that still waits or could post: Asked
 *   again. A posted, unused, lapsed or rejected one keeps its own word.
 */
export const ASKED_AGAIN_OVER = [
  'pending',
  'approved',
  'stale',
  'outOfDate',
  'cantPost',
  'unverifiable',
  'overruled',
  'wontPost',
  'wontUse',
  'someWontPost',
];

/**
 * Issue 383: what a later rejection leaves of an approval: nothing of it posts
 * (true), an order's sign-off can't be used, or so many of a batch's documents
 * don't post while the others do.
 */
export type WontPost = true | 'use' | number;

export function shownStatus(r: {
  status: string;
  effectiveStatus?: string | null;
  askedAgainAs?: string | null;
  /**
   * ui r167 (Product/UX r166 S3): stale only because a year-end close is
   * out of date (lib/view approvalOutOfDate, batchOutOfDate): "Out of date".
   */
  outOfDate?: boolean;
  /** Issue 354: it still covers all (lib/view batchCantPost): "Can't post". */
  cantPost?: boolean;
  /** Issue 328: approved, but a rejection counts: it cancels nothing. */
  overruled?: boolean;
  /** Issue 383: approved, but a rejection took that back (WontPost). */
  wontPost?: WontPost;
  /** Issue 268: a person withdrew all of it before it posted. */
  withdrawn?: 'own' | 'owner';
}): string {
  if (r.withdrawn && r.effectiveStatus === 'lapsed')
    return r.withdrawn === 'owner' ? 'stopped' : 'withdrawn';
  const e = r.effectiveStatus;
  const was = e && e !== r.status ? e : r.status;
  const s =
    was === 'approved' && r.overruled
      ? 'overruled'
      : was === 'approved' && r.wontPost
      ? r.wontPost === true
        ? 'wontPost'
        : r.wontPost === 'use'
        ? 'wontUse'
        : 'someWontPost'
      : was !== 'stale'
      ? was
      : r.outOfDate
      ? 'outOfDate'
      : r.cantPost
      ? 'cantPost'
      : was;
  return r.askedAgainAs && ASKED_AGAIN_OVER.includes(s) ? 'askedAgain' : s;
}
