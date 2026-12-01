/**
 * #22: CSV imports (tools-dev, master 28d7290a), read-only for the page.
 * No Vue, no DOM (tested in ui/tests/testApprovalUi.spec.ts).
 *
 * - `importSource` on a document (the document view) and on each batch item
 *   (`GET /api/approvals/APB-…?items=1`): where `import_csv` made it from,
 *   `{ mapping, number, importedAt }`, or null. It is read from the import
 *   record, outside the document's content: never signed, so it never makes
 *   an approval stale, and the page never shows it as part of what is
 *   approved.
 * - `GET /api/view/csv-imports?mapping&limit`: the saved mappings, each
 *   document type's fields, the completed imports (newest first), and with
 *   `mapping` its history. Importing is the agent's tool (`import_csv`),
 *   never the page's.
 */

/** The document types import_csv makes (agent-tools/imports/csvImport.ts). */
export const CSV_DOCUMENT_TYPES = [
  'Party',
  'Item',
  'SalesInvoice',
  'PurchaseInvoice',
] as const;
export type CsvDocumentType = typeof CSV_DOCUMENT_TYPES[number];

/** The date formats a mapping reads. */
export const CSV_DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD.MM.YYYY',
] as const;

export interface ImportSource {
  mapping: string | null;
  /** The source's own number (an invoice's), or null without one. */
  number: string | null;
  importedAt: string | null;
}

export interface CsvFieldMapping {
  field: string;
  column?: string;
  constant?: string;
  invert?: boolean;
  dateFormat?: string;
}

export interface CsvMapping {
  name: string;
  documentType: string;
  delimiter: string;
  dateFormat: string;
  decimalSeparator: string;
  fields: CsvFieldMapping[];
}

export interface CsvFieldDef {
  field: string;
  type: string;
  required: boolean;
  values?: string[];
  description: string;
}

export interface CsvImportTotals {
  rows: number;
  created: number;
  wouldCreate: number;
  existing: number;
  repeated: number;
  refused: number;
}

export interface CsvImport {
  call: string;
  agentId: string;
  reason: string | null;
  completedAt: string | null;
  mapping: string | null;
  documentType: string | null;
  dryRun: boolean;
  /** The file as the call log keeps it: its hash and size, never its text. */
  file: { sha256: string; characters: number; lines: number } | null;
  totals: CsvImportTotals | null;
  documents: { schemaName: string; name: string }[];
}

export interface CsvMappingChange {
  at?: string;
  tool: string;
  kind: string;
  before: unknown;
  after: unknown;
  note: string | null;
}

export interface CsvImportsView {
  mappings: CsvMapping[];
  fields: Record<string, CsvFieldDef[]>;
  imports: CsvImport[];
  history: CsvMappingChange[] | null;
}

/** The import source as read from a view: the shape, or null. */
export function importSourceOf(value: unknown): ImportSource | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === 'string' && x ? x : null);
  const out = {
    mapping: str(v.mapping),
    number: str(v.number),
    importedAt: str(v.importedAt),
  };
  return out.mapping || out.number || out.importedAt ? out : null;
}

/**
 * The words for an import source, as parts joined by ", ": "Imported from
 * {mapping}" (or from a CSV file, mapping unknown), "source number
 * {number}", "on {date}", leaving out what it doesn't have.
 */
export function importSourceParts(
  s: ImportSource
): { key: string; params: Record<string, string> }[] {
  const out: { key: string; params: Record<string, string> }[] = [
    s.mapping
      ? { key: 'importSource.from', params: { mapping: s.mapping } }
      : { key: 'importSource.fromFile', params: {} },
  ];
  if (s.number)
    out.push({ key: 'importSource.number', params: { number: s.number } });
  if (s.importedAt)
    out.push({ key: 'importSource.on', params: { date: s.importedAt } });
  return out;
}

/** The fields a mapping maps, by the type's catalogue order. */
export function mappedFields(
  m: CsvMapping,
  catalog: CsvFieldDef[] | undefined
): CsvFieldMapping[] {
  if (!catalog) return m.fields;
  const order = new Map(catalog.map((f, i) => [f.field, i]));
  return [...m.fields].sort(
    (a, b) => (order.get(a.field) ?? 999) - (order.get(b.field) ?? 999)
  );
}

/** Required fields of the type the mapping doesn't fill (the server refuses). */
export function unmappedRequired(
  m: CsvMapping,
  catalog: CsvFieldDef[] | undefined
): string[] {
  const have = new Set(m.fields.map((f) => f.field));
  return (catalog ?? [])
    .filter((f) => f.required && !have.has(f.field))
    .map((f) => f.field);
}

/** The delimiter in words ("," ";" or a tab). */
export function delimiterKey(d: string): string {
  return d === '\t'
    ? 'csvImports.delimiter.tab'
    : d === ';'
    ? 'csvImports.delimiter.semicolon'
    : 'csvImports.delimiter.comma';
}

/** A document type in words, or null (shown as given). */
export function csvTypeKey(t: string | null | undefined): string | null {
  return t && (CSV_DOCUMENT_TYPES as readonly string[]).includes(t)
    ? `csvImports.type.${t}`
    : null;
}
