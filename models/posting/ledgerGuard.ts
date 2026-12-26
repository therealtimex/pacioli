/**
 * Pacioli (Spike 04 / WP1.6): ledger rows are written only by a posting that
 * passed the gate, or by a named, audited ledger migration.
 *
 * Spike 03 risk 6: in-process code could insert an `AccountingLedgerEntry`
 * directly (`getNewDoc('AccountingLedgerEntry', …).sync()` or
 * `fyo.db.insert('AccountingLedgerEntry', …)`) and write a one-sided row with
 * no approval. Every insert, update, rename and delete of that schema through
 * `fyo.db` now needs a live permit:
 *
 * - `postingPermit(doc, action)`: issued only after `assertPostingAuthorised`
 *   (the gate allowed this exact content). `LedgerPosting.post()` and
 *   `postReverse()` take one and close it when their rows are written.
 * - `runLedgerMigration(fyo, { name, reason, by }, fn)`: a named run. It writes
 *   an `AuditRecord` (kind `LedgerMigration`) before any row is touched, and
 *   one `LedgerEntryAdded` / `Changed` / `Removed` record per row written
 *   through its writer. The permit closes when `fn` returns.
 *
 * Writes below `fyo.db` (raw knex in backend patches, such as the Spike 03
 * return repair, which keeps its own backup and audit records) are not seen
 * here.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { assertPostingAuthorised, PostingAction } from './gate';
import { uniqueRunStamp } from 'models/auditRun';

export class LedgerWriteRefusedError extends ValidationError {
  code = 'LEDGER_WRITE_REFUSED';
  constructor(message: string) {
    super(message);
    this.name = 'LedgerWriteRefusedError';
  }
}

export interface LedgerPermit {
  /** Looked up in the issuing registry, whatever object carries it: a permit
   * that somebody copied or wrapped is still the one that was issued. */
  readonly id: string;
  readonly kind: 'posting' | 'migration';
  /** `SalesInvoice SINV-1001 submit`, or the migration's name. */
  readonly label: string;
  /**
   * Pacioli (#46, lead core2-task r38): the company (Fyo) it was issued
   * for. Several companies can run in one process; a permit is good only
   * for writes to its own company's ledger.
   */
  readonly owner: object;
  writes: number;
  closed: boolean;
}

export type LedgerWriteOp =
  | 'insert'
  | 'update'
  | 'rename'
  | 'delete'
  | 'deleteAll';

/** Live permits by id; a permit is removed when it closes. */
const issued = new Map<string, LedgerPermit>();
/**
 * Pacioli (Spike 04 r2, lead decision 6): a migration permit is good only
 * for a write made by its own writer (which audits the row), never for
 * `fyo.db` called directly with `withPermit(map, writer.permit)`.
 */
const writing = new Set<string>();
const PERMIT = Symbol('pacioli.ledgerPermit');
let counter = 0;

function issue(
  kind: LedgerPermit['kind'],
  label: string,
  owner: object
): LedgerPermit {
  const id = `${Date.now().toString(36)}.${(++counter).toString(
    36
  )}.${Math.random().toString(36).slice(2)}`;
  const permit: LedgerPermit = {
    id,
    kind,
    label,
    owner,
    writes: 0,
    closed: false,
  };
  issued.set(id, permit);
  return permit;
}

/** A permit for `doc`'s ledger rows, only if the gate allowed this content. */
export function postingPermit(doc: Doc, action: PostingAction): LedgerPermit {
  assertPostingAuthorised(doc, action);
  return issue(
    'posting',
    `${doc.schemaName} ${String(doc.name ?? '')} ${action}`,
    doc.fyo
  );
}

export function closePermit(permit: LedgerPermit) {
  const live = issued.get(permit.id);
  if (live) {
    live.closed = true;
    issued.delete(permit.id);
  }
}

/** Carries `permit` on a value map, invisibly to the database converter. */
export function withPermit<T extends object>(
  map: T,
  permit: LedgerPermit | null | undefined
): T {
  if (permit) {
    Object.defineProperty(map, PERMIT, { value: permit, enumerable: false });
  }

  return map;
}

function permitOf(payload: unknown, permit: unknown): LedgerPermit | null {
  const candidate =
    permit ??
    (payload && typeof payload === 'object'
      ? (payload as Record<symbol, unknown>)[PERMIT]
      : undefined);
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  const live = issued.get(String((candidate as LedgerPermit).id));
  return live && !live.closed ? live : null;
}

/**
 * Called by `DatabaseHandler` for every write to `AccountingLedgerEntry`,
 * with the company (Fyo) it writes to. Throws `LEDGER_WRITE_REFUSED` unless
 * the write carries a live permit issued for that company (#46).
 */
export function guardLedgerWrite(
  op: LedgerWriteOp,
  payload: unknown,
  permit?: unknown,
  company?: unknown
) {
  const live = permitOf(payload, permit);
  if (live && live.owner !== company) {
    throw new LedgerWriteRefusedError(
      `Refused to ${op} an AccountingLedgerEntry with a permit issued for ` +
        `another company (${live.label}). A permit is good only for its own ` +
        `company's ledger. Nothing was written.`
    );
  }
  if (live && (live.kind !== 'migration' || writing.has(live.id))) {
    live.writes += 1;
    return;
  }

  throw new LedgerWriteRefusedError(
    `Refused to ${op} an AccountingLedgerEntry directly. Ledger rows are ` +
      `written only by posting a document through the posting gate, or by ` +
      `a named, audited ledger migration (runLedgerMigration). Nothing was ` +
      `written.`
  );
}

