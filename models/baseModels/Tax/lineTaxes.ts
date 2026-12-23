/**
 * What a caller can state about the lines of an invoice drafted from another
 * document (an order, a shipment, a receipt), which has no lines of its own
 * to give. Refs #256, #258.
 */
import type { SaleDay } from 'models/regionalModels/vn/deliveryDay';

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
  checkLines?: (
    items: string[],
    /** Issue 321: a sale line's day, by its index (saleDay). */
    dayOf: (index: number) => Promise<SaleDay>
  ) => Promise<void>;
  /** Issue 258: when a sale's goods or service were delivered. */
  deliveredOn?: string;
}
