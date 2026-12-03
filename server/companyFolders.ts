/**
 * #46 P2: the companies after `main`, one folder each under the data dir:
 *
 *   <dataDir>/companies/<id>/pacioli.books.db, approver.token, agent.token
 *
 * The folder is the registry (no list file). At boot each folder with a
 * company file and both tokens is opened (up to the cap); one missing a
 * piece is listed as broken and never opened. `main` (today's file in the
 * data dir itself) is untouched.
 */
import { createHash, randomBytes } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import {
  CompanyContext,
  MAIN_COMPANY,
  runInCompany,
} from '../agent-tools/companyContext';
import {
  CompanyError,
  companies,
  companyById,
  companyHoldingToken,
  maxOpenCompanies,
  registerCompany,
  resetRefusedTokens,
  resetCompanies,
  setRefusedTokens,
} from './companies';
import { NewCompanyOptions, openCompanyFyo } from './core';

export const COMPANY_FILE = 'pacioli.books.db';
export const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

let root: string | null = null;

/**
 * Why a folder isn't open:
 * - `incomplete`: no company file, or a token missing or too short;
 * - `company_limit`: the cap (PACIOLI_MAX_OPEN_COMPANIES) was reached;
 * - `open_failed`: its file didn't open (the error is in the log).
 *
 * (#46 r49 2b's `approved_unposted_from_main_signing` went in P3: each
 * company's decisions are signed with its own token, so a decision copied
 * from another company's file is refused at posting, APPROVAL_INVALID.)
 */
export type BrokenReason =
  | 'incomplete'
  | 'company_limit'
  | 'open_failed'
  | 'duplicate_tokens';
const broken = new Map<string, BrokenReason>();

/** `<dataDir>/companies`, or null for an in-memory `main`. */
export function companiesRoot(): string | null {
  return root;
}

/**
 * #64: an archived company's folder holds this marker (0600):
 * `{archivedAt, by, reason, name}`. Such a folder is never opened; its
 * file, tokens and backups stay as they are.
 */
export const ARCHIVED_FILE = 'archived.json';
export interface ArchivedCompany {
  id: string;
  name: string | null;
  archivedAt: string;
}
const archived = new Map<string, ArchivedCompany>();

