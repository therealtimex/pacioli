/**
 * #46 P1 (lead tools-task r43/r44): the companies this installation serves.
 *
 * P1 registers only `main`, today's company, with today's sources: the core's
 * one Fyo and the env tokens. So one company behaves exactly as before.
 * P2 adds further companies (`<dataDir>/companies/<id>/`), each with its own
 * Fyo and tokens.
 *
 * The cap: at most `PACIOLI_MAX_OPEN_COMPANIES` (default 10) companies are
 * open. Opening one more is refused (503 `company_limit`); an open company is
 * never closed to make room. So a company with an unfinished till session or
 * batch, or a write waiting in its queue, is never closed under them.
 */
import { createHash, timingSafeEqual } from 'crypto';
import http from 'http';
import type { Fyo } from 'fyo';
import path from 'path';
import {
  CompanyContext,
  currentCompany,
  MAIN_COMPANY,
  runInCompany,
  setCompanyCounter,
  setCompanyLister,
} from '../agent-tools/companyContext';
import {
  isCashierShaped,
  liveCashierOf,
  loadCashiers,
} from '../agent-tools/cashierCredential';
import {
  SIGN_IN_UNVERIFIED_WORDS,
  foundSignIn,
  notConfirmedWords,
  loadPersonCredentials,
  personShapeOf,
} from '../agent-tools/personCredential';
import {
  BROWSER_ENDED_WORDS,
  OWNER_SIGN_IN_ENDED_WORDS,
} from '../agent-tools/ownerPassword';
import {
  isOwnerBrowserShaped,
  loadUsers,
  ownerBrowserOf,
  wasBrowserKey,
} from '../agent-tools/signInUsers';
import { getFyo, isCoreReady } from './core';
import { WhatIfFileError } from '../agent-tools/whatif/check';
import { CutUpdateError } from '../backend/database/cutUpdate';
import { NewerFileError } from '../backend/database/neededVersion';
import {
  bindingOf,
  bindWorkspace,
  companyBoundTo,
  workspaceContest,
  workspaceSlugOf,
} from './workspaceBinding';
import { installWhatIfOpener } from './whatif/install';

/**
 * #68 (lead r85): why `company_token_required` was answered, for the
 * owner's record of refused agent calls (server/agentRefusals.ts). Never
 * sent: the router answers with the status, code and message only.
 * `companyId` is the refused folder whose token it was (archived, or read at
 * boot and not opened).
 */
export type TokenRefusal =
  | { kind: 'no_key' }
  | { kind: 'unknown_key' }
  | { kind: 'refused_company'; companyId: string };

/** #83: a workspace refusal, for the company's record; never sent. */
export type WorkspaceRefusal = {
  companyId: string;
  reason: 'workspace_required' | 'workspace_mismatch' | 'workspace_has_company';
  /** #83 3d: for the owner's record only, never in the answer. */
  workspaceSlug: string | null;
  heldBy: string | null;
  /** lead r113 (S3): from a workspace two folders are set to (a tie). */
  tied: boolean;
};

export class CompanyError extends Error {
  /** #68: set on `company_token_required` only; never in an answer. */
  refusal?: TokenRefusal;
  /** #83: set on the three workspace refusals only; never in an answer. */
  workspaceRefusal?: WorkspaceRefusal;

  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'CompanyError';
  }
}

const main: CompanyContext = {
  id: MAIN_COMPANY,
  fyo: () => (isCoreReady() ? getFyo() : null),
  approverToken: () => process.env.PACIOLI_APPROVER_TOKEN,
  agentToken: () => process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

const registry = new Map<string, CompanyContext>([[MAIN_COMPANY, main]]);
setCompanyCounter(() => registry.size);
// #87: the approval core tells another open company's key from an earlier one.
setCompanyLister(() => [...registry.values()]);
// Issue 234 round 2: and the opener of a company's what-if copies.
installWhatIfOpener();

/**
 * PACIOLI_MAX_OPEN_COMPANIES: a whole number of at least 1; anything else
 * (unset, 0, negative, not a number) means the default, 10 (agent-dev r82).
 */
export function maxOpenCompanies(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.PACIOLI_MAX_OPEN_COMPANIES ?? '');
  return Number.isInteger(n) && n >= 1 ? n : 10;
}

/** `main`: today's company, the installation owner's. */
export function mainCompany(): CompanyContext {
  return main;
}

