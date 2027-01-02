/**
 * Pacioli (Spike 03 / WP1.5): bank statement CSV parsing.
 *
 * `parseCsv` reads RFC 4180 text: quoted fields, `""` inside quotes, CRLF or
 * LF line ends, any one-character delimiter, an optional UTF-8 BOM. (The
 * upstream utils/csvParser.ts splits on commas only and mis-reads escaped
 * quotes, so it is not used here.)
 *
 * `parseBankCsv` maps columns to statement lines with a `BankCsvMapping`.
 * Every row is checked; if any row is invalid nothing is returned and the
 * errors list every bad row (row numbers are 1-based lines of the file).
 */
import { ValidationError } from 'fyo/utils/errors';
import { csvLineIndex, csvWidthProblem, recordCsvStart } from './csvSource';

export function parseCsv(text: string, delimiter = ','): string[][] {
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;
  let line = 0;
  let start = 0;
  let i = 0;

  const endField = () => {
    row.push(field);
    field = '';
    afterQuote = false;
  };
  const endRow = () => {
    endField();
    recordCsvStart(row, start);
    rows.push(row);
    line++;
    start = line;
    row = [];
  };

  while (i < text.length) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }

      if (c === '"') {
        quoted = false;
        afterQuote = true;
        i += 1;
        continue;
      }

      // Keep the field byte-for-byte, counting CRLF as a single break.
      if (c === '\r' || (c === '\n' && text[i - 1] !== '\r')) line++;
      field += c;
      i += 1;
      continue;
    }

    // After a closing quote only whitespace or a field/record boundary
    // may follow. Otherwise "10"0 would silently become 100.
    if (afterQuote && c !== delimiter && !/\s/.test(c)) {
      const rowNumber = line + 1;
      throw new ValidationError(
        `CSV row ${rowNumber}: unexpected text after a closing quote. Correct the quotes or add the missing delimiter. Dòng ${rowNumber} có ký tự thừa sau dấu ngoặc kép đóng. Hãy sửa dấu ngoặc kép hoặc thêm dấu phân cách còn thiếu.`
      );
    }

    if (c === '"' && field === '') {
      quoted = true;
    } else if (c === delimiter) {
      endField();
    } else if (c === '\r' && text[i + 1] === '\n') {
      endRow();
      i += 1;
    } else if (c === '\n' || c === '\r') {
      endRow();
    } else {
      field += c;
    }
    i += 1;
  }

  if (quoted) {
    throw new ValidationError('CSV: a quoted field is not closed.');
  }

  if (field !== '' || row.length) {
    endRow();
  }

  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

/** A column, by header name (case-insensitive) or 0-based index. */
export type CsvColumn = string | number;

export type DateFormat =
  | 'YYYY-MM-DD'
  | 'DD/MM/YYYY'
  | 'MM/DD/YYYY'
  | 'DD.MM.YYYY';

export interface BankCsvMapping {
  date: CsvColumn;
  /** One signed column (+ money in, − money out)… */
  amount?: CsvColumn;
  /** …or two unsigned columns. */
  moneyIn?: CsvColumn;
  moneyOut?: CsvColumn;
  description?: CsvColumn;
  reference?: CsvColumn;
  dateFormat?: DateFormat;
  /** '.' (default) or ','. Thousands groups must have three digits. */
  decimalSeparator?: '.' | ',';
  delimiter?: string;
  /** Default true. */
  hasHeader?: boolean;
  /** Negate the signed amount column (banks that show withdrawals as +). */
  invertSign?: boolean;
}

export interface ParsedBankLine {
  /** 1-based row of the file. */
  row: number;
  date: string;
  /** Signed decimal string, '.' separator. */
  amount: string;
  description: string;
  reference: string;
  /**
   * Pacioli (#92): payment-app lines only (imports from the paypal, venmo
   * and eventbrite layouts). Stored on the line; not part of its identity
   * (lineKey), so a bank line's hash is unchanged.
   */
  extra?: BankLineExtra;
}

export interface BankLineExtra {
  kind: 'Gross' | 'Fee' | 'Transfer';
  /** The service's transaction id. */
  externalId: string;
  /** Fee line: the fee account; transfer line: the bank account. */
  counterAccount?: string | null;
  counterparty?: string | null;
  layout: string;
}

