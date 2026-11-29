/**
 * Pacioli (#36, lead core2-task r4): the source files a posting document
 * was recorded from (an e-invoice XML, a scan, a bank advice).
 *
 * The record is a child table `sourceFiles` (schema SourceFileLink:
 * `sha256`, `fileName`, `mediaType`, `bytes`) on SalesInvoice,
 * PurchaseInvoice, JournalEntry and Payment. The bytes themselves are
 * stored by SHA-256 in the data folder by tools-dev's `attach_source`,
 * which adds the row through the model, on drafts only.
 *
 * - The rows are part of the posting content an approval signs
 *   (models/posting/postingContent.ts `sourceFiles`, shape 4): a file
 *   added, removed or replaced after approval makes the approval stale.
 * - A posted document cannot gain or lose files (assertSourceFilesKept):
 *   what was signed stays what was posted.
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export class SourceFilesError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'SourceFilesError';
    this.code = code;
  }
}

export interface SourceFile {
  sha256: string;
  fileName: string;
  mediaType: string | null;
  bytes: number;
}

/** The document's source files, sorted by sha256 (then name). */
export function sourceFilesOf(doc: Doc): SourceFile[] {
  return ((doc.sourceFiles as Doc[] | undefined) ?? [])
    .map((row) => ({
      sha256: String(row.sha256 ?? ''),
      fileName: String(row.fileName ?? ''),
      mediaType:
        typeof row.mediaType === 'string' && row.mediaType
          ? row.mediaType
          : null,
      bytes: Number(row.bytes ?? 0),
    }))
    .sort((a, b) =>
      a.sha256 === b.sha256
        ? a.fileName < b.fileName
          ? -1
          : a.fileName > b.fileName
          ? 1
          : 0
        : a.sha256 < b.sha256
        ? -1
        : 1
    );
}

const key = (f: { sha256: string; fileName: string }) =>
  `${f.sha256} ${f.fileName}`;

/**
 * Throws if a document stored as submitted would gain or lose source files
 * (`SOURCE_FILES_POSTED`). A draft may change them freely.
 */
export async function assertSourceFilesKept(doc: Doc): Promise<void> {
  if (!doc.fieldMap?.sourceFiles || !doc.name) {
    return;
  }
  const fyo = doc.fyo;
  if (!(await fyo.db.exists(doc.schemaName, doc.name))) {
    return;
  }
  const [stored] = (await fyo.db.getAllRaw(doc.schemaName, {
    fields: ['submitted'],
    filters: { name: doc.name },
  })) as { submitted?: unknown }[];
  if (!stored?.submitted) {
    return;
  }

  const before = (
    (await fyo.db.getAllRaw(ModelNameEnum.SourceFileLink, {
      fields: ['sha256', 'fileName'],
      filters: { parent: doc.name, parentSchemaName: doc.schemaName },
    })) as { sha256: string; fileName: string }[]
  )
    .map(key)
    .sort();
  const now = sourceFilesOf(doc).map(key).sort();
  if (before.join('\n') !== now.join('\n')) {
    throw new SourceFilesError(
      'SOURCE_FILES_POSTED',
      `${doc.schemaName} ${doc.name} is posted: its source files are the ` +
        `ones its approval signed and cannot change.`
    );
  }
}
