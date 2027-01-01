/**
 * #22: CSV import for any document type, the pure part: the field catalogs,
 * the mapping (CSV column → field, with transforms), and turning a CSV row
 * into the input of the tool that makes the document. No fyo here.
 *
 * Each document type is made by its own tool (create_party, create_item,
 * and, in the second part, the invoice draft tools), so a row is checked by
 * the same rules as when an agent calls that tool. This module only builds
 * the tool's input from the row.
 */
import { csvLineIndex, csvWidthProblem } from 'models/bank/csvSource';
import { createHash } from 'crypto';
import { fieldError, FieldIssue } from '../errors';
import { parseCsv } from 'models/bank/csv';
import { formatUnits, parseUnits } from '../decimal';
import { groupsOfThree, withoutGroups } from 'utils/groupsOfThree';
import type { FileCell } from './fileAmounts';

export const CSV_DOCUMENT_TYPES = [
  'Party',
  'Item',
  'SalesInvoice',
  'PurchaseInvoice',
] as const;
export const INVOICE_TYPES: readonly CsvDocumentType[] = [
  'SalesInvoice',
  'PurchaseInvoice',
];
export type CsvDocumentType = typeof CSV_DOCUMENT_TYPES[number];

export const DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD.MM.YYYY',
] as const;
export type DateFormat = typeof DATE_FORMATS[number];

type FieldType =
  | 'string'
  | 'money'
  | 'quantity'
  | 'date'
  | 'boolean'
  | 'nullable';

interface FieldDef {
  type: FieldType;
  required: boolean;
  /**
   * Invoices: a header field is the invoice's (the same on every row of
   * one invoice), a line field each row's. `invoice` groups the rows.
   */
  level?: 'header' | 'line' | 'key';
  /** The values the tool accepts, when it takes one of a few. */
  values?: readonly string[];
  description: string;
}

/** What each document type's tool takes, and how a cell becomes it. */
export const CSV_FIELDS = {
  Party: {
    name: { type: 'string', required: true, description: 'Unique party name.' },
    role: {
      type: 'string',
      required: true,
      values: ['Customer', 'Supplier', 'Both'],
      description: 'Customer, Supplier or Both.',
    },
    email: { type: 'string', required: false, description: 'Email.' },
    phone: { type: 'string', required: false, description: 'Phone.' },
    taxId: { type: 'string', required: false, description: 'Tax ID.' },
    currency: {
      type: 'string',
      required: false,
      description: 'ISO currency code; default the company currency.',
    },
  },
  Item: {
    name: { type: 'string', required: true, description: 'Unique item name.' },
    for: {
      type: 'string',
      required: true,
      values: ['Sales', 'Purchases', 'Both'],
      description: 'Sales, Purchases or Both.',
    },
    itemType: {
      type: 'string',
      required: true,
      values: ['Product', 'Service'],
      description: 'Product or Service.',
    },
    incomeAccount: {
      type: 'string',
      required: true,
      description: 'Leaf income account, by name.',
    },
    expenseAccount: {
      type: 'string',
      required: false,
      description: 'Leaf expense account, by name.',
    },
    tax: {
      type: 'nullable',
      required: true,
      description: 'Default tax template, or empty for none.',
    },
    rate: { type: 'money', required: false, description: 'List price.' },
    unit: {
      type: 'string',
      required: false,
      description: 'Unit; default Unit.',
    },
    description: {
      type: 'string',
      required: false,
      description: 'Description.',
    },
    hsnCode: {
      type: 'string',
      required: false,
      description: 'HSN/SAC (India).',
    },
    trackItem: {
      type: 'boolean',
      required: false,
      description: 'A stock item (yes/no).',
    },
  },
} as unknown as Record<CsvDocumentType, Record<string, FieldDef>>;

