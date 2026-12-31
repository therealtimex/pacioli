/**
 * Issue 358: whether a receipt's goods are right in the books, told by what
 * must be so in the end, not by which units a document took. Goods return and
 * are credited by their line since then, which the walk of wrongAmounts.ts
 * doesn't follow: it would call right books wrong.
 *
 * Right: goods received, not yet invoiced, has exactly what is still to come
 * for units sent back or not billed, and each unit in stock is worth what one
 * of the lines kept cost (at average cost, all of them their average). The
 * rest is then on the cost of goods sold. Units that a debit note took off and
 * that didn't go back keep what the bill put on them, until they do or another
 * bill is for them (issue 364). Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { linesOf } from './noteSwaps';
import { postedAt } from './receiptBilling';
import { decimalsOf, isSwap, keyOf, sourceOf } from './valuation';
import type { ValuedEntry, Valuer } from './valuation';
import { dayOf, goodsKey, near } from './wrongAmountsParts';
import type { Goods, Receipt } from './wrongAmountsParts';

/** Units at one price, with the same VAT or discount on each. */
interface Kept {
  price: number;
  part: number;
  units: number;
}

/** Whether a goods return, a note or a bill of `receipt` went by its line. */
export function wentByLine(receipt: string, entries: ValuedEntry[]): boolean {
  const lot = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  return entries.some(
    (e) =>
      (e.lots ?? []).some((l) => l.source === lot && l.own) ||
      (isSwap(e.lots) && e.lots![0].source === lot)
  );
}

/**
 * Issue 364: the stock entries of units that went back on a return entered after
 * a bill that is dated after it. The bill's VAT or discount on them is on the
 * goods kept until its debit note takes it. None where all have their note.
 */
export async function enteredLate(
  fyo: Fyo,
  r: Receipt,
  entries: ValuedEntry[],
  invoices: Map<string, { date: string }>
): Promise<Set<ValuedEntry>> {
  const isNoted = (key: string) => {
    const units = (of: { units: number }[]) =>
      near(of.reduce((a, x) => a + x.units, 0));
    const sent = back.filter((e) => goodsKey(e.item, e.batch) === key);
    return (
      units(r.goods.get(key)?.notes ?? []) >=
      units(sent.map((e) => ({ units: -e.quantity })))
    );
  };
  const back = entries.filter((e) => e.quantity < 0 && e.lot === r.name);
  const its = back.filter((e) => !isNoted(goodsKey(e.item, e.batch)));
  if (!its.length || !r.bills.length) return new Set();
  const times = await postedAt(fyo, r.bills);
  return new Set(
    its.filter((e) =>
      r.bills.some(
        (b) =>
          dayOf(invoices.get(b)?.date) > dayOf(e.date) &&
          (times.get(b) ?? '~') < e.created
      )
    )
  );
}

export async function isProvenRight(
  fyo: Fyo,
  r: Receipt,
  entries: ValuedEntry[],
  /** The stock after `entries`. */
  stock: Valuer,
  account: string,
  toDate: string,
  late: Set<ValuedEntry> = new Set()
): Promise<boolean> {
  const least = 10 ** -decimalsOf(fyo);
  const bills = await Promise.all(
    r.bills.map(
      async (name) =>
        (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice
    )
  );
  const billed: Its[] = [];
  for (const bill of bills)
    for (const l of await linesOf(bill, account))
      billed.push({ ...l, id: idOf(l.key, bill.items![l.index]) });
  const noted = await notedLines(fyo, r, billed, account);
  if (!noted) return false;
  let open = 0;
  let rows = r.bills.length + r.notes.length;
  for (const [key, g] of r.goods) {
    const its = entries.filter((e) => goodsKey(e.item, e.batch) === key);
    rows += its.length;
    // Goods used, made into others or in another place aren't followed.
    if (its.some((e) => e.referenceType === ModelNameEnum.StockMovement))
      return false;
    const now = keptOf(
      r.name,
      g,
      its,
      withFree(
        g,
        billed.filter((l) => l.key === key)
      ),
      noted.filter((l) => l.key === key),
      late
    );
    if (!now) return false;
    open += now.open;
    const slack = least * (its.length + rows + 1);
    if (!isWorth(r.name, its, now, stock, slack)) return false;
  }
  const names = new Set([
    ...r.bills,
    ...r.notes.map((n) => n.name),
    ...entries
      .filter((e) => e.quantity < 0 && e.lot === r.name)
      .map((e) => e.referenceName),
    r.name,
  ]);
  const posted = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit', 'date', 'referenceType'],
      filters: {
        account,
        referenceName: ['in', [...names]],
        reverted: false,
      },
    })) as Record<string, string | null>[]
  ).filter(
    (x) =>
      dayOf(x.date) <= toDate &&
      [ModelNameEnum.PurchaseInvoice, ModelNameEnum.PurchaseReceipt].includes(
        x.referenceType as ModelNameEnum
      )
  );
  const has = posted.reduce(
    (a, x) => a + Number(x.debit ?? 0) - Number(x.credit ?? 0),
    0
  );
  return Math.abs(has - open) <= least * (rows + posted.length + 1);
}