/** The archived companies, by id. */
export function archivedCompanies(): ArchivedCompany[] {
  return [...archived.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}

export function isArchived(id: string): boolean {
  return archived.has(id);
}

/** For companyArchive.ts: record (or forget) one as archived. */
export function setArchived(
  entry: ArchivedCompany | { id: string; forget: true }
): void {
  if ('forget' in entry) archived.delete(entry.id);
  else archived.set(entry.id, entry);
}

/** A company's two token files, read as at boot (null when unusable). */
export function readCompanyTokens(id: string): {
  approver: string | null;
  agent: string | null;
} {
  const dir = folderOf(id);
  return {
    approver: readToken(path.join(dir, 'approver.token')),
    agent: readToken(path.join(dir, 'agent.token')),
  };
}

export function folderOf(id: string): string {
  if (!root)
    throw new CompanyError(
      409,
      'no_data_dir',
      "No further company can be made yet: this installation's own company isn't on a file (it is in memory, or the setup page hasn't made it)"
    );
  return path.join(root, id);
}

/** A token file's text, whatever its length (to refuse it); null if none. */
function readAnyToken(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

/** A token long enough to use (24 characters or more); null if not. */
const usable = (t: string | null): string | null =>
  t && t.length >= 24 ? t : null;

function readToken(file: string): string | null {
  return usable(readAnyToken(file));
}

function contextOf(
  id: string,
  fyo: Fyo,
  approver: string,
  agent: string
): CompanyContext {
  return {
    id,
    fyo: () => fyo,
    approverToken: () => approver,
    agentToken: () => agent,
  };
}

/** A company being opened: its context before its Fyo is ready. */
const pending = (
  id: string,
  approver: string,
  agent: string
): CompanyContext => ({
  id,
  fyo: () => null,
  approverToken: () => approver,
  agentToken: () => agent,
});

/**
 * lead r71: a folder whose token is an open company's (a copy of main's
 * token files, say) is named in the log, with that company, never the
 * token.
 */
function logHeldToken(id: string, tokens: (string | null)[]): void {
  for (const token of tokens) {
    const holder = companyHoldingToken(token);
    if (holder) {
      console.error(
        `[pacioli] company ${id} not opened: it holds company ${holder}'s token`
      );
      return;
    }
  }
}

/**
 * verifier-2 r58: the folders, among `ids`, that share a token with another
 * folder holding a company file (a copied folder), whatever their order or
 * the open-company limit. Read before anything opens, so no copy can take a
 * company's tokens by sorting first or by the limit falling between them.
 * A folder without a company file never opens, so it doesn't count (it is
 * incomplete, and the real company still answers). Archived folders count
 * (a copy of an archived company is a duplicate), and stay archived.
 *
 * agent-dev r107 (lead r73): the open companies' tokens (main's, at boot)
 * count too, so a copy of an open company is a duplicate and is never
 * opened; the open company itself is never marked. Gives each duplicate
 * folder the others holding its tokens.
 */
function duplicateFolders(ids: string[]): Map<string, string[]> {
  const byToken = new Map<string, string[]>();
  const add = (holder: string, token: string | null | undefined) => {
    if (!token) return;
    const key = createHash('sha256').update(token).digest('hex');
    const holders = byToken.get(key) ?? [];
    if (!holders.includes(holder)) holders.push(holder);
    byToken.set(key, holders);
  };
  const open = new Set<string>();
  for (const c of companies()) {
    open.add(c.id);
    add(c.id, c.approverToken());
    add(c.id, c.agentToken());
  }
  for (const id of ids) {
    if (open.has(id)) continue;
    const dir = path.join(root as string, id);
    if (!fs.existsSync(path.join(dir, COMPANY_FILE))) continue;
    for (const name of ['approver.token', 'agent.token'])
      add(id, readAnyToken(path.join(dir, name)));
  }
  const duplicates = new Map<string, string[]>();
  for (const holders of byToken.values()) {
    if (holders.length < 2) continue;
    for (const id of holders) {
      if (open.has(id)) continue;
      const others = new Set(duplicates.get(id) ?? []);
      holders.filter((h) => h !== id).forEach((h) => others.add(h));
      duplicates.set(id, [...others].sort());
    }
  }
  return duplicates;
}

/** The folders under companies/ that may be a further company (boot's). */
function companyFolderIds(dataRoot: string): string[] {
  if (!fs.existsSync(dataRoot)) return [];
  return fs
    .readdirSync(dataRoot)
    .sort()
    .filter(
      (id) =>
        COMPANY_ID.test(id) &&
        id !== MAIN_COMPANY &&
        fs.statSync(path.join(dataRoot, id)).isDirectory() &&
        !companyById(id)
    );
}

/**
 * agent-dev r107 (lead r73): the other folders (or open companies) holding
 * one of `id`'s tokens, as the boot's pre-scan finds them; empty if none.
 * Unarchive asks it first: while folders share a token, none of them opens.
 */
export function foldersSharingTokens(id: string): string[] {
  if (!root) return [];
  const ids = companyFolderIds(root);
  if (!ids.includes(id)) ids.push(id);
  return duplicateFolders(ids).get(id) ?? [];
}

/**
 * For tests (lead r82): awaited before each further company's file opens at
 * boot, so a spec can hold the window while the companies open.
 */
let beforeFolderOpens: ((id: string) => Promise<void>) | null = null;
export function setBeforeFolderOpens(
  hook: ((id: string) => Promise<void>) | null
): void {
  beforeFolderOpens = hook;
}

/** The further companies' folders, opened (boot). */
export async function openCompanyFolders(dataDir: string): Promise<void> {
  root = path.join(dataDir, 'companies');
  broken.clear();
  archived.clear();
  resetRefusedTokens();
  if (!fs.existsSync(root)) return;
  const dataRoot = root;
  const ids = companyFolderIds(dataRoot);
  const duplicates = duplicateFolders(ids);
  const groups = new Set<string>();
  for (const [id, others] of duplicates)
    if (!others.some((o) => companyById(o)))
      groups.add([id, ...others].sort().join(', '));
  for (const group of groups)
    console.error(
      `[pacioli] companies ${group} hold the same token: none of them is opened (move all but one aside)`
    );
  for (const id of ids) {
    const dir = path.join(dataRoot, id);
    // Each token file read once (agent-dev r107): any length, to refuse it;
    // 24 characters or more, to open with it.
    const anyApprover = readAnyToken(path.join(dir, 'approver.token'));
    const anyAgent = readAnyToken(path.join(dir, 'agent.token'));
    const approver = usable(anyApprover);
    const agent = usable(anyAgent);
    const marker = path.join(dir, ARCHIVED_FILE);
    if (fs.existsSync(marker)) {
      // #64: archived: listed, never opened; its tokens are refused.
      let saved: Partial<ArchivedCompany> = {};
      try {
        saved = JSON.parse(
          fs.readFileSync(marker, 'utf8')
        ) as Partial<ArchivedCompany>;
      } catch {
        // an unreadable marker still means archived
      }
      archived.set(id, {
        id,
        name: typeof saved.name === 'string' ? saved.name : null,
        archivedAt:
          typeof saved.archivedAt === 'string' ? saved.archivedAt : '',
      });
      // Any length, as the other branches (agent-dev r107).
      setRefusedTokens(id, [anyApprover, anyAgent]);
      continue;
    }
    if (duplicates.has(id)) {
      // verifier-2 r58: one company's tokens in several folders: none of
      // them opens, and the tokens are refused (the log named the group).
      // A copy of an open company's (main's) is never opened either
      // (agent-dev r107): the log names the company it copies.
      broken.set(id, 'duplicate_tokens');
      logHeldToken(id, [anyApprover, anyAgent]);
      setRefusedTokens(id, [anyApprover, anyAgent]);
      continue;
    }
    const file = path.join(dir, COMPANY_FILE);
    // agent-dev r100 (gap A): a folder read but not opened has its tokens
    // refused, as an archived one's, so they never reach main's books.
    if (!fs.existsSync(file) || !approver || !agent) {
      broken.set(id, 'incomplete');
      logHeldToken(id, [anyApprover, anyAgent]);
      // Too short to use, still a credential someone holds: refused too.
      setRefusedTokens(id, [anyApprover, anyAgent]);
      continue;
    }
    if (companies().length >= maxOpenCompanies()) {
      console.error(
        `[pacioli] company ${id} not opened: at most ${maxOpenCompanies()} companies are open (PACIOLI_MAX_OPEN_COMPANIES)`
      );
      broken.set(id, 'company_limit');
      logHeldToken(id, [approver, agent]);
      setRefusedTokens(id, [approver, agent]);
      continue;
    }
    try {
      await beforeFolderOpens?.(id);
      await openCompanyFolder(id, approver, agent);
    } catch (e) {
      console.error(`[pacioli] company ${id} not opened:`, e);
      broken.set(id, 'open_failed');
      logHeldToken(id, [approver, agent]);
      setRefusedTokens(id, [approver, agent]);
    }
  }
}

/**
 * Opens one company's folder and registers it. Opened in its own company
 * (agent-dev r82): any queued work of its opening lands on its own queue.
 */
export async function openCompanyFolder(
  id: string,
  approver: string,
  agent: string
): Promise<Fyo> {
  const fyo = await runInCompany(pending(id, approver, agent), () =>
    openCompanyFyo(path.join(folderOf(id), COMPANY_FILE))
  );
  try {
    registerCompany(contextOf(id, fyo, approver, agent));
  } catch (e) {
    // lead r71: refused (company_token_taken, company_limit): the file it
    // opened is closed again, not left open.
    await fyo.close();
    throw e;
  }
  return fyo;
}

/** The folders that are not open companies, and why. */
export function brokenCompanies(): { id: string; reason: BrokenReason }[] {
  // verifier-2 r61 note 1 (lead r74): a folder moved aside since the boot
  // (a copy, before an unarchive) is no longer listed. Its tokens stay
  // refused until a restart: only the list changes.
  const dataRoot = root;
  return [...broken]
    .filter(([id]) => !dataRoot || fs.existsSync(path.join(dataRoot, id)))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, reason]) => ({ id, reason }));
}