function invoiceFields(side: 'sales' | 'purchase'): Record<string, FieldDef> {
  const account = side === 'sales' ? 'receivableAccount' : 'payableAccount';
  return {
    invoice: {
      type: 'string',
      required: false,
      level: 'key',
      description:
        "The source's invoice number: rows with the same one make one invoice (its lines). Without it, each row is an invoice.",
    },
    party: {
      type: 'string',
      required: true,
      level: 'header',
      description: side === 'sales' ? 'Customer name.' : 'Supplier name.',
    },
    date: {
      type: 'date',
      required: true,
      level: 'header',
      description: 'Invoice date.',
    },
    [account]: {
      type: 'string',
      required: false,
      level: 'header',
      description: `${
        side === 'sales' ? 'Receivable' : 'Payable'
      } account; default the party's.`,
    },
    exchangeRate: {
      type: 'money',
      required: false,
      level: 'header',
      description: "A foreign-currency party's rate to the company currency.",
    },
    vndRate: {
      type: 'money',
      required: false,
      level: 'header',
      description:
        "For a party in VND on books kept in another currency, instead of exchangeRate: the đồng for one unit of the books' currency, as the bank prints it.",
    },
    terms: {
      type: 'string',
      required: false,
      level: 'header',
      description: 'Terms.',
    },
    priceList: {
      type: 'string',
      required: false,
      level: 'header',
      description: 'Price list a line without a rate takes its rate from.',
    },
    // Issue 238: the supplier's own bill number (purchases only).
    ...(side === 'purchase'
      ? {
          supplierReference: {
            type: 'string',
            required: false,
            level: 'header',
            description:
              "The number printed on the supplier's own bill, as written (Supplier's bill number).",
          } as FieldDef,
        }
      : {}),
    item: {
      type: 'string',
      required: true,
      level: 'line',
      description: 'Item name.',
    },
    quantity: {
      type: 'quantity',
      required: true,
      level: 'line',
      description: 'Quantity, > 0.',
    },
    rate: {
      type: 'money',
      required: false,
      level: 'line',
      description: 'Unit price or cost before tax.',
    },
    tax: {
      type: 'nullable',
      required: true,
      level: 'line',
      description: 'Tax template, or empty for none.',
    },
    description: {
      type: 'string',
      required: false,
      level: 'line',
      description: 'Line description.',
    },
    unit: {
      type: 'string',
      required: false,
      level: 'line',
      description: 'Unit; default the stock unit.',
    },
  };
}
CSV_FIELDS.SalesInvoice = invoiceFields('sales');
CSV_FIELDS.PurchaseInvoice = invoiceFields('purchase');

/** The tool that makes each document type. */
export const CSV_TOOL: Record<CsvDocumentType, string> = {
  Party: 'create_party',
  Item: 'create_item',
  SalesInvoice: 'create_draft_sales_invoice',
  PurchaseInvoice: 'create_draft_purchase_invoice',
};

export interface FieldMapping {
  field: string;
  /** The CSV column, by its header. */
  column?: string;
  /** Or a value for every row. */
  constant?: string;
  /** money: multiply by −1 (a file that writes credits positive). */
  invert?: boolean;
  /** date: this column's format, instead of the mapping's. */
  dateFormat?: DateFormat;
}

export interface CsvMapping {
  name: string;
  documentType: CsvDocumentType;
  delimiter: ',' | ';' | '\t';
  dateFormat: DateFormat;
  decimalSeparator: '.' | ',';
  fields: FieldMapping[];
}

/** The mapping's own problems (unknown or missing fields, both or neither). */
export function checkMapping(m: CsvMapping): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const catalog = CSV_FIELDS[m.documentType];
  const seen = new Set<string>();
  m.fields.forEach((f, i) => {
    const at = `fields[${i}]`;
    if (!catalog[f.field]) {
      issues.push({
        field: `${at}.field`,
        message: `${m.documentType} has no field "${
          f.field
        }"; its fields are ${Object.keys(catalog).join(', ')}`,
      });
      return;
    }
    if (seen.has(f.field))
      issues.push({
        field: `${at}.field`,
        message: `"${f.field}" is mapped twice`,
      });
    seen.add(f.field);
    const hasColumn = f.column !== undefined && f.column.trim() !== '';
    if (hasColumn === (f.constant !== undefined))
      issues.push({
        field: at,
        message: 'give `column` or `constant`, exactly one',
      });
    const def = catalog[f.field];
    if (f.invert && def.type !== 'money')
      issues.push({ field: `${at}.invert`, message: 'is for amounts only' });
    if (f.dateFormat && def.type !== 'date')
      issues.push({ field: `${at}.dateFormat`, message: 'is for dates only' });
    if (
      f.constant !== undefined &&
      def.values &&
      !def.values.includes(f.constant)
    )
      issues.push({
        field: `${at}.constant`,
        message: `must be one of ${def.values.join(', ')}`,
      });
  });
  for (const [field, def] of Object.entries(catalog))
    if (def.required && !seen.has(field))
      issues.push({
        field: 'fields',
        message: `${m.documentType} needs "${field}" (a column or a constant)`,
      });
  return issues;
}

