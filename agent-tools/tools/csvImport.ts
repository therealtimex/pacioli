/**
 * #22: CSV import for any document type: `set_csv_mapping`,
 * `get_csv_mappings` and `import_csv`.
 *
 * A mapping, named and saved once per document type, says which CSV column
 * (or constant) feeds which field, with the transforms the file needs (date
 * format, decimal sign, an inverted sign). An import reads the file with it
 * and makes each row's document **through the tool that makes that
 * document** (create_party, create_item, …), so a row is held to exactly the
 * rules an agent's call is: masters are created as those tools create them,
 * and documents that post are drafts, posted later through an approved
 * batch.
 *
 * - **All or nothing.** Every row is made in its own savepoint inside one
 *   transaction. If any row is refused, nothing is kept and the refusals
 *   come back by line.
 * - **A dry run** is the same run, rolled back: what would be made, each
 *   row's refusals, the totals.
 * - **Once only.** Each row is recorded by its content (AgentImportRecord):
 *   the same row again, in any file and under any mapping, creates nothing.
 * - **The log keeps the file as its hash** (WriteTool.logRequest), as the
 *   payroll import does: columns the mapping does not read are never kept
 *   anywhere.
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  configAuditName,
  configAuditsFor,
  recordConfigAudit,
} from '../auditLog';
import {
  AgentToolError,
  fieldError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from '../errors';
import {
  checkMapping,
  constantIssues,
  CSV_DOCUMENT_TYPES,
  CSV_FIELDS,
  CsvDocumentType,
  CsvMapping,
  DATE_FORMATS,
  buildUnits,
  INVOICE_TYPES,
  missingColumns,
  duplicateColumns,
  readCsv,
  rowKey,
  unreadColumns,
  amountCells,
  parseAmount,
} from '../imports/csvImport';
import { decimalSeparatorInput } from '../imports/decimalSign';
import {
  amountsRead,
  rateIssues,
  companyMinor,
  readInTwoWays,
  twoWayIssues,
} from '../imports/fileAmounts';
import { companyCurrency } from '../helpers';
import { findImportRecord, writeImportRecord } from '../imports/records';
import { CallHandle } from '../store';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { vatOnDirectSalesField } from '../vatOnDirectSale';
import {
  createDraftPurchaseInvoice,
  createDraftSalesInvoice,
} from './invoices';
import { createItem, createParty } from './masters';
import { getPeriodLock } from 'models/closing/periodLock';

export const CSV_IMPORT_MAPPING = 'CsvImportMapping';
export const MAX_CSV_CHARS = 1_000_000;
export const MAX_CSV_ROWS = 2000;

const TOOLS: Record<CsvDocumentType, WriteTool> = {
  Party: createParty,
  Item: createItem,
  SalesInvoice: createDraftSalesInvoice,
  PurchaseInvoice: createDraftPurchaseInvoice,
};

type Who = { agentId: string; reason: string };

/* ------------------------------------------------------------------ */
/* Mappings                                                            */
/* ------------------------------------------------------------------ */

export async function getCsvMapping(
  fyo: Fyo,
  name: string
): Promise<CsvMapping | null> {
  const [row] = (await fyo.db.getAllRaw(CSV_IMPORT_MAPPING, {
    fields: ['name', 'documentType', 'definition'],
    filters: { name },
  })) as { name: string; documentType: string; definition: string }[];
  if (!row) return null;
  const def = JSON.parse(row.definition) as Omit<
    CsvMapping,
    'name' | 'documentType'
  >;
  return {
    name: row.name,
    documentType: row.documentType as CsvDocumentType,
    ...def,
  };
}

function definitionOf(m: CsvMapping) {
  return {
    delimiter: m.delimiter,
    dateFormat: m.dateFormat,
    decimalSeparator: m.decimalSeparator,
    fields: m.fields,
  };
}

