/**
 * #21, lead r69 (verifier-2 r72 note 2): the till's weight barcode rule, as
 * the till page reads a scan.
 *
 * This is a copy of the rule in ui-dev's `parseScan` (ui/src/lib/till.ts):
 * a scan is a weight barcode when it is all digits, has the barcode's full
 * length (prefix + item code + weight digits) and starts with its prefix.
 * The page can't be imported here (it brings the UI's session state into
 * the server and the shared test process), so
 * ui/tests/testWeightBarcodeRule.spec.ts checks that the two agree on a
 * table of codes: neither can change without the other.
 */
import type { Fyo } from 'fyo';

export interface WeightBarcodeRule {
  prefix: string;
  itemCodeDigits: number;
  weightDigits: number;
}

/** True when the till page would read `code` as a weight barcode. */
export function readsAsWeightBarcode(
  code: string,
  rule: WeightBarcodeRule | null
): boolean {
  const c = code.trim();
  if (!rule || !/^\d+$/.test(c)) return false;
  const length = rule.prefix.length + rule.itemCodeDigits + rule.weightDigits;
  return c.length === length && c.startsWith(rule.prefix);
}

/** The till's weight barcode settings (POSSettings), or null when off. */
export function tillWeightBarcode(fyo: Fyo): WeightBarcodeRule | null {
  const pos = fyo.singles.POSSettings as
    | Record<string, unknown>
    | undefined
    | null;
  if (!pos?.weightEnabledBarcode) return null;
  return {
    prefix: String(pos.weightBarcodePrefix ?? ''),
    itemCodeDigits: Number(pos.itemCodeDigits ?? 0),
    weightDigits: Number(pos.itemWeightDigits ?? 0),
  };
}

/** The words of the refusal, for an item's barcode. */
export function weightBarcodeWords(
  barcode: string,
  rule: WeightBarcodeRule
): string {
  return `barcode ${barcode}: the till reads this as a weight barcode (prefix ${rule.prefix}, ${rule.itemCodeDigits} item-code and ${rule.weightDigits} weight digits); give the item another barcode or an item code`;
}
