/**
 * Source files on drafts (#36), the agent side: `attach_source`,
 * `detach_source` and `list_sources`. See agent-tools/sources/store.ts for
 * how files are checked and kept.
 *
 * Lead (tools-task r6 add): a document's sources are rows of its
 * `sourceFiles` child table (core-dev-2's `SourceFileLink`, signed in
 * content shape 4), written through the model (`SourceLinks`). A source is
 * attached to a draft only: once a document is posted (or cancelled) its
 * sources are what it was approved with, and stay. Attaching a file under a
 * name the draft already has replaces it.
 *
 * Each change leaves an AuditRecord (SourceAttached, SourceRemoved, target
 * the document) with the file before and after, in one transaction with the
 * row. The bytes are written first, under their hash, so a failed call
 * leaves at most an unreferenced file, never a row without its file.
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import {
  SOURCE_DOCUMENTS,
  SourceLink,
  checkContent,
  checkExtension,
  checkFileName,
  getSourceLinks,
  sourceFilesFor,
  withMissing,
  storeBytes,
} from '../sources/store';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { assertNotWaitingAfterWithdrawal } from '../withdrawnLock';

type Who = { agentId: string; reason: string };

const docFields = {
  schemaName: s.enum(
    SOURCE_DOCUMENTS,
    'SalesInvoice, PurchaseInvoice, Payment or JournalEntry.'
  ),
  name: s.string({ max: 200, description: 'The document name.' }),
};

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function requireTable(fyo: Fyo, schemaName: string) {
  if (!getSourceLinks().available(fyo, schemaName)) {
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      `${schemaName} cannot record source files in this version (its sourceFiles table, #36, is not there yet)`,
      { sourceCode: 'NOT_AVAILABLE' }
    );
  }
}

async function requireDocument(fyo: Fyo, schemaName: string, name: string) {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { name },
  })) as Record<string, unknown>[];
  if (!rows.length)
    throw fieldError(
      'name',
      `${schemaName} "${name}" does not exist`,
      'NOT_FOUND'
    );
  return rows[0];
}

async function requireDraft(fyo: Fyo, schemaName: string, name: string) {
  const r = await requireDocument(fyo, schemaName, name);
  if (r.submitted || r.cancelled) {
    throw new AgentToolError(
      'CONFLICT',
      `name: ${schemaName} "${name}" is ${
        r.cancelled ? 'cancelled' : 'posted'
      }; its sources are those it was approved with and do not change`,
      {
        field: 'name',
        issues: [{ field: 'name', message: 'is not a draft' }],
        sourceCode: 'NOT_A_DRAFT',
      }
    );
  }
}

async function linkOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  fileName: string
): Promise<SourceLink | null> {
  return (
    (await sourceFilesFor(fyo, schemaName, name)).find(
      (f) => f.fileName === fileName
    ) ?? null
  );
}

async function resultOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  extra: Record<string, unknown>
) {
  return {
    document: { schemaName, name },
    ...extra,
    // Issue 231 part 2: `missing: true` on a file not in sources/ (or no
    // longer matching its hash); absent when it is there.
    sources: withMissing(fyo, await sourceFilesFor(fyo, schemaName, name)),
  };
}

/** A resumed call: the document it attached, and whether it wrote a record. */
async function resumed(
  fyo: Fyo,
  key: string,
  ref: { schemaName: string; name: string } | null | undefined,
  input: { schemaName: string; name: string }
) {
  if (
    !ref ||
    ref.schemaName !== input.schemaName ||
    ref.name !== input.name ||
    !(await fyo.db.exists(ref.schemaName, ref.name))
  )
    return null;
  const auditRecord = configAuditName(key, input.name);
  const done = await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord);
  return { done, auditRecord: done ? auditRecord : null };
}

/* ------------------------------------------------------------------ */
/* attach_source                                                       */
/* ------------------------------------------------------------------ */

const attachInput = s.object({
  ...writeFields,
  ...docFields,
  fileName: s.string({
    max: 200,
    description:
      'The file name as the approver will see it, e.g. "supplier-invoice-0001.pdf". Plain name, no folders. A name the draft already has is replaced.',
  }),
  mediaType: s.string({
    max: 100,
    description:
      'application/pdf, image/png, image/jpeg, image/webp, application/xml, text/xml, text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet or application/vnd.ms-excel. Checked against the file’s first bytes.',
  }),
  contentBase64: s.string({
    max: 14_000_000,
    description: 'The file, base64-encoded. At most 10 MB decoded.',
  }),
});

