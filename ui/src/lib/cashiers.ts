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
export const CASHIER_PAGES = ['/till', '/till/close', '/till/sessions'];
export const cashierMayOpen = (path: string) =>
  CASHIER_PAGES.includes(path) || path.startsWith('/till/sessions/');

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
