/**
 * Issue 464: the batch that the goods of each line come back into, for the
 * till's return form and its receipt. It is the sale's own batch, but where
 * another one was sent, the goods go back into that (batchGoodsBack). None
 * where that isn't known: then a part of the line can't come back here.
 * Read only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

type Line = Record<string, unknown>;
const SAME = 1e-9;

export async function batchOfLines(
  fyo: Fyo,
  invoice: string,
  lines: Line[],
  isReturn = false
): Promise<(string | null)[]> {
  // The one shipment that a return at the till is made of.
  const [shipment] = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name'],
    filters: {
      backReference: invoice,
      cancelled: false,
      ...(isReturn ? {} : { returnAgainst: null, submitted: true }),
    },
  })) as { name: string }[];
  const sent = shipment
    ? ((await fyo.db.getAllRaw(`${ModelNameEnum.Shipment}Item`, {
        fields: ['item', 'batch', 'quantity'],
        filters: { parent: shipment.name },
      })) as Line[])
    : [];
  const byBatch = (rows: Line[], item: unknown) => {
    const by = new Map<string, number>();
    for (const r of rows)
      if (r.item === item) {
        const batch = String(r.batch ?? '');
        by.set(batch, (by.get(batch) ?? 0) + Math.abs(Number(r.quantity)));
      }
    return by;
  };
  return lines.map((l) => {
    const own = String(l.batch ?? '');
    const named = byBatch(lines, l.item);
    const lots = byBatch(sent, l.item);
    const more = (batch: string) =>
      (lots.get(batch) ?? 0) - (named.get(batch) ?? 0);
    const other = [...lots.keys()].some((b) => more(b) > SAME);
    if (!other || more(own) >= -SAME) return own || null;
    const may = [...lots.keys()].filter((b) => Math.abs(more(b)) > SAME);
    return may.length === 1 ? may[0] || null : null;
  });
}
