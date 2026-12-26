/**
 * Whether the e-invoice a provider holds under Pacioli's id is the one about
 * to be sent. The id is made of the company file, the invoice's number and
 * its kind: after an older company file was put back, the number can belong
 * to another sale, and its e-invoice is another customer's.
 */
import { normalizeNumber, seriesKey } from '../imports/vatInvoices';
import type { HeldInvoice, IssueLine, IssueRequest } from './provider';

export const COMPARED = [
  'buyerTaxId',
  'buyerName',
  'date',
  'currency',
  'total',
  'vat',
  'lines',
  'adjusts',
] as const;

export interface ComparedRow {
  what: typeof COMPARED[number];
  /** As the books have it, and as the provider told it; null: it has none. */
  books: string | null;
  provider: string | null;
  same: boolean;
}

export interface Comparison {
  /** What the provider told, in the order above. */
  rows: ComparedRow[];
  differs: boolean;
  /** Enough to say that it is the same one, without having sent it. */
  enough: boolean;
}

const taxId = (v: string | null | undefined) =>
  (v ?? '')
    .normalize('NFKC')
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase();

const words = (v: string | null | undefined) =>
  (v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/** `3300000` and `3300000.00` are one amount; what is no amount, itself. */
function amount(v: string | number): string {
  const m = /^([+-]?)0*(\d+)(?:\.(\d*?)0*)?$/.exec(String(v).trim());
  if (!m) return String(v);
  const digits = m[3] ? `${m[2]}.${m[3]}` : m[2];
  return m[1] === '-' && digits !== '0' ? `-${digits}` : digits;
}

const line = (l: Pick<IssueLine, 'name' | 'quantity' | 'amount'>) =>
  `${l.name} × ${l.quantity}: ${l.amount}`;

const lineKey = (l: Pick<IssueLine, 'name' | 'quantity' | 'amount'>) =>
  JSON.stringify([words(l.name), amount(l.quantity), amount(l.amount)]);

export function compareHeld(
  request: IssueRequest,
  held: HeldInvoice | null | undefined
): Comparison {
  const rows: ComparedRow[] = [];
  const add = (
    what: ComparedRow['what'],
    books: string | null,
    provider: string | null,
    same: boolean
  ) => rows.push({ what, books, provider, same });
  const h = held ?? {};

  const mine = taxId(request.buyer.taxId);
  const theirs = taxId(h.buyerTaxId);
  const byTaxId = h.buyerTaxId !== undefined && Boolean(mine || theirs);
  if (byTaxId)
    add(
      'buyerTaxId',
      request.buyer.taxId,
      h.buyerTaxId ?? null,
      mine === theirs
    );
  if (h.buyerName !== undefined)
    add(
      'buyerName',
      request.buyer.name,
      h.buyerName,
      // The same tax code is the same buyer, however the name is written.
      (byTaxId && mine === theirs) ||
        words(request.buyer.name) === words(h.buyerName)
    );
  if (h.issueDate !== undefined)
    add(
      'date',
      request.issueDate,
      h.issueDate,
      request.issueDate === h.issueDate
    );
  if (h.currency !== undefined)
    add(
      'currency',
      request.currency,
      h.currency,
      request.currency === h.currency
    );
  if (h.total !== undefined)
    add(
      'total',
      request.totals.total,
      h.total,
      amount(request.totals.total) === amount(h.total)
    );
  if (h.vat !== undefined)
    add(
      'vat',
      request.totals.vat,
      h.vat,
      amount(request.totals.vat) === amount(h.vat)
    );
  if (h.lines !== undefined)
    add(
      'lines',
      request.lines.map(line).join('\n'),
      h.lines.map(line).join('\n'),
      JSON.stringify(request.lines.map(lineKey).sort()) ===
        JSON.stringify(h.lines.map(lineKey).sort())
    );
  if (h.adjusts !== undefined) {
    const of = (a: { series: string; number: string } | null | undefined) =>
      a ? `${a.series} ${a.number}` : null;
    // As the imports compare them: 8 is 00000008, 1C26TAA is C26TAA.
    const key = (a: { series: string; number: string } | null | undefined) =>
      a ? `${seriesKey(a.series)} ${normalizeNumber(a.number)}` : null;
    add(
      'adjusts',
      of(request.original),
      of(h.adjusts),
      key(request.original) === key(h.adjusts)
    );
  }

  const told = (what: ComparedRow['what']) => rows.some((r) => r.what === what);
  return {
    rows,
    differs: rows.some((r) => !r.same),
    enough:
      told('date') &&
      told('currency') &&
      told('total') &&
      // Two sales to one name, a day and a total alike, differ in the lines;
      // the VAT mostly follows from the total.
      (byTaxId || (told('buyerName') && told('lines'))) &&
      (request.kind !== 'adjusting' || told('adjusts')),
  };
}
