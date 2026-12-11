/**
 * Pacioli (#114 round 6a-tools, contract-114-6a §1, §2, §5): a credit
 * note's signed adjusting block, as the sweep and the status tool read it.
 *
 * 6a-core (core r99, models/einvoice/einvoiceBlock.ts) signs the block at
 * the credit note's approval: the posted credit note's `einvoiceSnapshot`
 * holds `kind: 'adjusting'` and `original: { invoice, template, series,
 * number, date, authorityCode }` (contract §2, with core-dev's C2). This
 * module reads that stored snapshot from raw rows (the sweep and the status
 * tool read rows, not docs, so not `einvoiceBlockOf(doc)`); the type is the
 * core's. tools r143: r138's seam (the spec wrote the block until 6a-core
 * was on master) is gone.
 */
import type { EInvoiceOriginalRef } from 'models/einvoice/einvoiceBlock';

export type { EInvoiceOriginalRef };

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

/** A stored snapshot's JSON, or null (none, or not JSON). */
function parsed(snapshot: unknown): Record<string, unknown> | null {
  const raw = str(snapshot);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * tools r156 (Product/UX r158): the template and series a stored block was
 * approved with (an original's and an adjusting block's alike), and from
 * core r113 on the symbol it signed; null when there's no block.
 */
export function signedPairOf(snapshot: unknown): {
  template: string | null;
  series: string | null;
  symbol?: string | null;
} | null {
  const block = parsed(snapshot);
  if (!block) return null;
  const pair = { template: str(block.template), series: str(block.series) };
  // tools r156c (core r113): a block signed from r113 on carries the symbol
  // it signed (null: none); an older block has no `symbol` key.
  return 'symbol' in block ? { ...pair, symbol: str(block.symbol) } : pair;
}

/** The kind of a stored snapshot: 'original', 'adjusting', or null. */
export function signedKindOf(snapshot: unknown): string | null {
  return str(parsed(snapshot)?.kind);
}

/**
 * The `original` a credit note's approval signed, from its stored snapshot
 * (`einvoiceSnapshot`): null unless the block's kind is `adjusting` and it
 * names the original's invoice, series, number and date.
 */
export function signedAdjustingOf(
  snapshot: unknown
): EInvoiceOriginalRef | null {
  const block = parsed(snapshot);
  if (!block || block.kind !== 'adjusting') return null;
  const o = block.original as Record<string, unknown> | undefined;
  if (!o || typeof o !== 'object') return null;
  const invoice = str(o.invoice);
  const series = str(o.series);
  const number = str(o.number);
  const date = str(o.date);
  if (!invoice || !series || !number || !date) return null;
  return {
    invoice,
    template: str(o.template),
    series,
    number,
    date,
    authorityCode: str(o.authorityCode),
  };
}
