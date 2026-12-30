/**
 * #46 several companies on one installation (server/routes/companies.ts):
 * - `GET /api/session` (an approver token): the company that token is for;
 * - `GET /api/companies` (an approver token): with main's (the owner's),
 *   every company and the folders that didn't open (`broken`); with any
 *   other company's, only that company (`owner: false`);
 * - `POST /api/companies` (main's approver token only): a further company;
 *   its two tokens come back once, and the page shows them once.
 *
 * #64 (tools-dev 7252ca4c), the owner only, each action with the owner's
 * name and reason (logged in main's action log):
 * - `POST /api/companies/:id/archive` and `/unarchive` (backed up first);
 * - `PATCH /api/companies/:id` `{companyName}` (the name only);
 * - `POST /api/companies/:id/approver-token` `{confirm: 'show'}`: a
 *   company's approver token, never main's, shown once by the page;
 * - `GET /api/companies` adds `archived` and `countries` (as the setup page
 *   offers them) for New company.
 *
 * Switching company is signing in with that company's approver token:
 * there is no picker across tokens, and no token is kept for another
 * company. No Vue, no DOM.
 */
import { formFor, SETUP_REFUSALS, setupBody, setupIssues } from './setup';
import type { SetupCountry, SetupForm } from './setup';

export interface SessionCompany {
  id: string;
  name: string | null;
  currency: string | null;
  country: string | null;
  /** ui r135 (core-dev-2 r105): `/api/session`'s company, every role. */
  timeZone?: string;
  timeZoneSource?: 'set' | 'country' | 'fallback';
  /** Issue 376: it is a copy; not there: the books. */
  companyCopy?: import('./companyCopy').CompanyCopyView;
}

/**
 * Why a folder didn't open (server/companyFolders.ts BrokenReason, pinned
 * in testApprovalUi): #64 adds a folder holding another one's token;
 * issue 234 a folder whose file is a what-if copy; issue 359 a file that
 * needs a later Pacioli.
 */
export const BROKEN_REASONS = [
  'incomplete',
  'company_limit',
  'open_failed',
  'duplicate_tokens',
  'whatif_copy',
  'newer_file',
  'update_cut_off',
] as const;
export type BrokenReason = typeof BROKEN_REASONS[number];

/** #64: an archived company: never opened, named as when it was archived. */
export interface ArchivedCompany {
  id: string;
  name: string | null;
  archivedAt: string;
}

/** #83: the RealTimeX workspace that keeps a company (the owner's list). */
export interface CompanyWorkspace {
  workspaceSlug: string;
  boundAt: string;
  /** The agent's first call from it, or the owner ahead (Link). */
  boundBy: 'first_call' | 'owner' | string;
  /**
   * lead r113 (S4-3): linked as the only company left set to it when its
   * tie ended; `boundBy` says whose act (the owner's Link, or the other
   * company's first call) ended it, at `boundAt`.
   */
  settled?: boolean;
  /**
   * tools r124 (lead r122 S3): the tie ended because the owner archived
   * this company (its id); the row names it.
   */
  settledByArchiveOf?: string;
}

/**
 * #83 P3 (lead r106): the company's agent key was refused for its
 * workspace, and its alert is up. The owner's list only; no slug.
 */
export interface CompanyWorkspaceRefusal {
  reason: 'workspace_mismatch' | 'workspace_has_company' | 'workspace_required';
  /** Every workspace refusal of the alert, whatever its reason. */
  count: number;
  /** #83 P4: the earliest of them ("since"). */
  firstAt?: string;
  lastAt: string;
  /**
   * lead r113 (S3): the told reason came from a workspace two companies
   * are set to (a tie), which keeps no company's books.
   */
  tied?: boolean;
  /**
   * lead r113: each reason with its own count and times, the told one
   * first. Absent from an older server: then the row says the told one.
   */
  reasons?: {
    reason: CompanyWorkspaceRefusal['reason'];
    count: number;
    firstAt: string;
    lastAt: string;
    tied?: boolean;
  }[];
}

/** One of the row's sentences: a reason, its count and times. */
export interface RefusalLine {
  reason: string;
  count: number;
  firstAt?: string;
  lastAt: string;
  tied?: boolean;
}

/** lead r113: the row's sentences, one per reason (or the told one). */
export function refusalLines(r: CompanyWorkspaceRefusal): RefusalLine[] {
  return r.reasons?.length ? r.reasons : [r];
}