/* ------------------------------------------------------------------ */
/* Reading the file                                                    */
/* ------------------------------------------------------------------ */

/**
 * A column's key: composed (NFC), trimmed, lower case. Lead tools-task r14:
 * every cell is composed as the file is read, so a name typed decomposed
 * (Unikey's "Unicode tổ hợp") matches the same name stored composed, and a
 * new one is stored composed, never as a second, look-alike party.
 */
export const colKey = (h: string) => h.normalize('NFC').trim().toLowerCase();

export interface CsvRow {
  /** The line in the file (1 is the header). */
  line: number;
  cells: Record<string, string>;
}

export function readCsv(
  content: string,
  delimiter: string
): { header: string[]; rows: CsvRow[] } {
  const parsed = parseCsv(content, delimiter);
  const problem = csvWidthProblem(parsed);
  if (problem) throw fieldError('content', problem);
  const grid = parsed
    .map((cells, i) => ({
      cells: cells.map((c) => c.normalize('NFC').trim()),
      line: csvLineIndex(cells, i) + 1,
    }))
    .filter((r) => r.cells.some((c) => c !== ''));
  if (!grid.length) return { header: [], rows: [] };
  const header = grid[0].cells;
  const rows = grid.slice(1).map((r) => {
    const cells: Record<string, string> = {};
    header.forEach((h, i) => (cells[colKey(h)] = r.cells[i] ?? ''));
    return { line: r.line, cells };
  });
  return { header, rows };
}

/** Mapped columns the header lacks (compared without letter case). */
export function missingColumns(m: CsvMapping, header: string[]): string[] {
  const have = new Set(header.map(colKey));
  return m.fields
    .filter((f) => f.column !== undefined && f.column.trim() !== '')
    .map((f) => f.column as string)
    .filter((c) => !have.has(colKey(c)));
}

/**
 * Columns the mapping reads that the header has twice, letter case
 * ignored (verifier-2 r18 note 1): which one to read would be a guess, so
 * the file is refused.
 */
export function duplicateColumns(m: CsvMapping, header: string[]): string[] {
  const read = new Set(
    m.fields.filter((f) => f.column).map((f) => colKey(f.column as string))
  );
  const seen = new Map<string, number>();
  const out: string[] = [];
  header.forEach((h, i) => {
    const k = colKey(h);
    if (!read.has(k)) return;
    if (seen.has(k))
      out.push(`columns ${seen.get(k)! + 1} and ${i + 1} both read as "${h}"`);
    else seen.set(k, i);
  });
  return out;
}

/** Columns the mapping does not read (reported, never kept). */
export function unreadColumns(m: CsvMapping, header: string[]): string[] {
  const read = new Set(
    m.fields.filter((f) => f.column).map((f) => colKey(f.column as string))
  );
  return header.filter((h) => h && !read.has(colKey(h)));
}

/* ------------------------------------------------------------------ */
/* Transforms                                                          */
/* ------------------------------------------------------------------ */

export const invalidDateMessage = (where: string, format: DateFormat) =>
  `${where}: is not a date in ${format}`;

function parseDate(value: string, format: DateFormat): string | null {
  const patterns: Record<
    DateFormat,
    [RegExp, (m: RegExpMatchArray) => string[]]
  > = {
    'YYYY-MM-DD': [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (m) => [m[1], m[2], m[3]]],
    'DD/MM/YYYY': [
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
      (m) => [m[3], m[2], m[1]],
    ],
    'MM/DD/YYYY': [
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
      (m) => [m[3], m[1], m[2]],
    ],
    'DD.MM.YYYY': [
      /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/,
      (m) => [m[3], m[2], m[1]],
    ],
  };
  const [re, pick] = patterns[format];
  const m = value.match(re);
  if (!m) return null;
  const [y, mo, d] = pick(m);
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === iso
    ? iso
    : null;
}

