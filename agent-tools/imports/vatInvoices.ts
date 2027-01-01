/**
 * Vietnamese VAT invoices from two sources (Spike 04 / WP2.5):
 *
 * - **VAT invoice lists** (`layout: "vat-list"`): the tax portal's export
 *   of purchase or sales invoices (hoadondientu.gdt.gov.vn) and the
 *   attached lists of a VAT return (Bảng kê hóa đơn mua vào / bán ra),
 *   which add the rate, address and description. The columns are found
 *   from the header rows by name, so both forms work: form (mẫu số), series
 *   (ký hiệu), number, date, the party's tax code (MST) and name, net
 *   amount, rate, VAT, currency and status. An invoice with several rates
 *   has one row per rate.
 * - **E-invoice XML** (`layout: "einvoice-xml"`): one invoice per file in
 *   the tax authority's standard format (meInvoice and other providers),
 *   read from `TTChung` (form, series, number, date, currency), `NBan` and
 *   `NMua` (seller and buyer), the lines (`HHDVu`: name, rate, amount), and
 *   `LTSuat` (net and VAT per rate). A replacement or an adjustment is read
 *   from `TTHDLQuan`.
 *
 * Both give `VatInvoice`s; booking is in tools/vatInvoiceImports.ts.
 */
import { csvLineIndex } from 'models/bank/csvSource';
import { VAT_CATEGORIES, VatCategory } from 'regional/vn';
import { getCurrencyMinorUnit } from 'utils/currency';
import { Units, ZERO, parseUnits } from '../decimal';
import { otherSign, readAmount } from './csvImport';
import type { DecimalSign, SeeCell } from './fileAmounts';
import { parseSourceDate } from './nkc';

export type InvoiceKind =
  | 'original'
  | 'replacement'
  | 'adjustment'
  | 'replaced'
  | 'cancelled';

export interface VatLine {
  /** null: no rate given; 'invalid': a rate this pack has no template for. */
  category: VatCategory | null | 'invalid';
  rateText: string;
  net: Units;
  vat: Units;
}

/** One line of an e-invoice (XML `HHDVu`), as printed. */
export interface VatItem {
  name: string;
  /** The line's rate as printed (`TSuat`); the invoice's one rate if it has none. */
  rateText: string;
  /** The line's amount before VAT (`ThTien`). */
  net: Units;
}

export interface VatInvoice {
  /** Where it came from: source rows (1-based) or a file name. */
  rows?: number[];
  file?: string;
  /** Form and series, e.g. `1C26TXX`. */
  series: string;
  number: string;
  date: string | null;
  /** The other party: the buyer on a sale, the seller on a purchase. */
  taxId: string;
  partyName: string;
  /** The seller's tax code, from XML (a sale's seller is the company). */
  sellerTaxId?: string;
  description: string;
  /** The invoice's currency (the list's currency column, or XML `DVTTe`). */
  currency: string;
  /**
   * The currency the amounts are in, when the list declares it above its
   * header ("Đơn vị tiền: Đồng Việt Nam (VND)", as on a Bảng kê). On such a
   * list a USD or EUR invoice's amounts are already converted.
   */
  amountsCurrency?: string;
  status: string;
  kind: InvoiceKind;
  /** For a replacement or adjustment from XML: the invoice it relates to. */
  relatedTo?: string;
  /** Net and VAT per rate, as printed (the list's rows, or XML `LTSuat`). */
  lines: VatLine[];
  /**
   * From XML: the invoice's lines, booked one line each, so the core bounds
   * the stated VAT by one minor unit per printed line. Absent when the lines
   * cannot be booked one by one (see `itemsNote`); then one line per rate.
   */
  items?: VatItem[];
  /** Why an XML invoice is booked one line per rate instead of per item. */
  itemsNote?: string;
  problems: string[];
}

