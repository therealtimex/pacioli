import { isHeldByRules } from './view';
import type { Batch, SubmitRefusal } from './view';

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

type Refused = {
  effectiveStatus?: string;
  overruled?: unknown;
  leftOut?: Batch['leftOut'];
  needsSecondApprover?: true;
  waitsForOwner?: unknown;
  rulesNotMet?: string;
  rulesUnverified?: string;
  submitRefusals?: SubmitRefusal[];
  stillRefused?: SubmitRefusal[];
};

/**
 * v0.4.100: what Pacioli refused at the last try, while the approval stands
 * and nothing else on the page says why it posts nothing. Empty once a later
 * try has worked: a single approval is then no longer `approved`, and a
 * batch's answer names only documents that aren't posted (`stillRefused`).
 */
export function refusedNow(a: Refused, batch = false): SubmitRefusal[] {
  const stands = batch ? ['approved', 'partly-posted'] : ['approved'];
  if (!stands.includes(a.effectiveStatus ?? '')) return [];
  if (isHeldByRules(a) || a.waitsForOwner || a.needsSecondApprover) return [];
  if (!batch) return a.overruled ? [] : (a.submitRefusals ?? []).slice(-1);
  if (a.leftOut?.nothingPosts) return [];
  const out = new Set((a.leftOut?.documents ?? []).map((d) => d.name));
  return (a.stillRefused ?? []).filter((r) => !out.has(r.name));
}