/** A fresh token: 32 random bytes, hex. */
const freshToken = () => randomBytes(32).toString('hex');

/**
 * Makes a further company: its folder (0700), its two tokens (0600, made
 * once), its company file, then opens it. The tokens are returned once for
 * the Human (the approver token to approve with; the agent token to give
 * that company's agent). Anything half made is left as a broken folder,
 * never registered.
 */
export async function createCompanyFolder(
  id: string,
  newCompany: NewCompanyOptions
): Promise<{
  id: string;
  fyo: Fyo;
  approverToken: string;
  agentToken: string;
}> {
  if (!COMPANY_ID.test(id) || id === MAIN_COMPANY)
    throw new CompanyError(
      400,
      'company_id',
      'id: lowercase letters, digits and hyphens, at most 40, not "main"'
    );
  const dir = folderOf(id);
  if (fs.existsSync(dir) || companyById(id))
    throw new CompanyError(
      409,
      'company_exists',
      `Company ${id} exists already`
    );
  if (companies().length >= maxOpenCompanies())
    throw new CompanyError(
      503,
      'company_limit',
      `At most ${maxOpenCompanies()} companies are open at once (PACIOLI_MAX_OPEN_COMPANIES)`
    );
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const approverToken = freshToken();
  const agentToken = freshToken();
  fs.writeFileSync(path.join(dir, 'approver.token'), `${approverToken}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  fs.writeFileSync(path.join(dir, 'agent.token'), `${agentToken}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  try {
    const fyo = await runInCompany(pending(id, approverToken, agentToken), () =>
      openCompanyFyo(path.join(dir, COMPANY_FILE), newCompany)
    );
    registerCompany(contextOf(id, fyo, approverToken, agentToken));
    return { id, fyo, approverToken, agentToken };
  } catch (e) {
    broken.set(id, 'open_failed');
    throw e;
  }
}

/** For tests: forget the root and the broken list. */
export function resetCompanyFolders(): void {
  root = null;
  broken.clear();
  archived.clear();
  resetRefusedTokens();
}

/** Closes the further companies' files and forgets them (server close). */
export async function closeCompanyFolders(): Promise<void> {
  for (const c of companies()) {
    if (c.id === MAIN_COMPANY) continue;
    const fyo = c.fyo();
    if (fyo?.db.isConnected) await fyo.close();
  }
  resetCompanies();
  resetCompanyFolders();
}
