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
 *   `NMua` (seller and buyer), the item names, and `LTSuat` (net and VAT per
 *   rate). A replacement or an adjustment is read from `TTHDLQuan`.
 *
 * Both give `VatInvoice`s; booking is in tools/vatInvoiceImports.ts.
 */
import { VAT_CATEGORIES, VatCategory } from 'src/regional/vn/vn';
import { getCurrencyMinorUnit } from 'utils/currency';
import { Units, ZERO, parseUnits } from '../decimal';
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
  lines: VatLine[];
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

/** Strip leading zeros from an all-digit invoice number. */
export function normalizeNumber(text: string): string {
  const t = text.trim();
  return /^\d+$/.test(t) ? String(BigInt(t)) : t;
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

export interface VatListResult {
  invoices: VatInvoice[];
  columns: Record<string, number>;
  /** The unit the list declares above its header, e.g. `VND`; null if none. */
  amountsCurrency: string | null;
  badRows: { row: number; message: string }[];
}

export function parseVatList(grid: string[][]): VatListResult {
  // The header: the first row with a tax-code column and a series column
  // (in it or the row below, for two-row headers).
  let h = -1;
  let columns: Record<string, number> = {};
  const match = (heads: string[]) => {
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
  const cell = (r: string[], key: string) =>
    key in columns ? (r[columns[key]] ?? '').trim() : '';
  const byKey = new Map<string, VatInvoice>();
  const badRows: VatListResult['badRows'] = [];
  for (let i = h + 1; i < grid.length; i++) {
    const r = grid[i] ?? [];
    const number = cell(r, 'number');
    const series = cell(r, 'series');
    // Invoice rows have a series and a number; section, total and
    // signature rows do not.
    if (!number || !series || !/^\d+$/.test(number)) continue;
    const row = i + 1;
    const problems: string[] = [];
    const amount = (key: string) => {
      const text = cell(r, key);
      if (!text) return ZERO;
      const v = parseUnits(text);
      if (v === null) problems.push(`${key} "${text}" is not a number`);
      return v ?? ZERO;
    };
    const net = amount('net');
    const vat = amount('vat');
    const dateText = cell(r, 'date');
    const date = parseSourceDate(dateText);
    if (!date) problems.push(`date "${dateText}" is not a date`);
    const form = cell(r, 'form');
    const fullSeries =
      form && !series.startsWith(form) ? `${form}${series}` : series;
    const taxId = cell(r, 'taxId').replace(/\s/g, '');
    const status = cell(r, 'status');
    const rateText = cell(r, 'rate');
    const line: VatLine = {
      category: 'rate' in columns ? vatCategory(rateText) : null,
      rateText,
      net,
      vat,
    };

    const key = `${taxId}|${fullSeries}|${normalizeNumber(number)}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.rows!.push(row);
      existing.lines.push(line);
      existing.problems.push(...problems);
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
      description: cell(r, 'description').replace(/\s+/g, ' '),
      currency: cell(r, 'currency').toUpperCase(),
      ...(amountsCurrency ? { amountsCurrency } : {}),
      status,
      kind: invoiceKind(status),
      lines: [line],
      problems,
    });
  }
  return { invoices: [...byKey.values()], columns, amountsCurrency, badRows };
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
  const original = new RegExp(`([\\d.,]+\\s*${cur})\\b`).exec(d)?.[1] ?? null;
  const rate =
    new RegExp(`([\\d.,]+\\s*[A-Z]{3}\\s*/\\s*${cur})\\b`).exec(d)?.[1] ?? null;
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
  const names = blocks(block(content, 'DSHHDVu'), 'HHDVu')
    .filter((item) => !['4'].includes(text(item, 'TChat')))
    .map((item) => text(item, 'THHDVu'))
    .filter(Boolean);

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
    series: `${form}${series}`,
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
    problems,
  };
}
