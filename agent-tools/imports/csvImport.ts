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
import { createHash } from 'crypto';
import { FieldIssue } from '../errors';
import { parseCsv } from 'models/bank/csv';

export const CSV_DOCUMENT_TYPES = ['Party', 'Item'] as const;
export type CsvDocumentType = typeof CSV_DOCUMENT_TYPES[number];

export const DATE_FORMATS = [
  'YYYY-MM-DD',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
  'DD.MM.YYYY',
] as const;
export type DateFormat = typeof DATE_FORMATS[number];

type FieldType = 'string' | 'money' | 'date' | 'boolean' | 'nullable';

interface FieldDef {
  type: FieldType;
  required: boolean;
  /** The values the tool accepts, when it takes one of a few. */
  values?: readonly string[];
  description: string;
}

/** What each document type's tool takes, and how a cell becomes it. */
export const CSV_FIELDS: Record<CsvDocumentType, Record<string, FieldDef>> = {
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
};

/** The tool that makes each document type. */
export const CSV_TOOL: Record<CsvDocumentType, string> = {
  Party: 'create_party',
  Item: 'create_item',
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

export interface CsvRow {
  /** The line in the file (1 is the header). */
  line: number;
  cells: Record<string, string>;
}

export function readCsv(
  content: string,
  delimiter: string
): { header: string[]; rows: CsvRow[] } {
  const grid = parseCsv(content.replace(/^﻿/, ''), delimiter)
    .map((cells, i) => ({ cells: cells.map((c) => c.trim()), line: i + 1 }))
    .filter((r) => r.cells.some((c) => c !== ''));
  if (!grid.length) return { header: [], rows: [] };
  const header = grid[0].cells;
  const rows = grid.slice(1).map((r) => {
    const cells: Record<string, string> = {};
    header.forEach((h, i) => (cells[h.toLowerCase()] = r.cells[i] ?? ''));
    return { line: r.line, cells };
  });
  return { header, rows };
}

/** Mapped columns the header lacks (compared without letter case). */
export function missingColumns(m: CsvMapping, header: string[]): string[] {
  const have = new Set(header.map((h) => h.toLowerCase()));
  return m.fields
    .filter((f) => f.column !== undefined && f.column.trim() !== '')
    .map((f) => f.column as string)
    .filter((c) => !have.has(c.trim().toLowerCase()));
}

/** Columns the mapping does not read (reported, never kept). */
export function unreadColumns(m: CsvMapping, header: string[]): string[] {
  const read = new Set(
    m.fields
      .filter((f) => f.column)
      .map((f) => (f.column as string).trim().toLowerCase())
  );
  return header.filter((h) => h && !read.has(h.toLowerCase()));
}

/* ------------------------------------------------------------------ */
/* Transforms                                                          */
/* ------------------------------------------------------------------ */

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

/**
 * An amount in the mapping's format: the decimal sign as given, the other
 * of `.` and `,` (or a space) as thousands grouping, a leading minus or
 * parentheses for negative. Null when it does not read as one.
 */
export function parseAmount(value: string, decimal: '.' | ','): string | null {
  let v = value.replace(/\s/g, '');
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  }
  if (v.startsWith('-')) {
    negative = !negative;
    v = v.slice(1);
  }
  const group = decimal === '.' ? ',' : '.';
  const re =
    decimal === '.'
      ? /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/
      : /^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/;
  if (!re.test(v)) return null;
  v = v.split(group).join('').replace(decimal, '.');
  v = v.replace(/^0+(?=\d)/, '');
  return negative && !/^0(\.0+)?$/.test(v) ? `-${v}` : v;
}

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
export function buildRow(m: CsvMapping, row: CsvRow): BuiltRow {
  const catalog = CSV_FIELDS[m.documentType];
  const input: Record<string, unknown> = {};
  const issues: FieldIssue[] = [];
  for (const f of m.fields) {
    const def = catalog[f.field];
    const raw =
      f.constant !== undefined
        ? f.constant
        : row.cells[(f.column as string).trim().toLowerCase()] ?? '';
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
      case 'money': {
        const v = parseAmount(raw, m.decimalSeparator);
        if (v === null)
          issues.push({
            field: f.field,
            message: `${where}: is not an amount with "${m.decimalSeparator}" for decimals`,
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
            message: `${where}: is not a date in ${format}`,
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