/** Lower case, no diacritics, single spaces: for matching headers and statuses. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function invoiceKind(status: string): InvoiceKind {
  const s = fold(status);
  if (s.includes('bi thay the')) return 'replaced';
  if (s.includes('huy')) return 'cancelled';
  if (s.includes('bi dieu chinh')) return 'original';
  if (s.includes('dieu chinh')) return 'adjustment';
  if (s.includes('thay the')) return 'replacement';
  return 'original';
}

/** A rate cell: `0.1`, `10%`, `10`, `KCT`, `KKKNT`, or empty. */
export function vatCategory(text: string): VatLine['category'] {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  if (t === 'KCT' || t === 'KKKNT') return t;
  const m = /^(\d+(?:\.\d+)?)\s*%?$/.exec(t);
  if (!m) return 'invalid';
  let rate = Number(m[1]);
  if (!t.endsWith('%') && rate > 0 && rate < 1)
    rate = Math.round(rate * 10000) / 100;
  const category = String(rate);
  return (VAT_CATEGORIES as readonly string[]).includes(category)
    ? (category as VatCategory)
    : 'invalid';
}

/**
 * A VAT invoice's series (ký hiệu) as stored and printed: spaces out, in
 * capitals (case means nothing in a series, as einvoiceSeriesOf reads our
 * own). Every path that stores one or keys it uses this (vatcase brief): a
 * list kept it as given while a receipt upper-cased it, so one e-invoice
 * could be drafted twice.
 */
export function normalizeSeries(text: string): string {
  return text.replace(/\s/g, '').toUpperCase();
}

/**
 * The series as the once-only check compares it: normalized, and without
 * the template digit (mẫu số) in front of a six-character series with its
 * year (1C26TAA and C26TAA are one invoice's: a receipt or a list without
 * the template column gives it without). Older forms are compared whole.
 */
export function seriesKey(text: string): string {
  const s = normalizeSeries(text);
  return /^[1-9][A-Z]\d\d[A-Z0-9]{3}$/.test(s) ? s.slice(1) : s;
}

/** Strip leading zeros from an all-digit invoice number. */
export function normalizeNumber(text: string): string {
  const t = text.trim();
  return /^\d+$/.test(t) ? String(BigInt(t)) : t;
}

/**
 * Issue 242 (and the vatcase follow-up): the once-only key of an invoice in
 * the books: the other side's tax code, the series without its template
 * digit, the number without leading zeros. Stored values are compared
 * through it, so a bill typed as 0000100 is the list's 100.
 */
export function vatInvoiceKey(
  taxId: string,
  series: string,
  number: string
): string {
  return `${taxId.replace(/\s/g, '')}|${seriesKey(series)}|${normalizeNumber(
    number
  )}`;
}

/**
 * Issue 340: whether live bills with one key are the parts of one invoice:
 * several, each made from a goods receipt of its own.
 */
export function areParts(
  bills: readonly { backReference?: string | null }[]
): boolean {
  const receipts = bills.map((b) => b.backReference || null);
  return (
    bills.length > 1 &&
    !receipts.includes(null) &&
    new Set(receipts).size === bills.length
  );
}

/**
 * Issue 465: the one bill without a goods receipt beside parts that each have
 * their own: the rest of the invoice, a service or units that never came. The
 * books can't tell it from the same invoice typed again, so what may refuse or
 * warn asks (agent-tools/controls/duplicates.ts). A debit note is no part.
 */
export function restOf<
  T extends { backReference?: string | null; returnAgainst?: string | null }
>(bills: readonly T[]): T | null {
  const loose = bills.filter((b) => !b.backReference);
  const received = bills.filter((b) => b.backReference);
  return loose.length === 1 &&
    received.length > 0 &&
    (received.length === 1 || areParts(received)) &&
    !bills.some((b) => b.returnAgainst)
    ? loose[0]
    : null;
}

/** Issue 339: a tax code without its spaces, dots and hyphens. */
export const plainTaxCode = (code: string) => code.replace(/[\s.-]/g, '');