// Only remove group marks between complete groups of three in the integer
// part. A space inside a fraction or a short group can change the value.
export function ungroupSpaces(digits: string): string | null {
  if (!/\s/.test(digits)) return digits;
  if (!/^\d{1,3}(?:[\t \u00a0\u2009\u202f]\d{3})+(?:[.,]\d+)?$/.test(digits))
    return null;
  return digits.replace(/[\t \u00a0\u2009\u202f]/g, '');
}

/**
 * An amount in the mapping's format: the decimal sign as given, the other
 * of `.` and `,` (or a space) as thousands grouping, a leading minus or
 * parentheses for negative. Null when it does not read as one.
 */
export function parseAmount(value: string, decimal: '.' | ','): string | null {
  let v = value.trim();
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  } else if (v.startsWith('-')) {
    negative = true;
    v = v.slice(1);
  }
  const digits = ungroupSpaces(v.trim());
  if (digits === null) return null;
  const group = decimal === '.' ? ',' : '.';
  const re =
    decimal === '.'
      ? /^([1-9]\d{0,2}(,\d{3})+|\d+)(\.\d+)?$/
      : /^([1-9]\d{0,2}(\.\d{3})+|\d+)(,\d+)?$/;
  if (!re.test(digits)) return null;
  v = digits.split(group).join('').replace(decimal, '.');
  v = v.replace(/^0+(?=\d)/, '');
  return negative && !/^0(\.0+)?$/.test(v) ? `-${v}` : v;
}

/**
 * For a layout that has no setting for it (journal, trial balance, VAT lists):
 * with the file's decimal sign stated, as the mapping's; else plain decimals.
 */
export function readAmount(text: string, decimal?: '.' | ','): string | null {
  if (decimal !== ',') {
    const plain = parseUnits(text);
    if (plain !== null) return formatUnits(plain, 0);
  }
  return decimal ? parseAmount(text, decimal) : null;
}

/**
 * Issue 471, after "is not a number": the sign that would read it, or both
 * readings where no sign was stated and each one would.
 */
export function otherSign(texts: string[], decimal?: '.' | ','): string {
  for (const text of texts) {
    if (!text || readAmount(text, decimal) !== null) continue;
    const signs = (['.', ','] as const).flatMap((sign) => {
      // Without the file's zeros: 500, as 500.000 is the question again.
      const units =
        sign === decimal ? null : parseUnits(parseAmount(text, sign) ?? '');
      return units === null ? [] : [{ sign, value: formatUnits(units, 0) }];
    });
    const cell = JSON.stringify(text);
    const again = 'send the import again with it and a new idempotencyKey';
    if (signs.length === 2)
      return `: ${cell} is ${signs[0].value} with decimalSeparator "." or ${signs[1].value} with ",". Find out which, or ask the Human, and ${again}`;
    if (signs.length)
      return `${decimal ? ` with "${decimal}" for decimals` : ''}: ${cell} is ${
        signs[0].value
      } with decimalSeparator "${
        signs[0].sign
      }". If the file is written so, ${again}`;
  }
  return '';
}

/** Issue 471: a dollar or a euro is a thousand or more of these. */
const LITTLE_WORTH = new Set(
  'VND IDR LAK KHR MMK MNT KRW UZS IRR IQD LBP SYP COP PYG ARS CLP AOA NGN TZS UGX RWF BIF GNF MGA MWK CDF SSP'.split(
    ' '
  )
);

/** What a rate in this currency is. */
const rateKind = (currency: string): 'rate' | 'dong' =>
  LITTLE_WORTH.has(currency) ? 'dong' : 'rate';

/** Issue 471: what a field holds, if an amount. */
function amountOf(
  m: CsvMapping,
  field: string,
  currency: string
): FileCell['of'] | null {
  const { type } = CSV_FIELDS[m.documentType][field] ?? {};
  if (type === 'quantity') return 'number';
  if (type !== 'money') return null;
  if (field === 'vndRate') return 'dong';
  return field === 'exchangeRate' ? rateKind(currency) : 'money';
}

