/**
 * Issue 415: a bill can have other prices than its goods receipt. Where its
 * lines are the receipt's all the same, goods that go back leave the stock at
 * what their own line came in at, and its bills and debit notes change nothing
 * for other goods.
 *
 * Asked anew for each document, and it must not change in between: two goods
 * returns of one receipt that went different ways leave the difference for good.
 * So what goods returns posted since a debit note says it, by what each wrote.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { UnitEvent } from './billParts';
import { storedSwaps } from './noteSwaps';
import { postedTimes } from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';

const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
const keyOf = (item: unknown, batch: unknown) =>
  `${String(item ?? '')}\u0000${(batch as string) || ''}`;

const RANK = ['bill', 'note', 'back'];
const compareText = (a: string, b: string) => (a < b ? -1 : Number(a > b));

interface Line {
  units: number;
  price: number;
}
type Named = { name: string; submitted?: unknown; cancelled?: unknown };

/** Whether the goods `key` of `receipt` go by its lines for `doc`. */
export async function goesByOwnLines(
  doc: Doc,
  receipt: string,
  key: string,
  events: UnitEvent[]
): Promise<boolean> {
  const { fyo } = doc;
  const all = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { backReference: receipt, submitted: true },
  })) as (Named & { returnAgainst?: string | null })[];
  const bills = all.filter((b) => !b.returnAgainst).map((b) => b.name);
  const standing = [
    ...new Set(events.flatMap((e) => (e.kind === 'bill' && e.of) || [])),
  ];
  if (!standing.length) return false;
  const notes = (
    (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: ['name'],
      filters: { returnAgainst: ['in', bills], submitted: true },
    })) as Named[]
  ).flatMap((n) => (n.name === doc.name ? [] : [n.name]));
  const sent = events.flatMap((e) => (e.kind === 'returned' ? [e] : []));
  if (sent.some((e) => !e.of)) return false;
  const times = await postedTimes(fyo, [
    ...standing,
    ...notes,
    ...sent.map((e) => e.of!),
  ]);
  const at = (name: string) => times.get(name)?.at ?? '';
  const first = standing.reduce((a, b) => (at(b) < at(a) ? b : a));
  if (!(await isAtOtherPrices(fyo, first, receipt, key))) return false;
  for (const e of events) {
    if (e.kind !== 'note' || !e.of) continue;
    // By an earlier version: from now on a debit note moves nothing here.
    const note = await fyo.doc.getDoc(PurchaseInvoice, e.of);
    if ((await storedSwaps(note)).length) return false;
  }

  /** One that went back while a debit note stood says which way it went. */
  const tells = (name: string) =>
    notes.some((n) => {
      const its = times.get(n);
      return (
        !!its &&
        its.at < at(name) &&
        !(its.cancelled && its.cancelled < at(name))
      );
    });
  const telling = sent.filter((e) => tells(e.of!));
  if (telling.some((e) => !e.own)) return false;
  const since = telling.map((e) => at(e.of!)).sort()[0];
  // Goods that went back by hand before can be what a debit note is for.
  if (sent.some((e) => !tells(e.of!) && !(since && since < at(e.of!))))
    return false;
  if (telling.length) return true;
  // Without a debit note goods go back as before, by the same path: at the
  // price of their line in either way.
  const isBack = doc.schemaName === PurchaseReceipt;
  if (isBack && !events.some((e) => e.kind === 'note')) return false;
  const isBill = doc.schemaName === PurchaseInvoice && !doc.isReturn;
  return standing.length + Number(isBill) === 1;
}

/**
 * What a unit came in at that a later bill of `receipt` is for: a debit note
 * took it off a bill before, and its goods were still there. By the order of
 * posting, of the documents that stand. Several if it can be for more than one
 * of the receipt's lines, none if that isn't told here. And which of those
 * debit notes still have goods to go back.
 */
