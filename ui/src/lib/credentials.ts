/**
 * #95 (lead ui r138, core-dev's contract at issue/95-viewers a1f0112d):
 * named approvers and viewers, each with a sign-in of their own, made by
 * the owner (the company's approver key).
 * - Who signed in (`GET /api/session`'s `person`, as `GET
 *   /api/approvals/whoami` says it): the owner, a named
 *   approver (decides as their own name, never the owner's pages) or a
 *   viewer (reads the books, changes nothing).
 * - The pages a viewer opens: those whose views the server lets a viewer
 *   read (`VIEWER_VIEWS`, agent-tools/approverHttp.ts), and nothing that
 *   decides, posts, drafts or sets anything.
 * - The refusals in words.
 * No Vue, no DOM.
 */

/** One sign-in, as `GET /api/approvals/credentials` lists it (never a token). */
export interface Credential {
  id: string;
  kind: 'approver' | 'viewer';
  fullName: string;
  madeAt: string | null;
  madeBy: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
}

/**
 * `GET /api/approvals/whoami`, and `GET /api/session`'s `person` (core-dev
 * 0cd70773). `name` is null for the owner.
 */
export interface Whoami {
  kind: 'owner' | 'approver' | 'viewer';
  name: string | null;
  /** `owner`, or the credential's id (`APC-0001`). */
  credential: string;
}

/** What a revoke lapsed: a named approver's approved, unposted requests. */
export interface LapsedRequest {
  id: string;
  kind: 'approval' | 'batch';
  schemaName: string;
  name: string;
}

/** One recorded read of a credential (`…/reads`), newest first. */
export interface CredentialRead {
  id: string;
  credential: string;
  credentialKind: 'approver' | 'viewer';
  at: string;
  route: string;
  path: string;
  query: Record<string, unknown> | null;
}

export const READS_PAGE = 100;

/** The kind a token's shape claims (the server's prefixes), or null. */
export function personShapeOf(token: string): 'approver' | 'viewer' | null {
  const v = token.trim();
  if (v.startsWith('pacioli-approver-')) return 'approver';
  if (v.startsWith('pacioli-viewer-')) return 'viewer';
  return null;
}

/**
 * The pages a viewer opens, by route name: each reads only views the server
 * lets a viewer read (`VIEWER_VIEWS`): the statements, ledgers, budgets,
 * the approvals list and one approval, and the documents they link to.
 * Not Home (the owner's day), month end (the period lock), lists that
 * aren't readable to a viewer, or any page that drafts or sets. Anything
 * else sends a viewer to the approvals list.
 */
export const VIEWER_PAGES: ReadonlySet<string> = new Set([
  'list',
  'detail',
  'document',
  'trial-balance',
  'profit-and-loss',
  'balance-sheet',
  'cash-flow',
  'changes-in-equity',
  'general-ledger',
  'ledger',
  'statutory-forms',
  'vat',
  'gst-register',
  'budgets',
  'project-comparison',
  'fixed-assets',
  'bank',
  'stock-balance',
  'stock-ledger',
  'stock-tie',
  'received-not-billed',
  'overdue',
  'dimensions',
]);
export const viewerMayOpen = (name: string | null | undefined) =>
  !!name && VIEWER_PAGES.has(name);
/** Where a viewer lands (and is sent from a page not theirs). */
export const VIEWER_HOME = 'list';

/**
 * The owner's own pages: a named approver gets OWNER_ONLY from their
 * routes, so they are not offered (the menu) and not opened (the router).
 */
export const OWNER_PAGES: ReadonlySet<string> = new Set([
  'settings',
  'companies',
  'agent-key',
  'till-cashiers',
  'credentials',
]);

/**
 * Where the router sends this sign-in instead of the page `to`, or null to
 * let it open: a viewer to the approvals list from any page not theirs, a
 * named approver home from the owner's own pages.
 */
export function redirectFor(
  role: 'approver' | 'cashier' | 'viewer',
  named: boolean,
  to: string
): string | null {
  if (role === 'viewer') return viewerMayOpen(to) ? null : VIEWER_HOME;
  if (role === 'approver' && named && OWNER_PAGES.has(to)) return 'home';
  return null;
}

/**
 * The contract's refusals in words (i18n keys). The two "sign-in invalid"
 * codes come in two envelopes: the company resolution's lowercase one and
 * the approver surface's own.
 */
