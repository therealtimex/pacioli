/**
 * Bank statement layouts (Spike 04 / WP2.6): a statement as the bank
 * exports it, turned into the plain CSV and mapping that Spike 03's
 * import_bank_statement takes.
 *
 * `vcb`: Vietcombank's account statement (sao kê tài khoản), as exported to
 * Excel (convert with `yarn xlsx:csv`) or CSV, for VND, USD and EUR
 * accounts alike:
 * - a title block with the account number, the currency and the opening
 *   balance (số dư đầu kỳ), then a header row, the transactions, and a
 *   footer with totals and the closing balance (số dư cuối kỳ);
 * - the header is found by name, Vietnamese or English, one or two rows:
 *   date (ngày giao dịch / transaction date), reference (số tham chiếu /
 *   reference no.), debit and credit (ghi nợ / ghi có, or one signed
 *   amount column), balance (số dư) and description (nội dung / mô tả);
 * - a transaction row has a date and an amount; every other row after the
 *   header (totals, footer, blank) is skipped and counted;
 * - the export from VCB DigiBiz has one bilingual header row and puts the
 *   document number in the date cell ("Ngày GD/ TNX Date/ Số CT/ Doc No":
 *   "02/07/2026 / 5213 - 1029384756"): the date is read from it, and the
 *   document number is the line's reference when there is no reference
 *   column. Its balances carry the currency ("12,345,678 VND");
 * - dates DD/MM/YYYY or YYYY-MM-DD, with or without a time; amounts with
 *   thousands separators ("1,234,567" or "1.234.567" for VND, "1,234.56"
 *   for USD/EUR), or plain numbers from xlsx:csv.
 */
import { csvLineIndex, csvWidthProblem } from 'models/bank/csvSource';
import { BankCsvMapping } from 'models/bank/csv';
import { invalidDateMessage, ungroupSpaces } from './csvImport';
import { fold } from './vatInvoices';
import { parseSourceDate } from './nkc';

export const BANK_LAYOUTS = ['vcb'] as const;
export type BankLayout = typeof BANK_LAYOUTS[number];

export interface NormalizedStatement {
  /** Canonical CSV: date, money in, money out, description, reference. */
  content: string;
  mapping: BankCsvMapping;
  lines: number;
  /** 1-based row of the header. */
  headerRow: number;
  columns: Record<string, number>;
  skippedRows: number[];
  /** Source line of each transaction in the normalized CSV, without its header. */
  sourceLines: number[];
  currency: string | null;
  accountNumber: string | null;
  openingBalance: string | null;
  closingBalance: string | null;
}

const RULES: [key: string, test: (h: string) => boolean][] = [
  ['date', (h) => /\bngay\b|transaction date|effective date|\bdate\b/.test(h)],
  ['balance', (h) => /\bso du\b|balance/.test(h)],
  [
    'debit',
    (h) =>
      /ghi no|\bdebit\b|so tien rut|withdraw/.test(h) &&
      !/ghi co|credit/.test(h),
  ],
  [
    'credit',
    (h) =>
      /ghi co|\bcredit\b|so tien gui|deposit/.test(h) &&
      !/ghi no|debit/.test(h),
  ],
  ['amount', (h) => /so tien|amount/.test(h)],
  [
    'reference',
    (h) =>
      /so (tham chieu|ct|chung tu|giao dich|but toan)|reference|\bref\b|transaction no|doc(ument)? no/.test(
        h
      ),
  ],
  [
    'description',
    (h) =>
      /noi dung|mo ta|dien giai|description|details|remark|narrative/.test(h),
  ],
];

/**
 * A bank amount as a plain decimal string, or null. `decimals` is the
 * statement currency's minor unit, used to read "1,234" (thousands for VND).
 */
export function parseBankAmount(text: string, decimals: number): string | null {
  let t = text.trim();
  t = t.replace(/(\d)\s*(VND|USD|EUR|JPY|GBP|AUD|SGD|CNY)$/i, '$1');
  if (!t) return '';
  let negative = false;
  // Parentheses already supply a sign. Leave any second sign for the
  // numeric check to reject instead of reversing a withdrawal.
  if (/^\(.*\)$/.test(t)) {
    negative = true;
    t = t.slice(1, -1);
  } else if (t.startsWith('-')) {
    negative = true;
    t = t.slice(1);
  } else if (t.startsWith('+')) {
    t = t.slice(1);
  }
  const digits = ungroupSpaces(t.trim());
  if (digits === null) return null;
  t = digits;
  if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  const commas = (t.match(/,/g) ?? []).length;
  const dots = (t.match(/\./g) ?? []).length;
  let decimalSep: ',' | '.' | null = null;
  if (commas && dots) {
    // With both separators, only one may mark the decimal point. Validate
    // the groups before dropping any punctuation from the integer part.
    if (/^\d{1,3}(,\d{3})+\.\d+$/.test(t)) decimalSep = '.';
    else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t)) decimalSep = ',';
    else return null;
  } else if (commas + dots === 1) {
    const sep = commas ? ',' : '.';
    const after = t.length - t.indexOf(sep) - 1;
    // "1,234" is thousands when the currency has no 3-decimal amounts.
    decimalSep = after === 3 && decimals !== 3 ? null : sep;
    // Issue 471: 31417.000 and 0.500 have three decimals, not thousands.
    if (!decimalSep && !/^[1-9]\d{0,2}[.,]\d{3}$/.test(t)) return null;
  } else if (commas + dots > 1) {
    decimalSep = null; // "1,234,567" or "1.234.567"
    if (commas && dots === 0 && !/^\d{1,3}(,\d{3})+$/.test(t)) return null;
    if (dots && commas === 0 && !/^\d{1,3}(\.\d{3})+$/.test(t)) return null;
  }
  const cut = decimalSep ? t.lastIndexOf(decimalSep) : t.length;
  const int = t.slice(0, cut).replace(/[.,]/g, '');
  const frac = t.slice(cut + 1);
  if (!/^\d+$/.test(int) || !/^\d*$/.test(frac)) return null;
  const value = frac ? `${int}.${frac}` : int;
  return negative && /[1-9]/.test(value) ? `-${value}` : value;
}