/**
 * lead r113 (Product/UX's P4 look, S3): while the company is in a tie, a
 * refusal from the tied workspace is the tie line's (with its count), not a
 * sentence of its own saying that workspace keeps another company.
 */
export function shownRefusalLines(
  r: CompanyWorkspaceRefusal,
  inTie: boolean
): RefusalLine[] {
  return refusalLines(r).filter((x) => !(inTie && x.tied));
}

/** lead r113 (S3): the refusals from the tied workspace, for the tie line. */
export function tieRefusals(
  r: CompanyWorkspaceRefusal | null | undefined
): { count: number; firstAt: string } | null {
  const tied = r ? refusalLines(r).filter((x) => x.tied) : [];
  if (!tied.length) return null;
  return {
    count: tied.reduce((n, x) => n + x.count, 0),
    firstAt: tied.reduce((m, x) => {
      const f = x.firstAt ?? x.lastAt;
      return Date.parse(f) < Date.parse(m) ? f : m;
    }, tied[0].firstAt ?? tied[0].lastAt),
  };
}

/** lead r113: the latest refusal of any reason ("before the link" reads it). */
export function latestRefusalAt(r: CompanyWorkspaceRefusal): string {
  return refusalLines(r).reduce(
    (m, x) => (Date.parse(x.lastAt) > Date.parse(m) ? x.lastAt : m),
    r.lastAt
  );
}

/**
 * #83 P4 (verifier r79 note 1): the company's folder names a workspace
 * that `with`'s folders name from the same time; none is linked to it.
 */
export interface CompanyWorkspaceContest {
  workspaceSlug: string;
  with: string[];
}

/** A company as the owner's list gives it (#83: its workspace). */
export interface ListedCompany extends SessionCompany {
  workspace?: CompanyWorkspace | null;
  workspaceRefusal?: CompanyWorkspaceRefusal | null;
  workspaceContest?: CompanyWorkspaceContest | null;
}

export interface BrokenCompany {
  id: string;
  reason: BrokenReason | string;
  /** Issue 387 (v0.4.59): the version a newer file asks for. */
  needs?: string;
  /** `update_cut_off`: how many rows the table has, and lacks. */
  cut?: {
    table: string;
    rows: number;
    missing: number;
    backup: { file: string; rows: number } | null;
  };
}

export interface CompaniesView {
  owner: boolean;
  companies: ListedCompany[];
  broken: BrokenCompany[];
  /** #64, the owner's list only. */
  archived?: ArchivedCompany[];
  /** #64, the owner's list only: New company's countries, with defaults. */
  countries?: SetupCountry[];
  /**
   * The owner's list only: until when a release for one showing through a
   * web server is open, and when keys were shown that way (newest first).
   */
  keyRelease?: {
    openUntil: string | null;
    shownThroughWebServer: { at: string; company: string }[];
  };
}

export interface MadeCompany {
  company: SessionCompany;
  /** Shown once: the Human approves with it. */
  approverToken: string;
  /** Shown now: given to this company's agent (#68: can be shown again). */
  agentToken: string;
  /**
   * #68: one open company became two: from now on every agent needs its
   * own company's agent key, main's agent too.
   */
  agentKeysNowRequired?: boolean;
}

/** A company id: lowercase letters, digits and hyphens, at most 40. */
export const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A broken folder's reason in words; an unknown one has no key. */
export function brokenReasonKey(reason: string): string | null {
  return (BROKEN_REASONS as readonly string[]).includes(reason)
    ? `companies.broken.${reason}`
    : null;
}

/**
 * New company: the setup page's fields (#64: the country from the server's
 * list, its currency, chart and fiscal year filled from it) and an id.
 */
export interface NewCompanyForm extends SetupForm {
  id: string;
}

/** An empty form (no country chosen yet). */
export const emptyNewCompany = (): NewCompanyForm => ({
  id: '',
  companyName: '',
  country: '',
  currency: '',
  fiscalYearStart: '',
  fiscalYearEnd: '',
  chartOfAccounts: '',
  timeZone: '',
});

/**
 * A country chosen: its defaults fill the form (currency, chart, the fiscal
 * year that contains today), as the setup page does; the name and id stay.
 */
