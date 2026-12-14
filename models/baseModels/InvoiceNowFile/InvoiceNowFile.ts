/**
 * Pacioli (#120, task inf0): one row per prepared InvoiceNow XML file.
 *
 * The sg lane's 3b plan (team/sg/invoicenow-scoping-decisions.md, L8, L11,
 * L13) and slice 4's `kind`/`covers`. Rows are insert-only and written only
 * by server code through `insertInvoiceNowFile`, inside the caller's one
 * transaction per document (L13):
 *
 * - every update, rename and delete through `fyo.db` (a doc's sync or
 *   delete included) is refused with `INVOICENOW_FILE_IMMUTABLE`;
 * - an insert is refused unless it comes from `insertInvoiceNowFile`
 *   (a mark only this module can set), so `getNewDoc('InvoiceNowFile')`
 *   and a bare `fyo.db.insert` can't add a row either.
 *
 * Writes below `fyo.db` (raw knex) are not seen, as for the ledger and
 * audit guards.
 *
 * The document's schema is stored as `documentSchema`: a field named
 * `schemaName` would shadow every Doc's own `schemaName`. The helper's
 * input keeps `schemaName`, as the sg lane's table names it.
 *
 * The helper derives what can be derived, so a row can't disagree with
 * itself: the name (`INF-<document>-v<version>`), the version (the latest
 * plus one), `supersedes` (the latest's name), and `sha256` and `size`
 * from the XML's UTF-8 bytes. A new version is refused when its bytes
 * equal the latest's (the 3b plan: a new version only when the bytes
 * change).
 */
import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export class InvoiceNowFileError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'InvoiceNowFileError';
  }
}

const INSERTING = Symbol('pacioli.invoiceNowFileInsert');

export function guardInvoiceNowFileWrite(op: string, payload?: unknown) {
  if (
    op === 'insert' &&
    payload &&
    typeof payload === 'object' &&
    (payload as Record<symbol, unknown>)[INSERTING] === true
  ) {
    return;
  }

  throw new InvoiceNowFileError(
    'INVOICENOW_FILE_IMMUTABLE',
    op === 'insert'
      ? 'Refused to add an InvoiceNow file here: Pacioli stores one only when it prepares it. Nothing was written.'
      : `Refused to ${op} an InvoiceNow file: a prepared file is kept as it was made. Prepare a new version instead. Nothing was written.`
  );
}

export class InvoiceNowFile extends Doc {
  static guardWrite = guardInvoiceNowFileWrite;
}

export type InvoiceNowFileSchema = 'SalesInvoice' | 'PurchaseInvoice';
export type InvoiceNowFileKind = 'document' | 'aggregate';
export type InvoiceNowPreparedByKind =
  | 'agent'
  | 'human'
  | 'delegate'
  | 'system';

export interface InvoiceNowFileInput {
  kind?: InvoiceNowFileKind;
  schemaName: InvoiceNowFileSchema;
  /** The document's name; for an aggregate, its derived number (L-S4-2). */
  document: string;
  documentUuid: string;
  /** An aggregate's documents, by name; null for one document. */
  covers?: readonly { schemaName: string; name: string }[] | null;
  /**
   * The version the caller expects to write. Optional; when given and it
   * isn't the latest plus one, the insert is refused
   * (`INVOICENOW_FILE_VERSION_TAKEN`): another preparation got there first.
   */
  version?: number;
  /** Required from version 2: what moved since the latest version. */
  revisionReasons?: readonly unknown[] | null;
  /** The UBL document type, such as Invoice or CreditNote. */
  fileType: string;
  /** The file's bytes: UTF-8 (a Buffer) or the decoded text. */
  xml: Buffer | string;
  /** Optional; when given it must equal the SHA-256 of `xml`'s bytes. */
  sha256?: string;
  preparedAt?: Date;
  preparedBy: string;
  preparedByKind: InvoiceNowPreparedByKind;
  idempotencyKey?: string | null;
  exportRun?: string | null;
  /** One document: from the binding (agent-tools/sgInvoiceNow/binding.ts). */
  approvalRef?: string | null;
  approvalKind?: 'approval' | 'batchItem' | null;
  approvalContentHash?: string | null;
  approvalSignatureCheck?: 'valid' | 'earlierKey' | null;
  documentContentHash?: string | null;
  identitySource?: 'signed' | 'confirmed-later' | null;
  /** Pinned live inputs (L8), stored as JSON. */
  sellerIdentity?: unknown;
  unitCodes?: unknown;
  validation?: unknown;
  mapperVersion: string;
}