/**
 * Issue 339: whether `code` is this company's. A branch has the company's ten
 * digits and three more, and its invoices are the company's; the books of a
 * branch (thirteen digits) hold its own invoices only.
 */
export function isOwnTaxCode(own: string, code: string): boolean {
  const [a, b] = [plainTaxCode(own), plainTaxCode(code)];
  if (!a || !b) return false;
  return (
    a === b || (/^\d{10}$/.test(a) && /^\d{13}$/.test(b) && b.startsWith(a))
  );
}

/* ------------------------------------------------------------------ */
/* VAT invoice list                                                    */
/* ------------------------------------------------------------------ */

const COLUMN_RULES: [key: string, test: (h: string) => boolean][] = [
  ['form', (h) => /\bmau\b/.test(h)],
  ['series', (h) => /ky hieu/.test(h)],
  ['number', (h) => /\bso (hd|hoa don)\b/.test(h)],
  ['date', (h) => /\bngay\b/.test(h)],
  ['taxId', (h) => /ma so thue|\bmst\b/.test(h)],
  ['name', (h) => /\bten\b/.test(h)],
  ['address', (h) => /dia chi/.test(h)],
  ['description', (h) => /mat hang/.test(h)],
  ['net', (h) => /chua (co )?thue/.test(h)],
  ['rate', (h) => /thue suat/.test(h)],
  ['vat', (h) => /thue gtgt|tien thue|\bvat\b/.test(h) && !/chua|suat/.test(h)],
  ['currency', (h) => /tien te/.test(h)],
  ['status', (h) => /trang thai/.test(h)],
];
const REQUIRED = ['series', 'number', 'date', 'taxId', 'net', 'vat'];

/** Issue 339: whose column it is, by its (folded) heading. */
const OF_SELLER =
  /\b(nguoi|ben|don vi) ban\b|\bnguoi xuat hang\b|\bnha cung cap\b|\bncc\b/;
const OF_BUYER =
  /\b(nguoi|ben|don vi) mua\b|\bnguoi nhan hang\b|\bkhach hang\b/;
const TAX_CODE = /ma so thue|\bmst\b/;

export interface VatListResult {
  invoices: VatInvoice[];
  columns: Record<string, number>;
  /** The unit the list declares above its header, e.g. `VND`; null if none. */
  amountsCurrency: string | null;
  /**
   * Issue 339, a list read as sales: the heading that says it is a list of
   * purchases (it names the seller and no buyer).
   */
  purchaseHeading?: string;
  badRows: { row: number; message: string; conflict?: true }[];
}