/** Issue 471: the cells of a file that a mapping reads as amounts. */
export function amountCells(
  m: CsvMapping,
  rows: CsvRow[],
  /** The books' currency. */
  currency: string
): FileCell[] {
  const fields = m.fields.flatMap((f) => {
    const of = amountOf(m, f.field, currency);
    return of && f.column !== undefined
      ? [{ column: f.column, key: colKey(f.column), of }]
      : [];
  });
  return rows.flatMap((r) =>
    fields.flatMap(({ column, key, of }) =>
      r.cells[key] ? [{ line: r.line, column, text: r.cells[key], of }] : []
    )
  );
}

/**
 * Issue 471: a constant goes into every document, and no file shows how it is
 * meant. Asked about as an amount that an agent sends (typedAmounts.ts).
 */
export function constantIssues(
  m: CsvMapping,
  currency: string,
  decimals: number
): FieldIssue[] {
  return m.fields.flatMap((f, i) => {
    const of = amountOf(m, f.field, currency);
    const text = f.constant?.trim() ?? '';
    const two = of && groupsOfThree(text.replace(/^-/, ''));
    if (!two || two.decimal === null) return [];
    const isDecimal = text.includes(m.decimalSeparator);
    // How a rate of 1.085 and dinars are written.
    if (isDecimal && (of === 'rate' || (of === 'money' && decimals > 2)))
      return [];
    const sign = text.startsWith('-') ? '-' : '';
    const small = withoutGroups(two.decimal).replace('.', m.decimalSeparator);
    return [
      {
        field: `fields[${i}].constant`,
        message: `${JSON.stringify(text)} for ${f.field} can mean ${sign}${
          two.whole
        } or ${sign}${
          two.decimal
        }, and isn't guessed: it goes into every document. Send "${sign}${
          two.whole
        }", or "${sign}${small}" if ${sign}${
          two.decimal
        } is meant. If you can't tell, ask the Human`,
      },
    ];
  });
}

/** Fields that may hold line breaks. */
const FREE_TEXT = new Set(['description', 'terms']);
const TRUE = /^(yes|y|true|1|x)$/i;
const FALSE = /^(no|n|false|0|)$/i;

export interface BuiltRow {
  line: number;
  input: Record<string, unknown>;
  issues: FieldIssue[];
}

/**
 * The tool input for one row. Problems name the line and the field, never
 * the cell's value.
 */
export function buildRow(
  m: CsvMapping,
  row: CsvRow,
  /** The file's decimal sign, if stated for this import (issue 471). */
  stated?: '.' | ','
): BuiltRow {
  const catalog = CSV_FIELDS[m.documentType];
  const input: Record<string, unknown> = {};
  const issues: FieldIssue[] = [];
  for (const f of m.fields) {
    const def = catalog[f.field];
    const raw =
      f.constant !== undefined
        ? f.constant.normalize('NFC')
        : row.cells[colKey(f.column as string)] ?? '';
    // A constant is the mapping's, not the file's.
    const sign =
      f.constant === undefined && stated ? stated : m.decimalSeparator;
    const where = `line ${row.line}, ${f.field}${
      f.column ? ` (column "${f.column}")` : ''
    }`;
    if (raw === '') {
      if (def.type === 'nullable') input[f.field] = null;
      else if (def.required)
        issues.push({ field: f.field, message: `${where}: is empty` });
      continue;
    }
    switch (def.type) {
      case 'string':
      case 'nullable':
        // verifier-2 r18 note 2: a quoted cell can carry a line break or a
        // control character into a name; only free text may have them.
        if (!FREE_TEXT.has(f.field) && /[\u0000-\u001f\u007f]/.test(raw)) {
          issues.push({
            field: f.field,
            message: `${where}: has a line break or control character`,
          });
          break;
        }
        if (def.values) {
          const match = def.values.find(
            (v) => v.toLowerCase() === raw.toLowerCase()
          );
          if (!match)
            issues.push({
              field: f.field,
              message: `${where}: must be one of ${def.values.join(', ')}`,
            });
          else input[f.field] = match;
        } else input[f.field] = raw;
        break;
      case 'quantity': {
        const v = parseAmount(raw, sign);
        if (v === null || v.startsWith('-') || Number(v) === 0)
          issues.push({
            field: f.field,
            message: `${where}: is not a quantity above 0 with "${sign}" for decimals`,
          });
        else input[f.field] = Number(v);
        break;
      }
      case 'money': {
        const v = parseAmount(raw, sign);
        if (v === null)
          issues.push({
            field: f.field,
            message: `${where}: is not an amount with "${sign}" for decimals`,
          });
        else
          input[f.field] =
            f.invert && v !== '0'
              ? v.startsWith('-')
                ? v.slice(1)
                : `-${v}`
              : v;
        break;
      }
      case 'date': {
        const format = f.dateFormat ?? m.dateFormat;
        const v = parseDate(raw, format);
        if (v === null)
          issues.push({
            field: f.field,
            message: invalidDateMessage(where, format),
          });
        else input[f.field] = v;
        break;
      }
      case 'boolean':
        if (TRUE.test(raw)) input[f.field] = true;
        else if (FALSE.test(raw)) input[f.field] = false;
        else
          issues.push({
            field: f.field,
            message: `${where}: must be yes or no`,
          });
        break;
    }
  }
  return { line: row.line, input, issues };
}

