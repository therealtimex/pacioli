/**
 * Issue 234 (round 1, RFC research/advisory/10 §4 I5, §5): one what-if
 * copy's file, built in its folder.
 *
 * 1. `VACUUM INTO` a temporary file in the copy's folder, from a second,
 *    read-only connection to the books (the caller holds the company's
 *    write queue, so no write of this process is half done; SQLite gives
 *    the copy as of one committed state in any case).
 * 2. In a raw connection to the temporary file, in one transaction: the
 *    integrity check, the marker table and its one row, and the scrub
 *    (below).
 * 3. Mode 0600, then renamed to `whatif.db`: a copy without its marker
 *    never exists under that name.
 *
 * Any failure removes the temporary file; the books are only read.
 *
 * The scrub: a copy can't act for the company.
 * - Issue 414: users who sign in with a password, and their browsers
 *   (SignInUser, SignInBrowser): removed.
 * - Named approvers' and viewers' sign-ins (ApproverCredential) and
 *   cashiers' (TillCashier): digest emptied (no token hashes to '') and
 *   revoked (WHATIF_COPY), the
 *   rows kept so what links to them still reads; CredentialRead emptied.
 * - Passkeys (issue 360), what waits for one, and where they sign: removed.
 *   So are the actions that are links of their chain (a new code, a revoke, a
 *   settled fork): alone they would read as a chain that was damaged. Any
 *   other action stays, without what a passkey signed. So does every decision,
 *   without the passkey's signature; which passkey and what it signed stay,
 *   as the approver key signed them too, and so the decision still checks. It
 *   proves nothing here: a copy never posts on a passkey's decision.
 * - E-invoicing (VN, #114) unset: provider, environment, template, series
 *   and the start date. SG InvoiceNow prepares files and sends nothing, so
 *   the Peppol id stays.
 * - Each approval or batch that could still post (pending, or approved with
 *   something unused) gets an approval event `lapsed`, code WHATIF_COPY.
 *   Decisions are never rewritten.
 * - The company name starts with "What-if: ".
 * - The record of changes outside Pacioli (#361): removed, and off.
 */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import type BetterSqlite3 from 'better-sqlite3';
import { LEDGER_LINK } from 'backend/database/ledgerRecord';
import { ROW_KEY } from 'backend/database/rowKeys';
import { writeAnew } from 'backend/database/tableAnew';
import { ASKING_TABLES } from 'models/askingTables';
import { PASSKEY_SETTINGS, PASSKEY_TABLES } from 'models/passkeySettings';
import { ACTION_OF } from '../passkeyChain';
import { sqlite, WHATIF_MARKER_TABLE } from './check';

export const COPY_FILE = 'whatif.db';
export const TEMP_FILE = '.whatif.db.tmp';
export const COMPANY_NAME_PREFIX = 'What-if: ';
export const WHATIF_SCRUB_CODE = 'WHATIF_COPY';
const SCRUBBED_BY = 'whatif';

/** The marker's one row: what the copy is and where it may live. */
export interface CopyMarker {
  copyId: string;
  companyId: string;
  name: string;
  /** The copy file's real path, which R2's gate compares on every posting. */
  path: string;
  /** The books it was made from: real path, sha256 and size of the file. */
  sourcePath: string;
  sourceSha256: string;
  sourceSize: number;
  /** When the books were read (made or refreshed). */
  asOf: string;
  createdAt: string;
  lastUsedAt: string;
  createdBy: string;
  reason: string;
  /** The tool call that built this file (a resumed call finds it). */
  callKey: string;
}

export interface Scrubbed {
  approverCredentials: number;
  cashiers: number;
  credentialReads: number;
  passkeys: number;
  einvoiceSettings: number;
  approvalsLapsed: number;
  batchesLapsed: number;
}

/** For tests: run after VACUUM INTO, before the marker (a failure there). */
export const builderHooks: { afterVacuum?: (tempFile: string) => void } = {};

export const EINVOICE_FIELDS = [
  'einvoiceProvider',
  'einvoiceEnvironment',
  'einvoiceTemplate',
  'einvoiceSeries',
  'einvoiceFrom',
];

export async function sha256OfFile(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file))
    hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Removes a temporary SQLite file and its journal, if there. */
function removeTemp(file: string) {
  for (const f of [file, `${file}-journal`]) fs.rmSync(f, { force: true });
}

/**
 * Builds `<folder>/whatif.db` from the books at `booksPath`. `marker.path`
 * is the copy's final real path (refresh builds in another folder first).
 */