const fieldInput = s.object({
  field: s.string({
    max: 60,
    description:
      "The document's field, e.g. name, role, incomeAccount (get_csv_mappings lists each type's fields).",
  }),
  column: s.optional(
    s.string({
      max: 100,
      description: 'The CSV column, by its header (letter case ignored).',
    })
  ),
  constant: s.optional(
    s.string({
      min: 0,
      max: 200,
      description: 'A value for every row, instead of a column.',
    })
  ),
  invert: s.optional(s.boolean('Amounts: multiply by −1.')),
  dateFormat: s.optional(s.enum(DATE_FORMATS, "Dates: this column's format.")),
});

const setInput = s.object({
  ...writeFields,
  name: s.string({
    min: 1,
    max: 60,
    description: 'The mapping’s name, e.g. "Customers from the old system".',
  }),
  documentType: s.enum(
    CSV_DOCUMENT_TYPES,
    'What each row makes: Party, Item, SalesInvoice or PurchaseInvoice (a draft; rows with the same `invoice` are its lines).'
  ),
  delimiter: s.optional(s.enum([',', ';', '\t'] as const, 'Default ",".')),
  dateFormat: s.optional(s.enum(DATE_FORMATS, 'Default YYYY-MM-DD.')),
  decimalSeparator: s.optional(
    s.enum(
      ['.', ','] as const,
      'Default "."; the other sign is read as thousands grouping.'
    )
  ),
  fields: s.array(fieldInput, { min: 1, max: 60 }),
});
type SetArgs = InferShape<typeof setInput.shape> & Who;

const mappingFrom = (input: SetArgs): CsvMapping => ({
  name: input.name.trim(),
  documentType: input.documentType,
  delimiter: input.delimiter ?? ',',
  dateFormat: input.dateFormat ?? 'YYYY-MM-DD',
  decimalSeparator: input.decimalSeparator ?? '.',
  fields: input.fields.map((f) => ({
    field: f.field.trim(),
    ...(f.column !== undefined ? { column: f.column.trim() } : {}),
    ...(f.constant !== undefined ? { constant: f.constant } : {}),
    ...(f.invert ? { invert: true } : {}),
    ...(f.dateFormat ? { dateFormat: f.dateFormat } : {}),
  })),
});

export const setCsvMappingTool: WriteTool = {
  name: 'set_csv_mapping',
  kind: 'write',
  description:
    'Save a CSV import mapping (#22), named, for one document type: which column (or constant) feeds each field of the document, with the date format, the decimal sign and, for amounts, an inverted sign. Party: name, role, email, phone, taxId, currency. Item: name, for, itemType, incomeAccount, expenseAccount, tax (empty: none), rate, unit, description, hsnCode, trackItem (yes/no). SalesInvoice / PurchaseInvoice: invoice (the source number, grouping rows), party, date, receivableAccount / payableAccount, exchangeRate, vndRate (instead of exchangeRate for a party in VND on books kept in another currency), terms, priceList, and for PurchaseInvoice supplierReference, the supplier’s own bill number (header); item, quantity, rate, tax, description, unit (line). A recorded configuration change (AuditRecord CsvMappingAdded / CsvMappingChanged), no approval: it posts nothing. A name that exists is replaced. Refused: an unknown field, a field twice, a required field missing, a field with both a column and a constant or neither, a constant not among a field’s values, an amount as a constant that can be read in two ways (500.000). The same mapping again: changed false.',
  input: setInput,
  /** Issue 471, and before the call is recorded: its key stays free. */
  askFirst: ({ fyo }, input: SetArgs) =>
    Promise.resolve(
      constantIssues(
        mappingFrom(input),
        companyCurrency(fyo),
        companyMinor(fyo)
      )
    ),
  async run(ctx, input: SetArgs, call) {
    const { fyo } = ctx;
    const mapping = mappingFrom(input);
    const { name } = mapping;
    const issues = checkMapping(mapping);
    if (issues.length) throw validationError(issues);

    const before = await getCsvMapping(fyo, name);
    const definition = JSON.stringify(definitionOf(mapping));
    if (
      before &&
      before.documentType === mapping.documentType &&
      JSON.stringify(definitionOf(before)) === definition
    ) {
      return {
        result: { mapping: before, changed: false, auditRecord: null },
        reference: { schemaName: CSV_IMPORT_MAPPING, name },
      };
    }
    if (
      call.reference?.schemaName === CSV_IMPORT_MAPPING &&
      call.reference.name === name &&
      (await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        configAuditName(call.key, name)
      ))
    ) {
      return {
        result: {
          mapping: await getCsvMapping(fyo, name),
          changed: true,
          auditRecord: configAuditName(call.key, name),
        },
        reference: call.reference,
      };
    }
    const auditRecord = await withDbTransaction(fyo, async () => {
      if (before) {
        const doc = await fyo.doc.getDoc(CSV_IMPORT_MAPPING, name, {
          skipDocumentCache: true,
        });
        await doc.setAndSync({
          documentType: mapping.documentType,
          definition,
        });
      } else {
        await fyo.doc
          .getNewDoc(CSV_IMPORT_MAPPING, {
            name,
            documentType: mapping.documentType,
            definition,
          })
          .sync();
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'set_csv_mapping',
        kind: before ? 'CsvMappingChanged' : 'CsvMappingAdded',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: CSV_IMPORT_MAPPING,
        targetName: name,
        before: before
          ? { documentType: before.documentType, ...definitionOf(before) }
          : null,
        after: { documentType: mapping.documentType, ...definitionOf(mapping) },
      });
      await call.attach(CSV_IMPORT_MAPPING, name);
      return record;
    });
    return {
      result: {
        mapping: await getCsvMapping(fyo, name),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: CSV_IMPORT_MAPPING, name },
    };
  },
};

