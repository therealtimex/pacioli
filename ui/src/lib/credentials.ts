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

import { documentTypeName } from './docTypes';
import { bookCode } from './accountingBooks';
import { cashierMayOpen } from './cashiers';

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
  /**
   * r94 (ui-dev's answer E): an approver's approved requests not yet
   * posted, which a revoke would lapse; left out by an older server.
   */
  openApprovals?: string[];
  /** Issue 359: the approval rules that name it; absent: none. */
  rules?: string[];
  /** Those of them that would have nobody left after a revoke. */
  rulesLeftEmpty?: string[];
  /**
   * Issue 365: it lets nobody in, though it isn't revoked here: the owner's
   * key didn't sign it, or it was revoked and its row says so no more.
   */
  doesNotCount?: 'unverified' | 'revoked';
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
  /** r94 (core-dev's contract B); left out by an older server. */
  kind?: ReadKind;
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
  // Issue 237 round 3 (Product/UX 237 r3 S3-4): a period's control findings,
  // their answers and sign-offs, read only (no forms for a viewer).
  'control-findings',
  // G3 S6: Reports' and Lists' own pages, which list only what a viewer
  // opens (they read no view of their own).
  'reports',
  'lists',
  'trial-balance',
  'profit-and-loss',
  'balance-sheet',
  'cash-flow',
  // Issue 239 round 4 (Product/UX S3-4): read like the statements.
  'why',
  'changes-in-equity',
  'general-ledger',
  'ledger',
  'statutory-forms',
  'accounting-books',
  // task 112b (the lead's decision, 12-09): a household's page, read-only,
  // with no PDF and no tax status form.
  'household',
  // issue 139 (task hh5): a landlord's page, read-only; the owner's form isn't.
  'landlord',
  // task k113 (issue 113 C7): a cooperative's business with members.
  'member-business',
  // task d113 (issue 113 C7 part 2): and its year's income distribution
  // (facts only; drafting is the agent's).
  'income-distribution',
  'vat',
  'vat-return',
  // issue 287: posted purchases whose VAT is in the wrong place.
  'purchase-vat',
  // issue 403: customs declarations, read only.
  'customs',
  'customs-declaration',
  // issue 120 SG7: Singapore's GST F5 return reads like Vietnam's.
  'gst-f5-return',
  // issue 111 (task vn11): the marked contractors and their terms only.
  'contractor-tax',
  'pit-return',
  'cit-quarters',
  'cit-return',
  'cooperative-revenue-tax',
  // task 103p (lead's acceptance of PLAN): nothing per person on it.
  'payroll-taxes',
  'einvoices',
  'einvoice',
  // task 99 v2 (lead's decision): Schedule C reads like the tax pages.
  'schedule-c',
  // ui r159 (issue 102, core2 r139e): Form 1120 reads as Schedule C.
  'form-1120',
  // ui r161 (issue 101): Form 1120-S reads as Form 1120.
  'form-1120-s',
  // ui r162 (issue 100 P5, tools r170): Form 1065 reads as Form 1120-S.
  'form-1065',
  // issue 105 piece 105-7: the views it reads are a viewer's (issue 95).
  'foundation',
  'gst-register',
  'budgets',
  'project-comparison',
  'fixed-assets',
  'bank',
  // ui r157 (issue 74, agent r203c): read as bank-lines is; no payout form.
  'card-clearing',
  'stock-balance',
  'stock-ledger',
  'stock-tie',
  'received-not-billed',
  'overdue',
  // Issue 236 round 3 (Product/UX S4): the same sign-ins as Overdue.
  'collections',
  'collections-party',
  'dimensions',
  // ui r186 (core r138, issue 104 P6): an association's units and a unit's
  // ledger read as the other lists do; the forms are the owner's.
  'units',
  'unit-ledger',
  // task k113 (Product/UX S2-1): a cooperative's members, facts only.
  'coop-members',
  // task u104 (issue 104 P6): read as the units are.
  'assessments',
  'delinquent-units',
]);
export const viewerMayOpen = (name: string | null | undefined) =>
  !!name && VIEWER_PAGES.has(name);
/** Where a viewer lands (and is sent from a page not theirs). */
export const VIEWER_HOME = 'list';