export function withCountry(
  f: NewCompanyForm,
  country: SetupCountry,
  today: string
): NewCompanyForm {
  // The setup page's defaults (and issue 107/98's type with its chart), the
  // name and id kept.
  return {
    ...formFor(country, today, f.companyName),
    id: f.id,
  };
}

/**
 * The form's problems, by field (i18n keys); empty when it may be sent.
 * With the server's countries, the setup page's checks; without them (an
 * older server), a country typed in English.
 */
export function newCompanyIssues(
  f: NewCompanyForm,
  countries: SetupCountry[] = []
): Partial<Record<keyof NewCompanyForm, string>> {
  const out: Partial<Record<keyof NewCompanyForm, string>> = {};
  const id = f.id.trim();
  if (!id) out.id = 'companies.new.idRequired';
  else if (!COMPANY_ID.test(id) || id === 'main')
    out.id = 'companies.new.idBad';
  if (!countries.length) {
    if (!f.companyName.trim()) out.companyName = 'companies.new.nameRequired';
    if (!f.country.trim()) out.country = 'companies.new.countryRequired';
    return out;
  }
  for (const i of setupIssues(f, countries)) out[i.field] ??= i.key;
  if (out.companyName) out.companyName = 'companies.new.nameRequired';
  if (out.country) out.country = 'companies.new.countryRequired';
  return out;
}

/** What POST /api/companies is sent. */
export function newCompanyBody(
  f: NewCompanyForm,
  countries: SetupCountry[] = []
) {
  if (countries.length) return { id: f.id.trim(), ...setupBody(f) };
  return {
    id: f.id.trim(),
    companyName: f.companyName.trim(),
    country: f.country.trim(),
    ...(f.currency.trim() ? { currency: f.currency.trim() } : {}),
  };
}

/** #64: what each owner action sends besides its own fields (logged). */
export function ownerAct(approverId: string, reason: string) {
  return {
    approverId: approverId.trim(),
    approverKind: 'human' as const,
    reason: reason.trim(),
  };
}

/** #64: a company's name, at most 200 characters (as the server takes it). */
export const COMPANY_NAME_MAX = 200;
export function renameIssue(name: string): string | null {
  const n = name.trim();
  if (!n) return 'companies.rename.required';
  if (n.length > COMPANY_NAME_MAX) return 'companies.rename.tooLong';
  return null;
}

/** #64: what `company_has_pending` names (approved, not yet posted). */
export function pendingWork(details: unknown): {
  approvals: string[];
  batches: string[];
} | null {
  const d = details as { approvals?: unknown; batches?: unknown } | null;
  const ids = (x: unknown) =>
    Array.isArray(x) ? x.map((v) => String(v)).filter(Boolean) : [];
  if (!d || typeof d !== 'object') return null;
  const out = { approvals: ids(d.approvals), batches: ids(d.batches) };
  return out.approvals.length || out.batches.length ? out : null;
}

/**
 * A company id suggested from its name: lowercase ASCII letters and digits,
 * words joined by hyphens, at most 40 (accents dropped: "Công ty Mẫu" →
 * "cong-ty-mau"). The owner may change it.
 */
export function suggestedId(name: string): string {
  const s = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return s === 'main' ? 'main-2' : s;
}

/**
 * #83 P3: a RealTimeX workspace's slug as the server keeps it (letters,
 * digits, `.`, `_`, `-`, at most 100; capitals are taken as small letters).
 */
export const WORKSPACE_SLUG = /^[a-z0-9][a-z0-9._-]{0,99}$/;
export function workspaceSlugIssue(slug: string): string | null {
  const s = slug.trim().toLowerCase();
  if (!s) return 'companies.workspace.slugRequired';
  if (!WORKSPACE_SLUG.test(s)) return 'companies.refused.workspaceSlug';
  return null;
}

/** #83 P3: the workspace refusal's words on the owner's row (an i18n key). */
export const workspaceRefusalKey = (reason: string): string =>
  `companies.workspace.refused.${
    reason === 'workspace_mismatch' || reason === 'workspace_has_company'
      ? reason
      : 'workspace_required'
  }`;

/**
 * lead r113 (S3): a line's words; one from a tied workspace says so (it
 * keeps no company's books), once the tie is over and the line shows.
 */
