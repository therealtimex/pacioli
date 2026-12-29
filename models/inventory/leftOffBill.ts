/**
 * Issue 425: goods that went back to the supplier before their bill, and that
 * the bill doesn't have (`wentBackBefore`). They didn't come for it, so more of
 * what it has is still to come than `stockNotTransferred` says, which counts
 * all that its receipt had. Counted again when the bill posts, as goods can go
 * back until then. A posted bill keeps its count; `restIsOff` tells the
 * difference.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { ModelNameEnum } from 'models/types';
import { allocateToLines } from './lineAllocation';
import { leftToTransfer } from './quantities';
import { leftOffOf, receiptOf, wentBackBefore } from './receiptDiscount';
import type { BackBefore } from './receiptDiscount';

interface Row {
  item?: unknown;
  batch?: unknown;
  quantity?: unknown;
  rate?: unknown;
  costCenter?: unknown;
  project?: unknown;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const sum = (list: { units: number }[]) =>
  round(list.reduce((a, x) => a + x.units, 0));

/**
 * What is still to come of each line of a bill, in their order, when goods that
 * aren't on it change that; else null. It writes nothing: a draft asks as well.
 */
export async function restWithoutLeftOff(
  invoice: Invoice,
  /** Of one that hasn't posted: as it was at this time. */
  before?: string
): Promise<number[] | null> {
  const off = (await wentBackBefore(invoice, before)).filter(
    (x) => leftOffOf(x).length
  );
  if (!off.length) return null;
  const rows = lessLeftOff(await rowsOf(invoice, off[0].receipt), off);
  const items = new Set(off.map((x) => x.item));
  const lines: InvoiceItem[] = invoice.items ?? [];
  const { taken } = allocateToLines(
    lines,
    lines.map((l) => Number(l.quantity ?? 0)),
    rows.map((r) => ({ line: r, quantity: Number(r.quantity ?? 0) }))
  );
  const rest = lines.map((l, i) => {
    const { quantity } = l;
    if (!items.has(String(l.item))) return leftToTransfer(l);
    return leftToTransfer({
      quantity,
      stockNotTransferred: Math.max(0, Number(quantity ?? 0) - taken[i]),
    });
  });
  return lines.some((l, i) => rest[i] !== leftToTransfer(l)) ? rest : null;
}

/** When the bill posts: as worked out just before. */
export function countLeftOff(invoice: Invoice, rest: number[] | null): void {
  if (!rest) return;
  const lines: InvoiceItem[] = invoice.items ?? [];
  for (const [i, l] of lines.entries()) l.stockNotTransferred = rest[i];
  invoice.stockNotTransferred = invoice.getStockNotTransferred();
}

/** A receipt's rows without those units: off the row that they came with. */
export function lessLeftOff<R extends Row>(rows: R[], off: BackBefore[]): R[] {
  const out = rows.map((r) => ({ ...r }));
  for (const x of off)
    for (const { units, price } of leftOffOf(x)) {
      const far = (r: Row) => Math.abs(Number(r.rate ?? 0) - price);
      const its = out
        .filter((r) => r.item === x.item && (r.batch || '') === x.batch)
        .sort((a, b) => far(a) - far(b));
      let open = units;
      for (const r of its) {
        const n = Math.min(open, Number(r.quantity ?? 0));
        r.quantity = round(Number(r.quantity ?? 0) - n);
        open = round(open - n);
      }
    }
  return out;
}

async function rowsOf(invoice: Invoice, receipt: string): Promise<Row[]> {
  return (await invoice.fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['item', 'batch', 'quantity', 'rate', 'costCenter', 'project'],
    filters: { parent: receipt },
    orderBy: 'idx',
    order: 'asc',
  })) as unknown as Row[];
}

/**
 * Of a posted bill, by item: how many units too few are still to come of it,
 * or below 0 too many. Too few when it posted before v0.4.90; too many when a
 * goods return that it counted was cancelled since.
 */
export async function restIsOff(
  invoice: Invoice,
  back?: BackBefore[]
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const { fyo } = invoice;
  const receipt = invoice.submitted ? await receiptOf(invoice) : null;
  if (!receipt || invoice.isReturn || invoice.cancelled) return out;
  const live = { submitted: true, cancelled: false };
  const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
  const bills = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { backReference: receipt, ...live },
  })) as { name: string; returnAgainst: string | null }[];
  // Another bill has its own goods there: then it can't be told.
  if (bills.some((b) => b.name !== invoice.name && !b.returnAgainst))
    return out;
  const own = (await fyo.db.getAllRaw(PurchaseReceipt, {
    fields: ['name'],
    filters: { backReference: invoice.name!, ...live },
  })) as { name: string }[];
  const later = own.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
        fields: ['item', 'quantity'],
        filters: { parent: ['in', own.map((r) => r.name)] },
      })) as unknown as Row[])
    : [];
  const first = await rowsOf(invoice, receipt);
  const off = back ?? (await wentBackBefore(invoice));
  const unitsOf = (
    rows: { item?: unknown; quantity?: unknown }[],
    of: string
  ) =>
    rows.reduce((a, r) => (r.item === of ? a + Number(r.quantity ?? 0) : a), 0);
  const lines = invoice.items ?? [];
  for (const item of new Set(lines.map((l) => String(l.item ?? '')))) {
    const its = lines.filter((l) => l.item === item);
    const billed = unitsOf(its, item);
    const left = its.reduce((a, l) => a + leftToTransfer(l), 0);
    const counted = billed - left - unitsOf(later, item);
    const gone = sum(off.filter((x) => x.item === item).flatMap(leftOffOf));
    const right = Math.min(billed, unitsOf(first, item) - gone);
    const n = round(counted - right);
    if (n) out.set(item, n);
  }
  return out;
}
