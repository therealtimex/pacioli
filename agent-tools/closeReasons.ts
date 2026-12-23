/**
 * Issue 349: every reason a period isn't ready to close, in the order to
 * clear them. get_period_close_check decides `ready` by this list alone and
 * answers it (`notReady`), so each has a name; Month end and Home have words
 * for each (ui/src/lib/periodClose.ts, pinned in ui/tests).
 */
export const NOT_READY = [
  'drafts',
  'approvals',
  'bank',
  'trialBalance',
  'yearStart',
] as const;
export type NotReady = typeof NOT_READY[number];
