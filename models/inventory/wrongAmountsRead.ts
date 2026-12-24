/**
 * What wrongAmounts.ts reads: cancelled bills, what the bills put on each
 * line of a receipt, and what they and the notes posted. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isAtPrice } from './lineUnits';
import { postedAt } from './receiptBilling';
import { decimalsOf } from './valuation';
import {
  receiptLineAmounts,
  receiptLineDiscounts,
  receivedNotBilledAccount,
  splitPosted,
} from './receiptDiscount';
import { add, dayOf, goodsKey, near, unitsOf } from './wrongAmountsParts';
import type { Goods, InvoiceRead, Line, Receipt } from './wrongAmountsParts';

/**
 * Cancelled bills with VAT or a discount on goods, by receipt: a sale that
 * stands keeps its part of them in its cost (issue 330).
 */
export async function cancelledBills(
  fyo: Fyo,
  toDate: string
): Promise<Map<string, { bills: string[]; items: string[] }>> {
  const out = new Map<string, { bills: string[]; items: string[] }>();
  const bills = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: [
        'name',
        'date',
        'backReference',
        'returnAgainst',
        'vatPostedTo',
        'discountPostedTo',
      ],
      filters: { cancelled: true },
    })) as Record<string, string | null>[]
  ).filter(
    (b) =>
      b.backReference &&
      !b.returnAgainst &&
      dayOf(b.date) <= toDate &&
      (b.vatPostedTo === 'Cost' || b.discountPostedTo === 'Goods')
  );
  if (!bills.length) return out;
  const live = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
        fields: ['name'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string }[]
    ).map((x) => x.name)
  );
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['parent', 'item'],
    filters: { parent: ['in', bills.map((b) => b.name!)] },
  })) as { parent: string; item: string }[];
  for (const b of bills) {
    if (!live.has(b.backReference!)) continue;
    const at = out.get(b.backReference!) ?? { bills: [], items: [] };
    out.set(b.backReference!, at);
    at.bills.push(b.name!);
    at.items.push(
      ...lines.filter((l) => l.parent === b.name).map((l) => l.item)
    );
  }
  return out;
}

/**
 * Whether a customer has sent goods back from a sale of several lots: first
 * in, first out, they come back at the sale's average (issue 312).
 */
export async function hasMixedReturn(
  fyo: Fyo,
  toDate: string
): Promise<boolean> {
  const back = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['date', 'returnAgainst'],
    filters: { submitted: true, cancelled: false },
  })) as { date: string; returnAgainst: string | null }[];
  const sales = back
    .filter((s) => s.returnAgainst && dayOf(s.date) <= toDate)
    .map((s) => s.returnAgainst!);
  if (!sales.length) return false;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['lots'],
    filters: {
      referenceType: ModelNameEnum.Shipment,
      referenceName: ['in', [...new Set(sales)]],
    },
  })) as { lots: string | { source: string }[] | null }[];
  return rows.some(({ lots }) => {
    const its = (typeof lots === 'string' ? JSON.parse(lots) : lots) as
      | { source: string }[]
      | null;
    return new Set((its ?? []).map((l) => l.source)).size > 1;
  });
}

