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
 * VAT or another price on the goods, a debit note at another price than what
 * went back.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import type { QueryFilter } from 'utils/db/types';
import { inParts } from './offAfterCancel';
import { quantityText } from './quantities';
import { billedLinesOf } from './receiptBilling';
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

  /** Whether each of `item`'s prices here has as many units in `other`. */
  isWithin(other: UnitsAtPrice, item: string, isAnyNumber = false): boolean {
    return this.of(item).every(({ price, units }) => {
      const its = other.of(item).find((x) => x.price.eq(price));
      return !!its && (isAnyNumber || its.units > units - LESS_THAN_A_UNIT);
    });
  }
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

/** The bills of a receipt and their debit notes, on `account`. */
interface Billed {
  bills: UnitsAtPrice;
  notes: UnitsAtPrice;
  /**
   * A bill, cancelled or not, posted other than its goods at its lines' prices,
   * VAT that is deducted, and the supplier: they can cost another price then.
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
      fields: ['name', 'returnAgainst'],
      filters: { submitted: true, ...filters },
    })) as Row[];
  const bills = (await invoices({ backReference: receipt })).filter(
    (b) => !b.returnAgainst
  );
  const names = bills.map((b) => String(b.name));
  const notes = await inParts(names, (some) =>
    invoices({ returnAgainst: ['in', some], cancelled: false })
  );
  const out: Billed = {
    bills: new UnitsAtPrice(),
    notes: new UnitsAtPrice(),
    hasOtherCost: false,
  };
  let atLines = fyo.pesa(0);
  for (const [docs, units] of [
    [bills, out.bills],
    [notes, out.notes],
  ] as const)
    for (const { name } of docs)
      for (const [key, lines] of await billedLinesOf(
        fyo,
        String(name),
        account
      ))
        for (const l of lines) {
          const price = fyo.pesa(String(l.rate));
          units.add(itemOf(key), price, l.units);
          if (docs === bills)
            atLines = atLines.add(price.mul(quantityText(l.units)));
        }
  const rows = await inParts(
    names,
    async (some) =>
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['account', 'debit', 'credit', 'reverts'],
        filters: {
          referenceType: ModelNameEnum.PurchaseInvoice,
          referenceName: ['in', some],
        },
      })) as Row[]
  );
  // A discount can be on `account` alone, when the goods were away.
  const posted = rows
    .filter((r) => r.account === account && !r.reverts)
    .reduce(
      (a, r) =>
        a.add(fyo.pesa(String(r.debit ?? 0))).sub(String(r.credit ?? 0)),
      fyo.pesa(0)
    );
  out.hasOtherCost = isSeenIn(fyo)(posted.sub(atLines));
  for (const other of new Set(rows.map((r) => String(r.account)))) {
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
  if (billed.hasOtherCost) return [];
  const returns = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name'],
    filters: { returnAgainst: receipt, submitted: true, cancelled: false },
  })) as Row[];
  const back = await unitsOf(
    fyo,
    returns.map((r) => String(r.name))
  );
  const own = new UnitsAtPrice();
  for (const l of lines) {
    const line = [String(l.item), l.rate!, Math.abs(l.quantity ?? 0)] as const;
    own.add(...line);
    back.add(...line);
  }
  // What a debit note at another price credited isn't these lines' price.
  const isPlain = (item: string) =>
    own.isWithin(came, item, true) &&
    billed.bills.isWithin(came, item, true) &&
    billed.notes.isWithin(back, item);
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