export const refusalLineKey = (x: { reason: string; tied?: boolean }): string =>
  x.tied && x.reason === 'workspace_has_company'
    ? 'companies.workspace.refused.workspace_tied'
    : workspaceRefusalKey(x.reason);

/**
 * lead r113 (S4-3): the row's "Linked …" words: by the owner, by the
 * agent's first call, or as the only company left set to it when a tie
 * ended (by the owner's Link, by the other company's first call, or, tools
 * r124, by the owner archiving the other company).
 */
export const sinceKey = (
  w: Pick<CompanyWorkspace, 'boundBy' | 'settled' | 'settledByArchiveOf'>,
  /** tools r124: the archived company's name, when the page knows it. */
  archivedName?: string | null
) =>
  w.settled && w.settledByArchiveOf
    ? archivedName
      ? 'companies.workspace.sinceSettled.archive'
      : 'companies.workspace.sinceSettled.archiveUnnamed'
    : w.settled
    ? w.boundBy === 'owner'
      ? 'companies.workspace.sinceSettled.owner'
      : 'companies.workspace.sinceSettled.first_call'
    : w.boundBy === 'owner'
    ? 'companies.workspace.sinceOwner'
    : 'companies.workspace.sinceFirstCall';

/**
 * #83 P4 (S3-4): the refusal came before the company's current link, so
 * the row says so ("Before you linked it:").
 */
export function refusedBeforeLink(
  refusal: Pick<CompanyWorkspaceRefusal, 'lastAt'> | null | undefined,
  workspace: Pick<CompanyWorkspace, 'boundAt'> | null | undefined
): boolean {
  if (!refusal || !workspace) return false;
  const r = Date.parse(refusal.lastAt);
  const l = Date.parse(workspace.boundAt);
  return Number.isFinite(r) && Number.isFinite(l) && r < l;
}

/**
 * #83 P4 (S3-5): the companies Home names to the owner besides its own
 * alert: a further company with a workspace refusal, and any company in a
 * contest (main too: its tie isn't a refusal).
 */
/** A line of the owner's Home about further companies' workspaces. */
export interface AttentionLine {
  /** The row it opens on Companies (a tie's first company). */
  id: string;
  /** The companies it names: their ids, and names where they have one. */
  ids: string[];
  names: string[];
  /** A tie's workspace; null for a refusal. */
  slug: string | null;
  /**
   * `refused`; `refusedBefore` (lead r113 S4-2: every refusal came before
   * its current link, by its first call: the alert stays until dismissed);
   * `contest`, once per tie (S4-1), naming its companies and workspace.
   */
  why: 'refused' | 'refusedBefore' | 'contest';
}

export function workspaceAttention(
  list: readonly ListedCompany[],
  mainId: string
): AttentionLine[] {
  const out: AttentionLine[] = [];
  const nameOf = (id: string) => list.find((x) => x.id === id)?.name || id;
  const ties = new Set<string>();
  for (const c of list) {
    const tie = c.workspaceContest;
    if (tie) {
      if (ties.has(tie.workspaceSlug)) continue;
      ties.add(tie.workspaceSlug);
      const ids = list
        .map((x) => x.id)
        .filter((id) => id === c.id || tie.with.includes(id));
      for (const id of tie.with) if (!ids.includes(id)) ids.push(id);
      out.push({
        id: c.id,
        ids,
        names: ids.map(nameOf),
        slug: tie.workspaceSlug,
        why: 'contest',
      });
    } else if (c.id !== mainId && c.workspaceRefusal)
      out.push({
        id: c.id,
        ids: [c.id],
        names: [nameOf(c.id)],
        slug: null,
        why: refusedBeforeLink(
          { lastAt: latestRefusalAt(c.workspaceRefusal) },
          c.workspace
        )
          ? 'refusedBefore'
          : 'refused',
      });
  }
  return out;
}

/** Names as the language lists them ("A and B", "A và B", "A i B"; or "or"). */
export function listNames(
  names: readonly string[],
  locale: string,
  type: 'conjunction' | 'disjunction' = 'conjunction'
): string {
  // ES2021's Intl.ListFormat; the UI's types are ES2020.
  const LF = (
    Intl as unknown as {
      ListFormat?: new (l: string, o: { style: string; type: string }) => {
        format(x: readonly string[]): string;
      };
    }
  ).ListFormat;
  try {
    if (!LF) return names.join(', ');
    return new LF(locale, { style: 'long', type }).format(names);
  } catch {
    return names.join(', ');
  }
}