/** The receipts' lines, and what their bills put on each. */
export async function readLines(
  fyo: Fyo,
  receipts: Map<string, Receipt>,
  items: Set<string>,
  byName: Map<string, InvoiceRead>,
  yearOf: (day: string) => Promise<string>,
  average: boolean
): Promise<void> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['parent', 'item', 'batch', 'quantity', 'rate', 'idx'],
    filters: { parent: ['in', [...receipts.keys()]] },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, string | number | null>[];
  for (const l of rows) {
    const r = receipts.get(String(l.parent))!;
    const item = String(l.item);
    if (!items.has(item)) continue;
    const batch = String(l.batch ?? '');
    const key = goodsKey(item, batch);
    const g = r.goods.get(key) ?? {
      item,
      batch,
      lines: [],
      sent: 0,
      again: [],
      notes: [],
      noted: { back: 0, here: 0, gone: 0 },
    };
    r.goods.set(key, g);
    const units = Number(l.quantity ?? 0);
    const price = Number(l.rate ?? 0);
    // Lines at one price are one: whose units they are changes nothing yet.
    g.lines.push({ units, price, billed: 0, up: 0, puts: [], year: '' });
  }
  const times = await postedAt(
    fyo,
    [...receipts.values()].flatMap((r) => [
      ...r.bills,
      ...r.notes.map((n) => n.name),
    ])
  );
  for (const r of receipts.values()) {
    for (const n of r.notes) {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
        fields: ['item', 'batch', 'quantity'],
        filters: { parent: n.name },
      })) as Record<string, string | number | null>[];
      for (const l of rows) {
        const g = r.goods.get(goodsKey(String(l.item), String(l.batch ?? '')));
        g?.notes.push({
          date: n.date,
          created: times.get(n.name) ?? '',
          units: Math.abs(Number(l.quantity ?? 0)),
        });
      }
    }
    // As they were posted: a later one can be for units noted since.
    const inOrder = [...r.bills].sort((a, b) => {
      const [x, y] = [times.get(a) ?? '', times.get(b) ?? ''];
      return x < y ? -1 : x > y ? 1 : 0;
    });
    for (const name of inOrder) {
      const bill = (await fyo.doc.getDoc(
        ModelNameEnum.PurchaseInvoice,
        name
      )) as Invoice;
      const year = await yearOf(byName.get(name)!.date);
      const ups = new Map(
        (await receiptLineDiscounts(bill)).map((l) => [l.index, l.discount])
      );
      const account = receivedNotBilledAccount(fyo);
      const amounts = await receiptLineAmounts(bill);
      const isOther = amounts.some((l) => l.open);
      const vats = new Map(amounts.map((l) => [l.index, l.vat.float]));
      const least = 10 ** -decimalsOf(fyo);
      if (isOther && r.cancelled.length) r.cant ??= 'price';
      const used = new Set<Line>();
      for (const [index, l] of (bill.items ?? []).entries()) {
        if (l.account !== account) continue;
        const g = r.goods.get(
          goodsKey(String(l.item ?? ''), (l.batch as string) || '')
        );
        const quantity = Math.abs(Number(l.quantity ?? 0));
        if (!g || !quantity) continue;
        const line =
          lineFor(g, quantity, (l.rate as Money).float, used) ??
          (vats.get(index)
            ? lineWithVat(
                g,
                quantity,
                (l.rate as Money).float + vats.get(index)! / quantity,
                least
              )
            : null) ??
          // The average knows no lines.
          (average ? g.lines[0] : null);
        if (!line) {
          r.cant ??= 'lines';
          continue;
        }
        used.add(line);
        const up = -(ups.get(index)?.float ?? 0);
        const put = {
          bill: name,
          units: quantity,
          date: byName.get(name)!.date,
          created: times.get(name) ?? '',
          up,
        };
        // Issue 343: all were billed, so it is for those of a debit note.
        const billed = g.lines.reduce((a, x) => a + x.billed, 0);
        if (g.notes.length && near(billed) >= unitsOf(g)) {
          g.again.push(put);
          // Its part of a unit is another than the first bill's.
          const cents = 10 ** -decimalsOf(fyo) * (quantity / line.billed + 1);
          if (Math.abs(up - (line.up / line.billed) * quantity) > cents)
            r.cant ??= 'price';
          continue;
        }
        line.billed = near(line.billed + quantity);
        line.up += up;
        line.puts.push(put);
        if (year > line.year) line.year = year;
      }
    }
  }
}

/**
 * The receipt's line that a bill's line is for: the only one, or the first
 * left at its quantity and price, or the only one at its price.
 */
function lineFor(
  g: Goods,
  quantity: number,
  price: number,
  used: Set<Line>
): Line | null {
  if (g.lines.length === 1) return g.lines[0];
  const free = g.lines.filter((l) => !used.has(l) && l.price === price);
  const same = free.find((l) => l.units === quantity);
  return same ?? (free.length === 1 ? free[0] : null);
}

/**
 * Issue 355: the same where the receipt's prices have the bill's VAT. A bill
 * before may have been taken for this line's units, as its price without VAT
 * is this one's with it: then those of another line are left.
 */
function lineWithVat(
  g: Goods,
  quantity: number,
  price: number,
  least: number
): Line | null {
  const its = g.lines.filter((l) => isAtPrice(l.price, price, quantity, least));
  if (!its.length) return null;
  const hasRoom = (l: Line) => near(l.billed + quantity) <= l.units;
  return its.find(hasRoom) ?? g.lines.find(hasRoom) ?? null;
}

/**
 * What the bills and notes left of their part on 3389, and the accounts they
 * really posted to: a note takes issued units first, whichever left first.
 */
export async function postedOf(
  fyo: Fyo,
  receipts: Map<string, Receipt>,
  account: string,
  followed: Map<string, Map<string, number>>,
  byName: Map<string, InvoiceRead>,
  yearOf: (day: string) => Promise<string>
): Promise<void> {
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  for (const r of receipts.values())
    for (const name of [...r.bills, ...r.notes.map((n) => n.name)]) {
      const doc = (await fyo.doc.getDoc(
        ModelNameEnum.PurchaseInvoice,
        name
      )) as Invoice;
      const own = (await receiptLineDiscounts(doc)).reduce(
        (a, l) => a - l.discount.float,
        0
      );
      const { total, issued, sold } = await splitPosted(doc, account);
      r.open += own - total.float;
      r.rows++;
      const rest = new Map([[cost, sold.float]]);
      for (const x of issued) add(rest, x.account, x.amount.float);
      for (const [to, n] of followed.get(name) ?? []) add(rest, to, -n);
      const year = await yearOf(byName.get(name)!.date);
      for (const [to, n] of rest) if (n) add(r.cost, `${to}\u0000${year}`, n);
    }
}