export const attachSourceTool: WriteTool = {
  name: 'attach_source',
  kind: 'write',
  description:
    "Attach a source file (the PDF, image, XML or spreadsheet a draft was made from) to a draft invoice, payment or journal entry, for the approver to check it against (#36). Stored in the company's data folder under its SHA-256 and recorded in the draft's sourceFiles; a name the draft already has is replaced. Refused: a posted or cancelled document (CONFLICT, NOT_A_DRAFT); another type, HTML or SVG (TYPE_REFUSED); content not matching its type (TYPE_MISMATCH); over 10 MB (TOO_LARGE). The approval content includes the sources, so attaching after a request makes it stale. Leaves an AuditRecord (SourceAttached). The same file again: changed false.",
  input: attachInput,
  async run(ctx, input: InferShape<typeof attachInput.shape> & Who, call) {
    const { fyo } = ctx;
    // Issue 268: withdrawn, and it waits as it is for a person.
    await assertNotWaitingAfterWithdrawal(fyo, input.schemaName, input.name);
    const fileName = checkFileName(input.fileName);
    const reference = { schemaName: input.schemaName, name: input.name };
    const again = await resumed(fyo, call.key, call.reference, input);
    if (again) {
      return {
        result: await resultOf(fyo, input.schemaName, input.name, {
          file: await linkOf(fyo, input.schemaName, input.name, fileName),
          changed: again.done,
          auditRecord: again.auditRecord,
        }),
        reference,
      };
    }
    requireTable(fyo, input.schemaName);
    await requireDraft(fyo, input.schemaName, input.name);
    const b64 = input.contentBase64.replace(/\s+/g, '');
    if (!BASE64.test(b64) || b64.length % 4 !== 0)
      throw fieldError('contentBase64', 'must be standard base64');
    const bytes = Buffer.from(b64, 'base64');
    const mediaType = checkContent(input.mediaType, bytes);
    checkExtension(fileName, mediaType);

    const before = await linkOf(fyo, input.schemaName, input.name, fileName);
    const sha256 = storeBytes(fyo, bytes);
    if (before && before.sha256 === sha256 && before.mediaType === mediaType) {
      return {
        result: await resultOf(fyo, input.schemaName, input.name, {
          file: before,
          changed: false,
          auditRecord: null,
        }),
        reference,
      };
    }
    const after: SourceLink = {
      fileName,
      mediaType,
      bytes: bytes.length,
      sha256,
    };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const record = await recordConfigAudit(fyo, {
        tool: 'attach_source',
        kind: 'SourceAttached',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: input.schemaName,
        targetName: input.name,
        before,
        after,
      });
      await getSourceLinks().put(fyo, input.schemaName, input.name, after);
      await call.attach(input.schemaName, input.name);
      return record;
    });
    return {
      result: await resultOf(fyo, input.schemaName, input.name, {
        file: after,
        replaced: before,
        changed: true,
        auditRecord,
      }),
      reference,
    };
  },
};

/* ------------------------------------------------------------------ */
/* detach_source                                                       */
/* ------------------------------------------------------------------ */

const detachInput = s.object({
  ...writeFields,
  ...docFields,
  fileName: s.string({ max: 200, description: 'The attached file’s name.' }),
});

export const detachSourceTool: WriteTool = {
  name: 'detach_source',
  kind: 'write',
  description:
    'Remove a source file from a draft (#36). The stored file stays in the data folder (the audit history names it); the draft no longer lists it. Refused for a posted or cancelled document (CONFLICT, NOT_A_DRAFT); an unknown file name is NOT_FOUND on fileName. Leaves an AuditRecord (SourceRemoved).',
  input: detachInput,
  async run(ctx, input: InferShape<typeof detachInput.shape> & Who, call) {
    const { fyo } = ctx;
    const fileName = checkFileName(input.fileName);
    const reference = { schemaName: input.schemaName, name: input.name };
    const again = await resumed(fyo, call.key, call.reference, input);
    if (again) {
      return {
        result: await resultOf(fyo, input.schemaName, input.name, {
          removed: fileName,
          changed: again.done,
          auditRecord: again.auditRecord,
        }),
        reference,
      };
    }
    requireTable(fyo, input.schemaName);
    await requireDraft(fyo, input.schemaName, input.name);
    const before = await linkOf(fyo, input.schemaName, input.name, fileName);
    if (!before)
      throw fieldError(
        'fileName',
        `"${fileName}" is not attached to ${input.schemaName} "${input.name}"`,
        'NOT_FOUND'
      );
    const auditRecord = await withDbTransaction(fyo, async () => {
      const record = await recordConfigAudit(fyo, {
        tool: 'detach_source',
        kind: 'SourceRemoved',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: input.schemaName,
        targetName: input.name,
        before,
        after: null,
      });
      await getSourceLinks().remove(
        fyo,
        input.schemaName,
        input.name,
        fileName
      );
      await call.attach(input.schemaName, input.name);
      return record;
    });
    return {
      result: await resultOf(fyo, input.schemaName, input.name, {
        removed: fileName,
        changed: true,
        auditRecord,
      }),
      reference,
    };
  },
};

/* ------------------------------------------------------------------ */
/* list_sources                                                        */
/* ------------------------------------------------------------------ */

const listInput = s.object(docFields);

export const listSourcesTool: ReadTool = {
  name: 'list_sources',
  kind: 'read',
  description:
    "The source files attached to a document (#36), sorted by file name: fileName, mediaType, bytes, sha256, and `missing: true` when the file isn't in the company's sources/ folder or no longer matches its hash (it can't be served; opening the company puts it back from backups/sources/ when a backup kept it). Unknown document NOT_FOUND on name.",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const { fyo } = ctx;
    await requireDocument(fyo, input.schemaName, input.name);
    return resultOf(fyo, input.schemaName, input.name, {});
  },
};
