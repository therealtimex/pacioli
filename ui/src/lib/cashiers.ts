/**
 * #65 P1 (tools-dev, docs/several-companies.md "Cashier sign-ins"): the
 * refusals a cashier sign-in and the cashier routes give, in words. Words
 * only for now; the Cashiers page, the cashier sign-in and the menu by role
 * come in P3. Pinned in testApprovalUi to the server's code (server/
 * cashiers.ts, server/routes/cashiers.ts, server/companies.ts and the
 * agent-tools error codes), so a new code fails a test, not a page.
 * No Vue, no DOM.
 */
/** #65: one cashier, as GET /api/till/cashiers lists it (never a digest). */
export interface Cashier {
  id: string;
  fullName: string;
  madeAt: string | null;
  madeBy: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

/** A cashier's own sign-in token (the server's form): no name asked. */
export const isCashierToken = (token: string) =>
  /^pacioli-cashier-[0-9a-f]{64}$/.test(token.trim());

/**
 * The pages a cashier reaches: the till, its closing and its sessions (the
 * server opens the till's routes to them in #65 P2). Anything else sends
 * them back to the till.
 */
// Issue 247: and Settings, which shows a cashier This device only.
export const CASHIER_PAGES = [
  '/till',
  '/till/close',
  '/till/sessions',
  '/settings',
];
// Issue 247: by the path alone: an address's query or hash aside
// (Sign in's `next` carries them: /settings?tab=company).
export const cashierMayOpen = (address: string) => {
  const path = address.split(/[?#]/)[0];
  return CASHIER_PAGES.includes(path) || path.startsWith('/till/sessions/');
};

export const CASHIER_REFUSALS: Record<string, string> = {
  cashier_token_invalid: 'cashiers.refused.tokenInvalid',
  CASHIER_TOKEN_INVALID: 'cashiers.refused.tokenInvalid',
  CASHIER_NOT_ALLOWED: 'cashiers.refused.notAllowed',
  cashier_fields: 'cashiers.refused.fields',
  approver_fields: 'cashiers.refused.approverFields',
  cashier_not_found: 'cashiers.refused.notFound',
  cashier_revoked: 'cashiers.refused.revoked',
  // A 500 when no free id was found (rare): try again.
  cashier_id: 'cashiers.refused.noId',
};

/** A cashier refusal's words (an i18n key), or null for another code. */
export const cashierRefusalKey = (code: string | null | undefined) =>
  (code && CASHIER_REFUSALS[code]) || null;

/**
 * #65 P2 (lead r82): a cashier's till refusals by `details.reason`, the same
 * string from a till write (SESSION_NOT_YOURS, SESSION_CASHIER_ONLY) and a
 * till view (FORBIDDEN): the words of the write's code.
 */
export const TILL_REASONS: Record<string, string> = {
  TILL_SESSION_NOT_YOURS: 'till.refusal.SESSION_NOT_YOURS',
  TILL_SESSION_CASHIER_ONLY: 'till.refusal.SESSION_CASHIER_ONLY',
};
/** `details.reason` when it is one of TILL_REASONS, else null. */
export function tillReason(details: unknown): string | null {
  const reason =
    details && typeof details === 'object'
      ? (details as { reason?: unknown }).reason
      : null;
  return typeof reason === 'string' &&
    Object.prototype.hasOwnProperty.call(TILL_REASONS, reason)
    ? reason
    : null;
}

/**
 * The words (an i18n key) for a till refusal's `details`, or null when its
 * reason is none of TILL_REASONS. #73 (lead r111, verifier-2 r109 note 3):
 * TILL_SESSION_NOT_YOURS says who opened the session, from
 * `details.openedBy` (agent r138): the owner, or another cashier. A receipt
 * of an invoice that is no till sale has the same reason with `session:
 * null` and no `openedBy`: its own words. Anything else: another cashier's
 * words, as before.
 */
export function tillReasonKey(details: unknown): string | null {
  const reason = tillReason(details);
  if (!reason) return null;
  if (reason === 'TILL_SESSION_NOT_YOURS') {
    const d = details as { session?: unknown; openedBy?: unknown };
    if (d.openedBy === 'owner') return 'till.refusal.SESSION_NOT_YOURS_OWNER';
    if (d.session === null && d.openedBy === undefined)
      return 'till.refusal.NOT_A_TILL_SALE';
  }
  return TILL_REASONS[reason];
}

/**
 * #65 P2: the cashier id in a till batch's `draftedBy` (`cashier:<id>`) or
 * `requestedBy` (`till:cashier:<id>`); null for anyone else.
 */
export function cashierIdOf(who: string | null | undefined): string | null {
  const m = /^(?:till:)?cashier:(CSH-[0-9a-f]{8})$/.exec(who ?? '');
  return m ? m[1] : null;
}