export interface InvoiceNowFileRef {
  name: string;
  version: number;
  sha256: string;
}

const SCHEMAS: readonly string[] = ['SalesInvoice', 'PurchaseInvoice'];
const KINDS: readonly string[] = ['document', 'aggregate'];
const BY_KINDS: readonly string[] = ['agent', 'human', 'delegate', 'system'];

const refuse = (code: string, message: string) =>
  new InvoiceNowFileError(code, message);

const filled = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '';

const json = (v: unknown): string | null =>
  v === undefined || v === null ? null : JSON.stringify(v);

/** The file name: `INF-<document>-v<version>`. */
export function invoiceNowFileName(document: string, version: number) {
  return `INF-${document}-v${version}`;
}

/** The XML's exact bytes, refusing anything that isn't valid UTF-8. */
function xmlBytes(xml: Buffer | string): { bytes: Buffer; text: string } {
  if (typeof xml === 'string') {
    return { bytes: Buffer.from(xml, 'utf8'), text: xml };
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      xml
    );
  } catch {
    throw refuse(
      'INVOICENOW_FILE_NOT_UTF8',
      'The InvoiceNow file is not valid UTF-8, so Pacioli can’t store it byte for byte. Nothing was written.'
    );
  }

  return { bytes: Buffer.from(xml), text };
}

/** The latest stored version of a document's file, or null. */
export async function latestInvoiceNowFile(
  fyo: Fyo,
  schemaName: string,
  document: string
): Promise<InvoiceNowFileRef | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.InvoiceNowFile, {
    fields: ['name', 'version', 'sha256'],
    filters: { documentSchema: schemaName, document },
    orderBy: 'version',
    order: 'desc',
    limit: 1,
  })) as { name: string; version: number; sha256: string }[];
  const row = rows[0];
  return row
    ? { name: row.name, version: Number(row.version), sha256: row.sha256 }
    : null;
}

/**
 * Stores one prepared file. Server code only (the sg lane's 3b-6), inside
 * its one transaction per document: this writes the row and nothing else.
 * It doesn't mark the document prepared (`markInvoiceNowPrepared`) or check
 * the binding; the caller has done both under the same transaction.
 *
 * Refused (`InvoiceNowFileError`, nothing written):
 * - `INVOICENOW_FILE_INVALID`: a missing or malformed field;
 * - `INVOICENOW_FILE_NOT_UTF8`: bytes that aren't UTF-8;
 * - `INVOICENOW_FILE_HASH_MISMATCH`: a given sha256 that isn't the bytes';
 * - `INVOICENOW_FILE_DOCUMENT`: one document that isn't posted, is
 *   cancelled, or has another UUID;
 * - `INVOICENOW_FILE_VERSION_TAKEN`: a given version that isn't next;
 * - `INVOICENOW_FILE_UNCHANGED`: the same bytes as the latest version;
 * - `INVOICENOW_FILE_NAME_TAKEN`: the name is another document's (the same
 *   document name in the other schema).
 */
