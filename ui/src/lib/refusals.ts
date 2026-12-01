/**
 * r28: the refusals at submit a lapse can follow, in words. The codes are
 * the core's and the tools' (agent-tools/approvalEvents.ts
 * SUBMIT_REFUSAL_CODES: only these are recorded as a refused submit); the
 * suite pins this list to that one, so a new code shows up as untranslated
 * in a test, not silently on a page. An unknown code keeps the server's
 * text. No Vue, no DOM.
 */
export const SUBMIT_REFUSAL_CODES = [
  'BUSINESS_RULE_VIOLATION',
  'VALIDATION_ERROR',
  'PERIOD_LOCKED',
  'POSTING_REFUSED',
  'APPROVAL_STALE',
  'ACCOUNT_DISABLED',
] as const;

/** The words for a refusal code, or null for a code not listed. */
export function refusalKey(code: string | null | undefined): string | null {
  return code && (SUBMIT_REFUSAL_CODES as readonly string[]).includes(code)
    ? `refusal.${code}`
    : null;
}
