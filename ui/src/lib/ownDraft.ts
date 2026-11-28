/**
 * #11: drafts a person makes in the approval UI, and approving them oneself.
 * What the pages say about it, with no Vue, no DOM and no session (tested in
 * ui/tests/testApprovalUi.spec.ts).
 *
 * The approval core decides everything (agent-tools/selfApproval.ts): who
 * drafted it (`draftedBy`, stored and signed), whether a decision is a
 * self-approval, and the refusals. The page only says ahead of time what
 * the core will do, and puts the core's refusals into words.
 */
import type { ApiError } from './api';

/** The page's translator (lib/session's t), passed in: no session here. */
type Translate = (
  key: string,
  params?: Record<string, string | number>
) => string;

/**
 * The core's rule for "the same person": trimmed, spaces collapsed, NFC,
 * any letter case ("Lan  Nguyen" = "lan nguyen"). The page uses it only to
 * warn before deciding; the core applies it again and decides.
 */
export function principalKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function samePrincipal(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  return !!a && !!b && principalKey(a) === principalKey(b);
}

/** The refusals the confirm steps explain, by the core's code. */
export const REFUSALS: Record<string, string> = {
  SELF_APPROVAL_REFUSED: 'own.refused.selfApproval',
  SECOND_APPROVER_REQUIRED: 'own.refused.secondApprover',
  FORBIDDEN: 'own.refused.agentsRequest',
  APPROVAL_PENDING: 'own.refused.pending',
  APPROVAL_REJECTED: 'own.refused.rejected',
  APPROVAL_STALE: 'own.refused.stale',
  APPROVAL_INVALID: 'own.refused.invalid',
};

/** The i18n key that explains a refusal, or null for any other error. */
export function refusalKey(code: string): string | null {
  return REFUSALS[code] ?? null;
}

/**
 * A refusal in words, with the code after it so it can be looked up; any
 * other error as `fallback` ("… refused: CODE: message").
 */
export function refusalText(
  err: ApiError,
  fallback: string,
  t: Translate
): string {
  const key = refusalKey(err.code);
  return key
    ? `${t(key)} (${err.code})`
    : t(fallback, { message: `${err.code}: ${err.message}` });
}

/**
 * What the decide step says before a decision on a draft someone made in
 * the UI, or null when the decider did not draft it.
 */
export function ownDraftNote(args: {
  draftedBy: string | null | undefined;
  approverKind: 'human' | 'delegate';
  approverId: string;
  requireSecondApprover: boolean;
}): string | null {
  if (!samePrincipal(args.draftedBy, args.approverId)) return null;
  if (args.approverKind === 'delegate') return 'own.note.delegate';
  return args.requireSecondApprover ? 'own.note.second' : 'own.note.self';
}

/**
 * The request's reason, stored with it in English like every record's
 * (shown where an agent's reason would be).
 */
export function requestReason(draftedBy: string, summary: string): string {
  const what = summary.trim().replace(/\s+/g, ' ');
  return `Drafted in the approval UI by ${draftedBy.trim()}${
    what ? `: ${what}` : ''
  }`.slice(0, 2000);
}