/**
 * The owner's own pages: a named approver gets OWNER_ONLY from their
 * routes, so they are not offered (the menu) and not opened (the router).
 * Issue 247: 'settings' is here for its company content (the owner's), but
 * the page opens for everyone (EVERY_SIGNIN_PAGES, which comes first).
 */
export const OWNER_PAGES: ReadonlySet<string> = new Set([
  'settings',
  'companies',
  'agent-key',
  'till-cashiers',
  'credentials',
  // Issue 359: who has to approve what.
  'approval-rules',
  // Issue 360: how people approve on their own device.
  'passkeys',
  // Issue 361: what another program changed in the company file.
  'books-check',
  // Issue 310: whom the agent may ask.
  'asking',
  // issue 120 (task inf0, lic): confirming older invoices' UEN.
  'invoicenow-confirm',
  // issue 120 (task gn1): correcting a customer's GST registration number.
  'party-gst',
  // Issue 414 U3: the owner's tap on an approver's first sign-in.
  'confirm-approver',
]);

/**
 * Issue 247 (task st247): pages every sign-in opens. Settings: its This
 * device tab is everyone's. Its Active company tab stays the owner's:
 * 'settings' stays in OWNER_PAGES as that marker, the route sends anyone
 * else's company address to This device (lib/nav settingsEntry), and a link
 * into a company row is offered by companySettingsMayOpen / linkMayOpen.
 *
 * The access rule, then, in one place each:
 * - opening a page: pageMayOpen (the router's form: redirectFor; a
 *   cashier's: cashierMayOpen), used by the router, the menu and Sign in;
 * - following a link into a page's owner-only content: linkMayOpen.
 * OWNER_PAGES alone is never the whole page-access rule.
 */
export const EVERY_SIGNIN_PAGES: ReadonlySet<string> = new Set(['settings']);

type SignInRole = 'approver' | 'cashier' | 'viewer';

/**
 * Whether this sign-in may open the page named `name` at `path` at all:
 * every sign-in's pages; a cashier's till (by path, its query aside); a
 * viewer's pages; a named approver anything but the owner's; the owner,
 * everything.
 */
export function pageMayOpen(
  role: SignInRole,
  named: boolean,
  name: string,
  path: string
): boolean {
  if (EVERY_SIGNIN_PAGES.has(name)) return true;
  if (role === 'cashier') return cashierMayOpen(path);
  return redirectFor(role, named, name) === null;
}

/** The company's own settings (Settings' Active company): the owner's. */
export function companySettingsMayOpen(
  role: SignInRole,
  named: boolean
): boolean {
  return role === 'approver' && !named;
}

/**
 * Whether to offer this sign-in a link into `page`'s content: for an owner's
 * page (Settings' company rows, `?focus=`), the owner only; else a page it
 * opens (redirectFor).
 */
export function linkMayOpen(
  role: SignInRole,
  named: boolean,
  page: string
): boolean {
  if (OWNER_PAGES.has(page)) return companySettingsMayOpen(role, named);
  return redirectFor(role, named, page) === null;
}

/**
 * Where the router sends this sign-in instead of the page `to`, or null to
 * let it open: a viewer to the approvals list from any page not theirs, a
 * named approver home from the owner's own pages; no one from a page every
 * sign-in opens (issue 247: Settings). A cashier's pages are cashierMayOpen's.
 * Not a link rule: links into an owner's page's content are linkMayOpen's.
 */
export function redirectFor(
  role: 'approver' | 'cashier' | 'viewer',
  named: boolean,
  to: string
): string | null {
  if (EVERY_SIGNIN_PAGES.has(to)) return null;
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
  // Issue 365: the owner's key didn't sign it.
  SIGN_IN_UNVERIFIED: 'credentials.refused.signInUnverified',
  sign_in_unverified: 'credentials.refused.signInUnverified',
  // Issue 414: an approver's password, before the owner said it is them.
  APPROVER_NOT_CONFIRMED: 'credentials.refused.notConfirmed',
  approver_not_confirmed: 'credentials.refused.notConfirmed',
  // Issue 414: the owner's name and password.
  SIGN_IN_REFUSED: 'signin.password.refused',
  OWNER_SIGN_IN_ENDED: 'password.refused.ended',
  owner_sign_in_ended: 'password.refused.ended',
  sign_in_ended: 'password.refused.ended',
  KEY_ITSELF: 'password.refused.keyItself',
  PASSWORD_AGAIN: 'password.refused.again',
};
export const credentialRefusalKey = (code: string | null | undefined) =>
  (code && CREDENTIAL_REFUSALS[code]) || null;