/**
 * Issue 234 (RFC 10 §8 C7, lead): main's file was refused at start as a
 * what-if copy. The server runs on with main not open: the other companies
 * open, the owner's company list names main's refusal (file, reason,
 * evidence, way out), and main's routes answer 409 `whatif_copy` with it.
 * Issue 359: the same for a file that needs a later Pacioli, `newer_file`.
 * And for one that lacks rows since an update was cut off, `update_cut_off`.
 */
export type RefusedFile = WhatIfFileError | NewerFileError | CutUpdateError;
export const isRefusedFile = (e: unknown): e is RefusedFile =>
  e instanceof WhatIfFileError ||
  e instanceof NewerFileError ||
  e instanceof CutUpdateError;
let mainRefused: RefusedFile | null = null;

export function mainRefusal(): RefusedFile | null {
  return mainRefused;
}

export function setMainRefusal(refusal: RefusedFile | null): void {
  mainRefused = refusal;
}

/**
 * What /health tells anybody of main's refusal: no path or evidence without
 * a token, the reason only, and (issue 387, v0.4.59) for a file that needs
 * a later Pacioli, the version it asks for, so sign-in can name it.
 */
export function refusalShown(refused: RefusedFile): {
  code: RefusedFile['shownAs'];
  reason: RefusedFile['reason'];
  needs?: string;
} {
  return {
    code: refused.shownAs,
    reason: refused.reason,
    ...needsOf(refused),
  };
}

/** What the owner's company list tells of a refused file. */
export function toldToOwner(refused: RefusedFile) {
  const cut = refused instanceof CutUpdateError ? refused : null;
  return {
    message: refused.message,
    ...needsOf(refused),
    ...(cut && {
      cut: {
        table: cut.table,
        rows: cut.rows,
        missing: cut.missing,
        backup: cut.backup && {
          file: path.basename(cut.backup.file),
          rows: cut.backup.rows,
        },
      },
    }),
  };
}

/** Issue 387: `{ needs }` for a file that needs a later Pacioli, else `{}`. */
export function needsOf(refused: RefusedFile | null): { needs?: string } {
  return refused && 'needs' in refused ? { needs: refused.needs } : {};
}

/**
 * lead r82 (#46): the companies are opening: main, then the folders beside
 * it, at boot or after the setup page. Until every folder has opened or
 * been refused, only main is registered, so a further company's token
 * would be taken as main's and /health would name main. While this is
 * true, /health names no company and every company route answers 503
 * `core_not_ready`.
 */
let opening = 0;

export function companiesOpening(): boolean {
  return opening > 0;
}

/** Runs `open` (main's file, then the folders) as the companies opening. */
export async function whileCompaniesOpen<T>(
  open: () => Promise<T>
): Promise<T> {
  opening++;
  try {
    return await open();
  } finally {
    opening--;
  }
}

/** The companies registered (open), `main` first. */
export function companies(): CompanyContext[] {
  return [...registry.values()];
}

export function companyById(id: string): CompanyContext | undefined {
  return registry.get(id);
}

/**
 * Registers a further company (P2 opens them through this). Refused at the
 * cap; an open company is never closed to make room.
 */
export function registerCompany(company: CompanyContext): void {
  if (registry.has(company.id)) {
    throw new CompanyError(
      409,
      'company_exists',
      `Company ${company.id} is already open`
    );
  }
  // No token of the new company may be another company's (verifier-2 r44
  // note 3): a token resolves to exactly one company.
  const fresh = [company.approverToken(), company.agentToken()];
  for (const other of registry.values())
    for (const t of fresh)
      if (t && (same(other.approverToken(), t) || same(other.agentToken(), t)))
        throw new CompanyError(
          409,
          'company_token_taken',
          `A token of company ${company.id} is already another company's; each company has its own`
        );
  if (fresh[0] && fresh[1] && same(fresh[0], fresh[1]))
    throw new CompanyError(
      409,
      'company_token_taken',
      `Company ${company.id}'s approver and agent tokens must differ`
    );
  if (registry.size >= maxOpenCompanies()) {
    throw new CompanyError(
      503,
      'company_limit',
      `At most ${maxOpenCompanies()} companies are open at once (PACIOLI_MAX_OPEN_COMPANIES); none is closed to make room`
    );
  }
  registry.set(company.id, company);
}

/** For tests: back to `main` only. */
export function resetCompanies(): void {
  for (const id of [...registry.keys()])
    if (id !== MAIN_COMPANY) registry.delete(id);
}

/**
 * #64: takes a further company out of the registry (archive). Its requests
 * are then refused like any unknown token's; `main` is never taken out.
 */
export function unregisterCompany(id: string): CompanyContext | undefined {
  if (id === MAIN_COMPANY) return undefined;
  const company = registry.get(id);
  registry.delete(id);
  return company;
}