function statementDate(text: string): string | null {
  const t = text.trim().replace(/\s+\d{1,2}:\d{2}(:\d{2})?$/, '');
  return parseSourceDate(t);
}

/** A date cell, or a "date / document number" cell (VCB DigiBiz). */
function dateCell(text: string): { date: string | null; doc: string } {
  const m = /^(.+?)\s+\/\s+(.+)$/.exec(text.trim());
  const date = m ? statementDate(m[1]) : null;
  return date
    ? { date, doc: m![2].trim() }
    : { date: statementDate(text), doc: '' };
}

/** The first amount in the cells after the one that matched. */
function amountAfter(
  row: string[],
  from: number,
  decimals: number
): string | null {
  const inCell = /[:：]\s*([-()\d.,\s]+)\s*$/.exec(row[from] ?? '');
  if (inCell) {
    const v = parseBankAmount(inCell[1], decimals);
    if (v) return v;
  }
  for (let c = from + 1; c < row.length; c++) {
    const v = parseBankAmount(row[c] ?? '', decimals);
    if (v) return v;
  }
  return null;
}

const csvCell = (v: string) =>
  /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

export function normalizeStatement(
  layout: BankLayout,
  grid: string[][],
  decimalsOf: (currency: string | null) => number
): NormalizedStatement | { error: string } {
  // Header row (one or two rows).
  let h = -1;
  let span = 1;
  let columns: Record<string, number> = {};
  const match = (heads: string[]) => {
    const found: Record<string, number> = {};
    const used = new Set<number>();
    for (const [key, test] of RULES) {
      const c = heads.findIndex((x, j) => !used.has(j) && x && test(x));
      if (c >= 0) {
        found[key] = c;
        used.add(c);
      }
    }
    const amounts =
      ('debit' in found && 'credit' in found) || 'amount' in found;
    return 'date' in found && amounts ? found : null;
  };
  for (let i = 0; i < Math.min(grid.length, 80) && h < 0; i++) {
    const row = (grid[i] ?? []).map((x) => fold(x ?? ''));
    const labels = row.filter(Boolean).length;
    if (labels < 2) continue;
    const one = match(row);
    if (labels < 3 && !one) continue;
    if (one && labels >= 3) {
      [h, span, columns] = [i, 1, one];
      if (!('amount' in one)) break;
    }
    // A merged Amount can sit above Debit and Credit. A dated line is
    // always data, even when its description contains those words.
    const below = grid[i + 1] ?? [];
    if (
      dateCell(below[0] ?? '').date ||
      (one && dateCell(below[one.date] ?? '').date)
    ) {
      continue;
    }
    const next = below.map((x) => fold(x ?? ''));
    const width = Math.max(row.length, next.length);
    const two = match(
      Array.from({ length: width }, (_, c) =>
        `${row[c] ?? ''} ${next[c] ?? ''}`.trim()
      )
    );
    if (two && (!one || ('debit' in two && 'credit' in two))) {
      [h, span, columns] = [i, 2, two];
    }
  }
  if (h < 0) {
    return {
      error: `${layout}: no header row with a date column and debit/credit (ghi nợ/ghi có) or amount columns`,
    };
  }
  if ('debit' in columns && 'credit' in columns) delete columns.amount;

  // Title block and footer: account, currency, balances.
  let currency: string | null = null;
  let accountNumber: string | null = null;
  for (let i = 0; i < h; i++) {
    for (const [c, raw] of (grid[i] ?? []).entries()) {
      const f = fold(raw ?? '');
      if (!currency && /loai tien|currency|tien te/.test(f)) {
        const code = /\b(VND|USD|EUR|JPY|GBP|AUD|SGD|CNY)\b/.exec(
          [raw, ...(grid[i] ?? []).slice(c + 1)].join(' ')
        );
        if (code) currency = code[1];
      }
      if (!accountNumber && /so tai khoan|account (no|number)/.test(f)) {
        const digits = /(\d[\d\s.-]{5,}\d)/.exec(
          [raw, ...(grid[i] ?? []).slice(c + 1)].join(' ')
        );
        if (digits) accountNumber = digits[1].replace(/\D/g, '');
      }
    }
  }
  const decimals = decimalsOf(currency);
  let openingBalance: string | null = null;
  let closingBalance: string | null = null;
  grid.forEach((row, i) => {
    if (i >= h && i < h + span) return;
    for (const [c, raw] of (row ?? []).entries()) {
      const f = fold(raw ?? '');
      if (
        openingBalance === null &&
        /so du dau( ky)?|opening balance|beginning balance/.test(f)
      ) {
        openingBalance = amountAfter(row, c, decimals);
      }
      if (
        closingBalance === null &&
        /so du cuoi( ky)?|closing balance|ending balance/.test(f)
      ) {
        closingBalance = amountAfter(row, c, decimals);
      }
    }
  });

  // Transactions.
  // #141 (task set2b item 5): a dated row with text beyond the header's
  // cells has split on an unquoted delimiter ("2,345.67" read as 2 and
  // 345.67): the whole statement stops, as a mapped import does.
  const headerWidth = Math.max(
    ...grid.slice(h, h + span).map((r) => (r ?? []).length)
  );
  const wide: string[][] = [];
  const wideLines: number[] = [];
  const out: string[] = [];
  const skippedRows: number[] = [];
  const sourceLines: number[] = [];
  const bad: string[] = [];
  for (let index = h + span; index < grid.length; index++) {
    const row = grid[index] ?? [];
    if (!row.some((x) => (x ?? '').trim())) continue;
    const i = csvLineIndex(row, index);
    const cell = (key: string) =>
      key in columns ? (row[columns[key]] ?? '').trim() : '';
    const rawDate = cell('date');
    const { date, doc } = dateCell(rawDate);
    if (!date) {
      // Totals can have amounts too. Only flag a date-shaped value,
      // including the date before a DigiBiz document number.
      const format = /^\d{1,2}\/\d{1,2}\/\d{4}(?!\d)/.test(rawDate)
        ? 'DD/MM/YYYY'
        : /^\d{4}-\d{1,2}-\d{1,2}(?!\d)/.test(rawDate)
        ? 'YYYY-MM-DD'
        : null;
      if (
        format &&
        ['amount', 'debit', 'credit'].some((key) => /\d/.test(cell(key)))
      ) {
        bad.push(invalidDateMessage(`row ${i + 1}`, format));
      } else {
        skippedRows.push(i + 1);
      }
      continue;
    }
    if (row.slice(headerWidth).some((x) => (x ?? '').trim())) {
      wide.push(row);
      wideLines.push(i + 1);
      continue;
    }
    let moneyIn = '';
    let moneyOut = '';
    if ('amount' in columns) {
      const v = parseBankAmount(cell('amount'), decimals);
      if (v === null) {
        bad.push(`row ${i + 1}: amount "${cell('amount')}" is not a number`);
        continue;
      }
      if (v.startsWith('-')) moneyOut = v.slice(1);
      else moneyIn = v;
    } else {
      const d = parseBankAmount(cell('debit'), decimals);
      const c = parseBankAmount(cell('credit'), decimals);
      if (d === null || c === null) {
        bad.push(
          `row ${i + 1}: debit "${cell('debit')}" / credit "${cell(
            'credit'
          )}" is not a number`
        );
        continue;
      }
      moneyOut = d.replace(/^-/, '');
      moneyIn = c.replace(/^-/, '');
    }
    const zero = (v: string) => !/[1-9]/.test(v);
    if (zero(moneyIn) && zero(moneyOut)) {
      skippedRows.push(i + 1);
      continue;
    }
    sourceLines.push(i + 1);
    out.push(
      [
        date,
        zero(moneyIn) ? '' : moneyIn,
        zero(moneyOut) ? '' : moneyOut,
        cell('description').replace(/\s+/g, ' '),
        cell('reference') || doc,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  const widthProblem = wide.length
    ? csvWidthProblem([Array<string>(headerWidth).fill(''), ...wide], wideLines)
    : null;
  if (widthProblem) return { error: `${layout}: ${widthProblem}` };
  if (bad.length)
    return {
      error: `${layout}: ${bad.length} unreadable row(s): ${bad
        .slice(0, 10)
        .join('; ')}${
        // Issue 471: not read as thousands, and here is what works.
        bad.some((x) => /"[^"]*\d[.,]\d{3}\)?"/.test(x))
          ? '. Amounts with three decimals don’t fit this layout: import the file with a mapping of its own instead of the layout, and give mapping.decimalSeparator'
          : ''
      }`,
    };

  return {
    content: ['date,in,out,description,reference', ...out].join('\n'),
    mapping: {
      date: 'date',
      moneyIn: 'in',
      moneyOut: 'out',
      description: 'description',
      reference: 'reference',
      dateFormat: 'YYYY-MM-DD',
    },
    lines: out.length,
    headerRow: csvLineIndex(grid[h], h) + 1,
    sourceLines,
    columns,
    skippedRows,
    currency,
    accountNumber,
    openingBalance,
    closingBalance,
  };
}