const getInput = s.object({
  name: s.optional(
    s.string({ max: 60, description: 'One mapping; default all.' })
  ),
});

export const getCsvMappingsTool: ReadTool = {
  name: 'get_csv_mappings',
  kind: 'read',
  description:
    'The saved CSV import mappings (#22), and `fields`: for each document type import_csv can make, its fields, which are required, and the values a field takes. Unknown name NOT_FOUND on name.',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const { fyo } = ctx;
    const fields = Object.fromEntries(
      Object.entries(CSV_FIELDS).map(([type, catalog]) => [
        type,
        Object.entries(catalog).map(([field, def]) => ({
          field,
          type: def.type === 'nullable' ? 'string' : def.type,
          required: def.required,
          ...(def.values ? { values: def.values } : {}),
          description: def.description,
        })),
      ])
    );
    if (input.name !== undefined) {
      const one = await getCsvMapping(fyo, input.name.trim());
      if (!one)
        throw fieldError(
          'name',
          `CSV mapping "${input.name}" does not exist (set_csv_mapping)`,
          'NOT_FOUND'
        );
      return { mappings: [one], fields };
    }
    const names = (
      (await fyo.db.getAllRaw(CSV_IMPORT_MAPPING, {
        fields: ['name'],
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    ).map((r) => r.name);
    const mappings: CsvMapping[] = [];
    for (const n of names) mappings.push((await getCsvMapping(fyo, n))!);
    return { mappings, fields };
  },
};

export function csvMappingHistory(fyo: Fyo, name: string) {
  return configAuditsFor(fyo, CSV_IMPORT_MAPPING, name);
}

/* ------------------------------------------------------------------ */
/* import_csv                                                          */
/* ------------------------------------------------------------------ */

const importInput = s.object({
  ...writeFields,
  mapping: s.string({
    min: 1,
    max: 60,
    description: 'The saved mapping to read the file with.',
  }),
  content: s.string({
    compose: false,
    max: MAX_CSV_CHARS,
    description:
      'The CSV text, header first. Columns the mapping does not read are ignored (named in the result, never kept). Convert an .xlsx with `yarn xlsx:csv`.',
  }),
  decimalSeparator: decimalSeparatorInput,
  dryRun: s.optional(
    s.boolean(
      'Run every row and roll it all back: what would be made, each row’s refusals, the totals, and the amounts as they were read (amountsRead).'
    )
  ),
});
type ImportArgs = InferShape<typeof importInput.shape> & Who;

/** The tool-call log keeps the file as its hash, never its text. */
function logCsvRequest(input: Record<string, unknown>) {
  const content = String(input.content ?? '');
  return {
    ...input,
    content: {
      sha256: createHash('sha256').update(content).digest('hex'),
      characters: content.length,
      lines: content ? content.split(/\r?\n/).length : 0,
    },
  };
}

/**
 * A row's refusal, from the error its tool threw: each issue names the line
 * and field, with the tool's code (unless VALIDATION_ERROR) and the core's
 * own code (`details.coreCode`, e.g. PLACE_OF_SUPPLY_LOCKED, lead r22), so
 * a core refusal shows in the row's result and the import is not aborted.
 */
export function rowIssues(err: unknown, line: number, type: string) {
  const e = toAgentToolError(err);
  const issues = (e.details?.issues as FieldIssue[] | undefined) ?? [
    { field: (e.details?.field as string) ?? '', message: e.message },
  ];
  const coreCode = e.details?.coreCode as string | undefined;
  return issues.map((i) => ({
    field: i.field,
    message: i.message.startsWith('line ')
      ? i.message
      : `line ${line}, ${i.field || type}: ${i.message.replace(
          /^[\w.[\]]+: /,
          ''
        )}`,
    ...(e.code !== 'VALIDATION_ERROR' ? { code: e.code } : {}),
    ...(coreCode ? { coreCode } : {}),
  }));
}

/** A call handle for a row run through another tool, inside this call. */
function rowCall(key: string): CallHandle {
  return {
    key,
    reference: null,
    attach: () => Promise.resolve(),
    detach: () => Promise.resolve(),
    checkpointed: null,
    checkpoint: () => Promise.resolve(),
    clearCheckpoint: () => Promise.resolve(),
  } as CallHandle;
}

type RowReport = {
  line: number;
  /** An invoice's rows. */
  lines?: number[];
  status: 'created' | 'wouldCreate' | 'existing' | 'repeated' | 'refused';
  document?: { schemaName: string; name: string };
  issues?: FieldIssue[];
};

class RollBack extends Error {}

export const importCsvTool: WriteTool = {
  name: 'import_csv',
  kind: 'write',
  logRequest: logCsvRequest,
  description:
    'Import a CSV file (#22) with a saved mapping (set_csv_mapping): each row makes one document of the mapping’s type through the tool that makes it (Party: create_party; Item: create_item; SalesInvoice / PurchaseInvoice: the draft tools, rows with the same `invoice` making one invoice), so a row is held to the same rules. Invoices are drafts, listed in `drafts` for request_batch_approval; one whose header fields differ between rows, or dated in a closed period (PERIOD_LOCKED), is refused. All or nothing: if any row is refused, nothing is kept and the refusals come back by line (`rows`, each with its issues). dryRun runs every row and rolls it all back. The same row again (in any file) creates nothing (`existing`); a row repeated in the file is `repeated`. Issue 321, Vietnam: `vatOnDirectSale` (drafts with VAT though the company pays it as a percentage of revenue): tell the Human its message and act on its `steps` before request_batch_approval. Refused before any row: an unknown mapping (NOT_FOUND), an empty file, a mapped column the header lacks, more than 2,000 rows. The log keeps the file as its SHA-256; columns the mapping does not read are listed in `unreadColumns` and kept nowhere.',
  input: importInput,
  /**
   * Issue 471: a saved "." is also what is saved when nobody chose, so it
   * doesn't answer. A saved "," does.
   */
  async askFirst({ fyo }, input: ImportArgs) {
    const mapping = await getCsvMapping(fyo, input.mapping.trim());
    if (!mapping) return [];
    // Saved before set_csv_mapping asked.
    const constants = constantIssues(
      mapping,
      companyCurrency(fyo),
      companyMinor(fyo)
    );
    if (constants.length)
      return constants.map(({ message }) => ({
        field: 'mapping',
        message: `In the saved mapping "${mapping.name}", ${message}. Save the mapping again with set_csv_mapping first. Nothing was imported or recorded`,
      }));
    const { rows } = readCsv(input.content, mapping.delimiter);
    const cells = amountCells(mapping, rows, companyCurrency(fyo));
    const sign =
      input.decimalSeparator ??
      (mapping.decimalSeparator === ',' ? ',' : undefined);
    return sign
      ? rateIssues(cells, sign)
      : twoWayIssues(readInTwoWays(cells, companyMinor(fyo)));
  },
  async run(ctx, input: ImportArgs, call) {
    const { fyo } = ctx;
    const mapping = await getCsvMapping(fyo, input.mapping.trim());
    if (!mapping)
      throw fieldError(
        'mapping',
        `CSV mapping "${input.mapping}" does not exist (set_csv_mapping)`,
        'NOT_FOUND'
      );
    const { header, rows } = readCsv(input.content, mapping.delimiter);
    // Nested tool calls retain their original record numbers (header = 1).
    // Only the owner's diagnostics move when blank or quoted lines are added.
    const recordNumber = new Map(rows.map((r, i) => [r.line, i + 2]));
    if (!rows.length)
      throw fieldError('content', 'needs a header row and at least one row');
    const missing = missingColumns(mapping, header);
    if (missing.length)
      throw fieldError(
        'content',
        `the header lacks the column(s) mapping "${
          mapping.name
        }" reads: ${missing.join(', ')}`
      );
    const twice = duplicateColumns(mapping, header);
    if (twice.length)
      throw fieldError(
        'content',
        `${twice.join(
          '; '
        )}: the header has a column the mapping reads twice (letter case ignored); keep one`
      );
    if (rows.length > MAX_CSV_ROWS)
      throw fieldError(
        'content',
        `has ${rows.length} rows; at most ${MAX_CSV_ROWS}`
      );

    const type = mapping.documentType;
    const tool = TOOLS[type];
    const source = `csv:${type}`;
    const report: RowReport[] = [];
    const seen = new Set<string>();
    const dryRun = Boolean(input.dryRun);
    const sign = input.decimalSeparator ?? mapping.decimalSeparator;
    const read = amountsRead(
      amountCells(mapping, rows, companyCurrency(fyo)),
      (x) => parseAmount(x, sign)
    );

    try {
      await withDbTransaction(fyo, async () => {
        const lock = INVOICE_TYPES.includes(type)
          ? (await getPeriodLock(fyo)).lockDate
          : null;
        for (const u of buildUnits(mapping, rows, input.decimalSeparator)) {
          const at = {
            line: u.line,
            ...(u.lines.length > 1 ? { lines: u.lines } : {}),
          };
          if (u.issues.length) {
            report.push({ ...at, status: 'refused', issues: u.issues });
            continue;
          }
          // An invoice's content, its lines in a canonical order (verifier-2
          // r19: the same invoice with its rows in another order is the
          // same invoice).
          const isInvoice = INVOICE_TYPES.includes(type);
          const content = isInvoice
            ? {
                ...u.input,
                items: [...(u.input.items as unknown[])]
                  .map((l) => JSON.stringify(l))
                  .sort()
                  .map((l) => JSON.parse(l) as unknown),
              }
            : u.input;
          const key = rowKey(
            type,
            u.key ? { ...content, invoice: u.key } : content
          );
          // With a source number, the number is the invoice's identity too:
          // the same number with other content is refused, never a second
          // draft (verifier-2 r19).
          const numberSource = `${source}:number`;
          const numberKey = isInvoice && u.key ? u.key : null;
          if (seen.has(key)) {
            report.push({ ...at, status: 'repeated' });
            continue;
          }
          seen.add(key);
          const done = await findImportRecord(fyo, source, key);
          if (done && (await fyo.db.exists(done.schemaName, done.name))) {
            report.push({
              ...at,
              status: 'existing',
              document: { schemaName: done.schemaName, name: done.name },
            });
            continue;
          }
          if (numberKey) {
            const same = await findImportRecord(fyo, numberSource, numberKey);
            if (same && (await fyo.db.exists(same.schemaName, same.name))) {
              // Lead tools-task r12: name the mapping it was first imported
              // with, and what can be done given its state.
              const [state] = (await fyo.db.getAllRaw(same.schemaName, {
                fields: ['submitted', 'cancelled'],
                filters: { name: same.name },
              })) as { submitted: unknown; cancelled: unknown }[];
              const first = await importSourceOf(
                fyo,
                same.schemaName,
                same.name
              );
              const via = first?.mapping ? ` (mapping "${first.mapping}")` : '';
              const what = state?.cancelled
                ? `, now cancelled, with other content; give this invoice another number`
                : state?.submitted
                ? `, now posted, with other content; correct it with a credit note, or give this invoice another number`
                : ` with other content; discard that draft first (discard_draft), or give this invoice another number`;
              report.push({
                ...at,
                status: 'refused',
                document: { schemaName: same.schemaName, name: same.name },
                issues: [
                  {
                    field: 'invoice',
                    message: `line ${u.line}, invoice: ${numberKey} was imported as ${same.name}${via}${what}`,
                    code: 'CONFLICT',
                  } as FieldIssue,
                ],
              });
              continue;
            }
          }
          // Lead tools-task r11: an invoice in a closed period is refused
          // here (a draft of it could never post).
          const date = typeof u.input.date === 'string' ? u.input.date : null;
          if (lock && date && date <= lock) {
            report.push({
              ...at,
              status: 'refused',
              issues: [
                {
                  field: 'date',
                  message: `line ${u.line}, date: ${date} is in the closed period (the books are closed up to ${lock})`,
                  code: 'PERIOD_LOCKED',
                } as FieldIssue,
              ],
            });
            continue;
          }
          try {
            const document = await withDbTransaction(fyo, async () => {
              const issues: FieldIssue[] = [];
              const rowKey = `${call.key}:line-${recordNumber.get(u.line)!}`;
              const parsed = tool.input.parse(
                {
                  ...u.input,
                  idempotencyKey: rowKey.slice(0, 200),
                  agentId: input.agentId,
                  reason: input.reason,
                },
                '',
                issues
              );
              if (!parsed || issues.length) throw validationError(issues);
              const out = await tool.run(
                { ...ctx, taxesUnsaid: true },
                parsed,
                rowCall(rowKey)
              );
              const ref = out.reference as { schemaName: string; name: string };
              await writeImportRecord(fyo, {
                source,
                sourceKey: key,
                schemaName: ref.schemaName,
                name: ref.name,
                agentId: input.agentId,
                key: call.key,
              });
              if (numberKey)
                await writeImportRecord(fyo, {
                  source: numberSource,
                  sourceKey: numberKey,
                  schemaName: ref.schemaName,
                  name: ref.name,
                  agentId: input.agentId,
                  key: call.key,
                });
              return ref;
            });
            report.push({
              ...at,
              status: dryRun ? 'wouldCreate' : 'created',
              document,
            });
          } catch (err) {
            report.push({
              ...at,
              status: 'refused',
              issues: rowIssues(err, u.line, type),
            });
          }
        }
        if (dryRun || report.some((x) => x.status === 'refused'))
          throw new RollBack();
      });
    } catch (err) {
      if (!(err instanceof RollBack)) throw err;
    }

    const count = (s: RowReport['status']) =>
      report.filter((x) => x.status === s).length;
    const totals = {
      rows: rows.length,
      created: count('created'),
      wouldCreate: count('wouldCreate'),
      existing: count('existing'),
      repeated: count('repeated'),
      refused: count('refused'),
    };
    const refused = report.filter((x) => x.status === 'refused');
    if (refused.length && !dryRun) {
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `content: ${refused.length} of ${
          rows.length
        } row(s) refused; nothing was imported. ${refused
          .slice(0, 10)
          .flatMap((x) => (x.issues ?? []).map((i) => i.message))
          .join('; ')}${refused.length > 10 ? '; …' : ''}`,
        {
          field: 'content',
          issues: refused.flatMap((x) => x.issues ?? []),
          rows: refused,
          totals,
        }
      );
    }
    // Invoices are drafts: request_batch_approval for them, then
    // submit_batch.
    const drafts = INVOICE_TYPES.includes(type)
      ? report.flatMap((x) =>
          x.status === 'created' && x.document ? [x.document] : []
        )
      : [];
    return {
      result: {
        mapping: mapping.name,
        documentType: type,
        dryRun,
        totals,
        rows: report,
        documents: report
          .filter((x) => x.status === 'created')
          .map((x) => x.document),
        drafts,
        // Issue 321: VAT on sales of a company that pays it on revenue.
        ...(await vatOnDirectSalesField(fyo, drafts)),
        unreadColumns: unreadColumns(mapping, header),
        ...(read.length ? { amountsRead: read } : {}),
      },
    };
  },
};

/**
 * Lead tools-task r12: where a document came from, when import_csv made it:
 * the mapping, the source's number (invoices with one) and when, read from
 * the import record and its call. Read-only and outside the document's
 * content: it is never signed, so it can't make an approval stale.
 */
export async function importSourceOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<{
  mapping: string | null;
  number: string | null;
  importedAt: string | null;
} | null> {
  const records = (await fyo.db.getAllRaw('AgentImportRecord', {
    fields: ['source', 'sourceKey', 'importKey'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      source: ['like', 'csv:%'],
    },
  })) as { source: string; sourceKey: string; importKey: string | null }[];
  if (!records.length) return null;
  const numbered = records.find((r) => r.source.endsWith(':number'));
  const key = (numbered ?? records[0]).importKey;
  let mapping: string | null = null;
  let importedAt: string | null = null;
  if (key) {
    const [call] = (await fyo.db.getAllRaw('AgentToolCall', {
      fields: ['request', 'completedAt'],
      filters: { name: key },
    })) as { request: string | null; completedAt: string | null }[];
    try {
      mapping =
        ((JSON.parse(call?.request ?? '{}') as { mapping?: string }).mapping ??
          null) ||
        null;
    } catch {
      mapping = null;
    }
    importedAt = call?.completedAt ?? null;
  }
  return { mapping, number: numbered?.sourceKey ?? null, importedAt };
}

/**
 * Past imports (the view): the completed import_csv calls, newest first,
 * from the tool-call log (which holds the file as its hash only).
 */
export async function pastCsvImports(
  fyo: Fyo,
  options: { mapping?: string; limit?: number } = {}
) {
  const rows = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name', 'agentId', 'reason', 'request', 'response', 'completedAt'],
    filters: { tool: 'import_csv', status: 'completed' },
    orderBy: 'completedAt',
    order: 'desc',
  })) as Record<string, unknown>[];
  const parse = (v: unknown) => {
    try {
      return typeof v === 'string'
        ? (JSON.parse(v) as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const out = rows
    .map((r) => {
      const req = parse(r.request) ?? {};
      const res = parse(r.response) ?? {};
      return {
        call: r.name as string,
        agentId: r.agentId as string,
        reason: (r.reason as string) ?? null,
        completedAt: (r.completedAt as string) ?? null,
        mapping: (res.mapping as string) ?? (req.mapping as string) ?? null,
        documentType: (res.documentType as string) ?? null,
        dryRun: Boolean(res.dryRun),
        file: req.content ?? null,
        totals: res.totals ?? null,
        documents: res.documents ?? [],
      };
    })
    .filter((x) => !options.mapping || x.mapping === options.mapping);
  return out.slice(0, options.limit ?? 100);
}

export const CSV_IMPORT_TOOLS = [
  setCsvMappingTool,
  getCsvMappingsTool,
  importCsvTool,
];