export function parseVatList(
  grid: string[][],
  side: 'sales' | 'purchase' = 'purchase',
  /** Issue 471: the file's decimal sign, if stated; and its amounts. */
  sign?: DecimalSign,
  see?: SeeCell
): VatListResult {
  // The header: the first row with a tax-code column and a series column
  // (in it or the row below, for two-row headers).
  let h = -1;
  let columns: Record<string, number> = {};
  let sellerTaxColumn = -1;
  let purchaseHeading: string | undefined;
  const match = (heads: string[]) => {
    if (side === 'purchase') return matchAll(heads);
    // Issue 339: on a sales list the party is the buyer. The seller's
    // columns, if it has any, are the company's own and are compared with it.
    const sellers = heads.map((x) => OF_SELLER.test(x) && !OF_BUYER.test(x));
    const others = matchAll(heads.map((x, i) => (sellers[i] ? '' : x)));
    const found = others ?? matchAll(heads);
    if (!found) return null;
    sellerTaxColumn = heads.findIndex((x, i) => sellers[i] && TAX_CODE.test(x));
    const named = heads.find(
      (x, i) => sellers[i] && (TAX_CODE.test(x) || /\bten\b/.test(x))
    );
    if (named && !heads.some((x) => OF_BUYER.test(x)))
      if (!others || !('name' in others)) purchaseHeading = named;
    return found;
  };
  const matchAll = (heads: string[]) => {
    const found: Record<string, number> = {};
    const used = new Set<number>();
    for (const [key, test] of COLUMN_RULES) {
      const c = heads.findIndex((x, j) => !used.has(j) && x && test(x));
      if (c >= 0) {
        found[key] = c;
        used.add(c);
      }
    }
    return REQUIRED.every((k) => k in found) ? found : null;
  };
  for (let i = 0; i < Math.min(grid.length, 60) && h < 0; i++) {
    const row = grid[i] ?? [];
    // The row must itself name the tax-code column.
    if (!row.some((x) => /ma so thue|\bmst\b/.test(fold(x ?? '')))) continue;
    const single = match(row.map((x) => fold(x ?? '')));
    const width = Math.max(row.length, grid[i + 1]?.length ?? 0);
    const double =
      single ??
      match(
        Array.from({ length: width }, (_, c) =>
          fold(`${row[c] ?? ''} ${grid[i + 1]?.[c] ?? ''}`)
        )
      );
    if (double) {
      h = i;
      columns = double;
    }
  }
  if (h < 0) {
    return {
      invoices: [],
      columns: {},
      amountsCurrency: null,
      badRows: [
        {
          row: 0,
          message: `no header row with the columns ${REQUIRED.join(
            ', '
          )} (series "Ký hiệu", number "Số hóa đơn", date "Ngày", tax code "Mã số thuế", net "chưa thuế", VAT "Thuế GTGT")`,
        },
      ],
    };
  }

  const amountsCurrency = declaredUnit(grid.slice(0, h));
  if (side === 'sales') {
    const heads = [...grid[h], ...(grid[h + 1] ?? [])].map((x) => x ?? '');
    // As the file writes it, not folded.
    const seller = heads.find((x) => OF_SELLER.test(fold(x)));
    // A Bảng kê whose title says so, with headings that name neither. By
    // whole rows: a comma in a title may split it over two cells.
    const title = heads.some((x) => OF_BUYER.test(fold(x)))
      ? undefined
      : grid
          .slice(0, h)
          .map((r) => r.join(' ').trim())
          .find(
            (x) => /\bmua vao\b/.test(fold(x)) && !/\bban ra\b/.test(fold(x))
          );
    purchaseHeading = purchaseHeading ? seller ?? purchaseHeading : title;
  }
  const cell = (r: string[], key: string) =>
    key in columns ? (r[columns[key]] ?? '').trim() : '';
  const byKey = new Map<string, VatInvoice>();
  const conflicts = new Map<VatInvoice, Set<'currency' | 'status'>>();
  const badRows: VatListResult['badRows'] = [];
  for (let index = h + 1; index < grid.length; index++) {
    const r = grid[index] ?? [];
    const i = csvLineIndex(r, index);
    const number = cell(r, 'number');
    const series = normalizeSeries(cell(r, 'series'));
    const row = i + 1;
    const dateText = cell(r, 'date');
    const date = parseSourceDate(dateText);
    const problems: string[] = [];
    // Product/UX's words (task ci1, PRODUCTUX-1).
    const badNumber = !!number && !/^\d+$/.test(number);
    const identifier =
      !series && !number
        ? 'the series and the number are empty'
        : [
            ...(series ? [] : ['the series is empty']),
            ...(number ? [] : ['the number is empty']),
            ...(badNumber
              ? [
                  `the number "${number}" isn't an invoice number (it should be digits only)`,
                ]
              : []),
          ].join(' and ');
    if (identifier) {
      // Totals can carry amounts and signatures can carry dates. An
      // invoice line with both must not disappear from a multi-rate list.
      if (date && (cell(r, 'net') || cell(r, 'vat'))) {
        badRows.push({ row, message: identifier });
      }
      continue;
    }
    const amount = (key: string) => {
      const text = cell(r, key);
      if (!text) return ZERO;
      see?.({ line: row, column: key, text, of: 'money' });
      const v = parseUnits(readAmount(text, sign) ?? '');
      if (v === null)
        problems.push(
          `${key} "${text}" is not a number${otherSign([text], sign)}`
        );
      return v ?? ZERO;
    };
    const net = amount('net');
    const vat = amount('vat');
    if (!date) problems.push(`date "${dateText}" is not a date`);
    const form = normalizeSeries(cell(r, 'form'));
    const fullSeries =
      form && !series.startsWith(form) ? `${form}${series}` : series;
    const taxId = cell(r, 'taxId').replace(/\s/g, '');
    const currency = cell(r, 'currency').toUpperCase();
    const status = cell(r, 'status');
    const kind = invoiceKind(status);
    const rateText = cell(r, 'rate');
    const line: VatLine = {
      category: 'rate' in columns ? vatCategory(rateText) : null,
      rateText,
      net,
      vat,
    };

    // Issue 339: a company and its branches may use one series and number.
    const seller =
      sellerTaxColumn >= 0
        ? (r[sellerTaxColumn] ?? '').replace(/\s/g, '')
        : undefined;
    const key = `${seller ?? ''}|${taxId}|${seriesKey(
      fullSeries
    )}|${normalizeNumber(number)}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.rows!.push(row);
      existing.lines.push(line);
      existing.problems.push(...problems);
      // A continuation row may leave either field blank. Compare only
      // supplied values, including when the first value comes later.
      const fields =
        conflicts.get(existing) ?? new Set<'currency' | 'status'>();
      if (!existing.currency) existing.currency = currency;
      else if (currency && existing.currency !== currency)
        fields.add('currency');
      if (!existing.status && status) {
        existing.status = status;
        existing.kind = kind;
      } else if (status && existing.kind !== kind) fields.add('status');
      if (fields.size) conflicts.set(existing, fields);
      if (existing.date !== date)
        existing.problems.push(
          `row ${row}: date differs from the invoice's other rows`
        );
      continue;
    }
    byKey.set(key, {
      rows: [row],
      series: fullSeries,
      number: normalizeNumber(number),
      date,
      taxId,
      partyName: cell(r, 'name').replace(/\s+/g, ' '),
      ...(seller === undefined ? {} : { sellerTaxId: seller }),
      description: cell(r, 'description').replace(/\s+/g, ' '),
      currency,
      ...(amountsCurrency ? { amountsCurrency } : {}),
      status,
      kind,
      lines: [line],
      problems,
    });
  }
  // A conflict affects every line of this invoice, including later rows
  // and rows that inherited a value from a previous line.
  for (const [invoice, fields] of conflicts) {
    const label = invoice.series + '/' + invoice.number;
    const [what, whatVi] =
      fields.size === 2
        ? ['currency and status', 'loại tiền và trạng thái']
        : fields.has('currency')
        ? ['currency', 'loại tiền']
        : ['status', 'trạng thái'];
    const message = `invoice ${label} has conflicting ${what}. Hóa đơn ${label} có ${whatVi} không thống nhất.`;
    for (const row of invoice.rows!)
      badRows.push({ row, message, conflict: true });
  }
  if (conflicts.size) badRows.sort((a, b) => a.row - b.row);
  return {
    invoices: [...byKey.values()],
    columns,
    amountsCurrency,
    ...(purchaseHeading ? { purchaseHeading } : {}),
    badRows,
  };
}