const digest = (s: string) => createHash('sha256').update(s).digest();
function same(a: string | undefined, b: string): boolean {
  if (!a) return false;
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * #64 (plan finding B; agent-dev r100's gap A): the SHA-256 digests of the
 * tokens of every further company Pacioli knows but hasn't open: archived,
 * or read at boot and not opened (incomplete, over the limit, failed to
 * open). Such a token is refused (401) whatever the number of open
 * companies: with only `main` left, a request would otherwise be taken as
 * `main`'s, and that company's agent would work in `main`'s books.
 */
const refusedTokens = new Map<string, Buffer[]>();

export function setRefusedTokens(
  id: string,
  tokens: (string | null | undefined)[]
): void {
  refusedTokens.set(
    id,
    tokens
      .filter((t): t is string => !!t && !!t.trim())
      .map((t) => digest(t.trim()))
  );
}

export function clearRefusedTokens(id: string): void {
  refusedTokens.delete(id);
}

/** For tests and close: no refused tokens. */
export function resetRefusedTokens(): void {
  refusedTokens.clear();
}

/**
 * The refused company whose token `token` is, if any (every digest
 * compared, whatever matched: #68 keeps the folder's id for the owner).
 */
function refusedTokenOwner(token: string): string | null {
  const d = digest(token);
  let hit: string | null = null;
  for (const [id, list] of refusedTokens)
    for (const a of list) if (timingSafeEqual(a, d)) hit = id;
  return hit;
}

/**
 * #65: before a cashier-shaped bearer is resolved, every open company's
 * cashiers are read (once per company file), so the lookup below is
 * complete. Other bearers never match a cashier, so they skip this.
 */
export async function readCashiersFor(
  req: http.IncomingMessage
): Promise<void> {
  const given = bearer(req);
  // #95: a named approver's or a viewer's sign-in the same way.
  const person = personShapeOf(given);
  // Issue 414: and the browser that the owner signed in to with a password.
  const owner = isOwnerBrowserShaped(given);
  if (!isCashierShaped(given) && !person && !owner) return;
  await Promise.all(
    companies().map(async (c) => {
      const fyo = c.fyo();
      // Not read (the file still opening, or failing): its cashiers don't
      // match, so their sign-ins are refused: closed, not open.
      if (!fyo) return;
      // Issue 414: a person's browser has a key of their long key's shape.
      await runInCompany(c, () => loadUsers(fyo)).catch(() => undefined);
      if (owner) return;
      if (person) await loadPersonCredentials(fyo).catch(() => undefined);
      else await loadCashiers(fyo).catch(() => undefined);
    })
  );
}

function bearer(req: http.IncomingMessage): string | null {
  const h = req.headers.authorization;
  const m = typeof h === 'string' ? /^Bearer\s+(.+)$/i.exec(h.trim()) : null;
  return m ? m[1].trim() : null;
}

/**
 * lead r71: the open company whose approver or agent token `token` is, if
 * any (for the boot log, never the token itself).
 */
export function companyHoldingToken(token: string | null): string | null {
  if (!token) return null;
  for (const c of companies())
    if (same(c.approverToken(), token) || same(c.agentToken(), token))
      return c.id;
  return null;
}

/** Whether `token` is an open company's agent key (compared in constant time). */
export function isAgentKey(token: string | null): boolean {
  if (!token) return false;
  let found = false;
  for (const c of companies()) if (same(c.agentToken(), token)) found = true;
  return found;
}

function tokenRequired(refusal: TokenRefusal): CompanyError {
  const e = new CompanyError(
    401,
    'company_token_required',
    "This installation keeps several companies: use the company's own token"
  );
  e.refusal = refusal;
  return e;
}

/**
 * The company a request is for, from its token. With one company it is
 * always `main`, whatever the token: the routes' own auth then refuses a
 * wrong one exactly as before. With several, the Bearer must be one
 * company's approver or agent token (compared over all of them, in constant
 * time), and a request without one is refused rather than taken as `main`.
 * `X-Pacioli-Company`, if sent, must name that same company.
 */
export function resolveCompany(
  req: http.IncomingMessage,
  // #83 (core-dev r87 note 1): the agent tools' routes. The workspace is
  // checked (and bound) there only: elsewhere the agent key reaches nothing
  // (the view and approver routes refuse it), so a keyed call there neither
  // binds nor is refused for its workspace.
  { agentSurface = false }: { agentSurface?: boolean } = {}
): CompanyContext {
  const all = companies();
  const given = bearer(req);
  // Both checks run before either is read (lead r68 item 3): the refused
  // set (#64: archived companies, folders read but not opened) and every
  // open company's tokens (verifier-2 r44 note 3; both of a company's,
  // agent-dev r85 note 1). So the time tells neither which company matched,
  // nor which kind of token, nor whether a token once worked.
  const refusedBy = given ? refusedTokenOwner(given) : null;
  const refused = refusedBy !== null;
  // #83: whose agent key it is, from these same compares (no extra one:
  // the count stays the same whatever matched, lead r68 item 3).
  let agentKeyOf: string | null = null;
  const hits = given
    ? all.map((c) => {
        const approver = same(c.approverToken(), given);
        const agent = same(c.agentToken(), given);
        if (agent) agentKeyOf = c.id;
        return approver || agent;
      })
    : [];
  // #64: a refused company's token is refused like an unknown one with
  // several companies, and also with only main left (never taken as main's).
  // agent-dev r102: a refused digest never refuses an open company's own
  // token (a folder holding a copy of main's token files would otherwise
  // lock main out). Both are computed above, so the time is the same.
  if (refused && !hits.includes(true))
    throw tokenRequired({ kind: 'refused_company', companyId: refusedBy });
  // #65 (plan-65 B): a cashier-shaped bearer is a live cashier of one open
  // company (every company's cashiers compared), or refused, whatever the
  // company count: never taken as main's.
  const cashierHits = isCashierShaped(given)
    ? all.map((c) =>
        runInCompany(
          c,
          () => liveCashierOf(c.fyo(), given, c.approverToken()?.trim()) !== null
        )
      )
    : null;
  // #95 (plan-95 §2): a named approver's or a viewer's bearer, the same:
  // a live credential of one open company, or refused.
  const personShape = personShapeOf(given);
  const personHits = personShape
    ? all.map((c) =>
        runInCompany(c, () =>
          foundSignIn(c.fyo(), given, c.approverToken()?.trim())
        )
      )
    : null;
  /** Issue 414: it was a browser's key, so signing in again is enough. */
  const assertNotBrowser = () => {
    if (all.some((c) => wasBrowserKey(c.fyo(), given)))
      throw new CompanyError(401, 'sign_in_ended', BROWSER_ENDED_WORDS);
  };
  let company: CompanyContext | undefined;
  if (isOwnerBrowserShaped(given)) {
    // Issue 414: the same for the owner's browser, compared in every company.
    const hits = all.map((c) =>
      runInCompany(c, () =>
        ownerBrowserOf(c.fyo(), given, c.approverToken()?.trim())
      )
    );
    company = all[hits.findIndex((hit) => hit !== null)];
    if (!company)
      throw new CompanyError(
        401,
        'owner_sign_in_ended',
        OWNER_SIGN_IN_ENDED_WORDS
      );
  } else if (personHits) {
    const at = personHits.findIndex((hit) => hit?.isSigned);
    company = all[at];
    // Issue 414: of this company, but the owner hasn't said yet that it is them.
    const waiting = personHits[at]?.waiting;
    if (waiting)
      throw new CompanyError(
        403,
        'approver_not_confirmed',
        notConfirmedWords(waiting)
      );
    // Issue 365: known, but the owner's key didn't sign it.
    if (!company && personHits.some((hit) => hit))
      throw new CompanyError(
        401,
        'sign_in_unverified',
        SIGN_IN_UNVERIFIED_WORDS
      );
    if (!company) assertNotBrowser();
    if (!company)
      throw new CompanyError(
        401,
        personShape === 'viewer'
          ? 'viewer_token_invalid'
          : 'approver_token_invalid',
        personShape === 'viewer'
          ? "This viewer sign-in was revoked or isn't known: ask the owner for a new one"
          : "This approver sign-in was revoked or isn't known: ask the owner for a new one"
      );
  } else if (cashierHits) {
    company = all[cashierHits.indexOf(true)];
    if (!company) assertNotBrowser();
    if (!company)
      throw new CompanyError(
        401,
        'cashier_token_invalid',
        "This cashier sign-in was revoked or isn't known: ask the approver for a new one"
      );
  } else if (all.length === 1) {
    company = all[0];
  } else {
    company = all[hits.indexOf(true)];
    if (!company)
      throw tokenRequired(given ? { kind: 'unknown_key' } : { kind: 'no_key' });
  }
  const named = req.headers['x-pacioli-company'];
  if (typeof named === 'string' && named.trim() !== company.id)
    throw new CompanyError(
      403,
      'company_mismatch',
      "X-Pacioli-Company doesn't name the company this token is for"
    );
  // #83: only the company's agent key is held to its workspace. The
  // approver's pages, a cashier's till and a call without the key (loopback
  // with one company and no cashiers, as before) are unchanged.
  if (agentSurface && !cashierHits && !personHits && agentKeyOf === company.id)
    checkWorkspace(company.id, req.headers['x-pacioli-workspace']);
  return company;
}

const WORKSPACE_WORDS = {
  workspace_required:
    "This company's books are kept by one RealTimeX workspace: every call with its agent key sends X-Pacioli-Workspace with that workspace's slug. Stop and tell the Human; Companies in Pacioli shows which workspace keeps them.",
  workspace_mismatch:
    "This company's books are kept by another RealTimeX workspace, so this one can't use them. Stop and tell the Human; Companies in Pacioli shows which workspace keeps them.",
  workspace_has_company:
    "This RealTimeX workspace already keeps another company's books, and a workspace keeps one company's. Stop and tell the Human.",
} as const;

/**
 * lead r113 (S3): the agent's words for a call from a tied workspace (the
 * code stays workspace_has_company): that workspace keeps no company yet.
 */
const TIED_WORDS =
  'Two companies in Pacioli are set to this RealTimeX workspace, so Pacioli refuses its calls until the owner links one of them. Stop and tell the Human; Companies in Pacioli shows both.';

function workspaceRefused(
  companyId: string,
  reason: WorkspaceRefusal['reason'],
  workspaceSlug: string | null = null,
  heldBy: string | null = null,
  tied = false
): CompanyError {
  const e = new CompanyError(
    403,
    reason,
    tied ? TIED_WORDS : WORKSPACE_WORDS[reason]
  );
  e.workspaceRefusal = { companyId, reason, workspaceSlug, heldBy, tied };
  return e;
}

/**
 * #83 (lead r101, plan §2): an agent-key call and its workspace.
 *
 * | the company is | the call names | answer |
 * |---|---|---|
 * | unbound | no workspace | as before |
 * | unbound | W, bound to none | binds to W (the first call), answered |
 * | unbound | W, another company's | 403 workspace_has_company |
 * | unbound | W, contested (two folders, one time) | 403 workspace_has_company |
 * | bound to W | W | answered, nothing written |
 * | bound to W | V | 403 workspace_mismatch |
 * | bound to W | no workspace | 403 workspace_required |
 *
 * A header that isn't a slug is 400 `workspace_header`, binding nothing.
 * Synchronous (the file too), so of two first calls one binds and the
 * other sees it.
 */
function checkWorkspace(companyId: string, header: unknown): void {
  const sent = typeof header === 'string' && header.trim() !== '';
  const slug = sent ? workspaceSlugOf(header) : null;
  if (sent && !slug)
    throw new CompanyError(
      400,
      'workspace_header',
      'X-Pacioli-Workspace: the workspace slug (letters, digits, ".", "_" and "-", at most 100)'
    );
  const bound = bindingOf(companyId);
  if (bound) {
    if (!slug) throw workspaceRefused(companyId, 'workspace_required');
    if (slug !== bound.workspaceSlug)
      throw workspaceRefused(companyId, 'workspace_mismatch', slug);
    return;
  }
  if (!slug) return;
  const holder = companyBoundTo(slug);
  if (holder !== null && holder !== companyId)
    throw workspaceRefused(companyId, 'workspace_has_company', slug, holder);
  // #83 P4 (verifier r79 note 1): two folders name it from the same time;
  // the owner links one, a call links neither.
  const contest = workspaceContest(slug);
  if (contest)
    throw workspaceRefused(
      companyId,
      'workspace_has_company',
      slug,
      contest.find((x) => x !== companyId) ?? null,
      true
    );
  try {
    bindWorkspace(companyId, slug, 'first_call');
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] company ${companyId} could not be bound to its workspace: ${
        (e as Error).message
      }`
    );
    throw new CompanyError(
      503,
      'workspace_not_saved',
      "Pacioli couldn't record this workspace for the company; retry shortly"
    );
  }
  // eslint-disable-next-line no-console
  console.log(
    `[pacioli] company ${companyId} bound to workspace ${slug} by its agent's first call`
  );
}

/** The Fyo of the request's company (`main`'s outside a request). */
export function companyFyo(): Fyo | null {
  return (currentCompany() ?? main).fyo();
}

/** The refusal of the request's company's file, if it is main's (issue 234). */
export function companyRefusal(): RefusedFile | null {
  return (currentCompany() ?? main).id === MAIN_COMPANY ? mainRefused : null;
}