export async function billedAfterNote(
  bill: Invoice,
  receipt: string,
  key: string
): Promise<{ prices: number[]; notes: string[] }> {
  const none = { prices: [], notes: [] };
  const { fyo } = bill;
  const standing = { submitted: true, cancelled: false };
  const names = async (type: string, filters: object) =>
    (
      (await fyo.db.getAllRaw(type, {
        fields: ['name', 'returnAgainst', 'backReference'],
        filters: { ...filters, ...standing },
      })) as (Named & Record<'returnAgainst' | 'backReference', unknown>)[]
    ).map((d) => ({
      name: d.name,
      against: String(d.returnAgainst ?? ''),
      from: String(d.backReference ?? ''),
    }));
  const bills = (
    await names(PurchaseInvoice, { backReference: receipt })
  ).filter((b) => !b.against);
  const notes = await names(PurchaseInvoice, {
    returnAgainst: ['in', bills.map((b) => b.name)],
  });
  const backs = await names(PurchaseReceipt, { returnAgainst: receipt });
  const all = [...bills, ...notes, ...backs].map((d) => d.name);
  const times = await postedTimes(fyo, all);
  const at = (d: { name: string }) => times.get(d.name)?.at ?? '';
  const inOrder = [
    ...bills.map((d) => ({ ...d, kind: 'bill' })),
    ...notes.map((d) => ({ ...d, kind: 'note' })),
    ...backs.map((d) => ({ ...d, kind: 'back' })),
  ].sort(
    (a, b) =>
      // Posted at the same moment: a bill, then its note, then the goods.
      compareText(at(a), at(b)) ||
      RANK.indexOf(a.kind) - RANK.indexOf(b.kind) ||
      compareText(a.name, b.name)
  );
  const [first] = inOrder;
  if (first?.kind !== 'bill' || first.name === bill.name) return none;
  if (!(await isAtOtherPrices(fyo, first.name, receipt, key))) return none;
  const load = async (type: string, name: string) =>
    linesOf((await fyo.doc.getDoc(type, name)) as Invoice, key);
  const came = await load(PurchaseReceipt, receipt);
  const billed = await load(PurchaseInvoice, first.name);
  const free = came.map(() => 0);
  /** By later bill: which of the receipt's lines it can be for. */
  const places = new Map<string, number[]>();
  /** The debit notes so far, each at one of the receipt's lines. */
  const noted: { name: string; at: number; units: number }[] = [];
  for (const d of inOrder.slice(1)) {
    const isBack = d.kind === 'back';
    const its = await load(isBack ? PurchaseReceipt : PurchaseInvoice, d.name);
    if (d.kind === 'bill') {
      const can = free.flatMap((n, i) => (n > 0 ? [i] : []));
      if (d.name === bill.name) {
        // What went back since, too: those have nothing left to draft.
        for (const b of backs)
          for (const l of await load(PurchaseReceipt, b.name)) {
            const n = noted.find(
              (x) => x.name === b.from && came[x.at].price === l.price
            );
            if (n) n.units -= Math.abs(l.units);
          }
        const open = noted.filter((n) => n.units > 0 && can.includes(n.at));
        return {
          prices: can.map((i) => came[i].price),
          notes: [...new Set(open.map((n) => n.name))],
        };
      }
      places.set(d.name, can);
      if (can.length !== 1) return none;
      for (const l of its) free[can[0]] -= l.units;
      continue;
    }
    for (const l of its) {
      const prices = isBack ? came : billed;
      const i =
        places.get(d.against)?.[0] ??
        prices.findIndex((x) => x.price === l.price);
      if (i < 0) return none;
      if (!isBack)
        noted.push({ name: d.name, at: i, units: Math.abs(l.units) });
      // Below nothing: sent back by hand, and the next note is for those.
      free[i] += isBack ? -Math.abs(l.units) : Math.abs(l.units);
    }
  }
  return none;
}

/** Whether the bill has the receipt's lines, at other prices. */
async function isAtOtherPrices(
  fyo: Fyo,
  billName: string,
  receiptName: string,
  key: string
): Promise<boolean> {
  const load = async (type: string, name: string) =>
    (await fyo.doc.getDoc(type, name)) as Invoice;
  const bill = await load(PurchaseInvoice, billName);
  const receipt = await load(PurchaseReceipt, receiptName);
  if (bill.isMultiCurrency || receipt.isMultiCurrency) return false;
  const account = receivedNotBilledAccount(fyo);
  const its = (bill.items ?? []).filter((l) => keyOf(l.item, l.batch) === key);
  if (its.some((l) => l.account !== account)) return false;
  const came = linesOf(receipt, key);
  const billed = linesOf(bill, key);
  return (
    !hasDiscount(bill) &&
    !hasDiscount(receipt) &&
    came.length > 1 &&
    isSameLines(billed, came) &&
    billed.some((b, i) => b.price !== came[i].price)
  );
}

const hasDiscount = (doc: Invoice) =>
  !!doc.discountPercent ||
  !!doc.discountAmount?.float ||
  (doc.items ?? []).some(
    (l) => !!l.itemDiscountPercent || !!l.itemDiscountAmount?.float
  );

const linesOf = (doc: Invoice, key: string): Line[] =>
  (doc.items ?? []).flatMap((l) =>
    keyOf(l.item, l.batch) === key && Number(l.quantity ?? 0)
      ? { units: Number(l.quantity), price: l.rate?.float ?? 0 }
      : []
  );

/** As many lines, for as many units, the dearer ones in the same places. */
const isSameLines = (billed: Line[], came: Line[]): boolean =>
  billed.length === came.length &&
  billed.every(
    (b, i) =>
      b.price > 0 &&
      came[i].price > 0 &&
      b.units === came[i].units &&
      came.every((c, k) => {
        const [x, y] = [b.price - billed[k].price, came[i].price - c.price];
        return k === i || (y !== 0 && Math.sign(x) === Math.sign(y));
      })
  );