export function parseBankCsv(
  content: string,
  mapping: BankCsvMapping,
  originalLines?: readonly number[],
  /** Issue 471: called with each cell that holds an amount. */
  see?: (cell: {
    line: number;
    column: string;
    text: string;
    of: 'money';
  }) => void
): ParsedBankLine[] {
  if (
    mapping.amount === undefined &&
    mapping.moneyIn === undefined &&
    mapping.moneyOut === undefined
  ) {
    throw new ValidationError(
      'CSV mapping: give an amount column, or money-in and money-out columns.'
    );
  }

  const rows = parseCsv(content, mapping.delimiter ?? ',');
  const hasHeader = mapping.hasHeader ?? true;
  if (hasHeader) {
    const problem = csvWidthProblem(rows, originalLines);
    if (problem) throw new ValidationError(problem);
  }
  const header = hasHeader
    ? (rows[0] ?? []).map((h) => h.trim().toLowerCase())
    : [];
  const body = hasHeader ? rows.slice(1) : rows;
  const first = hasHeader ? 1 : 0;

  const index = (column: CsvColumn | undefined, name: string) => {
    if (column === undefined) {
      return undefined;
    }

    if (typeof column === 'number') {
      return column;
    }

    const key = column.trim().toLowerCase();
    const matches = header.flatMap((h, i) => (h === key ? [i] : []));
    if (!matches.length) {
      throw new ValidationError(
        `CSV mapping: no column "${column}" for ${name} (columns: ${header.join(
          ', '
        )}).`
      );
    }

    if (matches.length > 1) {
      const positions = matches
        .map((i) => `column ${i + 1} (index ${i})`)
        .join(', ');
      const positionsVi = matches
        .map((i) => `cột ${i + 1} (chỉ số ${i})`)
        .join(', ');
      throw new ValidationError(
        `CSV mapping: "${column.trim()}" matches ${positions}. Rename the duplicate headers or use the index of the intended column. Tiêu đề trùng ở ${positionsVi}. Hãy đổi tên các cột trùng nhau hoặc dùng chỉ số của cột cần chọn.`
      );
    }

    return matches[0];
  };

  const columns = {
    date: index(mapping.date, 'date')!,
    amount: index(mapping.amount, 'amount'),
    moneyIn: index(mapping.moneyIn, 'money in'),
    moneyOut: index(mapping.moneyOut, 'money out'),
    description: index(mapping.description, 'description'),
    reference: index(mapping.reference, 'reference'),
  };

  // A dash is a placeholder only in split columns. Validate both cells
  // before checking for zero, so a malformed value cannot hide a side.
  const splitAmount = (value: string) =>
    !value || value.replace(DASHES, '-') === '-'
      ? '0'
      : parseAmount(value, mapping.decimalSeparator);

  const errors: string[] = [];
  const lines: ParsedBankLine[] = [];
  body.forEach((cells, i) => {
    const row = originalLines?.[i] ?? csvLineIndex(cells, first + i) + 1;
    const cell = (c: number | undefined) =>
      c === undefined ? '' : (cells[c] ?? '').trim();
    for (const column of ['amount', 'moneyIn', 'moneyOut'] as const)
      if (/\d/.test(cell(columns[column])))
        see?.({ line: row, column, text: cell(columns[column]), of: 'money' });
    try {
      const date = parseDate(
        cell(columns.date),
        mapping.dateFormat ?? 'YYYY-MM-DD'
      );
      let amount: string;
      if (columns.amount !== undefined) {
        amount = parseAmount(cell(columns.amount), mapping.decimalSeparator);
        if (mapping.invertSign) {
          amount = negate(amount);
        }
      } else {
        const moneyIn = splitAmount(cell(columns.moneyIn));
        const moneyOut = splitAmount(cell(columns.moneyOut));
        if (!isZero(moneyIn) && !isZero(moneyOut)) {
          throw new Error('both money in and money out are set');
        }
        amount = isZero(moneyOut) ? abs(moneyIn) : negate(abs(moneyOut));
      }

      if (isZero(amount)) {
        throw new Error('the amount is 0');
      }

      lines.push({
        row,
        date,
        amount,
        description: cell(columns.description).replace(/\s+/g, ' '),
        reference: cell(columns.reference),
      });
    } catch (error) {
      errors.push(`row ${row}: ${(error as Error).message}`);
    }
  });

  if (errors.length) {
    throw new ValidationError(
      `CSV: ${errors.length} invalid row(s); nothing was imported. ${errors
        .slice(0, 20)
        .join('; ')}`
    );
  }

  return lines;
}

