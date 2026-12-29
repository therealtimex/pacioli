/**
 * Issue 422: goods that came in free and that the supplier's bill leaves out,
 * while it has more of the same item still to come. What came is counted by
 * item (`stockNotTransferred`), so the free units count as billed: the receipt
 * of the rest is drafted for so many too few, and what they cost stays on
 * goods received, not yet invoiced. The count is right if the supplier charges
 * for the free ones after all, so nothing is changed here: it is asked.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { q } from './goodsBack';
import { leftToTransfer } from './quantities';
import {
  receiptLineAmounts,
  receiptOf,
  wentBackBefore,
} from './receiptDiscount';

export interface FreeLeftOff {
  item: string;
  /** The receipt that the bill was made from. */
  receipt: string;
  /** Units that came in free and are on no bill. */
  free: number;
  /** Units on this bill that aren't among those that came in at a price. */
  beyond: number;
  /** The fewer of the two: what the receipt of the rest is short of. */
  units: number;
  /** What one costs on the bill, and all of them; null at several prices. */
  each: Money | null;
  amount: Money | null;
  /** The batch of those, when the bill names one. */
  batch: string | null;
  /** Whether `each` has VAT that isn't deducted. */
  hasVat: boolean;
  /**
   * Where the VAT isn't deducted, and a posted bill didn't put it on the goods
   * that came: it did so before issue 421 (`older`), or can't tell them.
   */
  vatLeft?: 'older' | 'price';
}

interface Row {
  parent: string;
  item: string | null;
  quantity: number | null;
  rate: string | null;
}

/** For a draft and for a posted bill: what the bill itself leaves out. */
export async function freeLeftOff(invoice: Invoice): Promise<FreeLeftOff[]> {
  const { fyo } = invoice;
  if (invoice.schemaName !== ModelNameEnum.PurchaseInvoice || invoice.isReturn)
    return [];
  const receipt = await receiptOf(invoice);
  if (!receipt) return [];
  const posted = { submitted: true, cancelled: false };
  const namesOf = async (
    schemaName: string,
    filters: Record<string, string>
  ): Promise<string[]> =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name'],
        filters: { ...filters, ...posted },
      })) as { name: string }[]
    ).map((r) => r.name);
  const rowsOf = async (schemaName: string, parents: string[]) =>
    parents.length
      ? ((await fyo.db.getAllRaw(schemaName, {
          fields: ['parent', 'item', 'quantity', 'rate'],
          filters: { parent: ['in', parents] },
        })) as unknown as Row[])
      : [];

  // What came and stayed, at a price and free; returns are below 0. Each
  // receipt that counts for the bill: its own, and those made from it.
  const receipts = [receipt];
  if (invoice.submitted)
    receipts.push(
      ...(await namesOf(ModelNameEnum.PurchaseReceipt, {
        backReference: invoice.name!,
      }))
    );
  const back: string[] = [];
  // The receipt that the bill was made from, less what went back of it.
  const first = new Set([receipt]);
  for (const returnAgainst of receipts) {
    const its = await namesOf(ModelNameEnum.PurchaseReceipt, { returnAgainst });
    back.push(...its);
    if (returnAgainst === receipt) its.forEach((name) => first.add(name));
  }
  const came = await rowsOf(ModelNameEnum.PurchaseReceiptItem, [
    ...new Set([...receipts, ...back]),
  ]);
  const freeItems = new Set(
    came
      .filter((r) => isFree(r) && Number(r.quantity) > 0)
      .map((r) => r.item ?? '')
  );
  if (!freeItems.size) return [];
  // Less what the receipt's other bills have, and their debit notes give back.
  const bills = (
    await namesOf(ModelNameEnum.PurchaseInvoice, { backReference: receipt })
  ).filter((name) => name !== invoice.name);
  const others = await rowsOf(ModelNameEnum.PurchaseInvoiceItem, bills);

  const out: FreeLeftOff[] = [];
  const before = await wentBackBefore(invoice);
  const amounts = new Map(
    (await receiptLineAmounts(invoice)).map((x) => [x.row, x])
  );
  for (const item of freeItems) {
    const sum = (rows: Row[], free: boolean) =>
      rows.reduce(
        (n, r) =>
          r.item === item && isFree(r) === free
            ? n + Number(r.quantity ?? 0)
            : n,
        0
      );
    const mine = (invoice.items ?? []).filter((r) => r.item === item);
    const isNoCharge = (r: typeof mine[number]) =>
      !!r.isFreeItem || !r.rate || r.rate.isZero();
    const named = mine
      .filter(isNoCharge)
      .reduce((n, r) => n + Number(r.quantity ?? 0), 0);
    const paid = mine.filter((r) => !isNoCharge(r));
    const free = q(sum(came, true) - Math.max(0, sum(others, true)) - named);
    // Issue 425: those that went back before it count as billed, unless its
    // prices say that they aren't on it: as `stockNotTransferred` counts them.
    const counted = before
      .filter((x) => x.item === item)
      .flatMap((x) => {
        const list = x.parts ?? [
          { units: x.units, price: 1, isLeftOff: false },
        ];
        return list.filter((p) => p.price && !p.isLeftOff);
      })
      .reduce((n, p) => n + p.units, 0);
    const stayed = sum(came, false) - sum(others, false);
    const open = Math.max(0, q(stayed + counted));
    const billed = paid.reduce((n, r) => n + Number(r.quantity ?? 0), 0);
    const beyond = q(billed - open);
    if (!(free > 0) || !(beyond > 0)) continue;

    // The price of those beyond: what is left once those at a price of the
    // receipt are taken off the lines at it. Which of them have come in since
    // isn't asked: at several prices, it can't be told which are missing.
    const at = came.filter(
      (r) => first.has(r.parent) && r.item === item && !isFree(r)
    );
    const rate = invoice.isMultiCurrency ? invoice.exchangeRate || 1 : 1;
    let toTake = Math.max(0, q(sum(at, false) - sum(others, false)));
    const left = paid.map((r) => {
      const price = (r.rate?.float ?? 0) * rate;
      const its = at
        .filter((x) => Math.abs(Number(x.rate) - price) < 0.01)
        .reduce((n, x) => n + Number(x.quantity ?? 0), 0);
      const units = Number(r.quantity ?? 0);
      const take = Math.min(units, Math.max(0, its), toTake);
      toTake = q(toTake - take);
      return { r, price, units: q(units - take), all: units };
    });
    for (const l of left) {
      const take = Math.min(l.units, toTake);
      toTake = q(toTake - take);
      l.units = q(l.units - take);
    }
    const those = left.filter((l) => l.units > 0);
    const isOne = new Set(those.map((l) => l.price)).size === 1;
    const units = Math.min(free, beyond);
    const one = those[0];
    // With its VAT where that is a cost, and its discount. Where the bill
    // doesn't count by line, it took theirs off the goods that came, as it
    // counts the free ones for them: then at the price before it.
    const its = one && amounts.get(one.r.name as string);
    const isCounted =
      !!its?.vat.isZero() &&
      !mine.some((r) => amounts.get(r.name as string)?.came);
    const net = isCounted ? its?.beforeDiscount : its?.posted;
    const each = !isOne
      ? null
      : net
      ? net.div(String(one.all))
      : fyo.pesa(one.price);
    const amount = each && each.mul(String(units));
    const batch = isOne ? (one.r.batch as string) || null : null;
    const hasVat = !!its && !its.vat.isZero();
    const lines = mine.flatMap((r) => amounts.get(r.name as string) ?? []);
    const vatLeft =
      !invoice.submitted || !hasVat || lines.some((l) => l.came)
        ? undefined
        : lines.some((l) => l.isUncounted)
        ? 'older'
        : 'price';
    out.push({
      item,
      receipt,
      free,
      beyond,
      units,
      each,
      amount,
      batch,
      hasVat,
      ...(vatLeft ? { vatLeft } : {}),
    });
  }
  return out;
}