/**
 * The unit a list declares above its header: "Đơn vị tiền (unit): Đồng Việt
 * Nam (VND)" → `VND`. Only a declaration line counts (a label, a colon and a
 * currency), not the header's "Đơn vị tiền tệ" column.
 */
export function declaredUnit(rows: string[][]): string | null {
  for (const row of rows) {
    for (const c of row) {
      const m = /don vi tien[^:]*:\s*(.+)$/.exec(fold(c ?? ''));
      if (!m) continue;
      const rest = m[1].trim();
      // "(VND)" anywhere; "Đồng" / "Đồng Việt Nam"; or the rest is just a
      // currency code ("USD"). Anything else ("các loại": several) is no
      // single unit.
      const code =
        /\(([a-z]{3})\)/.exec(rest)?.[1] ??
        (/^dong\b/.test(rest) ? 'vnd' : null) ??
        (/^[a-z]{3}$/.test(rest) ? rest : null);
      if (code && getCurrencyMinorUnit(code.toUpperCase()))
        return code.toUpperCase();
      return null;
    }
  }
  return null;
}

/**
 * The original amount and rate a converted row states in its description,
 * as written: "9,99 EUR * Tỷ giá 25.123 VND/EUR" → { original: "9,99 EUR",
 * rate: "25.123 VND/EUR" }. Kept as text: Pacioli converts nothing.
 */
