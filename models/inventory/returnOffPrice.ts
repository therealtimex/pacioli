/**
 * Issue 489: goods go back to the supplier, first in, first out, on a receipt
 * that has them at several prices. The return says the price, so what it posts
 * to goods received, not yet invoiced, is its units at that price. After some
 * orders of documents (a use cancelled between two returns, one entered late)
 * Pacioli posts another amount (issues 358, 477, 478 and 489). This finds it
 * on the draft. It changes and stores nothing.
 *
 * Silent where another amount can be right, or isn't known to be wrong: the
 * average cost, a price that isn't the receipt's, a bill that put a discount,
 * VAT or another price on the goods, a debit note for goods that went back at
 * another price.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import type { QueryFilter } from 'utils/db/types';
import { inParts } from './offAfterCancel';
import { quantityText } from './quantities';
import { billedLinesOf, postedAt } from './receiptBilling';
import { receivedNotBilledAccount } from './receiptDiscount';
import type { StockTransfer } from './StockTransfer';
import { isSeenIn } from './swapStays';
import { ValuationMethod } from './types';
import { decimalsOf, documentLineValues, valuationMethodOf } from './valuation';

type Row = Record<string, string | number | null>;
const itemOf = (key: string) => key.split('\u0000')[0];

/** Of one item: what the return posts to `account`, and what it should. */
export interface OffPrice {
  item: string;
  account: string;
  posts: Money;
  /** Its units at the prices of its lines. */
  atPrice: Money;
}

/** Units of each item, by price. */
class UnitsAtPrice {
  private readonly all: { item: string; price: Money; units: number }[] = [];

  add(item: string, price: Money, units: number) {
    const its = this.all.find((x) => x.item === item && x.price.eq(price));
    if (its) its.units += units;
    else this.all.push({ item, price, units });
  }

  of = (item: string) => this.all.filter((x) => x.item === item);

  count = (item: string) => this.of(item).reduce((a, x) => a + x.units, 0);

  /** Whether each of `item`'s prices here is one in `other`. */
  isAmong = (other: UnitsAtPrice, item: string) =>
    this.of(item).every((x) => other.of(item).some((y) => y.price.eq(x.price)));
}
const LESS_THAN_A_UNIT = 1e-6;

/** What the lines of those goods receipts, or goods returns, have. */
async function unitsOf(fyo: Fyo, receipts: string[]): Promise<UnitsAtPrice> {
  const out = new UnitsAtPrice();
  const rows = await inParts(
    receipts,
    async (some) =>
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
        fields: ['item', 'rate', 'quantity'],
        filters: { parent: ['in', some] },
      })) as Row[]
  );
  for (const { item, rate, quantity } of rows)
    out.add(
      String(item),
      fyo.pesa(String(rate ?? 0)),
      Math.abs(Number(quantity))
    );
  return out;
}

/** The bills of a receipt, on `account`. */
interface Billed {
  units: UnitsAtPrice;
  /** Each debit note that stands. */
  notes: Map<string, UnitsAtPrice>;
  /** Cancelled ones too: a return can have been matched to one. */
  everyNote: string[];
  /**
   * A bill, cancelled or not, or a debit note that stands posted another amount
   * than its units at its lines' prices; or a bill to anything but its goods,
   * VAT that is deducted, and the supplier. Then the goods can cost another
   * price, or a debit note is matched to goods that went back at another: the
   * rest is left to a later return, which rightly posts beside its own price.
   */
  hasOtherCost: boolean;
}

async function billedAt(
  fyo: Fyo,
  receipt: string,
  account: string
): Promise<Billed> {
  const invoices = async (filters: QueryFilter) =>
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'returnAgainst', 'cancelled'],
      filters: { submitted: true, ...filters },
    })) as Row[];
  const bills = (await invoices({ backReference: receipt }))
    .filter((b) => !b.returnAgainst)
    .map((b) => String(b.name));
  const everyNote = await inParts(bills, (some) =>
    invoices({ returnAgainst: ['in', some] })
  );
  const notes = everyNote
    .filter((n) => !n.cancelled)
    .map((n) => String(n.name));
  const rows = await inParts(
    [...bills, ...notes],
    async (some) =>
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['account', 'debit', 'credit', 'reverts', 'referenceName'],
        filters: {
          referenceType: ModelNameEnum.PurchaseInvoice,
          referenceName: ['in', some],
        },
      })) as Row[]
  );
  const out: Billed = {
    units: new UnitsAtPrice(),
    notes: new Map(notes.map((n) => [n, new UnitsAtPrice()])),
    everyNote: everyNote.map((n) => String(n.name)),
    hasOtherCost: false,
  };
  for (const name of [...bills, ...notes]) {
    let left = fyo.pesa(0);
    for (const [key, lines] of await billedLinesOf(fyo, name, account))
      for (const l of lines) {
        const price = fyo.pesa(String(l.rate));
        left = left.add(
          roundHalfAwayFromZero(
            price.mul(quantityText(l.units)),
            decimalsOf(fyo)
          )
        );
        (out.notes.get(name) ?? out.units).add(itemOf(key), price, l.units);
      }
    // A discount can be on `account` alone, when the goods were away.
    let posted = fyo.pesa(0);
    for (const r of rows)
      if (r.referenceName === name && r.account === account && !r.reverts)
        posted = posted
          .add(fyo.pesa(String(r.debit ?? 0)))
          .sub(fyo.pesa(String(r.credit ?? 0)));
    if (notes.includes(name)) posted = posted.neg();
    if (isSeenIn(fyo)(posted.sub(left))) out.hasOtherCost = true;
  }
  const others = rows
    .filter((r) => bills.includes(String(r.referenceName)))
    .map((r) => String(r.account));
  for (const other of new Set(others)) {
    if (other === account) continue;
    const type = await fyo.getValue(
      ModelNameEnum.Account,
      other,
      'accountType'
    );
    if (type !== 'Tax' && type !== 'Payable') out.hasOtherCost = true;
  }
  return out;
}