function parseDate(value: string, format: DateFormat): string {
  const patterns: Record<
    DateFormat,
    [RegExp, (m: RegExpMatchArray) => [string, string, string]]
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
  const [pattern, pick] = patterns[format];
  const match = value.match(pattern);
  if (!match) {
    throw new Error(`date "${value}" is not ${format}`);
  }

  const [y, m, d] = pick(match);
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) {
    throw new Error(`date "${value}" does not exist`);
  }

  return iso;
}

/**
 * Minus signs a spreadsheet or a bank writes instead of the hyphen-minus:
 * the figure, en and em dashes (U+2012–2014), the minus sign (U+2212) and
 * the fullwidth hyphen-minus (U+FF0D). Each reads as "-" (task w1212, ci1's
 * item 7 S4: "–42" in money out was refused, and before item 7 read as a
 * deposit).
 */
const DASHES = /[\u2012-\u2014\u2212\uFF0D]/g;

/** One amount as `parseBankCsv` reads it; it throws on what isn't one. */
export function parseAmount(
  value: string,
  decimalSeparator: '.' | ',' = '.'
): string {
  // A bank may put the sign before or after its currency prefix. Keep
  // signs out of the prefix so that USD -42 cannot become a deposit.
  const currency = /^[\p{L}\p{Sc}]+/u;
  let v = value.trim().replace(DASHES, '-').replace(currency, '').trimStart();
  let negative = false;
  // Consume only one sign convention. Any extra sign fails the numeric
  // check below instead of cancelling a withdrawal's minus.
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  } else if (v.endsWith('-')) {
    negative = true;
    // Some exports surround a withdrawal with minuses, e.g. -42-.
    v = v.slice(v.startsWith('-') ? 1 : 0, -1);
  } else if (v.startsWith('-') || v.startsWith('+')) {
    negative = v.startsWith('-');
    v = v.slice(1);
  }
  v = v.trim().replace(currency, '').trimStart();

  // Stripping thousands separators first would turn 42,50 into 4250
  // under a dot-decimal mapping. Grouping is only valid before the decimal.
  const thousands = decimalSeparator === ',' ? /[.'\s]/ : /[,'\s]/;
  const [whole, fraction, extra] = v.split(decimalSeparator);
  const groups = whole.split(thousands);
  // One mark between all groups: "1 500,000" has a space for thousands, so its
  // comma is the decimal sign.
  const marks = new Set(
    (whole.match(/[.,'\s]/g) ?? []).map((m) => m.replace(/\s/, ' '))
  );
  if (
    extra !== undefined ||
    marks.size > 1 ||
    (fraction !== undefined && thousands.test(fraction)) ||
    (groups.length > 1 &&
      (!/^[1-9]\d{0,2}$/.test(groups[0]) ||
        groups.slice(1).some((group) => !/^\d{3}$/.test(group))))
  ) {
    throw new Error(
      `amount "${value}" is not a number with decimal separator "${decimalSeparator}". Check the amount or change the decimal separator. Hãy kiểm tra số tiền hoặc đổi dấu thập phân đang dùng ("${decimalSeparator}").`
    );
  }
  v = groups.join('') + (fraction === undefined ? '' : '.' + fraction);

  if (!/^\d+(\.\d+)?$/.test(v)) {
    throw new Error(`amount "${value}" is not a number`);
  }

  return negative ? `-${v}` : v;
}

function negate(amount: string) {
  return amount.startsWith('-') ? amount.slice(1) : `-${amount}`;
}

function abs(amount: string) {
  return amount.startsWith('-') ? amount.slice(1) : amount;
}

function isZero(amount: string) {
  return !/[1-9]/.test(amount);
}