export function statedConversion(
  description: string,
  currency: string
): { original: string | null; rate: string | null } {
  const d = description.replace(/\s+/g, ' ');
  const cur = currency.replace(/[^A-Z]/g, '');
  // Capture the entire amount, even a damaged group. Taking just the last
  // group would turn "25 432 VND/USD" into a rate of 432.
  const amount = '[.,]*\\d[\\d.,]*(?: [\\d.,]+)*';
  const original = new RegExp(`(${amount}\\s*${cur})\\b`).exec(d)?.[1] ?? null;
  const rate =
    new RegExp(`(${amount}\\s*[A-Z]{3}\\s*/\\s*${cur})\\b`).exec(d)?.[1] ??
    null;
  return { original, rate };
}

/* ------------------------------------------------------------------ */
/* E-invoice XML                                                       */
/* ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
function unescapeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
      e[0] === '#'
        ? String.fromCodePoint(
            e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
          )
        : ENTITIES[e]
    );
}

/** Inner XML of every `<name>` element (any namespace prefix). */
function blocks(xml: string, name: string): string[] {
  const re = new RegExp(
    `<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`,
    'g'
  );
  return [...xml.matchAll(re)].map((m) => m[1]);
}
const block = (xml: string, name: string) => blocks(xml, name)[0] ?? '';
const text = (xml: string, name: string) =>
  unescapeXml(block(xml, name)).trim();