export const CREDENTIAL_REFUSALS: Record<string, string> = {
  VIEWER_NOT_ALLOWED: 'credentials.refused.viewerNotAllowed',
  OWNER_ONLY: 'credentials.refused.ownerOnly',
  READ_NOT_RECORDED: 'credentials.refused.readNotRecorded',
  APPROVER_NAME_MISMATCH: 'credentials.refused.nameMismatch',
  VIEWER_TOKEN_INVALID: 'credentials.refused.viewerTokenInvalid',
  viewer_token_invalid: 'credentials.refused.viewerTokenInvalid',
  APPROVER_TOKEN_INVALID: 'credentials.refused.approverTokenInvalid',
  approver_token_invalid: 'credentials.refused.approverTokenInvalid',
};
export const credentialRefusalKey = (code: string | null | undefined) =>
  (code && CREDENTIAL_REFUSALS[code]) || null;
/** A named approver's or viewer's sign-in refused: sign out, with words. */
export const isCredentialTokenInvalid = (code: string | null | undefined) =>
  !!code && /^(viewer|approver)_token_invalid$/i.test(code);

/**
 * APPROVER_NAME_MISMATCH's names, from `details.ownerApproverName` and the
 * name sent: "{name}" and "{given}" in its words.
 */
export function nameMismatchParams(
  details: unknown,
  given: string
): { name: string; given: string } {
  const d = details && typeof details === 'object' ? details : {};
  const name = (d as { ownerApproverName?: unknown }).ownerApproverName;
  return { name: typeof name === 'string' ? name : '', given };
}

/** As the server's personName: NFC, 1 to 140 characters, no controls. */
export const NAME_MAX = 140;
export function nameIssue(value: string): string | null {
  const n = value.normalize('NFC').trim();
  if (!n) return 'credentials.make.nameRequired';
  // eslint-disable-next-line no-control-regex
  if (n.length > NAME_MAX || /[\u0000-\u001f\u007f]/.test(n))
    return 'credentials.make.nameBad';
  return null;
}

/**
 * #95 P2: an agent's request, whom the owner said it was drafted for, as an
 * i18n key and its params; null when there's nothing to say (a UI draft,
 * whose drafter is named, or an older server that doesn't say).
 */
export function draftedForText(r: {
  draftedBy?: string | null;
  draftedFor?: string | null;
}): { key: string; params: Record<string, string> } | null {
  if (r.draftedBy || r.draftedFor === undefined) return null;
  if (r.draftedFor === null)
    return { key: 'approval.draftedFor.unknown', params: {} };
  if (r.draftedFor === 'owner')
    return { key: 'approval.draftedFor.owner', params: {} };
  return { key: 'approval.draftedFor.person', params: { id: r.draftedFor } };
}

/**
 * #95 P2: whom the agent may be said to draft for: the owner, or a live
 * named approver (the server refuses a viewer or a revoked one).
 */
export function draftsForChoices(credentials: readonly Credential[]): string[] {
  return [
    'owner',
    ...credentials
      .filter((c) => c.kind === 'approver' && !c.revokedAt)
      .map((c) => c.id),
  ];
}

/**
 * #95 P2: a second approver is required, but the owner hasn't said whom the
 * agent drafts for: a person can then approve what they had it draft.
 * Nothing on an older server (which doesn't say the setting).
 */
export const draftsForUnsaid = (s: {
  requireSecondApprover?: boolean;
  agentDraftsFor?: string | null;
}) => s.requireSecondApprover === true && s.agentDraftsFor === null;

/** A decision's credential: `owner`, a named approver's id, or none. */
export function credentialOf(
  c: string | null | undefined
): { kind: 'owner' } | { kind: 'person'; id: string } | null {
  if (!c) return null;
  return c === 'owner' ? { kind: 'owner' } : { kind: 'person', id: c };
}

/** Where a lapsed request opens (both kinds open at /a/:id). */
export const lapsedLink = (r: LapsedRequest) => ({
  name: 'detail',
  params: { id: r.id },
});

/** The reads' pages: how many, and which one an offset is on (1-based). */
export function readsPages(total: number, offset: number) {
  const pages = Math.max(1, Math.ceil(total / READS_PAGE));
  return { pages, page: Math.floor(offset / READS_PAGE) + 1 };
}
