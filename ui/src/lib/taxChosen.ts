/**
 * Issue 256: the taxes Pacioli chose on an invoice, for the note above the
 * lines and the mark on each line (Product/UX ask 1, S2 points 2 and 4).
 */
import type { TaxChosen } from './view';

/**
 * The choice shown on the line at `index` (from 0), or null. The lines may be
 * a stored snapshot while the choices follow the draft as it is now, so a
 * line is marked only when it still has that item and tax.
 */
export function chosenOnLine(
  chosen: TaxChosen[] | undefined,
  row: Record<string, unknown>,
  index: number
): TaxChosen | null {
  return (
    chosen?.find(
      (c) => c.line === index + 1 && c.item === row.item && c.tax === row.tax
    ) ?? null
  );
}

/** The words that explain a choice: a message key and what it names. */
export function chosenWords(
  c: TaxChosen,
  schemaName: string,
  day: (iso: string) => string = (iso) => iso
): { key: string; params: Record<string, string> }[] {
  const side = schemaName === 'PurchaseInvoice' ? 'bill' : 'sale';
  const { cut } = c;
  const params: Record<string, string> = { order: c.order ?? '' };
  // The older words name no tax, so their lines share one explanation.
  if (!['counterpart', 'order', 'orderCounterpart'].includes(c.from))
    Object.assign(params, {
      tax: c.tax,
      itemTax: c.itemTax,
      orderTax: c.orderTax ?? '',
    });
  if (cut)
    Object.assign(params, {
      day: day(cut.day),
      through: cut.through ? day(cut.through) : '',
      received: cut.received ? day(cut.received) : '',
    });
  const words = [{ key: `taxChosen.${c.from}.${side}`, params }];
  if (cut?.early)
    words.push({
      key: 'taxChosen.itemCutEnded.part',
      params: {
        ...params,
        early: String(cut.early),
        units: String(cut.units ?? ''),
      },
    });
  return words;
}

/** The choices with one explanation between them, in the lines' order. */
export function groupChosen(
  chosen: TaxChosen[],
  schemaName = 'PurchaseInvoice'
): TaxChosen[][] {
  const groups = new Map<string, TaxChosen[]>();
  for (const c of chosen) {
    const key = JSON.stringify(chosenWords(c, schemaName));
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()];
}