type BillLine = { rate: number; part: number; units: number };
type Its = BillLine & { key: string; id: string };

/** What makes a debit note's line one of its bill's: price, VAT, discount. */
const idOf = (key: string, l: object) => {
  const { rate, tax, itemDiscountPercent } = l as Record<string, unknown>;
  const price = (rate as Money | null)?.float ?? Number(rate ?? 0);
  return JSON.stringify([key, price, tax || null, itemDiscountPercent || 0]);
};

/**
 * The lines of its debit notes, each with what its bill's line has for a unit:
 * in one read, since a receipt can have many. Null when one fits none, or
 * several that aren't alike.
 */
async function notedLines(
  fyo: Fyo,
  r: Receipt,
  billed: Its[],
  account: string
): Promise<Its[] | null> {
  if (!r.notes.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: [
      'item',
      'batch',
      'quantity',
      'rate',
      'tax',
      'itemDiscountPercent',
      'setItemDiscountAmount',
      'itemDiscountAmount',
    ],
    filters: { parent: ['in', r.notes.map((n) => n.name)], account },
  })) as Record<string, string | number | null>[];
  const out: Its[] = [];
  for (const l of rows) {
    const units = Math.abs(Number(l.quantity ?? 0));
    if (!units) continue;
    // An amount off the whole line isn't one for each unit.
    if (l.setItemDiscountAmount && Number(l.itemDiscountAmount)) return null;
    const key = goodsKey(String(l.item), String(l.batch ?? ''));
    const id = idOf(key, l);
    const its = billed.filter((b) => b.id === id);
    if (!its.length || its.some((b) => !isLine(asKept(b), its[0]))) return null;
    out.push({ ...its[0], units });
  }
  return out;
}

const asKept = ({ rate, part, units }: BillLine): Kept => ({
  price: rate,
  part,
  units,
});

/** Alike lines as one: whose units they are changes nothing. */
function group(lines: BillLine[]): Kept[] {
  const out: Kept[] = [];
  for (const { rate: price, part, units } of lines) {
    const same = out.find((x) => isLine(x, { rate: price, part, units }));
    if (same) same.units = near(same.units + units);
    else out.push({ price, part, units });
  }
  return out;
}

/** Each part of a unit is of an amount rounded once, for its line. */
const isLine = (x: Kept, l: BillLine) =>
  Math.abs(x.price - l.rate) < 0.01 &&
  Math.abs(x.part - l.part) < 1 / x.units + 1 / l.units;

/** Issue 355: free units needn't be on a bill: they are done without one. */
function withFree(g: Goods, billed: BillLine[]): BillLine[] {
  const free = (lines: { units: number; price: number }[]) =>
    lines.reduce((a, l) => (l.price ? a : a + l.units), 0);
  const units = near(free(g.lines) - free(billed.map(asKept)));
  if (!billed.length || !(units > 0)) return billed;
  return [...billed, { rate: 0, part: 0, units }];
}

/**
 * What the goods kept cost by line, and what goods received, not yet invoiced,
 * has to have for them, as a debit. Null when the documents don't say it yet.
 */
function keptOf(
  receipt: string,
  g: Goods,
  entries: ValuedEntry[],
  billed: BillLine[],
  noted: BillLine[],
  late: Set<ValuedEntry>
): { kept: Kept[]; open: number; more?: number } | null {
  const sum = (list: { units: number }[]) =>
    near(list.reduce((a, x) => a + x.units, 0));
  const back = entries.filter((e) => e.quantity < 0 && e.lot === receipt);
  const came = g.lines.map((l) => ({ rate: l.price, part: 0, units: l.units }));
  const sent = near(back.reduce((a, e) => a - e.quantity, 0));
  const stays = near(sum(came) - sent);
  const kept = group(billed.length ? billed : came);
  const less = (its: Kept | undefined, units: number) => {
    if (!its || its.units < units - 1e-6) return false;
    its.units = near(its.units - units);
    return true;
  };
  // Every unit is billed or went back, and the notes are for just as many.
  if (billed.length && near(sum(billed) - sum(noted)) === stays) {
    // Told while each line has all its units: `isLine` goes by them.
    const its = noted.map((l) => kept.find((x) => isLine(x, l)));
    if (!noted.every((l, i) => less(its[i], l.units))) return null;
    return { kept, open: 0 };
  }
  // Issue 364: more was credited than went back: the rest is still to go.
  if (noted.length && sum(billed) === sum(came) && sum(noted) > sent) {
    const its = noted.map((l) => kept.find((x) => isLine(x, l)));
    if (!noted.every((l, i) => less(its[i], l.units))) return null;
    const still = group(noted);
    for (const e of back) {
      const price = (e.lots ?? []).find((l) => l.own)?.own?.price;
      const from = still.filter(
        (x) => still.length === 1 || x.price === Number(price ?? NaN)
      );
      if (from.length !== 1 || !less(from[0], -e.quantity)) return null;
    }
    return {
      kept: [...kept, ...still],
      open: -still.reduce((a, x) => a + x.units * (x.price + x.part), 0),
    };
  }
  // Until a note comes, a goods return says by its price what went back.
  if (noted.length || (billed.length && sum(billed) !== sum(came))) return null;
  let open = 0;
  let more = 0;
  for (const e of back) {
    const price = (e.lots ?? []).find((l) => l.own)?.own?.price;
    const its = kept.filter(
      (x) => kept.length === 1 || x.price === Number(price ?? NaN)
    );
    if (its.length !== 1 || !less(its[0], -e.quantity)) return null;
    const part = late.has(e) ? 0 : its[0].part;
    more -= e.quantity * (its[0].part - part) * restOf(entries, e);
    if (billed.length) open -= e.quantity * (its[0].price + part);
  }
  if (!billed.length) open = -kept.reduce((a, x) => a + x.units * x.price, 0);
  return { kept, open, more };
}