/** A named approver's or viewer's sign-in refused: sign out, with words. */
export const isCredentialTokenInvalid = (code: string | null | undefined) =>
  !!code &&
  /^((viewer|approver)_token_invalid|sign_in_unverified|(owner_)?sign_in_ended)$/i.test(
    code
  );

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
export function draftedForText(
  r: {
    draftedBy?: string | null;
    draftedFor?: string | null;
    /** r94 (core-dev's contract A): the named approver's name. */
    draftedForName?: string | null;
  },
  /** #95 r139 (S4 3): a name found on the owner's pages, for an older server. */
  lookedUp?: string | null
): { key: string; params: Record<string, string> } | null {
  if (r.draftedBy || r.draftedFor === undefined) return null;
  if (r.draftedFor === null)
    return { key: 'approval.draftedFor.unknown', params: {} };
  if (r.draftedFor === 'owner')
    return { key: 'approval.draftedFor.owner', params: {} };
  const name = r.draftedForName || lookedUp;
  return name
    ? { key: 'approval.draftedFor.named', params: { name, id: r.draftedFor } }
    : { key: 'approval.draftedFor.person', params: { id: r.draftedFor } };
}

/**
 * #95 r139 (Product/UX S4 2): why a sign-in was sent elsewhere, as an i18n
 * key (one line on the page it lands on); null when it wasn't, or when it
 * only went to its own start page (a viewer's "/").
 */
export function blockedNoticeFor(
  role: 'approver' | 'cashier' | 'viewer',
  named: boolean,
  to: string
): string | null {
  if (!redirectFor(role, named, to) || to === 'home') return null;
  if (OWNER_PAGES.has(to)) return 'route.blocked.owner';
  return role === 'viewer' ? 'route.blocked.viewer' : null;
}

/**
 * The blocked line on each navigation: said when this one is sent
 * elsewhere, kept on the page it was sent to (the redirect), gone on the
 * next.
 */
export function nextBlocked(
  role: 'approver' | 'cashier' | 'viewer',
  named: boolean,
  to: string,
  redirected: boolean,
  current: string
): string {
  if (redirectFor(role, named, to))
    return blockedNoticeFor(role, named, to) ?? '';
  return redirected ? current : '';
}

// --------------------------------------------------------------- read log

/** r94 (core-dev's contract B): what a read was, by the server. */
export interface ReadKind {
  view: string;
  params: Record<string, string>;
  background: boolean;
}

/** Not part of what was read: paging and layout (the contract's list). */
const NOT_PARAMS = new Set([
  'limit',
  'offset',
  'cursor',
  'sort',
  'order',
  'format',
]);

/**
 * A read's kind: the server's (r94), or, from an older server, the same
 * worked out from the route and query. Background: the app's own reads,
 * the sign-in (session, whoami), the company's details the shell loads, and
 * the menu's count (limit=0).
 */
export function readKindOf(r: CredentialRead): ReadKind {
  if (r.kind) return r.kind;
  const q = Object.fromEntries(
    Object.entries(r.query ?? {}).map(([k, v]) => [k, String(v)])
  );
  const params = Object.fromEntries(
    Object.entries(q).filter(([k]) => !NOT_PARAMS.has(k))
  );
  const id = /^\/api\/approvals\/([^/?]+)$/.exec(r.path)?.[1];
  if (r.route === 'approvals/:id' && id) params.id = decodeURIComponent(id);
  const background =
    r.route === 'session' ||
    r.route === 'whoami' ||
    r.route === 'company' ||
    (r.route === 'approvals' && q.limit === '0');
  return { view: r.route, params, background };
}