/**
 * #83 P3 (Product/UX S2-1): Home's "Open Companies" for a workspace alert
 * lands on that company's row (`?company=<id>`); a value that isn't a
 * company id is ignored.
 */
export function companyFromQuery(q: unknown): string | null {
  const v = Array.isArray(q) ? q[0] : q;
  return typeof v === 'string' && (v === 'main' || COMPANY_ID.test(v))
    ? v
    : null;
}

/**
 * The server's refusals on the Companies page in words (an i18n key), by
 * code: New company (#46) and the owner's actions (#64).
 */
export const COMPANY_REFUSALS: Record<string, string> = {
  owner_only: 'companies.refused.ownerOnly',
  // A company's keys, asked through a web server (with the tunnel and page).
  keys_through_web_server: 'companies.refused.keysThroughWebServer',
  key_release_used: 'companies.refused.releaseUsed',
  company_id: 'companies.refused.id',
  company_exists: 'companies.refused.exists',
  company_fields: 'companies.refused.fields',
  company_limit: 'companies.refused.limit',
  no_data_dir: 'companies.refused.noDataDir',
  approver_token_required: SETUP_REFUSALS.approver_token_required,
  owner_fields: 'companies.refused.ownerFields',
  company_not_found: 'companies.refused.notFound',
  company_archived: 'companies.refused.archived',
  company_not_archived: 'companies.refused.notArchived',
  company_has_pending: 'companies.refused.hasPending',
  company_busy: 'companies.refused.busy',
  main_not_archivable: 'companies.refused.mainNotArchivable',
  main_token_not_shown: 'companies.refused.mainTokenNotShown',
  confirm_required: 'companies.refused.confirmRequired',
  backup_failed: 'companies.refused.backupFailed',
  core_not_ready: 'companies.refused.notReady',
  incomplete: 'companies.refused.incomplete',
  company_token_taken: 'companies.refused.tokenTaken',
  company_token_required: 'companies.refused.tokenRequired',
  company_mismatch: 'companies.refused.mismatch',
  archive_failed: 'companies.refused.archiveFailed',
  // #64 (tools r73): unarchive refuses a company whose tokens another
  // folder also holds (nothing opened).
  duplicate_tokens: 'companies.refused.duplicateTokens',
  // Issue 234: unarchive refuses a folder whose file is a what-if copy.
  whatif_copy: 'companies.refused.whatIfCopy',
  // Issue 359: or whose file needs a later Pacioli.
  newer_file: 'companies.refused.newerFile',
  // Or whose file lacks rows since an update was cut off.
  update_cut_off: 'companies.refused.updateCutOff',
  // #65: a cashier-shaped token that is no live cashier of an open company.
  cashier_token_invalid: 'cashiers.refused.tokenInvalid',
  sign_in_unverified: 'credentials.refused.signInUnverified',
  // Issue 414: an approver's password, before the owner said it is them.
  approver_not_confirmed: 'credentials.refused.notConfirmed',
  owner_sign_in_ended: 'password.refused.ended',
  sign_in_ended: 'password.refused.ended',
  // #83: a company and its RealTimeX workspace. workspace_required and
  // workspace_mismatch answer only an agent's calls, never this page's, but
  // server/companies.ts gives them as a CompanyError, so the words stay
  // (testApprovalUi pins every code the company files give; #83 r121 f).
  workspace_slug: 'companies.refused.workspaceSlug',
  company_bound: 'companies.refused.companyBound',
  workspace_has_company: 'companies.refused.workspaceHasCompany',
  // lead r113 (S3): the owner's Link to a workspace two others are set to.
  workspace_contested: 'companies.refused.workspaceContested',
  company_not_bound: 'companies.refused.companyNotBound',
  workspace_header: 'companies.refused.workspaceHeader',
  workspace_not_saved: 'companies.refused.workspaceNotSaved',
  agent_key_in_env: 'companies.refused.agentKeyInEnv',
  // Issue 376: both keys of a copy anew.
  keys_in_env: 'companies.refused.keysInEnv',
  owner_act_not_recorded: 'companies.refused.ownerActNotRecorded',
  workspace_required: 'companies.refused.workspaceRequired',
  workspace_mismatch: 'companies.refused.workspaceMismatch',
};