export async function buildCopyFile(o: {
  booksPath: string;
  folder: string;
  marker: Omit<CopyMarker, 'sourcePath' | 'sourceSha256' | 'sourceSize'>;
  now: Date;
}): Promise<{ marker: CopyMarker; scrubbed: Scrubbed; file: string }> {
  const Database = sqlite();
  const temp = path.join(o.folder, TEMP_FILE);
  removeTemp(temp);
  try {
    const sourceSize = fs.statSync(o.booksPath).size;
    const sourceSha256 = await sha256OfFile(o.booksPath);
    const source = new Database(o.booksPath, {
      readonly: true,
      fileMustExist: true,
      timeout: 5000,
    });
    try {
      source.prepare('VACUUM INTO ?').run(temp);
    } finally {
      source.close();
    }
    fs.chmodSync(temp, 0o600);
    builderHooks.afterVacuum?.(temp);

    const marker: CopyMarker = {
      ...o.marker,
      sourcePath: o.booksPath,
      sourceSha256,
      sourceSize,
    };
    const db = new Database(temp, { fileMustExist: true });
    let scrubbed: Scrubbed;
    try {
      const check = db.pragma('integrity_check', { simple: true });
      if (check !== 'ok')
        throw new Error(
          `the copy failed its integrity check: ${String(check)}`
        );
      scrubbed = db.transaction(() => {
        writeMarker(db, marker);
        return scrub(db, o.now.toISOString());
      })();
    } finally {
      db.close();
    }
    const file = path.join(o.folder, COPY_FILE);
    fs.renameSync(temp, file);
    return { marker, scrubbed, file };
  } catch (e) {
    removeTemp(temp);
    throw e;
  }
}

const MARKER_COLUMNS: (keyof CopyMarker)[] = [
  'copyId',
  'companyId',
  'name',
  'path',
  'sourcePath',
  'sourceSha256',
  'sourceSize',
  'asOf',
  'createdAt',
  'lastUsedAt',
  'createdBy',
  'reason',
  'callKey',
];

type Db = BetterSqlite3.Database;

function writeMarker(db: Db, marker: CopyMarker) {
  db.exec(
    `CREATE TABLE "${WHATIF_MARKER_TABLE}" (${MARKER_COLUMNS.map(
      (c) =>
        `"${c}" ${c === 'sourceSize' ? 'INTEGER' : 'TEXT'} NOT NULL${
          c === 'copyId' ? ' PRIMARY KEY' : ''
        }`
    ).join(', ')})`
  );
  db.prepare(
    `INSERT INTO "${WHATIF_MARKER_TABLE}" (${MARKER_COLUMNS.map(
      (c) => `"${c}"`
    ).join(', ')}) VALUES (${MARKER_COLUMNS.map(() => '?').join(', ')})`
  ).run(...MARKER_COLUMNS.map((c) => marker[c]));
}

/** The marker of a copy file, read only; null unless exactly one row. */
export function readMarker(file: string): CopyMarker | null {
  const Database = sqlite();
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const table = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(WHATIF_MARKER_TABLE);
    if (!table) return null;
    const rows = db
      .prepare(`SELECT * FROM "${WHATIF_MARKER_TABLE}"`)
      .all() as CopyMarker[];
    return rows.length === 1 ? rows[0] : null;
  } finally {
    db.close();
  }
}