/**
 * At average cost, how much of what a goods return left on the others in stock
 * is still there: sales after it took their share, in the order they posted.
 * What goes back to a supplier goes at its own price, without a share.
 */
function restOf(entries: ValuedEntry[], e: ValuedEntry): number {
  const its = [...entries].sort((a, b) => (a.created < b.created ? -1 : 1));
  let held = 0;
  let rest = 1;
  let isAfter = false;
  for (const x of its) {
    const was = held;
    held += x.quantity;
    if (isAfter && x.quantity < 0 && !x.lot)
      rest *= was > 0 ? Math.max(0, held) / was : 0;
    if (x === e) isAfter = true;
  }
  return rest;
}

/** Whether what is in stock is worth what units of these lines cost. */
function isWorth(
  receipt: string,
  entries: ValuedEntry[],
  /** `more`: what those in stock have on top, until a debit note comes. */
  { kept, more = 0 }: { kept: Kept[]; more?: number },
  stock: Valuer,
  slack: number
): boolean {
  const states = stock.settled();
  const keys = [
    ...new Set(entries.map((e) => keyOf(e.item, e.location, e.batch))),
  ].flatMap((k) => states.get(k) ?? []);
  const each = (x: Kept) => x.price + x.part;
  // What is there has all the value: none stays behind on no goods.
  for (const s of keys) {
    // (At average cost the lots don't have what is there until a note comes.)
    const has = s.layers.reduce((n, l) => n + l.value.float, 0);
    if (!more && Math.abs(s.value.float - has) > slack) return false;
    if (!near(s.quantity.value) && Math.abs(s.value.float) > slack)
      return false;
  }
  if (stock.method !== 'FIFO') {
    // Others in the same average: whose cost it is isn't told.
    const isAlone = entries.every(
      (e) =>
        !(e.quantity > 0) ||
        e.referenceType === ModelNameEnum.Shipment ||
        e.referenceName === receipt
    );
    if (!isAlone) return false;
    const all = kept.reduce((a, x) => a + x.units, 0);
    const worth = kept.reduce((a, x) => a + x.units * each(x), 0);
    const units = keys.reduce((a, s) => a + s.quantity.value, 0);
    const has = keys.reduce((a, s) => a + s.value.float, 0);
    const right = (all ? (worth * units) / all : 0) + more;
    return Math.abs(has - right) <= slack;
  }
  const lot = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  // Other goods have a part of its bills' VAT, and its cost lacks that.
  if (stock.astray.has(lot)) return false;
  // Those worth the same as one.
  const left: { each: number; units: number }[] = [];
  for (const x of kept) {
    const same = left.find((l) => Math.abs(l.each - each(x)) * x.units < slack);
    if (same) same.units = near(same.units + x.units);
    else left.push({ each: each(x), units: x.units });
  }
  const here = keys
    .flatMap((s) => s.layers)
    .filter((l) => l.source === lot && l.quantity);
  const open = left.map((x) => ({ ...x }));
  const isEach = here.every((l) => {
    const its = open.find(
      (x) =>
        x.units >= l.quantity - 1e-6 &&
        Math.abs(l.value.float - l.quantity * x.each) <= slack
    );
    if (its) its.units = near(its.units - l.quantity);
    return Boolean(its);
  });
  if (isEach) return true;
  // One layer can have units of several lines, once some of each went back.
  const units = near(here.reduce((a, l) => a + l.quantity, 0));
  const worth = here.reduce((a, l) => a + l.value.float, 0);
  return isMix(left, units, worth, slack);
}

/** Whether some whole units of each line make `units` worth `worth`. */
function isMix(
  lines: { each: number; units: number }[],
  units: number,
  worth: number,
  slack: number
): boolean {
  const [first, ...rest] = lines;
  if (!first) return !units && Math.abs(worth) <= slack;
  if (!rest.length)
    return (
      first.units >= units - 1e-6 &&
      Math.abs(worth - units * first.each) <= slack
    );
  // More than anyone enters by hand: then it isn't told.
  if (lines.reduce((a, l) => a * (l.units + 1), 1) > 100000) return false;
  for (let n = 0; n <= Math.min(first.units, units); n++)
    if (isMix(rest, near(units - n), worth - n * first.each, slack))
      return true;
  return false;
}