export interface LedgerMigrationInput {
  /** Stable name, e.g. `delete-cancelled-document` or `fix-2025-import`. */
  name: string;
  reason: string;
  by: string;
}

export interface LedgerMigrationWriter {
  readonly permit: LedgerPermit;
  insert(map: DocValueMap): Promise<DocValueMap>;
  update(map: DocValueMap): Promise<void>;
  delete(name: string): Promise<void>;
}

export interface LedgerMigrationResult<T> {
  result: T;
  run: string;
  writes: number;
}

/**
 * Runs `fn` with a writer for ledger rows. The run is recorded before `fn`
 * starts (`AuditRecord` kind `LedgerMigration`), and each row written is
 * recorded with its before and after values. The permit closes when `fn`
 * settles, so a writer kept after the run cannot write.
 */
export async function runLedgerMigration<T>(
  fyo: Fyo,
  input: LedgerMigrationInput,
  fn: (writer: LedgerMigrationWriter) => Promise<T>
): Promise<LedgerMigrationResult<T>> {
  const name = (input.name ?? '').trim();
  const reason = (input.reason ?? '').trim();
  const by = (input.by ?? '').trim();
  if (!name || !reason || !by) {
    throw new LedgerWriteRefusedError(
      'A ledger migration needs a name, a reason and who runs it.'
    );
  }

  // Pacioli (lead r18): unique per call, also within one millisecond
  // (models/auditRun.ts); `ledgerMigration:<name>@<ISO time>` still leads.
  const run = `ledgerMigration:${name}@${uniqueRunStamp()}`;
  let seq = 0;
  const audit = async (
    kind: string,
    targetName: string | null,
    before: unknown,
    after: unknown,
    note: string
  ) => {
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: `${run}#${seq++}`,
        run,
        source: name,
        kind,
        targetType: ModelNameEnum.AccountingLedgerEntry,
        targetName,
        before: before === null ? null : JSON.stringify(before),
        after: after === null ? null : JSON.stringify(after),
        note,
      })
      .sync();
  };

  await audit('LedgerMigration', null, null, null, `${by}: ${reason}`);

  const ALE = ModelNameEnum.AccountingLedgerEntry;
  const permit = issue('migration', name, fyo);
  const asWriter = async <R>(write: () => Promise<R>): Promise<R> => {
    writing.add(permit.id);
    try {
      return await write();
    } finally {
      writing.delete(permit.id);
    }
  };
  const current = async (rowName: string) =>
    ((
      await fyo.db.getAllRaw(ALE, { fields: ['*'], filters: { name: rowName } })
    )[0] ?? null) as Record<string, unknown> | null;
  const writer: LedgerMigrationWriter = {
    permit,
    async insert(map) {
      const out = await asWriter(() =>
        fyo.db.insert(ALE, withPermit({ ...map }, permit))
      );
      await audit(
        'LedgerEntryAdded',
        out.name as string,
        null,
        await current(out.name as string),
        name
      );
      return out;
    },
    async update(map) {
      const before = await current(map.name as string);
      await asWriter(() => fyo.db.update(ALE, withPermit({ ...map }, permit)));
      await audit(
        'LedgerEntryChanged',
        map.name as string,
        before,
        await current(map.name as string),
        name
      );
    },
    async delete(rowName) {
      const before = await current(rowName);
      await asWriter(() => fyo.db.delete(ALE, rowName, permit));
      await audit('LedgerEntryRemoved', rowName, before, null, name);
    },
  };

  try {
    const result = await fn(writer);
    return {
      result,
      run,
      writes: issued.get(permit.id)?.writes ?? permit.writes,
    };
  } finally {
    closePermit(permit);
  }
}

/**
 * Deleting a cancelled document deletes its ledger rows (upstream). Allowed
 * only when every row is reverted (the document and its cancellation net to
 * zero), and recorded as the ledger migration `delete-cancelled-document`.
 */
export async function deleteLedgerRowsOfDeleted(doc: Doc) {
  const fyo = doc.fyo;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'reverted'],
    filters: { referenceType: doc.schemaName, referenceName: doc.name! },
  })) as { name: string; reverted: number | boolean }[];
  if (!rows.length) {
    return;
  }

  await runLedgerMigration(
    fyo,
    {
      name: 'delete-cancelled-document',
      reason: `${
        doc.schemaName
      } ${doc.name!} was deleted after it was cancelled`,
      by: fyo.auth?.user || 'Administrator',
    },
    async (writer) => {
      for (const { name } of rows) {
        await writer.delete(name);
      }
    }
  );
}

/** Refuses to delete a document that still has live (unreverted) ledger rows. */
export async function assertNoLiveLedgerRows(doc: Doc) {
  const [row] = (await doc.fyo.db.getAllRaw(
    ModelNameEnum.AccountingLedgerEntry,
    {
      fields: ['name'],
      filters: {
        referenceType: doc.schemaName,
        referenceName: doc.name!,
        reverted: false,
      },
      limit: 1,
    }
  )) as { name: string }[];
  if (row) {
    throw new LedgerWriteRefusedError(
      `${doc.schemaName} ${doc.name!} has posted ledger rows; cancel it ` +
        `before deleting it.`
    );
  }
}