function scrub(db: Db, now: string): Scrubbed {
  const tables = new Set(
    (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as { name: string }[]
    ).map((r) => r.name)
  );
  const revoke = (table: string) =>
    tables.has(table)
      ? db
          .prepare(
            `UPDATE "${table}" SET "tokenDigest" = '', ` +
              `"revokedAt" = COALESCE("revokedAt", ?), ` +
              `"revokedBy" = COALESCE("revokedBy", ?), ` +
              `"revokeReason" = COALESCE("revokeReason", ?)`
          )
          .run(now, SCRUBBED_BY, WHATIF_SCRUB_CODE).changes
      : 0;
  const approverCredentials = revoke('ApproverCredential');
  const cashiers = revoke('TillCashier');
  const credentialReads = tables.has('CredentialRead')
    ? db.prepare('DELETE FROM "CredentialRead"').run().changes
    : 0;
  const cleared = PASSKEY_TABLES.map((table) =>
    tables.has(table) ? db.prepare(`DELETE FROM "${table}"`).run().changes : 0
  );
  // Issue 310: other people's addresses and answers have no use in a trial.
  // Overwritten: the copy stays when somebody is removed from the books.
  db.pragma('secure_delete = ON');
  // Issue 414: nor who signs in with a password, or where.
  for (const table of ['SignInUser', 'SignInBrowser'])
    if (tables.has(table)) db.prepare(`DELETE FROM "${table}"`).run();
  for (const table of ASKING_TABLES)
    if (tables.has(table)) db.prepare(`DELETE FROM "${table}"`).run();
  if (tables.has('SourceFileLink')) {
    db.prepare(
      `DELETE FROM "SourceFileLink" WHERE "parentSchemaName" = 'AskReply'`
    ).run();
    // Row by row, a page can keep the name of one that was moved.
    writeAnew(db, 'SourceFileLink');
  }
  db.pragma('secure_delete = OFF');
  db.prepare(
    `DELETE FROM "SingleValue" WHERE "parent" = 'AccountingSettings' AND "fieldname" IN (${PASSKEY_SETTINGS.map(
      () => '?'
    ).join(', ')})`
  ).run(...PASSKEY_SETTINGS);
  if (tables.has('ApproverAction')) {
    const links = Object.values(ACTION_OF);
    db.prepare(
      `DELETE FROM "ApproverAction" WHERE "action" IN (${links
        .map(() => '?')
        .join(', ')})`
    ).run(...links);
  }
  if (tables.has('ApproverAction'))
    db.prepare(
      `UPDATE "ApproverAction" SET "passkey" = NULL, "passkeyStatement" = NULL, "passkeyAssertion" = NULL WHERE "passkey" != '' OR "passkeyStatement" != '' OR "passkeyAssertion" != ''`
    ).run();
  for (const table of ['AgentApproval', 'AgentApprovalBatch'])
    if (tables.has(table))
      db.prepare(
        `UPDATE "${table}" SET "passkeyAssertion" = NULL WHERE "passkeyAssertion" != ''`
      ).run();
  const einvoiceSettings = db
    .prepare(
      `DELETE FROM "SingleValue" WHERE "parent" = 'AccountingSettings' AND "fieldname" IN (${EINVOICE_FIELDS.map(
        () => '?'
      ).join(', ')})`
    )
    .run(...EINVOICE_FIELDS).changes;
  db.prepare(
    `UPDATE "SingleValue" SET "value" = ? || "value" WHERE "parent" = 'AccountingSettings' AND "fieldname" = 'companyName' AND substr("value", 1, ?) != ?`
  ).run(COMPANY_NAME_PREFIX, COMPANY_NAME_PREFIX.length, COMPANY_NAME_PREFIX);

  // The record of the books is of the books (#361): what changes here, by the
  // lines above and by whoever tries something, is no finding.
  for (const table of [LEDGER_LINK, ROW_KEY])
    db.exec(`DROP TABLE IF EXISTS "${table}"`);
  db.prepare(
    `DELETE FROM "SingleValue" WHERE "parent" = 'SystemSettings' AND "fieldname" = 'ledgerRecord'`
  ).run();

  let approvalsLapsed = 0;
  let batchesLapsed = 0;
  if (tables.has('AgentApprovalEvent')) {
    const lapse = lapser(db, now);
    const notLapsed = `"name" NOT IN (SELECT "approval" FROM "AgentApprovalEvent" WHERE "kind" = 'lapsed')`;
    const unused = `("consumedAt" IS NULL OR "consumedAt" = '')`;
    if (tables.has('AgentApproval'))
      for (const a of db
        .prepare(
          `SELECT "name", "referenceType", "referenceName" FROM "AgentApproval" WHERE ("status" = 'pending' OR ("status" = 'approved' AND ${unused})) AND ${notLapsed} ORDER BY "name"`
        )
        .all() as Record<string, string>[]) {
        lapse(a.name, a.referenceType, a.referenceName);
        approvalsLapsed++;
      }
    if (
      tables.has('AgentApprovalBatch') &&
      tables.has('AgentApprovalBatchItem')
    )
      for (const b of db
        .prepare(
          `SELECT "name" FROM "AgentApprovalBatch" b WHERE ("status" = 'pending' OR ("status" = 'approved' AND EXISTS (SELECT 1 FROM "AgentApprovalBatchItem" i WHERE i."batch" = b."name" AND (i."consumedAt" IS NULL OR i."consumedAt" = '')))) AND ${notLapsed} ORDER BY "name"`
        )
        .all() as Record<string, string>[]) {
        lapse(b.name, 'AgentApprovalBatch', b.name);
        batchesLapsed++;
      }
  }
  return {
    approverCredentials,
    cashiers,
    credentialReads,
    // The passkeys themselves, the first of the tables.
    passkeys: cleared[0],
    einvoiceSettings,
    approvalsLapsed,
    batchesLapsed,
  };
}

/** Appends `lapsed` events, numbered on from the last APE-…. */
function lapser(db: Db, now: string) {
  const columns = new Set(
    (
      db.prepare('PRAGMA table_info("AgentApprovalEvent")').all() as {
        name: string;
      }[]
    ).map((c) => c.name)
  );
  let last = (
    db.prepare('SELECT "name" FROM "AgentApprovalEvent"').all() as {
      name: string;
    }[]
  ).reduce(
    (m, r) => Math.max(m, Number(/^APE-(\d+)$/.exec(r.name)?.[1] ?? 0)),
    0
  );
  return (approval: string, referenceType: string, referenceName: string) => {
    const row: Record<string, string> = {
      name: `APE-${String(++last).padStart(4, '0')}`,
      approval,
      kind: 'lapsed',
      referenceType: referenceType ?? '',
      referenceName: referenceName ?? '',
      code: WHATIF_SCRUB_CODE,
      message:
        'a what-if copy was made of the books: nothing in the copy posts under this decision',
      agentId: '',
      callKey: '',
      created: now,
      modified: now,
      createdBy: SCRUBBED_BY,
      modifiedBy: SCRUBBED_BY,
    };
    const keys = Object.keys(row).filter((k) => columns.has(k));
    db.prepare(
      `INSERT INTO "AgentApprovalEvent" (${keys
        .map((k) => `"${k}"`)
        .join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
    ).run(...keys.map((k) => row[k]));
  };
}