/**
 * A row's identity: the document type and what the row makes, as the tool
 * receives it. The same row in any file, under any mapping, is the same.
 */
export function rowKey(type: CsvDocumentType, input: Record<string, unknown>) {
  const keys = Object.keys(input).sort();
  return createHash('sha256')
    .update(JSON.stringify([type, keys.map((k) => [k, input[k]])]))
    .digest('hex');
}

/* ------------------------------------------------------------------ */
/* Invoices: rows grouped into documents                               */
/* ------------------------------------------------------------------ */

export interface BuiltUnit {
  /** The first line of the unit, and all its lines. */
  line: number;
  lines: number[];
  /** The source's own key (an invoice number), when mapped. */
  key: string | null;
  /** The tool input. */
  input: Record<string, unknown>;
  issues: FieldIssue[];
}

/**
 * Rows to documents. For a master, each row is one. For an invoice, rows
 * with the same `invoice` are one invoice: its header fields must be the
 * same on each of them (the lines that differ are named), its line fields
 * make one line each.
 */
export function buildUnits(
  m: CsvMapping,
  rows: CsvRow[],
  stated?: '.' | ','
): BuiltUnit[] {
  const built = rows.map((r) => buildRow(m, r, stated));
  if (!INVOICE_TYPES.includes(m.documentType))
    return built.map((b) => ({
      line: b.line,
      lines: [b.line],
      key: null,
      input: b.input,
      issues: b.issues,
    }));
  const catalog = CSV_FIELDS[m.documentType];
  const levelOf = (f: string) => catalog[f]?.level ?? 'header';
  const groups = new Map<string, BuiltRow[]>();
  for (const b of built) {
    const k =
      typeof b.input.invoice === 'string' && b.input.invoice
        ? `key:${b.input.invoice}`
        : `line:${b.line}`;
    groups.set(k, [...(groups.get(k) ?? []), b]);
  }
  const units: BuiltUnit[] = [];
  for (const [k, group] of groups) {
    const first = group[0];
    const header: Record<string, unknown> = {};
    const issues: FieldIssue[] = group.flatMap((b) => b.issues);
    for (const [f, v] of Object.entries(first.input))
      if (levelOf(f) === 'header') header[f] = v;
    for (const b of group.slice(1))
      for (const f of Object.keys(catalog).filter(
        (x) => levelOf(x) === 'header'
      )) {
        if (JSON.stringify(b.input[f]) !== JSON.stringify(first.input[f]))
          issues.push({
            field: f,
            message: `line ${b.line}, ${f}: differs from line ${first.line} of the same invoice`,
          });
      }
    const items = group.map((b) => {
      const line: Record<string, unknown> = {};
      for (const [f, v] of Object.entries(b.input))
        if (levelOf(f) === 'line') line[f] = v;
      if (!('tax' in line)) line.tax = null;
      return line;
    });
    units.push({
      line: first.line,
      lines: group.map((b) => b.line),
      key: k.startsWith('key:') ? k.slice(4) : null,
      input: { ...header, items },
      issues,
    });
  }
  return units;
}