/**
 * Whether debit notes that stand are for more units of an item than had gone
 * back: this return can be matched to one of them, at the price of that one.
 * Not a note that the return itself is made from.
 */
async function waitForGoods(
  fyo: Fyo,
  receipt: string,
  notes: Map<string, UnitsAtPrice>,
  own?: string
): Promise<(item: string) => boolean> {
  if (!notes.size) return () => false;
  const returns = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name', 'backReference'],
      filters: { returnAgainst: receipt, submitted: true, cancelled: false },
    })) as Row[]
  ).filter((r) => !own || r.backReference !== own);
  const back = await unitsOf(
    fyo,
    returns.map((r) => String(r.name))
  );
  const others = [...notes].filter(([name]) => name !== own);
  return (item) =>
    others.reduce((a, [, units]) => a + units.count(item), 0) >
    back.count(item) + LESS_THAN_A_UNIT;
}

/**
 * Whether a return that isn't made from a debit note, and was posted after one,
 * posted another amount than its units at their prices: it was matched to that
 * note, and the rest is left to a later return.
 */
async function isMatchedToNote(
  fyo: Fyo,
  receipt: string,
  account: string,
  notes: string[]
): Promise<boolean> {
  if (!notes.length) return false;
  const returns = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name', 'backReference'],
      filters: { returnAgainst: receipt, submitted: true, cancelled: false },
    })) as Row[]
  )
    .filter((r) => !r.backReference)
    .map((r) => String(r.name));
  const times = await postedAt(fyo, [...notes, ...returns]);
  const first = notes.map((n) => times.get(n) ?? '').sort()[0];
  const later = returns.filter((r) => (times.get(r) ?? '') >= first);
  const left = new Map(later.map((r) => [r, fyo.pesa(0)]));
  const add = (name: string, amount: Money) =>
    left.set(name, left.get(name)!.add(amount));
  await inParts(later, async (some) => {
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
      fields: ['parent', 'rate', 'quantity'],
      filters: { parent: ['in', some] },
    })) as Row[];
    for (const { parent, rate, quantity } of lines) {
      const units = quantityText(Math.abs(Number(quantity)));
      const amount = fyo.pesa(String(rate ?? 0)).mul(units);
      add(String(parent), roundHalfAwayFromZero(amount, decimalsOf(fyo)).neg());
    }
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceName', 'debit', 'credit', 'reverts'],
      filters: {
        account,
        referenceType: ModelNameEnum.PurchaseReceipt,
        referenceName: ['in', some],
      },
    })) as Row[];
    for (const r of rows.filter((x) => !x.reverts)) {
      const debit = fyo.pesa(String(r.debit ?? 0));
      add(String(r.referenceName), debit.sub(fyo.pesa(String(r.credit ?? 0))));
    }
    return [];
  });
  return [...left.values()].some(isSeenIn(fyo));
}

/** `doc`: a draft goods return to a supplier; for any other nothing. */
export async function returnOffPrice(doc: StockTransfer): Promise<OffPrice[]> {
  const { fyo } = doc;
  const account = receivedNotBilledAccount(fyo);
  const receipt = doc.returnAgainst;
  if (
    !account ||
    !receipt ||
    doc.isSales ||
    doc.submitted ||
    !isVietnamCompany(fyo) ||
    valuationMethodOf(fyo) !== ValuationMethod.FIFO
  )
    return [];
  const came = await unitsOf(fyo, [receipt]);
  const lines = doc.items ?? [];
  const items = [...new Set(lines.map((l) => String(l.item)))].filter(
    (item) => came.of(item).length > 1
  );
  if (!items.length) return [];

  const billed = await billedAt(fyo, receipt, account);
  if (
    billed.hasOtherCost ||
    (await isMatchedToNote(fyo, receipt, account, billed.everyNote))
  )
    return [];
  const own = new UnitsAtPrice();
  for (const l of lines)
    own.add(String(l.item), l.rate!, Math.abs(l.quantity ?? 0));
  const isWaitedFor = await waitForGoods(
    fyo,
    receipt,
    billed.notes,
    doc.backReference
  );
  const isPlain = (item: string) =>
    own.isAmong(came, item) &&
    billed.units.isAmong(came, item) &&
    !isWaitedFor(item);
  const plain = items.filter(isPlain);
  if (!plain.length) return [];

  const transfers = doc._getTransferDetails();
  const values = await documentLineValues(doc, transfers);
  if (values.some((v) => v.carried?.length || v.rest)) return [];
  const d = decimalsOf(fyo);
  const zero = fyo.pesa(0);
  return plain.flatMap((item) => {
    const posts = values
      .filter((_, i) => transfers[i].item === item)
      .reduce(
        (a, v) =>
          (v.swaps ?? []).reduce(
            (b, x) => b.sub(x.amount),
            a.add(v.out ?? zero)
          ),
        zero
      );
    // Each line as a receipt's line posts: rounded.
    const atPrice = lines
      .filter((l) => l.item === item)
      .reduce(
        (a, l) =>
          a.add(
            roundHalfAwayFromZero(
              l.rate!.mul(quantityText(Math.abs(l.quantity ?? 0))),
              d
            )
          ),
        zero
      );
    return isSeenIn(fyo)(posts.sub(atPrice))
      ? [{ item, account, posts, atPrice }]
      : [];
  });
}
