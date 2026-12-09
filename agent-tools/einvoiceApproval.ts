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
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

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
  return out;
}

/** The words for moved paths: "einvoice.buyer.taxId (the buyer's tax id)". */
const LABELS: Record<string, string> = {
  einvoice: 'whether the invoice is issued as an e-invoice',
  'einvoice.template': 'the e-invoice template (mẫu số)',
  'einvoice.series': 'the e-invoice series (ký hiệu)',
  'einvoice.seller.name': 'the seller’s name',
  'einvoice.seller.taxId': 'the seller’s tax id',
  'einvoice.seller.email': 'the seller’s email',
  'einvoice.buyer.taxId': 'the buyer’s tax id',
  'einvoice.buyer.email': 'the buyer’s email',
  'einvoice.units': 'the lines’ units',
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
