/**
 * Task ga5 (G3 area 4, issue 160): a till session's status badge, the same
 * tone on the sessions list and on the session's own page header.
 */
export type TillBadgeVariant =
  | 'info'
  | 'warning'
  | 'success'
  | 'danger'
  | 'outline';

const VARIANT: Record<string, TillBadgeVariant> = {
  open: 'info',
  closingRequested: 'warning',
  approved: 'outline',
  posted: 'success',
  rejected: 'danger',
  closed: 'success',
};

/** The badge's tone for a session's status; outline when unknown. */
export const tillBadgeVariant = (status: string): TillBadgeVariant =>
  VARIANT[status] ?? 'outline';
