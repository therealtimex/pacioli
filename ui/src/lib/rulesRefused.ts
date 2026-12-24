/**
 * Issue 359: the refusals of the approval rules in words: saving or confirming
 * them, deciding, posting. The code and its `details.reason` together say
 * which it is: SIGN_IN_REVOKED is one thing to the owner who writes a rule and
 * another to the person who decides. Pure: no Vue, no DOM.
 */
import type { PersonRef } from '../../../agent-tools/viewTypes';

interface Refused {
  code: string;
  details?: unknown;
}

/** `<code> <reason>`, or the code alone, to the key under `rules.refused.`. */
export const RULES_REFUSALS: Record<string, string> = {
  'CONFLICT RULES_CHANGED': 'changed',
  'EXECUTION_ERROR RULES_COPY_NOT_WRITTEN': 'notWritten',
  'VALIDATION_ERROR SIGN_IN_REVOKED': 'newSignIn',
  'VALIDATION_ERROR SIGN_IN_CHANGED': 'newSignIn',
  'VALIDATION_ERROR SIGN_IN_UNCHECKED': 'newSignIn',
  'FORBIDDEN SIGN_IN_REVOKED': 'yourSignInRevoked',
  'FORBIDDEN SIGN_IN_CHANGED': 'yourSignInChanged',
  'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE': 'nobody',
  'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE_ALL': 'nobodyForAll',
  'APPROVAL_RULES_NOT_MET BEFORE_RULES': 'approvedBefore',
  'APPROVAL_RULES_NOT_MET PUT_ASIDE': 'approvedAside',
  'APPROVAL_RULES_NOT_MET SIGN_IN_REVOKED': 'approvedRevoked',
  'APPROVAL_RULES_NOT_MET NOT_MET': 'approvedByOther',
  APPROVAL_RULES_UNVERIFIED: 'unverified',
};

/** The key and its values, or null when it isn't about the rules. */
export function rulesRefusal(
  err: Refused,
  owner: string
): { key: string; params: Record<string, string> } | null {
  const details = (err.details ?? {}) as {
    reason?: unknown;
    whoCanApprove?: PersonRef[];
  };
  if (err.code === 'RULE_NOT_MET') {
    const who = details.whoCanApprove ?? [];
    return who.length
      ? {
          key: 'rules.refused.others',
          params: {
            people: who
              .map((p) => (p.id === 'owner' ? owner : p.name ?? p.id))
              .join(', '),
          },
        }
      : { key: 'rules.refused.othersNobody', params: {} };
  }
  const is =
    RULES_REFUSALS[`${err.code} ${String(details.reason)}`] ??
    RULES_REFUSALS[err.code];
  return is ? { key: `rules.refused.${is}`, params: {} } : null;
}

export const isRulesChanged = (err: unknown) =>
  ((err as { details?: { reason?: unknown } } | null)?.details ?? {}).reason ===
  'RULES_CHANGED';
