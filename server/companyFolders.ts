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
import BetterSQLite3 from 'better-sqlite3';
import { randomBytes } from 'crypto';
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
  maxOpenCompanies,
  registerCompany,
  resetCompanies,
} from './companies';
import { NewCompanyOptions, openCompanyFyo } from './core';

export const COMPANY_FILE = 'pacioli.books.db';
export const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

let root: string | null = null;

/**
 * Why a folder isn't open:
 * - `incomplete`: no company file, or a token missing or too short;
 * - `company_limit`: the cap (PACIOLI_MAX_OPEN_COMPANIES) was reached;
 * - `open_failed`: its file didn't open (the error is in the log);
 * - `approved_unposted_from_main_signing`: see heldApprovals.
 */
export type BrokenReason =
  | 'incomplete'
  | 'company_limit'
  | 'open_failed'
  | 'approved_unposted_from_main_signing';
const broken = new Map<string, BrokenReason>();

/** `<dataDir>/companies`, or null for an in-memory `main`. */
export function companiesRoot(): string | null {
  return root;
}

function folderOf(id: string): string {
  if (!root)
    throw new CompanyError(
      409,
      'no_data_dir',
      "No further company can be made yet: this installation's own company isn't on a file (it is in memory, or the setup page hasn't made it)"
    );
  return path.join(root, id);
}

function readToken(file: string): string | null {
  try {
    const t = fs.readFileSync(file, 'utf8').trim();
    return t.length >= 24 ? t : null;
  } catch {
    return null;
  }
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
 * #46 (lead tools-task r49 item 2b): while approvals are signed with
 * `main`'s approver token, a further company's file must hold no decided
 * approval that can still be posted. A fresh company has none, and it can't
 * decide one (the posting block). A file that has one was decided in
 * another company, `main` or a copy of its file, and opened here those
 * decisions would verify against `main`'s token. Such a folder is not
 * opened.
 *
 * Read before the file is opened, read-only: an approval that is approved
 * and not consumed, or an unconsumed item of an approved batch. Lapsed or
 * superseded ones count too; the rule is the plain one. Nothing from the
 * file is named.
 */
function heldApprovals(file: string): boolean {
  const db = new BetterSQLite3(file, { readonly: true, fileMustExist: true });
  try {
    const has = (table: string) =>
      !!db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?"
        )
        .get(table);
    const unconsumed = "(consumedAt IS NULL OR consumedAt = '')";
    if (
      has('AgentApproval') &&
      db
        .prepare(
          `SELECT 1 FROM AgentApproval WHERE status = 'approved' AND ${unconsumed} LIMIT 1`
        )
        .get()
    )
      return true;
    return (
      has('AgentApprovalBatch') &&
      has('AgentApprovalBatchItem') &&
      !!db
        .prepare(
          `SELECT 1 FROM AgentApprovalBatchItem i JOIN AgentApprovalBatch b ON b.name = i.batch
           WHERE b.status = 'approved' AND (i.consumedAt IS NULL OR i.consumedAt = '') LIMIT 1`
        )
        .get()
    );
  } finally {
    db.close();
  }
}

/** The further companies' folders, opened (boot). */
export async function openCompanyFolders(dataDir: string): Promise<void> {
  root = path.join(dataDir, 'companies');
  broken.clear();
  if (!fs.existsSync(root)) return;
  for (const id of fs.readdirSync(root).sort()) {
    const dir = path.join(root, id);
    if (
      !COMPANY_ID.test(id) ||
      id === MAIN_COMPANY ||
      !fs.statSync(dir).isDirectory()
    )
      continue;
    if (companyById(id)) continue;
    const approver = readToken(path.join(dir, 'approver.token'));
    const agent = readToken(path.join(dir, 'agent.token'));
    const file = path.join(dir, COMPANY_FILE);
    if (!fs.existsSync(file) || !approver || !agent) {
      broken.set(id, 'incomplete');
      continue;
    }
    if (companies().length >= maxOpenCompanies()) {
      console.error(
        `[pacioli] company ${id} not opened: at most ${maxOpenCompanies()} companies are open (PACIOLI_MAX_OPEN_COMPANIES)`
      );
      broken.set(id, 'company_limit');
      continue;
    }
    try {
      if (heldApprovals(file)) {
        console.error(
          `[pacioli] company ${id} not opened: its file holds approved approvals not yet posted, decided elsewhere while approvals are signed with the installation's own token (approved_unposted_from_main_signing)`
        );
        broken.set(id, 'approved_unposted_from_main_signing');
        continue;
      }
    } catch (e) {
      console.error(`[pacioli] company ${id} not opened:`, e);
      broken.set(id, 'open_failed');
      continue;
    }
    try {
      // Opened in its own company (agent-dev r82): any queued work of its
      // opening lands on its own queue.
      const fyo = await runInCompany(pending(id, approver, agent), () =>
        openCompanyFyo(path.join(dir, COMPANY_FILE))
      );
      registerCompany(contextOf(id, fyo, approver, agent));
    } catch (e) {
      console.error(`[pacioli] company ${id} not opened:`, e);
      broken.set(id, 'open_failed');
    }
  }
}

/** The folders that are not open companies, and why. */
export function brokenCompanies(): { id: string; reason: BrokenReason }[] {
  return [...broken]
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
