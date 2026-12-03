/**
 * Pacioli (#42, lead core-task r70 §2): quantities of one document's lines
 * taken off another's, line by line, when one item may sit on several
 * lines with different cost centres or projects.
 *
 * Each quantity goes first to the lines with its own item, cost centre and
 * project, then to the item's other lines, in line order. A document
 * without dimensions takes them off as before: the item's lines in order.
 * Used where a transfer and its invoice, or a transfer and its returns,
 * are linked by item (no row link): StockTransfer's back reference and its
 * return document, InvoiceItem.stockNotTransferred.
 */

/** A line's cost centre or project as a key: '' and null are none. */
export function dimensionKey(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export interface KeyedLine {
  item?: unknown;
  costCenter?: unknown;
  project?: unknown;
}

/** Whether two lines have the same item, cost centre and project. */
export function sameLineKey(a: KeyedLine, b: KeyedLine): boolean {
  return (
    a.item === b.item &&
    dimensionKey(a.costCenter) === dimensionKey(b.costCenter) &&
    dimensionKey(a.project) === dimensionKey(b.project)
  );
}

/**
 * Takes each of `wanted` (a line and a quantity ≥ 0) off `lines`, each of
 * which has `room[i]` (≥ 0) left: the same item, centre and project first,
 * then the same item, in line order. Returns what was taken off each line
 * and what of each wanted quantity found no room. `room` isn't changed.
 */
export function allocateToLines(
  lines: KeyedLine[],
  room: number[],
  wanted: { line: KeyedLine; quantity: number }[]
): { taken: number[]; leftover: number[] } {
  const free = room.map((r) => Math.max(r, 0));
  const taken = lines.map(() => 0);
  const leftover = wanted.map((w) => Math.max(w.quantity, 0));
  for (const exact of [true, false]) {
    wanted.forEach((w, j) => {
      lines.forEach((line, i) => {
        if (leftover[j] <= 1e-9 || free[i] <= 1e-9) {
          return;
        }
        if (line.item !== w.line.item) {
          return;
        }
        if (exact && !sameLineKey(line, w.line)) {
          return;
        }
        const q = Math.min(free[i], leftover[j]);
        free[i] -= q;
        taken[i] += q;
        leftover[j] -= q;
      });
    });
  }
  return { taken, leftover };
}