/** The view names whose words are the menu's own. */
const VIEW_WORDS: Record<string, string> = {
  'trial-balance': 'nav.trialBalance',
  'general-ledger': 'nav.generalLedger',
  'profit-and-loss': 'nav.profitAndLoss',
  'balance-sheet': 'nav.balanceSheet',
  'cash-flow': 'nav.cashFlow',
  'cash-bridge': 'nav.cashFlow',
  why: 'nav.why',
  'changes-in-equity': 'nav.changesInEquity',
  'statutory-forms': 'nav.statutoryForms',
  'accounting-books': 'nav.accountingBooks',
  dimensions: 'nav.dimensions',
  budgets: 'nav.budgets',
  'project-comparison': 'nav.projectComparison',
  'fixed-assets': 'nav.assets',
  'vat-invoices': 'nav.vat',
  'vat-return': 'nav.vatReturn',
  'purchase-vat': 'nav.purchaseVat',
  customs: 'nav.customs',
  'gst-f5': 'nav.gstF5',
  // issue 235 round 4: read with the VAT return or GST F5 page.
  'tax-filing': 'taxFiling.title',
  'foreign-contractors': 'nav.contractorTax',
  'contractor-goods': 'nav.contractorTax',
  'fct-return': 'nav.contractorReturn',
  'related-parties': 'nav.relatedParties',
  'related-party-year': 'relYear.title',
  'vnd-rates': 'nav.vndRates',
  'pit-return': 'nav.pitReturn',
  'pit-finalisation': 'nav.pitReturn',
  'cit-quarters': 'nav.citQuarters',
  'cit-return': 'nav.citReturn',
  // issue 130 (task set2): the page's saved choices, read with it.
  'cit-return-choices': 'nav.citReturn',
  'payroll-liabilities': 'payrollTaxes.read.liabilities',
  einvoices: 'nav.einvoices',
  'schedule-c-summary': 'nav.scheduleC',
  // issue 177 (task us3): read with the Schedule C page.
  'schedule-se-preview': 'nav.scheduleC',
  'form-1120-summary': 'nav.form1120',
  'form-1120s-summary': 'nav.form1120s',
  'form-1065-summary': 'nav.form1065',
  'gst-register': 'nav.gst',
  bank: 'nav.bank',
  'stock-ledger': 'nav.stockLedger',
  'stock-balance': 'nav.stockBalance',
  'stock-value-tie': 'nav.stockTie',
  overdue: 'nav.overdue',
  collections: 'nav.collections',
  'collections-party': 'nav.collections',
  'received-not-billed': 'nav.rnb',
  donors: 'nav.donors',
  accounts: 'credentials.read.accounts',
  session: 'credentials.read.session',
  whoami: 'credentials.read.whoami',
  company: 'credentials.read.company',
  'source-file': 'credentials.read.sourceFile',
  'party-statement.pdf': 'credentials.read.statement',
};

/** "Schema/Name" after a view's own path, for document and sources. */
function docOf(
  tr: (key: string) => string,
  path: string,
  view: string
): string | null {
  const m = new RegExp(`/api/view/${view}/([^/]+)/([^/?]+)`).exec(path);
  if (!m) return null;
  const [schemaName, name] = [m[1], m[2]].map(decodeURIComponent);
  return `${documentTypeName(tr, schemaName)} ${name}`;
}

/**
 * #95 r139 (Product/UX S3 1): a read in words, per view: "Trial balance,
 * 2026-01-01 – 2026-12-31", "Approval APR-0001", "Approvals list". A view
 * with no words of its own is its route, as recorded.
 */
