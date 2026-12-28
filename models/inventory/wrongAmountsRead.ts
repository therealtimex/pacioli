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
    const noted: NotedAt[] = [];
    // Issue 421: units still to come, by bill, goods and price.
    const waits = new Map<string, number>();
    for (const n of r.notes) {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
        fields: ['item', 'batch', 'quantity', 'rate'],
        filters: { parent: n.name },
      })) as Record<string, string | number | null>[];
      for (const l of rows) {
        const goods = goodsKey(String(l.item), String(l.batch ?? ''));
        const g = r.goods.get(goods);
        if (!g) continue;
        const note = {
          date: n.date,
          created: times.get(n.name) ?? '',
          units: Math.abs(Number(l.quantity ?? 0)),
        };
        g.notes.push(note);
        const bill = byName.get(n.name)?.returnAgainst ?? '';
        noted.push({ goods, note, at: waitsAt(bill, goods, Number(l.rate)) });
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
      // Issue 421: those are on no line of the receipt.
      const toCome = new Map(amounts.map((l) => [l.index, l.toCome ?? 0]));
      const hasMore = amounts.some((l) => l.toCome);
      const vats = new Map(amounts.map((l) => [l.index, l.vat.float]));
      const least = 10 ** -decimalsOf(fyo);
      if (isOther && r.cancelled.length) r.cant ??= 'price';
      const used = new Set<Line>();
      for (const [index, l] of (bill.items ?? []).entries()) {
        if (l.account !== account) continue;
        const g = r.goods.get(
          goodsKey(String(l.item ?? ''), (l.batch as string) || '')
        );
        const asked = Math.abs(Number(l.quantity ?? 0));
        const waiting = toCome.get(index) ?? 0;
        const quantity = near(asked - waiting);
        if (g && waiting) {
          const goods = goodsKey(g.item, g.batch);
          add(waits, waitsAt(name, goods, (l.rate as Money).float), waiting);
        }
        if (!g || !quantity) continue;
        const price = (l.rate as Money).float;
        const only =
          lineFor(g, quantity, price, used) ??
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
        const places = only
          ? [{ line: only, units: quantity }]
          : hasMore
          ? withRoom(g, quantity, price)
          : null;
        if (!places) {
          r.cant ??= 'lines';
          continue;
        }
        for (const { line, units } of places) {
          used.add(line);
          const up = -((ups.get(index)?.float ?? 0) * units) / asked;
          const put = {
            bill: name,
            units,
            date: byName.get(name)!.date,
            created: times.get(name) ?? '',
            up,
          };
          // Issue 343: all were billed, so it is for those of a debit note.
          const billed = g.lines.reduce((a, x) => a + x.billed, 0);
          if (g.notes.length && near(billed) >= unitsOf(g)) {
            g.again.push(put);
            // Its part of a unit is another than the first bill's.
            const cents = 10 ** -decimalsOf(fyo) * (units / line.billed + 1);
            if (Math.abs(up - (line.up / line.billed) * units) > cents)
              r.cant ??= 'price';
            continue;
          }
          line.billed = near(line.billed + units);
          line.up += up;
          line.puts.push(put);
          if (year > line.year) line.year = year;
        }
      }
    }
    if (waits.size && noted.length) await notesOfReceipt(fyo, r, noted, waits);
  }
}

type NotedAt = { goods: string; note: Goods['notes'][number]; at: string };
const waitsAt = (bill: string, goods: string, price: number) =>
  JSON.stringify([bill, goods, price]);

/**
 * Issue 421: a debit note is first for its bill's units that haven't come, as
 * those were never on this receipt; but never for fewer of the receipt's own
 * than it sent back.
 */
async function notesOfReceipt(
  fyo: Fyo,
  r: Receipt,
  noted: NotedAt[],
  waits: Map<string, number>
): Promise<void> {
  const sent = new Map<string, number>();
  const returns = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name'],
    filters: { returnAgainst: r.name, submitted: true, cancelled: false },
  })) as { name: string }[];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['item', 'batch', 'quantity'],
    filters: { parent: ['in', returns.map((x) => x.name)] },
  })) as Record<string, string | number | null>[];
  for (const l of rows) {
    const goods = goodsKey(String(l.item), String(l.batch ?? ''));
    add(sent, goods, Math.abs(Number(l.quantity ?? 0)));
  }
  const inOrder = [...noted].sort((a, b) =>
    a.note.created < b.note.created ? -1 : 1
  );
  for (const { goods, note, at } of inOrder) {
    const back = Math.min(note.units, sent.get(goods) ?? 0);
    const waiting = waits.get(at) ?? 0;
    const here = near(Math.max(note.units - waiting, back));
    add(waits, at, here - note.units);
    add(sent, goods, -Math.min(here, back));
    note.units = here;
  }
  for (const g of r.goods.values()) g.notes = g.notes.filter((n) => n.units);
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

/** Issue 421: those left at a price, where several lines share the units. */
function withRoom(
  g: Goods,
  quantity: number,
  price: number
): { line: Line; units: number }[] | null {
  const out: { line: Line; units: number }[] = [];
  let rest = quantity;
  for (const line of g.lines.filter((l) => l.price === price)) {
    const units = near(Math.min(rest, line.units - line.billed));
    if (!(units > 0)) continue;
    out.push({ line, units });
    rest = near(rest - units);
  }
  return rest ? null : out;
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
      const lines = await receiptLineDiscounts(doc);
      // Issue 421: what is for goods still to come waits there for them.
      const own = lines.reduce((a, l) => {
        const waits = (l.toCome ?? 0) / (Math.abs(l.quantity) || 1);
        return a - l.discount.float * (1 - waits);
      }, 0);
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