export interface FreeShort extends FreeLeftOff {
  bill: string;
  party: string;
  date: string;
}

/**
 * Posted bills whose free goods still make a difference on the account, by
 * `toDate`: all is in as Pacioli counts, and nothing shows that somebody has
 * dealt with it. Where that can't be told, the bill isn't named.
 */
export async function freeStillShort(
  fyo: Fyo,
  toDate: string
): Promise<FreeShort[]> {
  const account = fyo.singles.InventorySettings?.stockReceivedButNotBilled;
  if (!account) return [];
  const posted = { submitted: true, cancelled: false };
  const free = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['parent', 'item', 'quantity', 'rate'],
  })) as unknown as Row[];
  const from = new Set(
    free.filter((r) => isFree(r) && Number(r.quantity) > 0).map((r) => r.parent)
  );
  if (!from.size) return [];
  const receipts = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date', 'party', 'backReference', 'returnAgainst'],
    filters: posted,
  })) as Record<string, string | null>[];
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'party', 'backReference', 'returnAgainst'],
    filters: posted,
  })) as Record<string, string | null>[];
  const dayOf = (d: unknown) =>
    storedCalendarDate(d as string) ?? String(d ?? '').slice(0, 10);
  const out: FreeShort[] = [];
  for (const b of bills) {
    if (b.returnAgainst || !from.has(b.backReference ?? '')) continue;
    if (dayOf(b.date) > toDate) continue;
    const name = b.name!;
    const its = receipts.filter(
      (r) => r.name === b.backReference || r.backReference === name
    );
    const names = its.map((r) => r.name!);
    // Goods or a debit note went back, or a paper is of a later day.
    if (receipts.some((r) => names.includes(r.returnAgainst ?? ''))) continue;
    if (bills.some((x) => x.returnAgainst === name)) continue;
    if (its.some((r) => dayOf(r.date) > toDate)) continue;
    const bill = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    const left = (item: string) =>
      (bill.items ?? [])
        .filter((r) => r.item === item)
        .reduce((n, r) => n + leftToTransfer(r), 0);
    const short = (await freeLeftOff(bill)).filter(
      (x) => x.amount && !(left(x.item) > 0)
    );
    if (!short.length) continue;
    if (await isNamedOn(fyo, account, [name, ...names])) continue;
    for (const x of short) {
      const units = free.filter(
        (r) =>
          r.item === x.item &&
          !isFree(r) &&
          receipts.some(
            (o) =>
              o.name === r.parent &&
              o.party === b.party &&
              !o.backReference &&
              !o.returnAgainst &&
              !bills.some((y) => y.backReference === o.name)
          )
      );
      // Received on their own already, as the way on says.
      if (units.reduce((n, r) => n + Number(r.quantity), 0) >= x.units)
        continue;
      out.push({ ...x, bill: name, party: b.party ?? '', date: dayOf(b.date) });
    }
  }
  return out;
}

/** Whether a journal entry on `account` names one of `names`. */
export async function isNamedOn(
  fyo: Fyo,
  account: string,
  names: string[]
): Promise<boolean> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName'],
    filters: { referenceType: ModelNameEnum.JournalEntry, account },
  })) as { referenceName: string }[];
  for (const name of new Set(rows.map((r) => r.referenceName))) {
    const entry = await fyo.db.get(ModelNameEnum.JournalEntry, name);
    const said = JSON.stringify([entry.referenceNumber, entry.userRemark]);
    if (names.some((n) => said.includes(n))) return true;
  }
  return false;
}

const isFree = (r: Row): boolean => !Number(r.rate ?? 0);
