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
  'unverifiable',
];

export function shownStatus(r: {
  status: string;
  effectiveStatus?: string | null;
  askedAgainAs?: string | null;
}): string {
  const e = r.effectiveStatus;
  const s = e && e !== r.status ? e : r.status;
  return r.askedAgainAs && ASKED_AGAIN_OVER.includes(s) ? 'askedAgain' : s;
}
