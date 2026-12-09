/**
 * Pacioli (#114 round 6a-tools, contract-114-6a §1, §2, §5): a credit
 * note's signed adjusting block, as the sweep and the status tool read it.
 *
 * **The seam (tools r138).** 6a-core (core-dev) makes the block: a posted
 * credit note's `einvoiceSnapshot` holds `kind: 'adjusting'` and
 * `original: { invoice, template, series, number, date, authorityCode }`
 * (contract §2, with core-dev's C2). Until 6a-core is on master, this module
 * is the one place that reads it: it parses the stored snapshot as the
 * contract defines it and mirrors the contract's `EInvoiceOriginalRef`.
 * When 6a-core lands, `signedAdjustingOf` reads `einvoiceBlockOf(doc)`
 * instead and the type is imported from models/einvoice/einvoiceBlock; no
 * caller changes.
 */
import type { IssueOriginalRef } from './provider';

/** contract-114-6a §2: `EInvoiceOriginalRef`, mirrored (see above). */
export type EInvoiceOriginalRef = IssueOriginalRef;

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
