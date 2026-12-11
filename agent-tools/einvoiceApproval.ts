/**
 * Pacioli (#114 round 2, item D, agent r183): what an approver and an agent
 * see of a sales invoice's e-invoice block (content shape 6, core-dev r96:
 * models/einvoice/einvoiceBlock.ts).
 *
 * - The block is in the content only when the company issues e-invoices
 *   (`einvoiceFrom`), so every other company's approvals read, hash and
 *   show exactly as before: each helper here answers "nothing" for them.
 * - `einvoiceChanges` names the fields of the block that moved, as paths
 *   (`einvoice.buyer.taxId`, `einvoice.units[1]`; `einvoice` when the block
 *   appeared or went).
 * - The approval reads its document projected for posting
 *   (`loadProjected`), which re-runs the snapshot's formula: the request
 *   signs the block as it would print now, and master data that moves after
 *   it makes the content differ (APPROVAL_STALE at the decision and at
 *   posting), so no separate "since the draft's save" check is needed.
 * - `einvoiceStatusOf`: the issue record's summary for the page (unsigned,
 *   never hashed).
 * - #114 6a (agent r188, contract-114-6a §7): a credit note's `adjusting`
 *   block names the e-invoice it adjusts (`original`); `adjustingSummary`
 *   is its one line ("Adjusts e-invoice 1C26TAA 0000123 of 2026-05-04
 *   (SINV-1001); decrease 3,300,000 VND"), and the moved words cover
 *   `original.*`.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { getCurrencyMinorUnit } from 'utils/currency';

/** The paths under `einvoice` whose values differ ([] when none). */
export function einvoiceChanges(before: unknown, after: unknown): string[] {
  const out: string[] = [];
  const walk = (a: unknown, b: unknown, path: string) => {
    const isObj = (v: unknown) => typeof v === 'object' && v !== null;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) {
        out.push(path);
        return;
      }
      a.forEach((v, i) => walk(v, b[i], `${path}[${i}]`));
      return;
    }
    if (isObj(a) && isObj(b) && !Array.isArray(a) && !Array.isArray(b)) {
      const ra = a as Record<string, unknown>;
      const rb = b as Record<string, unknown>;
      const keys = [...new Set([...Object.keys(ra), ...Object.keys(rb)])];
      for (const k of keys) walk(ra[k], rb[k], `${path}.${k}`);
      return;
    }
    if ((a ?? null) !== (b ?? null)) out.push(path);
  };
  const absent = (v: unknown) => v === undefined || v === null;
  if (absent(before) && absent(after)) return [];
  if (absent(before) !== absent(after)) return ['einvoice'];
  walk(before, after, 'einvoice');
  // core r113 (the lead's Q-A: strict): a block signed before symbols were
  // signed has no `symbol`; the one built now does. Not the owner's change:
  // its own path, first, so the words say why (approve it again once).
  const signedNone =
    typeof before === 'object' && !('symbol' in (before as object));
  const i = out.indexOf('einvoice.symbol');
  if (signedNone && i >= 0) {
    out.splice(i, 1);
    out.unshift('einvoice.symbolUnsigned');
  }
  return out;
}

/** The words for moved paths: "einvoice.buyer.taxId (the buyer's tax id)". */
const LABELS: Record<string, string> = {
  einvoice: 'whether the invoice is issued as an e-invoice',
  'einvoice.template': 'the e-invoice template (mẫu số)',
  'einvoice.series': 'the e-invoice series (ký hiệu)',
  // core r113: the symbol the approval signs (the template, then the series
  // with the invoice's year), and an approval signed before symbols were.
  'einvoice.symbol':
    'the e-invoice symbol: the template, then the series with the invoice’s year',
  'einvoice.symbolUnsigned':
    'approved before e-invoice symbols were signed: Pacioli now signs each invoice’s symbol, the template, then the series with the invoice’s year, so approve it again',
  'einvoice.seller.name': 'the seller’s name',
  'einvoice.seller.taxId': 'the seller’s tax id',
  'einvoice.seller.email': 'the seller’s email',
  'einvoice.buyer.taxId': 'the buyer’s tax id',
  'einvoice.buyer.email': 'the buyer’s email',
  'einvoice.units': 'the lines’ units',
  // #114 6a (agent r188, D2): an adjusting e-invoice's original.
  'einvoice.kind': 'whether it is an original or an adjusting e-invoice',
  'einvoice.original': 'the e-invoice it adjusts',
  'einvoice.original.invoice': 'the invoice it adjusts',
  'einvoice.original.template': 'the adjusted e-invoice’s template',
  'einvoice.original.series': 'the adjusted e-invoice’s series',
  'einvoice.original.number': 'the adjusted e-invoice’s number',
  'einvoice.original.date': 'the adjusted e-invoice’s date',
  'einvoice.original.authorityCode':
    'the adjusted e-invoice’s tax authority code',
};

export function einvoiceMovedWords(moved: string[]): string {
  return moved
    .map((p) => {
      const label =
        LABELS[p] ??
        (p.startsWith('einvoice.units[')
          ? `line ${Number(p.slice(15, -1)) + 1}’s unit`
          : null);
      return label ? `${p} (${label})` : p;
    })
    .join(', ');
}

/**
 * The amount without its sign, grouped by thousands, to the currency's
 * minor unit: whole đồng for VND (3,300,000), cents for USD (1,234.56).
 * A currency with no known minor unit keeps the digits it has.
 */
function unsignedAmount(amount: unknown, currency: string): string | null {
  const n = Number(String(amount ?? '').replace(/^-/, ''));
  if (!Number.isFinite(n)) return null;
  const decimals = getCurrencyMinorUnit(currency)?.decimals;
  return n.toLocaleString(
    'en-US',
    decimals === undefined
      ? { maximumFractionDigits: 20 }
      : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  );
}

/**
 * #114 6a (agent r188): the one line for a credit note's adjusting block,
 * from `original` and the credit note's grand total (printed without its
 * sign: "decrease" says which way). Null for any other block.
 */
export function adjustingSummary(
  block: unknown,
  grandTotal: unknown,
  currency: unknown
): string | null {
  if (!block || typeof block !== 'object') return null;
  const b = block as { kind?: unknown; original?: Record<string, unknown> };
  const o = b.kind === 'adjusting' ? b.original : undefined;
  if (!o) return null;
  const cur = typeof currency === 'string' && currency ? currency : 'VND';
  const amount = unsignedAmount(grandTotal, cur);
  return `Adjusts e-invoice ${String(o.series)} ${String(o.number)} of ${String(
    o.date
  )} (${String(o.invoice)})${
    amount === null ? '' : `; decrease ${amount} ${cur}`
  }${
    o.authorityCode === null || o.authorityCode === undefined
      ? ' (the tax authority’s code isn’t back yet)'
      : ''
  }`;
}

/** The invoice's latest e-invoice record, for the page; null when none. */
export async function einvoiceStatusOf(
  fyo: Fyo,
  invoice: string
): Promise<{
  record: string;
  status: string;
  series: string | null;
  number: string | null;
} | null> {
  if (!fyo.schemaMap[ModelNameEnum.EInvoiceIssue]) return null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
    fields: ['name', 'status', 'series', 'number'],
    filters: { invoice },
    orderBy: 'created',
    order: 'desc',
    limit: 1,
  })) as Record<string, unknown>[];
  const r = rows[0];
  if (!r) return null;
  const s = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
  return {
    record: String(r.name),
    status: String(r.status),
    series: s(r.series),
    number: s(r.number),
  };
}