export function parseEInvoiceXml(xml: string, file: string): VatInvoice {
  const problems: string[] = [];
  const data = block(xml, 'DLHDon') || xml;
  const general = block(data, 'TTChung');
  const content = block(data, 'NDHDon');
  if (!general || !content) {
    problems.push(
      "not an e-invoice: no TTChung/NDHDon (the tax authority's standard format)"
    );
  }
  const form = text(general, 'KHMSHDon');
  const series = text(general, 'KHHDon');
  const number = text(general, 'SHDon');
  const dateText = text(general, 'NLap');
  const date = parseSourceDate(dateText);
  if (!series || !number) problems.push('no series (KHHDon) or number (SHDon)');
  if (!date) problems.push(`date (NLap) "${dateText}" is not a date`);

  const seller = block(content, 'NBan');
  const buyer = block(content, 'NMua');
  // TChat 4 is a note line (ghi chú), not an amount.
  const itemBlocks = blocks(block(content, 'DSHHDVu'), 'HHDVu').filter(
    (item) => text(item, 'TChat') !== '4'
  );
  const names = itemBlocks.map((item) => text(item, 'THHDVu')).filter(Boolean);

  const lines: VatLine[] = [];
  const summary = blocks(block(content, 'THTTLTSuat'), 'LTSuat');
  if (!summary.length)
    problems.push('no VAT summary by rate (TToan/THTTLTSuat/LTSuat)');
  for (const s of summary) {
    const rateText = text(s, 'TSuat');
    const net = parseUnits(text(s, 'ThTien') || '0');
    const vat = parseUnits(text(s, 'TThue') || '0');
    if (net === null || vat === null) {
      problems.push(`LTSuat ${rateText}: amounts are not numbers`);
      continue;
    }
    lines.push({ category: vatCategory(rateText), rateText, net, vat });
  }
  const { items, note: itemsNote } = invoiceItems(itemBlocks, lines);

  const related = block(general, 'TTHDLQuan');
  let kind: InvoiceKind = 'original';
  let relatedTo: string | undefined;
  if (related) {
    const t = text(related, 'TCHDon');
    kind = t === '1' ? 'replacement' : t === '2' ? 'adjustment' : 'original';
    relatedTo = `${text(related, 'KHMSHDCLQuan')}${text(
      related,
      'KHHDCLQuan'
    )}-${normalizeNumber(text(related, 'SHDCLQuan'))}`;
  }

  return {
    file,
    series: normalizeSeries(`${form}${series}`),
    number: normalizeNumber(number),
    date,
    taxId: text(buyer, 'MST').replace(/\s/g, ''),
    partyName: (text(buyer, 'Ten') || text(buyer, 'HVTNMHang')).replace(
      /\s+/g,
      ' '
    ),
    sellerTaxId: text(seller, 'MST').replace(/\s/g, ''),
    description: names.join('; ').slice(0, 500),
    currency: text(general, 'DVTTe').toUpperCase(),
    status: kind,
    kind,
    relatedTo,
    lines,
    ...(items ? { items } : {}),
    ...(itemsNote ? { itemsNote } : {}),
    problems,
  };
}

/** The key a rate is compared by: `10%`, `10` and `0.1` are the same rate. */
export function rateKey(rateText: string): string {
  const c = vatCategory(rateText);
  return c === null || c === 'invalid' ? `?${fold(rateText)}` : c;
}

/**
 * The invoice's lines, to be booked one line each. They must add up, rate by
 * rate, to the summary (`LTSuat`) exactly; a discount line (TChat 3) cannot
 * be a line of its own (a line's amount is never negative). Otherwise there
 * are no items and the note says why: the invoice is booked one line per
 * rate, as the summary gives it.
 */
function invoiceItems(
  itemBlocks: string[],
  lines: VatLine[]
): { items?: VatItem[]; note?: string } {
  if (!itemBlocks.length || !lines.length) {
    return { note: 'no item lines (DSHHDVu/HHDVu)' };
  }
  if (itemBlocks.some((item) => text(item, 'TChat') === '3')) {
    return { note: 'a commercial discount line (TChat 3)' };
  }
  const onlyRate = lines.length === 1 ? lines[0].rateText : null;
  const items: VatItem[] = [];
  for (const item of itemBlocks) {
    const rateText = text(item, 'TSuat') || onlyRate;
    if (rateText === null) {
      return {
        note: 'an item line with no rate (TSuat) on an invoice with several rates',
      };
    }
    const net = parseUnits(text(item, 'ThTien') || '0');
    if (net === null || net < ZERO) {
      return {
        note: 'an item line whose amount (ThTien) is not a number, or negative',
      };
    }
    items.push({
      name: text(item, 'THHDVu').replace(/\s+/g, ' '),
      rateText,
      net,
    });
  }
  const sums = new Map<string, Units>();
  for (const i of items) {
    const k = rateKey(i.rateText);
    sums.set(k, (sums.get(k) ?? ZERO) + i.net);
  }
  const summary = new Map<string, Units>();
  for (const l of lines) {
    const k = rateKey(l.rateText);
    summary.set(k, (summary.get(k) ?? ZERO) + l.net);
  }
  const agree =
    sums.size === summary.size &&
    [...summary].every(([k, net]) => sums.get(k) === net);
  if (!agree) {
    return {
      note: "the item lines' amounts do not add up to the VAT summary by rate (LTSuat)",
    };
  }
  return { items };
}