export async function insertInvoiceNowFile(
  fyo: Fyo,
  input: InvoiceNowFileInput
): Promise<InvoiceNowFileRef> {
  const kind = input.kind ?? 'document';
  const invalid = (what: string) =>
    refuse(
      'INVOICENOW_FILE_INVALID',
      `The InvoiceNow file can’t be stored: ${what}. Nothing was written.`
    );

  if (!KINDS.includes(kind)) throw invalid('kind is document or aggregate');
  if (!SCHEMAS.includes(input.schemaName))
    throw invalid('schemaName is SalesInvoice or PurchaseInvoice');
  if (!filled(input.document)) throw invalid('document is missing');
  if (!filled(input.documentUuid)) throw invalid('documentUuid is missing');
  if (!filled(input.fileType)) throw invalid('fileType is missing');
  if (!filled(input.preparedBy)) throw invalid('preparedBy is missing');
  if (!BY_KINDS.includes(input.preparedByKind))
    throw invalid('preparedByKind is agent, human, delegate or system');
  if (!filled(input.mapperVersion)) throw invalid('mapperVersion is missing');
  if (
    input.preparedAt !== undefined &&
    (!(input.preparedAt instanceof Date) || Number.isNaN(+input.preparedAt))
  )
    throw invalid('preparedAt is not a date');

  if (kind === 'document') {
    if (input.covers) throw invalid('one document covers no other documents');
    for (const field of [
      'approvalRef',
      'approvalKind',
      'approvalContentHash',
      'documentContentHash',
      'identitySource',
      'approvalSignatureCheck',
    ] as const) {
      if (!filled(input[field])) throw invalid(`${field} is missing`);
    }
  } else {
    const covers: unknown = input.covers;
    if (
      !Array.isArray(covers) ||
      !covers.length ||
      covers.some(
        (c: { schemaName?: unknown; name?: unknown } | null) =>
          !c || !filled(c.schemaName) || !filled(c.name)
      )
    )
      throw invalid('an aggregate lists the documents it covers');
  }

  const { bytes, text } = xmlBytes(input.xml);
  if (!bytes.length) throw invalid('the XML is empty');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (input.sha256 !== undefined && input.sha256.toLowerCase() !== sha256)
    throw refuse(
      'INVOICENOW_FILE_HASH_MISMATCH',
      'The SHA-256 given isn’t the SHA-256 of the file’s bytes. Nothing was written.'
    );

  if (kind === 'document') {
    const found = (await fyo.db.getAllRaw(input.schemaName, {
      fields: ['name', 'submitted', 'cancelled', 'documentUuid'],
      filters: { name: input.document },
    })) as Record<string, unknown>[];
    const row = found[0];
    if (!row || !row.submitted || row.cancelled)
      throw refuse(
        'INVOICENOW_FILE_DOCUMENT',
        `${input.schemaName} ${input.document} isn’t a posted, uncancelled document. Nothing was written.`
      );
    if (row.documentUuid !== input.documentUuid)
      throw refuse(
        'INVOICENOW_FILE_DOCUMENT',
        `${input.schemaName} ${input.document} has another UUID than the file’s. Nothing was written.`
      );
  }

  const latest = await latestInvoiceNowFile(
    fyo,
    input.schemaName,
    input.document
  );
  const version = (latest?.version ?? 0) + 1;
  if (input.version !== undefined && input.version !== version)
    throw refuse(
      'INVOICENOW_FILE_VERSION_TAKEN',
      `Version ${input.version} of ${input.schemaName} ${input.document}’s file can’t be stored: the next version is ${version}. Nothing was written.`
    );
  if (latest && latest.sha256 === sha256)
    throw refuse(
      'INVOICENOW_FILE_UNCHANGED',
      `The file has the same bytes as version ${latest.version}; Pacioli keeps that version. Nothing was written.`
    );

  const reasons = input.revisionReasons ?? null;
  if (latest && (!Array.isArray(reasons) || !reasons.length))
    throw invalid(`version ${version} needs its revision reasons`);
  if (!latest && reasons !== null && reasons.length)
    throw invalid('the first version has no revision reasons');

  const name = invoiceNowFileName(input.document, version);
  if (await fyo.db.exists(ModelNameEnum.InvoiceNowFile, name))
    throw refuse(
      'INVOICENOW_FILE_NAME_TAKEN',
      `The file name ${name} is already another document’s. Nothing was written.`
    );

  const now = new Date();
  const user = fyo.auth?.session?.user || 'Pacioli';
  const map: DocValueMap = {
    name,
    kind,
    documentSchema: input.schemaName,
    document: input.document,
    documentUuid: input.documentUuid,
    covers: kind === 'aggregate' ? json(input.covers) : null,
    version,
    supersedes: latest?.name ?? null,
    revisionReasons: latest ? json(reasons) : null,
    fileType: input.fileType,
    xml: text,
    sha256,
    size: bytes.length,
    preparedAt: input.preparedAt ?? now,
    preparedBy: input.preparedBy.trim(),
    preparedByKind: input.preparedByKind,
    idempotencyKey: input.idempotencyKey ?? null,
    exportRun: input.exportRun ?? null,
    approvalRef: input.approvalRef ?? null,
    approvalKind: input.approvalKind ?? null,
    approvalContentHash: input.approvalContentHash ?? null,
    approvalSignatureCheck: input.approvalSignatureCheck ?? null,
    documentContentHash: input.documentContentHash ?? null,
    identitySource: input.identitySource ?? null,
    sellerIdentity: json(input.sellerIdentity),
    unitCodes: json(input.unitCodes),
    validation: json(input.validation),
    mapperVersion: input.mapperVersion,
    created: now,
    modified: now,
    createdBy: user,
    modifiedBy: user,
  };
  Object.defineProperty(map, INSERTING, { value: true, enumerable: false });
  await fyo.db.insert(ModelNameEnum.InvoiceNowFile, map);
  return { name, version, sha256 };
}
