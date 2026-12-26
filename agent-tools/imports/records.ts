/**
 * Import records: which document an imported source item became.
 *
 * Every import keys each source item (a voucher, an opening balance, an
 * invoice) by a stable source key derived from its content. Importing the
 * same source again finds the record and creates nothing, whatever the
 * idempotency key of the call. The record is written right after its
 * document, in the same call.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';

export const AGENT_IMPORT_RECORD = 'AgentImportRecord';

export interface ImportRecord {
  id: string;
  source: string;
  sourceKey: string;
  schemaName: string;
  name: string;
}

export function importRecordId(source: string, sourceKey: string): string {
  return `IMR-${createHash('sha256')
    .update(`${source}\u0000${sourceKey}`)
    .digest('hex')
    .slice(0, 24)}`;
}

export async function findImportRecord(
  fyo: Fyo,
  source: string,
  sourceKey: string
): Promise<ImportRecord | null> {
  const id = importRecordId(source, sourceKey);
  if (!(await fyo.db.exists(AGENT_IMPORT_RECORD, id))) return null;
  const row = (await fyo.db.get(AGENT_IMPORT_RECORD, id)) as Record<
    string,
    unknown
  >;
  return {
    id,
    source,
    sourceKey,
    schemaName: row.referenceType as string,
    name: row.referenceName as string,
  };
}

/** The layout from which a document was imported; null if it wasn't. */
export async function findImportSource(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string | null> {
  const [row] = (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
    fields: ['source'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { source: string }[];
  return row?.source ?? null;
}

export async function writeImportRecord(
  fyo: Fyo,
  args: {
    source: string;
    sourceKey: string;
    schemaName: string;
    name: string;
    agentId: string;
    key: string;
  }
) {
  const id = importRecordId(args.source, args.sourceKey);
  if (await fyo.db.exists(AGENT_IMPORT_RECORD, id)) {
    const doc = await fyo.doc.getDoc(AGENT_IMPORT_RECORD, id, {
      skipDocumentCache: true,
    });
    await doc.setAndSync({
      referenceType: args.schemaName,
      referenceName: args.name,
      importKey: args.key,
    });
    return;
  }
  await fyo.doc
    .getNewDoc(
      AGENT_IMPORT_RECORD,
      {
        name: id,
        source: args.source,
        sourceKey: args.sourceKey,
        referenceType: args.schemaName,
        referenceName: args.name,
        importedBy: args.agentId,
        importKey: args.key,
      },
      false
    )
    .sync();
}