export function readText(
  tr: (key: string, params?: Record<string, string | number>) => string,
  r: CredentialRead
): string {
  const k = readKindOf(r);
  const p = k.params;
  const range = p.from && p.to ? `, ${p.from} – ${p.to}` : '';
  if (k.view === 'approvals')
    return k.background || p.limit === '0'
      ? tr('credentials.read.counts')
      : tr('credentials.read.approvals');
  if (k.view === 'approvals/:id' && p.id)
    return tr(
      p.id.startsWith('APB-')
        ? 'credentials.read.batch'
        : 'credentials.read.approval',
      { id: p.id }
    );
  if (k.view === 'ledger' && p.account)
    return `${tr('credentials.read.ledger', { account: p.account })}${range}`;
  if (k.view === 'document') return docOf(tr, r.path, 'document') ?? r.route;
  // ui r142 (core2 r120): a statutory form, and its PDF, by the form's id.
  if (
    (k.view === 'statutory-form' || k.view === 'statutory-form.pdf') &&
    p.form
  )
    return `${tr(
      k.view === 'statutory-form'
        ? 'credentials.read.form'
        : 'credentials.read.formPdf',
      { form: p.form }
    )}${range}`;
  // task 108b (core2 r122): an accounting book, and its PDF, by the
  // book's form code ("S12-DNN").
  if (
    (k.view === 'accounting-book' || k.view === 'accounting-book.pdf') &&
    p.book
  )
    return `${tr(
      k.view === 'accounting-book'
        ? 'credentials.read.book'
        : 'credentials.read.bookPdf',
      { book: bookCode(p.book) }
    )}${range}`;
  if (k.view === 'sources') {
    const doc = docOf(tr, r.path, 'sources');
    return doc ? tr('credentials.read.sources', { doc }) : r.route;
  }
  // ui r143: the CIT quarters by their year (the PIT return's read keeps
  // its kind only: the runs are never logged).
  if (k.view === 'cit-quarters' && p.year)
    return `${tr('nav.citQuarters')}, ${p.year}`;
  // issue 120 SG7: the GST F5 return by its dates.
  if (k.view === 'gst-f5' && p.fromDate && p.toDate)
    return `${tr('nav.gstF5')}, ${p.fromDate} – ${p.toDate}`;
  // ui r144: the CIT return by its year too.
  if (k.view === 'cit-return' && p.year)
    return `${tr('nav.citReturn')}, ${p.year}`;
  // task 103p: Form 941 and the deposit schedule by their quarter or year.
  if (k.view === 'form-941' && p.year && p.quarter)
    return tr('payrollTaxes.read.form941', {
      year: p.year,
      quarter: p.quarter,
    });
  if (k.view === 'deposit-schedule' && p.year)
    return p.quarter
      ? tr('payrollTaxes.read.scheduleQuarter', {
          year: p.year,
          quarter: p.quarter,
        })
      : tr('payrollTaxes.read.schedule', { year: p.year });
  // task 114p v2 (Product/UX S3 10): one invoice's e-invoice by its name.
  if (k.view === 'einvoices' && p.invoice)
    return tr('credentials.read.einvoice', { invoice: p.invoice });
  const key = VIEW_WORDS[k.view];
  return key ? `${tr(key)}${range}` : r.route;
}

/** Reads in a row that are the same view with the same params: one line. */
export function foldReads(
  reads: readonly CredentialRead[]
): { read: CredentialRead; times: number }[] {
  const out: { read: CredentialRead; times: number; same: string }[] = [];
  for (const r of reads) {
    const k = readKindOf(r);
    const same = JSON.stringify([k.view, Object.entries(k.params).sort()]);
    const last = out[out.length - 1];
    if (last && last.same === same) last.times++;
    else out.push({ read: r, times: 1, same });
  }
  return out.map(({ read, times }) => ({ read, times }));
}

// ------------------------------------------------------------ revoke

/**
 * The decided requests a revoke would lapse, looked up in the inbox (for a
 * server before r94, which doesn't list them): approved by that sign-in
 * and able to post still (lib/inbox's shown words).
 */
export const LAPSE_STATUSES = [
  'approved',
  'partly-posted',
  'stale',
  'unverifiable',
] as const;
export function lapsesOf(
  credential: string,
  rows: readonly {
    id: string;
    decision?: { approverCredential?: string | null } | null;
  }[]
): string[] {
  return [
    ...new Set(
      rows
        .filter((r) => r.decision?.approverCredential === credential)
        .map((r) => r.id)
    ),
  ].sort();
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

/** Issue 365: whose sign-in the owner's key hasn't signed. */
export const unverifiedOf = (all: Credential[]) =>
  all.filter((c) => c.doesNotCount === 'unverified');
/** Issue 365: the Sign-ins page, at who has one. */
export const WHO_HAS_ONE = { name: 'credentials', query: { focus: 'who' } };
/**
 * Issue 365 (Product/UX S3): the reason typed for a new sign-in, while the
 * owner reads a request that the question names. In this tab's memory only,
 * for the same key and person, and given back once.
 */
let reasonLeft: { key: string; id: string; reason: string } | null = null;
export const leaveReason = (key: string, id: string, reason: string) => {
  reasonLeft = { key, id, reason };
};
export function takeReason(key: string, id: string): string {
  const left = reasonLeft;
  reasonLeft = null;
  return left?.key === key && left.id === id ? left.reason : '';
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
