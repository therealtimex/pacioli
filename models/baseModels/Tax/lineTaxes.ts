/**
 * What a caller can state about the lines of an invoice drafted from another
 * document (an order, a shipment, a receipt), which has no lines of its own
 * to give. Refs #256, #258.
 */
import type { Doc } from 'fyo/model/doc';
import { stateDeliveredOn } from 'models/regionalModels/vn/vatCut';

/** A tax stated for a line, instead of the source document's or the item's. */
export interface StatedLineTax {
  /** The invoice's line, from 1. */
  line: number;
  /**
   * A template, or null for none. Null only holds for an item with no tax of
   * its own: on the next load the line's formula puts the item's back, so
   * the caller refuses it there (agent-tools/lineTaxes.ts).
   */
  tax: string | null;
}

export interface InvoiceLineAsks {
  lineTaxes?: readonly StatedLineTax[];
  /**
   * Checks the stated taxes against the lines' items; throws to refuse. A
   * line that doesn't exist is refused here or by the caller: it is skipped
   * below.
   */
  checkLines?: (items: string[]) => Promise<void>;
  /** Issue 258: when a sale's goods or service were delivered. */
  deliveredOn?: string;
}

/** Applies them to an invoice not saved yet. */
export async function applyLineAsks(
  invoice: Doc,
  { lineTaxes, checkLines, deliveredOn }: InvoiceLineAsks
): Promise<void> {
  const rows = (invoice.items ?? []) as Doc[];
  if (lineTaxes?.length) {
    await checkLines?.(rows.map((r) => String(r.item ?? '')));
    for (const { line, tax } of lineTaxes)
      await rows[line - 1]?.set('tax', tax ?? '');
  }
  await stateDeliveredOn(invoice, deliveredOn);
}
