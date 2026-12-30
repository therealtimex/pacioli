/**
 * Issue 221: a Vietnamese purchase invoice's discount on goods received
 * not yet invoiced (Inventory Settings' stockReceivedButNotBilled, 3389).
 *
 * A Vietnam company's discount before tax lowers what a purchase line posts
 * (Invoice.getPostedLineAmounts; Spike 04, #122). A tracked item's line posts
 * to 3389, which its receipt credited at the price before the discount, so
 * the invoice clears less than the receipt put there: the discount stays on
 * 3389, and stock (or the cost of goods sold) is that much too high. VAS 02
 * ¶06 takes trade discounts off the cost of purchase.
 *
 * `receiptLineDiscounts` gives, for each line of an invoice that posts to
 * that account, the line at its price before the discount and as posted, in
 * the company's currency, rounded as the posting rounds them; `discount` is
 * the difference. A discount after tax posts the line in full and the
 * discount to the discount account: no difference. Signed like the
 * document's amounts (a return's are negative). Read-only.
 *
 * Issue 287: a company that can't deduct input VAT has it in the goods' cost
 * (Invoice/vatInCost.ts). `posted` then holds the line's share of the VAT.
 * When its receipt came in at the price without VAT, the bill raises the
 * goods by that share, the same way as a discount lowers them: `discount` is
 * then the discount less the VAT, and may be less than nothing.
 */
import { inBooks, toBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import {
  foreignBaseAmounts,
  foreignRestTaken,
} from 'models/baseModels/Invoice/foreignInvoice';
import { vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import type { QueryFilter } from 'utils/db/types';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { billedSome } from './averagePrices';
import { hasGoodsReturn, partsBesideBills } from './billInParts';
import { receiptEvents } from './receiptEvents';
import { isAtPrice } from './lineUnits';
import {
  atLinePrices,
  backAtPrices,
  byPrice,
  isNearly,
  linesOfReceipt,
  priceOf,
} from './receiptPrices';
import type {
  BackAtPrice,
  Fits,
  PricedLine,
  TakenAt,
  Way,
} from './receiptPrices';
import { lessSwapped, storedSwaps } from './noteSwaps';
import {
  decimalsOf,
  isSwap,
  parseLots,
  receiptLotsLeft,
  receiptRatesOf,
  valuationMethodOf,
} from './valuation';
import type {
  LotLeft,
  LotPart,
  ReceivedAt,
  SwapMark,
  UnitsAt,
} from './valuation';
import {
  billUnits,
  EVERY_DAY,
  postedAt,
  receiptBilling,
  shareOff,
} from './receiptBilling';
import type { ReceiptBilling } from './receiptBilling';
import { billedAgainBy } from './billedAgain';
import { keptVat, partsByKept, placeKey } from './keptVat';
import type { KeptVat, OutPart } from './keptVat';
import { goneSince, loweredByNotes } from './loweredByNotes';
import { inOneRead, readOnce } from './readOnce';
import { inGoodsMade, shareGone, unitsGone } from './receiptUnits';
import type { IssuedAmount, MadeAmount } from './receiptUnits';

export interface ReceiptLineDiscount {
  /** The line's index in the invoice's items. */
  index: number;
  /** The line's row name. */
  row: string;
  item: string;
  quantity: number;
  /** rate × quantity × the invoice's exchange rate, rounded. */
  beforeDiscount: Money;
  /** What the line posted to the account, in the company's currency. */
  posted: Money;
  /** beforeDiscount − posted, or with `raised` less the VAT too: signed. */
  discount: Money;
  /** Issue 287: the line's share of VAT that is in its cost; else zero. */
  vat: Money;
  /** Issue 287: that share is added to the goods its receipt brought in. */
  raised: boolean;
  /**
   * Issue 421: as `raised`, on a bill that also has goods still to come: how
   * many of the line's units its receipt has.
   */
  came?: number;
  /** Issue 421: how many of its units the receipt doesn't have, if any. */
  toCome?: number;
  /** Issue 422: posted before `came` was counted, though it can be. */
  isUncounted?: true;
  /**
   * Issue 287: what stays on the account for the goods, over all lines of the
   * same item and batch, as the receipt came in at a price that is neither
   * this one with its VAT nor without it. Signed: more than nothing when the
   * bill is dearer. Only with VAT in the cost.
   */
  open?: { receipt: string; amount: Money };
  /** Issue 355: what the draft says of the VAT in the receipt's prices. */
  priced?: PricedWay;
}

/**
 * Issue 355: a bill at the prices of its receipt's lines, for goods with
 * several. `assumed`: they fit without its VAT and with it, and nothing tells
 * which, so it is taken as without. `against`: these bills, posted before, were
 * taken as without, and this one shows that the receipt's prices have it.
 */
export interface PricedWay {
  receipt: string;
  assumed?: boolean;
  against?: string[];
}

/** The account goods received not yet invoiced go to, or null. */
export const receivedNotBilledAccount = (fyo: Fyo): string | null =>
  (fyo.singles.InventorySettings?.stockReceivedButNotBilled as string) || null;

export async function receiptLineDiscounts(
  invoice: Invoice
): Promise<ReceiptLineDiscount[]> {
  return (await receiptLineAmounts(invoice)).filter(
    (l) => !l.discount.isZero() || l.raised
  );
}

/** Its lines on the account that post other than their price × quantity. */
export async function receiptLineAmounts(
  invoice: Invoice
): Promise<ReceiptLineDiscount[]> {
  const read = () => readLineAmounts(invoice);
  return (await readOnce(invoice, 'lineAmounts', read)).map((l) => ({ ...l }));
}

async function readLineAmounts(
  invoice: Invoice
): Promise<ReceiptLineDiscount[]> {
  const { lines, hasVat } = await amountsOf(invoice);
  const account = receivedNotBilledAccount(invoice.fyo);
  if (account && hasVat) await raiseByVat(invoice, account, lines);
  return lines;
}

/** The same before `raiseByVat`; `hasVat`: some goes to their cost. */
async function amountsOf(
  invoice: Invoice
): Promise<{ lines: ReceiptLineDiscount[]; hasVat: boolean }> {
  const read = () => readAmounts(invoice);
  const { lines, hasVat } = await readOnce(invoice, 'amounts', read);
  return { lines: lines.map((l) => ({ ...l })), hasVat };
}

async function readAmounts(
  invoice: Invoice
): Promise<{ lines: ReceiptLineDiscount[]; hasVat: boolean }> {
  const fyo = invoice.fyo;
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return { lines: [], hasVat: false };
  const inCost = await vatInCostOf(invoice);
  if (!invoice.enableDiscounting && !inCost)
    return { lines: [], hasVat: false };
  await invoice.loadTaxBase();
  const posted = invoice.getPostedLineAmounts();
  // As the posting has them (PurchaseInvoice.getPosting).
  const fx = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
  const decimals = decimalsOf(fyo);
  const rate = invoice.exchangeRate || 1;
  const base = (m: Money) => toBooks(m, rate, decimals);
  const out: ReceiptLineDiscount[] = [];
  for (const [index, item] of (invoice.items ?? []).entries()) {
    if (item.account !== account) continue;
    const zero = fyo.pesa(0);
    const line = fx?.lines[index] ?? base(posted.lines[index] ?? zero);
    // Issue 295: with what a return took of the rounding, which its line has
    // and is no discount.
    const before = invoice.enableDiscounting
      ? base((item.rate ?? zero).mul(String(item.quantity ?? 0))).add(
          (fx && foreignRestTaken(invoice)?.lines[index]) || zero
        )
      : line;
    const discount = before.sub(line);
    const vat = inCost?.shares.get(index) ?? zero;
    if (discount.isZero() && vat.isZero()) continue;
    out.push({
      index,
      row: String(item.name ?? ''),
      item: String(item.item ?? ''),
      quantity: Number(item.quantity ?? 0),
      beforeDiscount: before,
      posted: line.add(vat),
      discount,
      vat,
      raised: false,
    });
  }
  return { lines: out, hasVat: Boolean(inCost) };
}

/**
 * Issue 287 (agreed with core-dev, by what stays open, not by matching
 * prices): which lines raise the goods of their receipt by their VAT.
 *
 * For the units billed, `open` = the bill's lines before their discount,
 * with their VAT, less those units at the receipt's rate:
 *
 * - nothing: the receipt had the VAT in its price already;
 * - the VAT: the receipt came in at the price without it, so the bill adds
 *   it to the goods;
 * - anything else: the price differs too. Nothing is raised, and all of it
 *   stays on the account, as a price difference does.
 *
 * "Nothing" and "the VAT" allow less than one smallest unit of the currency
 * per line, for rounding. A debit note does what its bill did.
 */
async function raiseByVat(
  invoice: Invoice,
  account: string,
  lines: ReceiptLineDiscount[]
): Promise<void> {
  const { fyo } = invoice;
  const batchOf = (doc: Invoice, index: number) =>
    (doc.items?.[index]?.batch as string) || '';
  const raise = (line: ReceiptLineDiscount, came?: number) => {
    line.raised = true;
    if (came) line.came = came;
    line.discount = line.discount.sub(line.vat);
  };
  if (invoice.isReturn) {
    if (!invoice.returnAgainst) return;
    const bill = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      invoice.returnAgainst
    )) as Invoice;
    const billed = await receiptLineAmounts(bill);
    for (const line of lines) {
      const same = billed.filter(
        (b) =>
          b.item === line.item &&
          batchOf(bill, b.index) === batchOf(invoice, line.index)
      );
      // Issue 421: beside goods still to come, only as the lines at its price.
      const rate = String(invoice.items?.[line.index]?.rate ?? '');
      const at = same.filter(
        (b) => String(bill.items?.[b.index]?.rate ?? '') === rate
      );
      const its = same.some((b) => b.came) && at.length ? at : same;
      if (!line.vat.isZero() && its.some((b) => b.raised)) raise(line);
    }
    return;
  }
  const receipt = await receiptOf(invoice);
  if (!receipt) return;
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  for (const x of await openByGoods(invoice, receipt, account, lines)) {
    if (x.priced && x.raises === null)
      for (const index of x.lines) {
        const line = byIndex.get(index);
        if (line) line.priced = x.priced;
      }
    const came =
      x.raises === null
        ? x.withVat
        : x.raises
        ? x.own ?? (x.isAtPrices ? x.counted : undefined)
        : undefined;
    for (const index of came ? x.lines : []) {
      const line = byIndex.get(index);
      const n = line ? units(line.quantity - (came!.get(index) ?? 0)) : 0;
      if (line && n > 0) line.toCome = n;
    }
    if (x.vat.isZero() || x.raises === null) continue;
    for (const index of x.lines) {
      const line = byIndex.get(index);
      if (!line) continue;
      if (x.counted) line.isUncounted = true;
      if (x.priced) line.priced = x.priced;
      if (!x.raises) line.open = { receipt, amount: x.amount };
      else if (!line.vat.isZero() && (!x.own || x.own.get(index)))
        raise(line, x.own?.get(index));
    }
  }
}

interface OpenByGoods {
  /** Item and batch. */
  key: string;
  /** The bill's lines of them, those without VAT or discount too. */
  lines: number[];
  vat: Money;
  /** raiseByVat's `open`. */
  amount: Money;
  /** Whether it is the VAT; null when it is nothing. */
  raises: boolean | null;
  priced?: PricedWay;
  /** Issue 355: how its lines fit the receipt's, where that has several prices. */
  fits?: Fits | null;
  /**
   * Issue 421: only these lines are for goods that came, by how many of their
   * units; else all are.
   */
  own?: Map<number, number>;
  /** The same of a posted bill that isn't by line, to say what is to come. */
  counted?: Map<number, number>;
  /** The same where the receipt's prices have the VAT, so that none is added. */
  withVat?: Map<number, number>;
  /** All its lines fit the receipt's prices; a posted one's units not counted. */
  isAtPrices?: boolean;
}

/** Lines of a bill, with their VAT, in the company's currency. */
const pricedLines = (
  invoice: Invoice,
  byIndex: Map<number, ReceiptLineDiscount>,
  lines: number[],
  base: (m: Money) => Money
): PricedLine[] =>
  lines.map((index) => {
    const zero = invoice.fyo.pesa(0);
    const item = invoice.items![index];
    const rate = item.rate ?? zero;
    return {
      units: Math.abs(Number(item.quantity ?? 0)),
      // Issue 437: in the books' currency a price is as entered, 101,851.85 too.
      price: (invoice.isMultiCurrency ? base(rate) : rate).float,
      vat: (byIndex.get(index)?.vat ?? zero).abs().float,
      ...(invoice.isMultiCurrency
        ? { near: 0.5 * 10 ** -decimalsOf(invoice.fyo) + 1e-6 }
        : {}),
    };
  });

/** Issue 437: as up to v0.4.81, only to tell whether the file needs a newer one. */
const pricedRounded = <T extends PricedLine>(
  lines: T[],
  base: (m: Money) => Money,
  fyo: Fyo
): T[] => lines.map((l) => ({ ...l, price: base(fyo.pesa(l.price)).float }));

/** Posted bills of `receipt` and their debit notes, but `except`. */
async function othersOf(
  fyo: Fyo,
  receipt: string,
  except?: string
): Promise<{ bills: Invoice[]; notes: Invoice[] }> {
  const type = ModelNameEnum.PurchaseInvoice;
  const load = async (filters: QueryFilter) => {
    const rows = (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst'],
      filters: { ...filters, submitted: true, cancelled: false },
    })) as { name: string; returnAgainst: string | null }[];
    return rows.filter((r) => r.name !== except);
  };
  const docs = (list: { name: string }[]) =>
    Promise.all(
      list.map((r) => fyo.doc.getDoc(type, r.name) as Promise<Invoice>)
    );
  const bills = (await load({ backReference: receipt })).filter(
    (r) => !r.returnAgainst
  );
  const names = bills.map((r) => r.name);
  const notes = names.length
    ? await load({ returnAgainst: ['in', names] })
    : [];
  return { bills: await docs(bills), notes: await docs(notes) };
}

/** What the others are for of `key`, line by line; debit notes take it back. */
async function billedAt(
  invoice: Invoice,
  receipt: string,
  account: string,
  key: string,
  /** Only those that posted before this. */
  before?: string
): Promise<(PricedLine & { isBack: boolean })[]> {
  const { bills, notes } = await othersOf(invoice.fyo, receipt, invoice.name);
  const out: (PricedLine & { isBack: boolean })[] = [];
  const all = [...bills, ...notes];
  const times = before
    ? await postedAt(
        invoice.fyo,
        all.map((d) => d.name!)
      )
    : null;
  for (const doc of all) {
    if (before && !((times?.get(doc.name!) ?? '') < before)) continue;
    const byIndex = new Map(
      (await amountsOf(doc)).lines.map((l): [number, ReceiptLineDiscount] => [
        l.index,
        l,
      ])
    );
    const its = (doc.items ?? []).flatMap((l, i) =>
      l.account === account &&
      `${String(l.item)}\u0000${(l.batch as string) || ''}` === key
        ? [i]
        : []
    );
    const base = (m: Money) =>
      toBooks(m, doc.exchangeRate || 1, decimalsOf(doc.fyo));
    for (const l of pricedLines(doc, byIndex, its, base))
      out.push({ ...l, isBack: Boolean(doc.isReturn) });
  }
  return out;
}

/**
 * Issue 355: how many units of `key` no bill of `receipt` is for now, by the
 * receipt's prices: what came in at each, less what went back and what is
 * billed but for what debit notes took off. Less than none: a debit note is to
 * come. `never`: that no bill was for at all. Null when a document says a price that the receipt doesn't have, such
 * as a bill at the average.
 */
export async function openAtPrices(
  fyo: Fyo,
  receipt: string,
  key: string
): Promise<
  { price: number; told: number; units: number; never: number }[] | null
> {
  const its = await countAtPrices(fyo, receipt, key);
  return (
    its?.map((x) => ({
      price: x.price,
      told: x.told,
      units: units(x.came - x.back - x.billed + x.noted),
      never: units(x.came - x.billed),
    })) ?? null
  );
}

/** Units of a receipt's goods at one of its prices, by its documents. */
export interface CountAtPrice {
  price: number;
  came: number;
  back: number;
  billed: number;
  noted: number;
}

/**
 * Which of a receipt's prices `price` is. In dollars it is rounded for each unit
 * (`near`), so a receipt at the exact price is a little apart: the nearest one.
 */
const priceIn = <T extends { price: number; told: number }>(
  list: T[],
  price: number,
  units: number,
  least: number,
  near = 0
): T | undefined => {
  const off = (p: T) => Math.abs(p.price - price);
  return (
    list.find(
      (p) =>
        isAtPrice(p.price, price, p.told, least) ||
        isAtPrice(p.price, price, units, least)
    ) ?? list.filter((p) => off(p) <= near).sort((a, b) => off(a) - off(b))[0]
  );
};

/** What `openAtPrices` counts; `except`: a bill to leave out. */
async function countAtPrices(
  fyo: Fyo,
  receipt: string,
  key: string,
  except?: string
): Promise<(CountAtPrice & { told: number })[] | null> {
  const account = receivedNotBilledAccount(fyo);
  const received = (await receiptRatesOf(fyo, receipt)).get(key)?.each ?? [];
  const least = 10 ** -decimalsOf(fyo);
  const open = byPrice(received, least).map((p) => ({
    price: p.price,
    told: p.told,
    came: p.units,
    back: 0,
    billed: 0,
    noted: 0,
  }));
  /** False when the receipt doesn't have that price. */
  const take = (
    price: number,
    units: number,
    as: 'back' | 'billed' | 'noted',
    near?: number
  ) => {
    const its = priceIn(open, price, units, least, near);
    if (its) its[as] += units;
    return Boolean(its);
  };
  const linesOf = (doc: Doc) =>
    ((doc.items ?? []) as Doc[]).flatMap((l, i) =>
      `${String(l.item)}\u0000${(l.batch as string) || ''}` === key &&
      Number(l.quantity ?? 0)
        ? [i]
        : []
    );
  for (const { name } of (await fyo.db.getAllRaw(
    ModelNameEnum.PurchaseReceipt,
    {
      fields: ['name'],
      filters: { returnAgainst: receipt, submitted: true, cancelled: false },
    }
  )) as { name: string }[]) {
    const doc = await fyo.doc.getDoc(ModelNameEnum.PurchaseReceipt, name);
    for (const i of linesOf(doc)) {
      const { rate, quantity } = (doc.items as Doc[])[i];
      const units = Math.abs(Number(quantity));
      if (!take((rate as Money | undefined)?.float ?? 0, units, 'back'))
        return null;
    }
  }
  const { bills, notes } = await othersOf(fyo, receipt, except);
  const priced = async (doc: Invoice) => {
    const { lines } = await amountsOf(doc);
    const byIndex = new Map(lines.map((l) => [l.index, l]));
    const base = (m: Money) =>
      toBooks(m, doc.exchangeRate || 1, decimalsOf(fyo));
    const its = linesOf(doc).filter((i) => doc.items![i].account === account);
    return pricedLines(doc, byIndex, its, base);
  };
  const found: { bill: Invoice; its: PricedLine[]; way: Way | null }[] = [];
  for (const bill of bills) {
    const its = await priced(bill);
    if (!its.length) continue;
    const fits = await atLinePrices(fyo, received, its, null, true);
    if (!fits) return null;
    const hasVat = its.some((l) => l.vat);
    const isRaised = (await receiptLineAmounts(bill)).some(
      (l) => l.raised && linesOf(bill).includes(l.index)
    );
    // Where it fits both ways, what it posted tells, else the other bills. One
    // from before issue 355 may have left its VAT though it is to be added.
    const isBoth = fits.net && fits.withVat;
    const way = !isBoth
      ? fits.net
        ? 'net'
        : 'withVat'
      : isRaised || !hasVat
      ? 'net'
      : null;
    found.push({ bill, its, way });
  }
  const told = new Set(
    found.flatMap(({ way, its }) =>
      way && its.some((l) => l.vat) ? [way] : []
    )
  );
  const only: Way = told.size === 1 && told.has('withVat') ? 'withVat' : 'net';
  for (const { bill, way } of found)
    for (const doc of [
      bill,
      ...notes.filter((n) => n.returnAgainst === bill.name),
    ])
      for (const l of await priced(doc))
        if (
          !take(
            priceOf[way ?? only](l),
            l.units,
            doc.isReturn ? 'noted' : 'billed',
            l.near
          )
        )
          return null;
  return open;
}

/**
 * Issue 371: per price of the receipt, what `invoice` is for of `key` beside
 * what the other documents have; once for each way its lines fit the receipt's
 * prices, without its VAT and with it. Empty when a price can't be told.
 */
export async function askedAtPrices(
  invoice: Invoice,
  receipt: string,
  key: string
): Promise<(CountAtPrice & { asked: number })[][]> {
  const { fyo } = invoice;
  const account = receivedNotBilledAccount(fyo);
  const counts = await countAtPrices(fyo, receipt, key, invoice.name);
  if (!account || !counts) return [];
  const lines = (await linesAt(invoice, account, key)).filter((l) => l.units);
  const received = (await receiptRatesOf(fyo, receipt)).get(key)?.each ?? [];
  const fits = await atLinePrices(fyo, received, lines, null, true);
  const least = 10 ** -decimalsOf(fyo);
  return (['net', 'withVat'] as Way[])
    .filter((way) => fits?.[way])
    .map((way) => {
      const at = counts.map((x) => ({ ...x, asked: 0 }));
      for (const l of lines) {
        const its = priceIn(at, priceOf[way](l), l.units, least, l.near);
        if (its) its.asked += l.units;
      }
      return at;
    });
}

/**
 * Issue 253: the lines of `invoice` for `key` at a price that the receipt
 * doesn't have, without their VAT or with it, whichever fits more of them.
 */
export async function linesAtNoPrice(
  invoice: Invoice,
  receipt: string,
  key: string
): Promise<{ price: number; units: number }[]> {
  const { fyo } = invoice;
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const received = (await receiptRatesOf(fyo, receipt)).get(key)?.each ?? [];
  const least = 10 ** -decimalsOf(fyo);
  const prices = byPrice(received, least);
  const lines = (await linesAt(invoice, account, key)).filter((l) => l.units);
  const [net, withVat] = (['net', 'withVat'] as Way[]).map((way) =>
    lines.filter(
      (l) =>
        !prices.some(
          (p) =>
            isAtPrice(p.price, priceOf[way](l), p.told, least) ||
            isAtPrice(p.price, priceOf[way](l), l.units, least)
        )
    )
  );
  return withVat.length < net.length ? withVat : net;
}

/**
 * Issue 253: at how many prices the receipt has the goods of `keys`, together,
 * as `invoice` sees them. Goods that came for free aren't at another price. A
 * bill's price in a foreign currency is brought into the company's as the
 * posting does (`pricedLines`), so receipt lines that differ only by that
 * rounding are at one price: each within half of the smallest unit (half a
 * đồng) of the bill's, which is `near` there.
 */
export async function pricesAsBilled(
  invoice: Invoice,
  receipt: string,
  keys: string[]
): Promise<number> {
  const { fyo } = invoice;
  const account = receivedNotBilledAccount(fyo);
  const rates = await receiptRatesOf(fyo, receipt);
  const received = keys.flatMap((key) => rates.get(key)?.each ?? []);
  const least = 10 ** -decimalsOf(fyo);
  const prices = byPrice(received, least).filter((p) => p.price);
  if (!account || prices.length < 2) return prices.length;
  const lines: PricedLine[] = [];
  for (const key of keys)
    lines.push(
      ...(await linesAt(invoice, account, key)).filter((l) => l.units)
    );
  const count = (way: Way) => {
    const billed = lines.map((l) => ({ l, price: priceOf[way](l) }));
    return new Set(
      prices.map((p) => {
        const off = (b: { price: number }) => Math.abs(b.price - p.price);
        const at = billed
          .filter(
            (b) =>
              isAtPrice(p.price, b.price, p.told, least) ||
              isAtPrice(p.price, b.price, b.l.units, least) ||
              isNearly(p.price, b.price, b.l)
          )
          .sort((a, b) => off(a) - off(b))[0];
        // The receipt's own, where no line of the bill is at it.
        return at ? `bill ${at.price}` : `receipt ${p.price}`;
      })
    ).size;
  };
  return Math.min(count('net'), count('withVat'));
}

/** Issue 253: units of `key` that came for free and are on no bill yet. */
export async function freeAndOpen(
  fyo: Fyo,
  receipt: string,
  key: string,
  except?: string
): Promise<number> {
  const at = (await countAtPrices(fyo, receipt, key, except)) ?? [];
  return at
    .filter((x) => !x.price)
    .reduce((a, x) => a + Math.max(0, x.came - x.back - x.billed + x.noted), 0);
}

/** A bill's lines of `key`, with their VAT, in the company's currency. */
async function linesAt(
  invoice: Invoice,
  account: string,
  key: string
): Promise<PricedLine[]> {
  const byIndex = new Map(
    (await amountsOf(invoice)).lines.map((l): [number, ReceiptLineDiscount] => [
      l.index,
      l,
    ])
  );
  const its = (invoice.items ?? []).flatMap((l, i) =>
    l.account === account &&
    `${String(l.item)}\u0000${(l.batch as string) || ''}` === key
      ? [i]
      : []
  );
  const base = (m: Money) =>
    toBooks(m, invoice.exchangeRate || 1, decimalsOf(invoice.fyo));
  return pricedLines(invoice, byIndex, its, base);
}

/**
 * Issue 355: whether all of a draft's units of `key` are at prices of which as
 * many were never billed. Then none is one that a debit note took off a bill.
 */
export async function areNeverBilled(
  invoice: Invoice,
  receipt: string,
  key: string
): Promise<boolean> {
  const { fyo } = invoice;
  const account = receivedNotBilledAccount(fyo);
  if (!account) return false;
  const received = (await receiptRatesOf(fyo, receipt)).get(key)?.each ?? [];
  const fits = await atLinePrices(
    fyo,
    received,
    await linesAt(invoice, account, key),
    async () =>
      (await billedAt(invoice, receipt, account, key)).filter((l) => !l.isBack)
  );
  return Boolean(fits?.net);
}

/** Whether the goods of a bill say that the receipt's prices have no VAT. */
const waysOf = (goods: OpenByGoods[]): Way[] => [
  ...new Set(
    goods.flatMap((x): Way[] => {
      if (x.vat.isZero()) return [];
      if (x.fits)
        return x.fits.net === x.fits.withVat
          ? []
          : [x.fits.net ? 'net' : 'withVat'];
      // At one price, or at the average of several.
      return x.raises === false ? [] : [x.raises ? 'net' : 'withVat'];
    })
  ),
];

/**
 * Issue 355: a draft whose lines fit the receipt's. One answer for all of it:
 * where they fit both ways, its other goods tell, else the receipt's other
 * bills. Where nothing does, the receipt's prices are without VAT.
 */
async function decideByLine(
  invoice: Invoice,
  receipt: string,
  account: string,
  goods: OpenByGoods[]
): Promise<void> {
  const zero = invoice.fyo.pesa(0);
  const mine = goods.filter((x) => x.fits);
  const { bills } = await othersOf(invoice.fyo, receipt, invoice.name);
  const others: { name: string; goods: OpenByGoods[] }[] = [];
  for (const bill of bills)
    others.push({
      name: bill.name!,
      goods: await openByGoods(
        bill,
        receipt,
        account,
        (
          await amountsOf(bill)
        ).lines
      ),
    });
  const own = waysOf(goods);
  const told = own.length ? own : waysOf(others.flatMap((x) => x.goods));
  const only = told.length === 1 ? told[0] : null;
  for (const x of mine) {
    const { net, withVat } = x.fits!;
    const isNet = net && withVat ? only !== 'withVat' : net;
    x.raises = isNet ? true : null;
    x.amount = isNet ? x.vat : zero;
    if (net && withVat && !only) x.priced = { receipt, assumed: true };
    if (isNet) continue;
    // Those that fitted both ways, and were taken as without VAT.
    const against = others
      .filter((o) =>
        o.goods.some((g) => g.fits?.net && g.fits.withVat && g.raises)
      )
      .map((o) => o.name);
    if (against.length) x.priced = { receipt, against };
  }
}

/** Of a posted bill's units of `key`, the part that had gone back before it. */
async function shareBack(
  invoice: Invoice,
  receipt: string,
  key: string
): Promise<number> {
  if (!(await hasGoodsReturn(invoice.fyo, receipt))) return 0;
  const [item] = key.split('\u0000');
  const opts = { byPrice: true };
  const all = await receiptEvents(invoice.fyo, receipt, [item], opts);
  const events = all.get(key) ?? [];
  const i = events.findIndex((e) => e.kind === 'bill' && e.of === invoice.name);
  const its = events[i];
  if (its?.kind !== 'bill' || !its.each) return 0;
  const least = 10 ** -decimalsOf(invoice.fyo);
  const { back } = billedSome(events.slice(0, i), its.each, least);
  const sum = (list: number[]) => list.reduce((a, n) => a + n, 0);
  return sum(back) / sum(its.each.map((l) => l.units));
}

/**
 * Issue 355: whether a posted bill put its VAT on goods whose receipt has
 * several prices. Not worked out again: versions before the rule compared with
 * the average, and what other bills say changes. The books tell: a stock entry
 * for the goods, or for units that are gone, what it took off `account`.
 */
async function readRaised(
  invoice: Invoice,
  receipt: string,
  account: string,
  lines: ReceiptLineDiscount[],
  goods: OpenByGoods[]
): Promise<void> {
  const { fyo } = invoice;
  const zero = fyo.pesa(0);
  const by = {
    referenceType: invoice.schemaName,
    referenceName: invoice.name!,
  };
  const sum = (list: Money[]) => list.reduce((a, m) => a.add(m), zero);
  // Issue 421: of a line for goods that came, only as many units as came.
  const partOf = (x: OpenByGoods, of: 'discount' | 'vat') =>
    sum(
      lines
        .filter((l) => x.lines.includes(l.index))
        .map((l) =>
          x.own
            ? l[of]
                .mul(String(x.own.get(l.index) ?? 0))
                .div(String(Math.abs(l.quantity) || 1))
            : l[of]
        )
    );
  const discountOf = (x: OpenByGoods) => partOf(x, 'discount');
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'lots'],
    filters: by,
  })) as Record<string, unknown>[];
  const told = entries
    .map((e) => ({
      key: `${String(e.item)}\u0000${(e.batch as string) || ''}`,
      lots: parseLots(e.lots),
    }))
    .filter((e) => !isSwap(e.lots));
  const named = new Set(told.map((e) => e.key));
  const byLine = new Set(
    told.filter((e) => e.lots?.[0]?.vatByLine).map((e) => e.key)
  );
  // The entries it posted itself, not those of its cancel.
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'reverts'],
    filters: { ...by, account },
  })) as Record<string, unknown>[];
  const net = sum(
    rows
      .filter((r) => !r.reverts)
      .map((r) =>
        fyo.pesa(String(r.debit ?? 0)).sub(fyo.pesa(String(r.credit ?? 0)))
      )
  );
  const swapped = sum((await storedSwaps(invoice)).map((s) => s.amount));
  await invoice.loadTaxBase();
  const posted = invoice.getPostedLineAmounts();
  const fx = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
  const rate = invoice.exchangeRate || 1;
  const own = sum([
    ...(invoice.items ?? []).flatMap((item, i) =>
      item.account === account
        ? [
            fx?.lines[i] ??
              toBooks(posted.lines[i] ?? zero, rate, decimalsOf(fyo)),
          ]
        : []
    ),
    ...lines.map((l) => l.vat),
  ]);
  const mine = goods.filter((x) => x.fits);
  // What it put on these goods, beside its other goods and its discount.
  const start = own
    .sub(net)
    .sub(swapped)
    .sub(sum(goods.map((x) => (!x.fits && x.raises ? x.vat : zero))))
    .add(sum(goods.map(discountOf)));
  const has = (x: OpenByGoods) => named.has(x.key) && discountOf(x).isZero();
  // At prices with the VAT alone it never put any; those without it come first.
  const rank = (x: OpenByGoods) =>
    Number(has(x)) * 4 + Number(x.fits!.net) * 2 + Number(!x.fits!.withVat);
  // Issue 421: with goods still to come, by the mark; without an entry, only if
  // it is just what they moved. Else it posted before that rule: none on them.
  const isRaised = await raisedByLine(mine, start, {
    byLine,
    named,
    vatOf: (x) => partOf(x, 'vat'),
    slack: 10 ** -decimalsOf(fyo) * (lines.length + 1),
    rest: async (more) => {
      for (const x of mine.filter((x) => x.isAtPrices && !x.own))
        more = more.sub(await vatOn(x, more));
      return more;
    },
  });
  /** Of the VAT of `x`, what the bill put on its goods. */
  async function vatOn(x: OpenByGoods, more: Money): Promise<Money> {
    const isAll = has(x) || more.float * 2 >= x.vat.float;
    // What went back before the bill has its VAT on the account, too.
    const kept = isAll ? 1 : 1 - (await shareBack(invoice, receipt, x.key));
    return isAll || more.float * 2 >= x.vat.float * kept
      ? x.vat.mul(String(kept))
      : zero;
  }
  let more = start;
  for (const x of mine) if (isRaised.has(x)) more = more.sub(partOf(x, 'vat'));
  for (const x of mine.sort((a, b) => rank(b) - rank(a))) {
    const on = isRaised.has(x) || !x.isAtPrices ? zero : await vatOn(x, more);
    more = more.sub(on);
    if (!isRaised.has(x)) {
      x.counted = x.own;
      delete x.own;
    }
    if (isRaised.has(x) || !on.isZero()) {
      x.raises = true;
      x.amount = x.vat;
      continue;
    }
    if (
      !x.fits!.net ||
      (x.fits!.withVat && (await othersHaveVat(invoice, receipt, account)))
    ) {
      x.raises = null;
      x.amount = zero;
    }
  }
}

/**
 * Issue 421: the goods of `mine` whose VAT a posted bill put on those that
 * came, beside others still to come. `start`: what it put on goods in all.
 */
async function raisedByLine(
  mine: OpenByGoods[],
  start: Money,
  by: {
    byLine: Set<string>;
    named: Set<string>;
    vatOf: (x: OpenByGoods) => Money;
    slack: number;
    /** What is left once the bill's other goods have theirs. */
    rest: (more: Money) => Promise<Money>;
  }
): Promise<Set<OpenByGoods>> {
  const its = mine.filter((x) => x.own);
  const out = new Set(its.filter((x) => by.byLine.has(x.key)));
  // Many goods without an entry on one bill: more ways than can be tried.
  const open = its.filter((x) => !by.named.has(x.key)).slice(0, 10);
  if (!open.length) return out;
  const more = [...out].reduce((a, x) => a.sub(by.vatOf(x)), start);
  const ways = Array.from({ length: 2 ** open.length }, (_, n) =>
    open.filter((_x, i) => n & (1 << i))
  ).sort((a, b) => a.length - b.length);
  for (const way of ways) {
    const left = way.reduce((a, x) => a.sub(by.vatOf(x)), more);
    if ((await by.rest(left)).abs().float >= by.slack) continue;
    way.forEach((x) => out.add(x));
    break;
  }
  return out;
}

/**
 * Whether the receipt's other bills say that its prices have the VAT. One that
 * fits both ways and put none on the goods left nothing open then.
 */
async function othersHaveVat(
  invoice: Invoice,
  receipt: string,
  account: string
): Promise<boolean> {
  const { bills } = await othersOf(invoice.fyo, receipt, invoice.name);
  const goods: OpenByGoods[] = [];
  for (const bill of bills) {
    const { lines } = await amountsOf(bill);
    const opts = { alone: true };
    goods.push(...(await openByGoods(bill, receipt, account, lines, opts)));
  }
  const told = waysOf(goods);
  return told.length === 1 && told[0] === 'withVat';
}

/** What `receipt`'s goods leave open on the account, by item and batch. */
async function openByGoods(
  invoice: Invoice,
  receipt: string,
  account: string,
  lines: ReceiptLineDiscount[],
  /** `alone`: without what other bills say (`waysOf`). */
  opts: { alone?: boolean } = {}
): Promise<OpenByGoods[]> {
  const { fyo } = invoice;
  const out: OpenByGoods[] = [];
  const rates = await receiptRatesOf(fyo, receipt);
  const decimals = decimalsOf(fyo);
  const unit = fyo.pesa(1).div(String(10 ** decimals));
  const zero = fyo.pesa(0);
  const keyOf = (index: number) =>
    `${String(invoice.items?.[index]?.item ?? '')}\u0000${
      (invoice.items?.[index]?.batch as string) || ''
    }`;
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  const isPosted = Boolean(invoice.submitted || invoice.cancelled);
  if (!isPosted) invoice._isPricedAsEntered = false;
  await invoice.loadTaxBase();
  const base = (m: Money) => toBooks(m, invoice.exchangeRate || 1, decimals);
  const all = (invoice.items ?? [])
    .map((item, index) => ({ item, index }))
    .filter((x) => x.item.account === account);
  for (const key of new Set(all.map((x) => keyOf(x.index)))) {
    const at = rates.get(key);
    const mine = all.filter((x) => keyOf(x.index) === key);
    const vat = mine.reduce(
      (a, x) => a.add(byIndex.get(x.index)?.vat ?? zero),
      zero
    );
    if (!at) continue;
    const quantity = mine.reduce((a, x) => a + Number(x.item.quantity ?? 0), 0);
    const amount = mine
      .reduce(
        (a, x) =>
          a.add(
            byIndex.get(x.index)?.beforeDiscount ??
              base((x.item.rate ?? zero).mul(String(x.item.quantity ?? 0)))
          ),
        vat
      )
      .sub(
        roundHalfAwayFromZero(at.rate.mul(String(units(quantity))), decimals)
      );
    const slack = unit.mul(mine.length);
    const isNear = (m: Money) => m.abs().lt(slack);
    const byAverage = isNear(amount) ? null : isNear(amount.sub(vat));
    const its: OpenByGoods = {
      key,
      lines: mine.map((x) => x.index),
      vat,
      amount,
      raises: byAverage,
    };
    out.push(its);
    if (vat.isZero()) continue;
    // Issue 355: the prices of the receipt's lines come before their average.
    its.fits = await atLinePrices(
      fyo,
      at.each,
      pricedLines(invoice, byIndex, its.lines, base),
      // What others are for counts until it posts, not after.
      isPosted ? null : () => billedAt(invoice, receipt, account, key),
      // Issues 434 and 437: also at one price. In dollars it is rounded for each
      // unit; in đồng the bill and the receipt's share are, each as a whole.
      byAverage === false
    );
    its.isAtPrices = !!its.fits;
    if (!isPosted && !invoice.isMultiCurrency) {
      const was = await atLinePrices(
        fyo,
        at.each,
        pricedRounded(
          pricedLines(invoice, byIndex, its.lines, base),
          base,
          fyo
        ),
        async () =>
          pricedRounded(
            await billedAt(invoice, receipt, account, key),
            base,
            fyo
          )
      );
      if (was?.net !== its.fits?.net || was?.withVat !== its.fits?.withVat)
        invoice._isPricedAsEntered = true;
    }
    // Of a posted one, its units have to be counted yet.
    if ((isPosted || !its.fits) && byAverage === false && !invoice.isReturn)
      await withGoodsToCome(invoice, receipt, account, its, at.each, () =>
        pricedLines(invoice, byIndex, its.lines, base)
      );
  }
  if (!out.some((x) => x.fits)) return out;
  if (opts.alone) return out;
  if (isPosted) await readRaised(invoice, receipt, account, lines, out);
  else await decideByLine(invoice, receipt, account, out);
  return out;
}

/**
 * Issue 421: a bill for goods that came, and for more that are still to come.
 * The VAT of those that came goes to them, that of the others stays with them.
 */
async function withGoodsToCome(
  invoice: Invoice,
  receipt: string,
  account: string,
  its: OpenByGoods,
  received: ReceivedAt[],
  priced: () => PricedLine[]
): Promise<void> {
  const at =
    invoice.submitted || invoice.cancelled
      ? (await postedAt(invoice.fyo, [invoice.name!])).get(invoice.name!)
      : undefined;
  const lines = priced();
  const { net, withVat } = await unitsThatCame(
    invoice,
    receipt,
    account,
    its.key,
    received,
    lines,
    at
  );
  if (!net && !withVat) return;
  // With none still to come, it is as any other bill.
  if (lines.every((l, i) => l.units === (net?.get(i) ?? 0))) return;
  if (!its.fits) its.fits = { net: !!net, withVat: !!withVat };
  const byIndex = (x: Map<number, number>) =>
    new Map([...x].map(([i, n]) => [its.lines[i], n]));
  if (net) its.own = byIndex(net);
  if (withVat) its.withVat = byIndex(withVat);
}

/** `linesOfReceipt` both ways, for a bill's lines of `key`. */
async function unitsThatCame(
  invoice: Invoice,
  receipt: string,
  account: string,
  key: string,
  received: ReceivedAt[],
  lines: PricedLine[],
  before?: string,
  /** Issue 425: what went back before and isn't on it; else all, without free. */
  back?: TakenAt[]
): Promise<Record<Way, Map<number, number> | null>> {
  const { fyo } = invoice;
  const others = await billedAt(invoice, receipt, account, key, before);
  const sent = back ?? (await sentBackAt(fyo, receipt, key, before));
  const own = (way: Way) =>
    linesOfReceipt(
      fyo,
      received,
      lines,
      way,
      [...takenBy(others, way), ...sent],
      !!back
    );
  return { net: own('net'), withVat: own('withVat') };
}

/** What other bills, less their debit notes, have of a receipt's goods. */
const takenBy = (
  others: (PricedLine & { isBack: boolean })[],
  way: Way
): TakenAt[] =>
  others.map((l) => ({
    units: l.isBack ? -l.units : l.units,
    price: l.units ? priceOf[way](l) : 0,
  }));

/** Issue 425: goods of a bill's receipt that went back before the bill. */
export interface BackBefore {
  item: string;
  batch: string;
  receipt: string;
  /** All that went back before it. */
  units: number;
  /** By price, and whether the bill has them; null when its prices don't tell. */
  parts: BackAtPrice[] | null;
  /** Units on the bill, and those that no other bill had and that stayed. */
  billed: number;
  stayed: number;
}

/**
 * Issue 425: goods that went back to the supplier before their bill. Often they
 * aren't on it, and then they didn't come for it either: more is still to come
 * of what it has. The one count for all that ask. A return with a
 * `backReference` gave its units back to that bill, so it isn't counted here.
 */
export async function wentBackBefore(
  invoice: Invoice,
  /** Of one that hasn't posted: by what had at this time; else until now. */
  before?: string
): Promise<BackBefore[]> {
  const { fyo } = invoice;
  const type = ModelNameEnum.PurchaseInvoice;
  if (invoice.schemaName !== type || invoice.isReturn) return [];
  const account = receivedNotBilledAccount(fyo);
  const receipt = await receiptOf(invoice);
  if (!account || !receipt) return [];
  if (!(await ownReturnsOf(fyo, receipt)).length) return [];
  const { lines } = await amountsOf(invoice);
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  const byKey = new Map<string, number[]>();
  for (const [index, l] of (invoice.items ?? []).entries()) {
    if (l.account !== account) continue;
    const key = `${String(l.item ?? '')}\u0000${(l.batch as string) || ''}`;
    byKey.set(key, [...(byKey.get(key) ?? []), index]);
  }
  const isPosted = invoice.submitted || invoice.cancelled;
  const at = isPosted
    ? (await postedAt(fyo, [invoice.name!])).get(invoice.name!) ?? before
    : before;
  const rates = await receiptRatesOf(fyo, receipt);
  const out: BackBefore[] = [];
  for (const [key, its] of byKey) {
    const received = rates.get(key)?.each;
    const back = await sentBackAt(fyo, receipt, key, at, true);
    if (!received || !back.length) continue;
    const priced = pricedOf(invoice, byIndex, its);
    const others = await billedAt(invoice, receipt, account, key, at);
    const [net, withVat] = (['net', 'withVat'] as const).map((way) =>
      backAtPrices(fyo, received, priced, way, takenBy(others, way), back)
    );
    const isOne = !net || !withVat || isSameBack(net, withVat);
    const sum = (list: { units: number }[]) =>
      list.reduce((a, x) => a + x.units, 0);
    const [item, batch] = key.split('\u0000');
    const gone = units(sum(back));
    out.push({
      ...{ item, batch, receipt, units: gone },
      parts: isOne ? net ?? withVat : null,
      billed: units(sum(priced)),
      stayed: units(sum(received) - gone - sum(takenBy(others, 'net'))),
    });
  }
  return out;
}

const isSameBack = (a: BackAtPrice[], b: BackAtPrice[]) =>
  a.length === b.length &&
  a.every((x, i) => x.units === b[i].units && x.isLeftOff === b[i].isLeftOff);

/** Issue 425: of `wentBackBefore`, those that the bill doesn't have. */
export const leftOffOf = (x: BackBefore | undefined): TakenAt[] =>
  (x?.parts ?? []).filter((p) => p.isLeftOff);

/** Of a bill's lines at `its`, in the books' currency. */
const pricedOf = (
  bill: Invoice,
  byIndex: Map<number, ReceiptLineDiscount>,
  its: number[]
): PricedLine[] =>
  pricedLines(bill, byIndex, its, (m: Money) =>
    toBooks(m, bill.exchangeRate || 1, decimalsOf(bill.fyo))
  );

/** Posted goods returns of a receipt, but those made for a bill of it. */
async function ownReturnsOf(fyo: Fyo, receipt: string): Promise<string[]> {
  const returns = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'backReference'],
    filters: { returnAgainst: receipt, submitted: true, cancelled: false },
  })) as { name: string; backReference: string | null }[];
  return returns.filter((r) => !r.backReference).map((r) => r.name);
}

/**
 * Issue 425: of a posted bill's lines for `key`, how many units its receipt had,
 * and at which of its prices. Null where their prices don't tell. `at`: when it
 * posted. Those that had gone back by then count: they don't come any more. Not
 * those that the bill hasn't at all (issue 425).
 */
export async function linesThatCame(
  bill: Invoice,
  receipt: string,
  account: string,
  key: string
): Promise<{
  at: string;
  lines: {
    row: string;
    rate: string;
    units: number;
    came: number;
    received?: number;
  }[];
} | null> {
  const { fyo } = bill;
  const received = (await receiptRatesOf(fyo, receipt)).get(key)?.each;
  if (!received) return null;
  const { lines } = await amountsOf(bill);
  const decimals = decimalsOf(fyo);
  const base = (m: Money) => toBooks(m, bill.exchangeRate || 1, decimals);
  const its = (bill.items ?? []).flatMap((l, i) =>
    l.account === account &&
    `${String(l.item ?? '')}\u0000${(l.batch as string) || ''}` === key
      ? [i]
      : []
  );
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  const priced = pricedLines(bill, byIndex, its, base);
  const at = (await postedAt(fyo, [bill.name!])).get(bill.name!) ?? '';
  const off = leftOffOf(
    (await wentBackBefore(bill)).find(
      (x) => `${x.item}\u0000${x.batch}` === key
    )
  );
  const told = await unitsThatCame(
    bill,
    receipt,
    account,
    key,
    received,
    priced,
    at,
    off
  );
  const way = told.net ? 'net' : 'withVat';
  const came = told[way];
  if (!came) return null;
  // They have to come to what the bill has more than its receipt.
  const sum = (its: { units: number }[]) =>
    its.reduce((a, l) => a + l.units, 0);
  const others = await billedAt(bill, receipt, account, key, at);
  const left = sum(received) - sum(others.filter((l) => !l.isBack)) - sum(off);
  const more = Math.max(0, sum(priced) - Math.max(0, left));
  const toCome = priced.reduce(
    (a, l, i) => a + l.units - (came.get(i) ?? 0),
    0
  );
  if (Math.abs(toCome - more) > 1e-6) return null;
  const rows = priced.map((l, i) => ({
    ...l,
    row: String(bill.items![its[i]].name ?? ''),
  }));
  const least = 10 ** -decimals;
  const prices = byPrice(received, least);
  return {
    at,
    lines: rows.map((l, i) => ({
      row: l.row,
      rate: String(bill.items![its[i]].rate ?? ''),
      units: l.units,
      came: came.get(i) ?? 0,
      received:
        l.units && came.get(i)
          ? prices.find(
              (p) =>
                isAtPrice(p.price, priceOf[way](l), p.told, least) ||
                isAtPrice(p.price, priceOf[way](l), l.units, least)
            )?.price
          : undefined,
    })),
  };
}

export interface ToCome {
  item: string;
  batch: string;
  receipt: string;
  units: number;
  /** Of the VAT that goes to the cost, theirs. */
  vat: Money;
}

/**
 * Issue 421: the units of a draft that its receipt doesn't have, by item and
 * batch, where the bill has VAT that can't be deducted.
 */
export async function unitsToCome(invoice: Invoice): Promise<ToCome[]> {
  const { fyo } = invoice;
  if (invoice.isReturn || invoice.submitted || invoice.cancelled) return [];
  const account = receivedNotBilledAccount(fyo);
  const receipt = await receiptOf(invoice);
  if (!account || !receipt) return [];
  const { lines, hasVat } = await amountsOf(invoice);
  if (!hasVat) return [];
  const decimals = decimalsOf(fyo);
  const base = (m: Money) => toBooks(m, invoice.exchangeRate || 1, decimals);
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  const byKey = new Map<string, number[]>();
  for (const [index, l] of (invoice.items ?? []).entries()) {
    if (l.account !== account || !l.rate?.float) continue;
    const key = `${String(l.item ?? '')}\u0000${(l.batch as string) || ''}`;
    byKey.set(key, [...(byKey.get(key) ?? []), index]);
  }
  const rates = await receiptRatesOf(fyo, receipt);
  const out: ToCome[] = [];
  for (const [key, its] of byKey) {
    const received = rates.get(key)?.each;
    if (!received) continue;
    const priced = pricedLines(invoice, byIndex, its, base);
    const { net, withVat } = await unitsThatCame(
      invoice,
      receipt,
      account,
      key,
      received,
      priced
    );
    const came = net ?? withVat;
    if (!came) continue;
    let vat = fyo.pesa(0);
    let left = 0;
    for (const [i, l] of priced.entries()) {
      const rest = units(l.units - (came.get(i) ?? 0));
      if (!(rest > 0)) continue;
      left = units(left + rest);
      vat = vat.add(
        (byIndex.get(its[i])?.vat ?? vat.sub(vat))
          .mul(String(rest))
          .div(String(l.units))
      );
    }
    if (!left || vat.isZero()) continue;
    const [item, batch] = key.split('\u0000');
    const amount = roundHalfAwayFromZero(vat, decimals);
    out.push({ item, batch, receipt, units: left, vat: amount });
  }
  return out;
}

/** Of `key`, the units that went back to the supplier, at their line's price. */
async function sentBackAt(
  fyo: Fyo,
  receipt: string,
  key: string,
  before?: string,
  /** Issue 425: without those that gave their units back to a bill. */
  isOwn = false
): Promise<TakenAt[]> {
  const type = ModelNameEnum.PurchaseReceipt;
  const returns = isOwn
    ? (await ownReturnsOf(fyo, receipt)).map((name) => ({ name }))
    : ((await fyo.db.getAllRaw(type, {
        fields: ['name'],
        filters: { returnAgainst: receipt, submitted: true, cancelled: false },
      })) as { name: string }[]);
  if (!returns.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'rate', 'created', 'lots'],
    filters: {
      referenceType: type,
      referenceName: ['in', returns.map((r) => r.name)],
    },
  })) as Record<string, unknown>[];
  return entries
    .filter(
      (e) =>
        `${String(e.item)}\u0000${(e.batch as string) || ''}` === key &&
        !(before && String(e.created ?? '') >= before)
    )
    .map((e) => ({
      units: -Number(e.quantity ?? 0),
      // At average cost, the entry's own rate is the average.
      price: Number(parseLots(e.lots)?.[0]?.own?.price ?? e.rate ?? 0),
    }));
}

/**
 * Issue 330: item and batch of the goods that `invoice` has at another price
 * than `receipt`, with its VAT and without it (raiseByVat, `open`).
 */
export async function atOtherPrice(
  invoice: Invoice,
  receipt: string
): Promise<Set<string>> {
  const account = receivedNotBilledAccount(invoice.fyo);
  if (!account) return new Set();
  const lines = await receiptLineAmounts(invoice);
  return new Set(
    (await openByGoods(invoice, receipt, account, lines))
      .filter((x) => x.raises === false)
      .map((x) => x.key)
  );
}

/** Quantities summed: no float dust. */
const units = (n: number) => Math.round(n * 1e6) / 1e6;

/** The part of `want` that `left` covers: 0 when they pull apart. */
export function within(want: Money, left: Money): Money {
  if (want.isZero() || left.isZero()) return want.sub(want);
  if (want.isNegative() !== left.isNegative()) return want.sub(want);
  return left.abs().lt(want.abs()) ? left : want;
}

/**
 * Issue 221 (lead: A, as a preview with VN-Q12 open; design agreed with tz1,
 * team/task/vn12/DESIGN-221-stock.md): one invoice line's discount on the
 * goods of one receipt row's item, location and batch, split between the
 * units of that receipt still in stock and those already gone.
 *
 * - `units` (q): the units the line bills from that place, the line's
 *   quantity taken over the receipt's rows of the item in order.
 * - `discount` (d): the line's discount × q ÷ the line's quantity.
 * - `left` (u): units of the receipt's lot still there after every posted
 *   entry (`receiptLotsLeft`), at most q, less what earlier lines of this
 *   invoice took. Not less what an earlier invoice of the receipt took: a
 *   second one is only for units that a debit note took off (issue 343,
 *   billedAgain.ts), and what the first put on those is on 3389 since. For
 *   any other units both would put their discount or VAT on the same ones.
 * - `inStock` (h) = round(d × u ÷ q): Cr 1561, and a value-only stock entry
 *   of −h on the lot's last u units; `sold` (g) = d − h: Cr 632.
 *
 * TT99 Appendix II (156, 3.3; 632, 3.h) and TT133 Art. 28: a trade
 * discount or price reduction received after purchase is allocated between
 * goods still in stock (Cr 156) and goods already sold (Cr 632).
 */
export interface ReceiptDiscountPart {
  index: number;
  row: string;
  item: string;
  location: string;
  batch: string;
  receipt: string;
  units: number;
  left: number;
  discount: Money;
  inStock: Money;
  sold: Money;
  /**
   * Issue 221 S3: the discount on units billed beyond what the receipt
   * still held after its returns (gone back to the supplier): it stays on
   * 3389 until the debit note takes them back at net.
   */
  back: Money;
  /** Issue 287: the VAT it adds is just what the discount takes off. */
  even?: boolean;
  /** Issue 287: it adds VAT to its goods, wherever they are by now. */
  raised?: boolean;
  /** Issue 287: the lot of units moved to `location`; else the receipt's. */
  lot?: string;
  /** Issue 302: of `sold`, what goes to accounts its units were issued to. */
  issued?: IssuedAmount[];
  /** Issue 302: of `sold`, what goes on goods in stock made of its units. */
  made?: MadeAmount[];
  /**
   * Issue 330: what each outflow gets, when one of them kept the VAT of a
   * cancelled bill (keptVat.ts). `sold` is their sum.
   */
  outs?: OutPart[];
  /** Of `inStock`, what goes on all units there, not on its own only. */
  fill?: { units: number; amount: Money };
  /** Issue 346: `inStock`, by which units of the lot it is on. */
  placed?: PlacedAmount[];
  /** Of a posted bill: read from stock entries that name its line. */
  named?: boolean;
  /** Issue 337: of a debit note that moves value between lines' goods. */
  swap?: SwapMark;
  /** Issue 379: its units are those at the line's own price. */
  byPrice?: true;
  /** Issue 421: its VAT is raised beside goods still to come. */
  vatByLine?: true;
}

/** Issue 346: `units` are those billed; `at` says which, first in, first out. */
export interface PlacedAmount {
  units: number;
  amount: Money;
  at?: UnitsAt[];
}

/** The receipt `invoice` was made from, if it is posted and not a return. */
export async function receiptOf(invoice: Invoice): Promise<string | null> {
  const name = invoice.backReference;
  if (!name) return null;
  const row = (
    (await invoice.fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name', 'submitted', 'cancelled', 'returnAgainst'],
      filters: { name },
    })) as Record<string, unknown>[]
  )[0];
  if (!row || !row.submitted || row.cancelled || row.returnAgainst) {
    return null;
  }
  return name;
}

/**
 * Units of `receipt` that went back to the supplier, by item, place and batch:
 * before `invoice` posted, or up to the day `asOf`, and what they came in at,
 * where that is known. Stock and ledger rows are stamped by one clock, so the
 * two times compare (as in receiptEvents.ts).
 */
async function sentBack(
  invoice: Invoice,
  receipt: string,
  asOf?: string
): Promise<Map<string, { units: number; price?: number }[]>> {
  const { fyo } = invoice;
  const out = new Map<string, { units: number; price?: number }[]>();
  const isFifo = valuationMethodOf(fyo) === 'FIFO';
  const type = ModelNameEnum.PurchaseReceipt;
  const returns = (await fyo.db.getAllRaw(type, {
    fields: ['name'],
    filters: { returnAgainst: receipt, submitted: true, cancelled: false },
  })) as { name: string }[];
  if (!returns.length) return out;
  const before =
    !asOf && (invoice.submitted || invoice.cancelled)
      ? (await postedAt(fyo, [invoice.name!])).get(invoice.name!)
      : undefined;
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: [
      ...['item', 'location', 'batch', 'quantity', 'date', 'created'],
      ...['rate', 'lots'],
    ],
    filters: {
      referenceType: type,
      referenceName: ['in', returns.map((r) => r.name)],
    },
  })) as Record<string, unknown>[]) {
    if (before && String(e.created ?? '') >= before) continue;
    if (asOf && (storedCalendarDate(e.date as string) ?? '') > asOf) continue;
    const key = `${String(e.item)}\u0000${String(e.location)}\u0000${
      (e.batch as string) || ''
    }`;
    // At average cost, the entry's own rate is the average.
    const price =
      parseLots(e.lots)?.[0]?.own?.price ?? (isFifo ? e.rate : undefined);
    out.set(key, [
      ...(out.get(key) ?? []),
      {
        units: -Number(e.quantity ?? 0),
        price: price === undefined ? undefined : Number(price),
      },
    ]);
  }
  return out;
}

/** By item: of each line, by its index, the receipt's rows at its price. */
type AtOwnPrice = Map<string, Map<number, number[]>>;
/** By a line's index: how many of its units are at its own price. */
type AtOwn = Map<number, number>;

/**
 * Issue 379: which rows of a receipt have the price of a bill's lines. Not
 * for goods of which the bill has no more than the receipt has left (`net`):
 * there every line gets all its units. Nor where its lines have one price.
 */
function atOwnPrice(
  invoice: Invoice,
  lines: ReceiptLineDiscount[],
  rows: Record<string, unknown>[],
  net: number[]
): AtOwnPrice {
  const { fyo } = invoice;
  const least = 10 ** -decimalsOf(fyo);
  // Not rounded: a receipt has a price of another currency as it converts, or
  // as somebody entered it, to its own decimals.
  const base = (m: Money) => inBooks(m, invoice.exchangeRate || 1);
  const isAt = (came: number, price: number, units: number) => {
    const { length } = String(came).split('.')[1] ?? '';
    const isRounded = Math.abs(came - price) <= 0.5 * 10 ** -length + 1e-7;
    return isRounded || isAtPrice(came, price, units, least);
  };
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  const out: AtOwnPrice = new Map();
  for (const item of new Set(lines.map((l) => l.item))) {
    const its = lines.filter((l) => l.item === item);
    const asked = its.reduce((a, l) => a + Math.abs(l.quantity), 0);
    const at = rows.flatMap((r, i) => (String(r.item) === item ? [i] : []));
    if (its.length < 2 || asked <= at.reduce((a, i) => a + net[i], 0)) continue;
    const priced = pricedLines(
      invoice,
      byIndex,
      its.map((l) => l.index),
      base
    ).map((l, k) => {
      // A receipt has the VAT of the price itself, a bill that of what is
      // left of it after the discount.
      const { beforeDiscount: full, posted, vat } = its[k];
      const less = posted.sub(vat).float;
      return less ? { ...l, vat: (l.vat * full.float) / less } : l;
    });
    const inWay = (way: Way) =>
      priced.map((l) =>
        at.filter((i) => {
          const units = Math.min(l.units, Number(rows[i].quantity ?? 0));
          return isAt(Number(rows[i].rate ?? 0), priceOf[way](l), units);
        })
      );
    const count = (x: number[][]) => x.filter((i) => i.length).length;
    const [without, withVat] = [inWay('net'), inWay('withVat')];
    const found = count(withVat) > count(without) ? withVat : without;
    const byLine = new Map(found.map((x, k) => [its[k].index, x]));
    if (count(found) && samePrice(byLine).length > 1) out.set(item, byLine);
  }
  return out;
}

/** The lines' indexes in groups, each at the price of the same rows. */
function samePrice(its: Map<number, number[]>): number[][] {
  const out = new Map<string, number[]>();
  for (const [index, rows] of its)
    out.set(rows.join(), [...(out.get(rows.join()) ?? []), index]);
  return [...out.values()];
}

/**
 * Bills the units of a bill's lines, those at a line's own price first: what
 * `billUnits` says of each line, by its index.
 */
function billInTurn(
  fyo: Fyo,
  lines: { index: number; s: ReceiptBilling; units: number }[],
  atOwn: Map<number, number>,
  /** Issue 421: of these it is known how many came: `atOwn` has them all. */
  told: Pick<Set<number>, 'has'> = new Set<number>()
) {
  const out = new Map<number, ReturnType<typeof billUnits>>();
  for (const isOwn of [true, false])
    for (const l of lines) {
      const own = Math.min(l.units, atOwn.get(l.index) ?? 0);
      const rest = units(l.units - own);
      const now =
        !isOwn && told.has(l.index)
          ? { beyond: rest, noted: 0, off: fyo.pesa(0) }
          : billUnits(fyo, l.s, isOwn ? own : rest);
      const at = out.get(l.index);
      out.set(l.index, {
        beyond: units((at?.beyond ?? 0) + now.beyond),
        noted: units((at?.noted ?? 0) + now.noted),
        off: at ? at.off.add(now.off) : now.off,
      });
    }
  return out;
}

interface PartLine {
  index: number;
  s: ReceiptBilling;
  units: number;
  byPrice?: true;
}

/** The lines of `parts`, with their units there; by price, all of `bill`'s. */
function linesOf(
  parts: ReceiptDiscountPart[],
  billing: Map<string, ReceiptBilling>,
  bill?: Invoice
): PartLine[] {
  const out = new Map<number, PartLine>();
  for (const p of parts) {
    const s = billing.get(`${p.item}\u0000${p.batch}`);
    const at = out.get(p.index);
    const { index, byPrice } = p;
    if (at) at.units += p.units;
    else if (s) out.set(index, { index, s, units: p.units, byPrice });
  }
  for (const l of out.values())
    if (bill && l.byPrice)
      l.units = Math.abs(Number(bill.items?.[l.index]?.quantity ?? 0));
  return [...out.values()];
}

interface Split {
  parts: ReceiptDiscountPart[];
  atOwn: AtOwn;
}

/**
 * Of `items`, those whose units a posted bill gave to its lines by price: its
 * stock entries say so. Without any for the goods, by what it moved off the
 * account, worked out both ways as the receipt was when the bill posted.
 */
async function postedByPrice(
  bill: Invoice,
  receipt: string,
  items: string[],
  splits: () => { now: Split; was: Split; items: string[] }
): Promise<Set<string>> {
  const { fyo } = bill;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'lots'],
    filters: { referenceType: bill.schemaName, referenceName: bill.name! },
  })) as { item: string; lots?: string }[];
  const said = new Map<string, boolean>();
  for (const { item, lots } of rows) {
    const [first] = parseLots(lots) ?? [];
    if (first && !first.swap && !first.year)
      said.set(item, !!first.byPrice || !!said.get(item));
  }
  const by = new Set(items.filter((item) => said.get(item)));
  const open = items.filter((item) => !said.has(item));
  if (!open.length) return by;
  // Without a ledger entry there is no time to go back to, nor an amount.
  const at = (await postedAt(fyo, [bill.name!])).get(bill.name!);
  if (!at) return by;
  const { total } = await ownSplitPosted(bill, receivedNotBilledAccount(fyo)!);
  const { now, was, items: could } = splits();
  const except = { schemaName: bill.schemaName, name: bill.name! };
  const off = async (isNow: boolean) => {
    const isBy = (item: string) =>
      could.includes(item) && (by.has(item) || (isNow && open.includes(item)));
    const parts = [
      ...now.parts.filter((p) => isBy(p.item)),
      ...was.parts.filter((p) => !isBy(p.item)),
    ];
    const billing = await receiptBilling(
      fyo,
      receipt,
      EVERY_DAY,
      except,
      undefined,
      at
    );
    const lines = linesOf(parts, billing, bill);
    const billed = billInTurn(
      fyo,
      lines,
      new Map(
        lines.flatMap((l): [number, number][] =>
          l.byPrice ? [[l.index, now.atOwn.get(l.index) ?? 0]] : []
        )
      )
    );
    const hasNoted = [...billed.values()].some((b) => b.noted > 0);
    const share = (p: ReceiptDiscountPart) => {
      // Before this rule, those beyond the receipt were spread over the lines.
      const its = lines.filter((l) =>
        p.byPrice || hasNoted
          ? l.index === p.index
          : l.s === billing.get(`${p.item}\u0000${p.batch}`)
      );
      const all = its.reduce((n, l) => n + l.units, 0);
      const gone = its.reduce((n, l) => n + billed.get(l.index)!.beyond, 0);
      return all > 0 ? 1 - Math.min(1, gone / all) : 1;
    };
    // What it moved is signed as a debit.
    return parts
      .reduce((a, p) => a.add(p.discount.mul(String(share(p)))), total)
      .abs();
  };
  const [isNow, isWas] = [await off(true), await off(false)];
  // With nothing moved: right by price, or a bill from before issue 221.
  if (total.isZero() ? isNow.isZero() : isNow.lt(isWas))
    for (const item of open) by.add(item);
  return by;
}

export function receiptDiscountParts(
  ...args: Parameters<typeof discountParts>
): ReturnType<typeof discountParts> {
  return inOneRead(args[0].fyo, () => discountParts(...args));
}

async function discountParts(
  invoice: Invoice,
  /**
   * For the correction of an invoice posted before issue 221
   * (receiptDiscountCorrection.ts). `asOf`: the split worked out at the end
   * of that day, as for a draft, not read back from what the invoice
   * posted. `storedIn`: read back from what that document posted.
   */
  opts: {
    asOf?: string;
    storedIn?: { schemaName: string; name: string };
    /**
     * Units and discount its debit notes took back, per item: off the
     * places last billed first (an invoice posted before issue 221).
     */
    less?: { item: string; quantity: number; discount: Money }[];
  } = {}
): Promise<ReceiptDiscountPart[]> {
  const fyo = invoice.fyo;
  if (invoice.schemaName !== ModelNameEnum.PurchaseInvoice) return [];
  if (invoice.isReturn) return [];
  const receipt = await receiptOf(invoice);
  if (!receipt) return [];
  const lines = await receiptLineDiscounts(invoice);
  // Issue 330: what a cancelled bill of it left short. Not for a correction.
  const kept =
    opts.storedIn || opts.less ? null : await keptVat(fyo, receipt, invoice);
  if (kept?.at.size)
    withoutVat(invoice, new Set([...kept.at.keys()].map(itemOf)), lines);
  if (!lines.length) return [];
  // Issue 337: a line without VAT or discount is for units too, beside one of
  // the same goods with some. A posted bill's entries name their line then.
  const plain = new Set<string>();
  if (
    !opts.storedIn &&
    !opts.less &&
    (opts.asOf || !(invoice.submitted || invoice.cancelled))
  )
    for (const x of withoutVat(
      invoice,
      new Set(lines.map((l) => l.item)),
      lines
    ))
      plain.add(x);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['item', 'location', 'batch', 'quantity', 'rate', 'idx'],
    filters: { parent: receipt },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const decimals = decimalsOf(fyo);
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const zero = fyo.pesa(0);
  const keyOf = (item: string, location: string, batch: string) =>
    `${item}\u0000${location}\u0000${batch}`;

  // Issue 346: what went back to the supplier isn't there to bill.
  const netOf = async (asOf?: string) => {
    const sent = await sentBack(invoice, receipt, asOf);
    const inTurn = rows.map((r) => Number(r.quantity ?? 0));
    const atPrice = [...inTurn];
    for (const [key, backs] of sent) {
      const at = rows.flatMap((r, i) =>
        keyOf(String(r.item), String(r.location), (r.batch as string) || '') ===
        key
          ? [i]
          : []
      );
      const take = (net: number[], from: number[], quantity: number) => {
        for (const i of from) {
          const off = Math.min(Math.max(0, net[i]), quantity);
          net[i] = units(net[i] - off);
          quantity = units(quantity - off);
        }
      };
      take(
        inTurn,
        at,
        backs.reduce((a, b) => a + b.units, 0)
      );
      // Where lines are told by their price, off the rows they came in with.
      const far = (i: number, price?: number) =>
        price === undefined ? 0 : Math.abs(Number(rows[i].rate ?? 0) - price);
      for (const b of backs)
        take(
          atPrice,
          [...at].sort((i, j) => far(i, b.price) - far(j, b.price)),
          b.units
        );
    }
    return { inTurn, atPrice };
  };
  const net = await netOf(opts.asOf);
  // Issue 379: at average cost, which units a line is for is told by its price.
  const isPosted = !!(invoice.submitted || invoice.cancelled);
  const every = [...lines];
  withoutVat(invoice, new Set(lines.map((l) => l.item)), every);
  // With their VAT, also of a line without a discount: it is in the price.
  const amounts = new Map(
    (await receiptLineAmounts(invoice)).map((l) => [l.index, l])
  );
  const priced = every.map((l) => amounts.get(l.index) ?? l);
  // Issue 421: with goods still to come, by the units of each line that came.
  // Else free ones that the bill leaves out would count as some of them.
  const byLine = new Set(lines.filter((l) => l.came).map((l) => l.item));
  const told = new Map(
    every.flatMap((l): [number, number][] =>
      byLine.has(l.item) && invoice.items?.[l.index]?.rate?.float
        ? [[l.index, amounts.get(l.index)?.toCome ?? 0]]
        : []
    )
  );
  /** Units of each line that are at its own price. */
  const atOwn = new Map<number, number>();
  /** Gives the receipt's units to the lines; those of `byPrice` by price. */
  const allot = (
    { inTurn, atPrice }: { inTurn: number[]; atPrice: number[] },
    byPrice: AtOwnPrice,
    atOwn: AtOwn,
    from = every
  ) => {
    const net = rows.map(({ item }, i) =>
      byPrice.has(String(item)) || byLine.has(String(item))
        ? atPrice[i]
        : inTurn[i]
    );
    // How much of each receipt row this invoice has billed so far.
    const billed = rows.map(() => 0);
    const all = from
      .map((line) => {
        const batch = (invoice.items?.[line.index]?.batch as string) ?? '';
        const mine: { location: string; batch: string; units: number }[] = [];
        const waiting = told.get(line.index) ?? 0;
        const rest = units(Math.abs(line.quantity) - waiting);
        return { line, batch, rest, waiting, mine };
      })
      .filter((x) => x.rest || x.waiting);
    const bill = (x: typeof all[number], i: number, quantity: number) => {
      const r = rows[i];
      if (x.rest <= 0 || String(r.item) !== x.line.item) return;
      const rBatch = (r.batch as string) || '';
      if (x.batch && rBatch !== x.batch) return;
      const free = units(quantity - billed[i]);
      if (free <= 0) return;
      const take = Math.min(x.rest, free);
      billed[i] += take;
      x.rest -= take;
      const at = x.mine.find(
        (m) => m.location === String(r.location) && m.batch === rBatch
      );
      if (at) at.units += take;
      else
        x.mine.push({
          location: String(r.location),
          batch: rBatch,
          units: take,
        });
    };
    for (const x of all) {
      const own = byPrice.get(x.line.item)?.get(x.line.index);
      if (!own) continue;
      for (const i of own) bill(x, i, net[i]);
      atOwn.set(
        x.line.index,
        units(Math.abs(x.line.quantity) - x.waiting - x.rest)
      );
    }
    for (const x of all) {
      rows.forEach((_, i) => bill(x, i, net[i]));
      // Billed beyond what is left: on the rows as they came in.
      rows.forEach((r, i) => bill(x, i, Number(r.quantity ?? 0)));
    }
    return all.flatMap(({ line, batch, mine, waiting, ...x }) => {
      const rest = units(x.rest + waiting);
      const last = rows.filter((r) => String(r.item) === line.item).pop();
      // All of its units are still to come: its discount waits with them.
      if (waiting && !mine.length && last)
        mine.push({ location: String(last.location), batch, units: 0 });
      // Units the receipt doesn't have (billed more than received) go with
      // its last place: their discount is a price difference there too.
      if (rest > 0 && mine.length) mine[mine.length - 1].units += rest;
      let given = zero;
      return mine.map((m, j): ReceiptDiscountPart => {
        const d =
          j === mine.length - 1
            ? line.discount.sub(given)
            : round(
                line.discount
                  .mul(String(m.units))
                  .div(String(Math.abs(line.quantity)))
              );
        given = given.add(d);
        return {
          index: line.index,
          row: line.row,
          item: line.item,
          location: m.location,
          batch: m.batch,
          receipt,
          units: m.units,
          left: 0,
          discount: d,
          inStock: zero,
          sold: d,
          back: zero,
          ...(line.raised ? { raised: true } : {}),
          ...(byPrice.has(line.item) ? { byPrice: true } : {}),
          ...(line.came ? { vatByLine: true } : {}),
          ...(line.raised && line.discount.isZero() ? { even: true } : {}),
        };
      });
    });
  };
  const isFifo = valuationMethodOf(fyo) === 'FIFO';
  const fits =
    isFifo && !isPosted
      ? new Map<string, Map<number, number[]>>()
      : atOwnPrice(invoice, priced, rows, net.inTurn);
  // First in, first out, a draft's units are told line by line further on.
  // Issue 421: a posted one with goods still to come is read the same way.
  if (isFifo)
    for (const item of [...fits.keys()])
      if (!lines.some((l) => l.came && l.item === item)) fits.delete(item);
  if (isPosted && !isFifo && fits.size) {
    // One that posted before this rule is read as it posted, in every way.
    const then = await netOf();
    const read = (byPrice: AtOwnPrice) => {
      const own: AtOwn = new Map();
      return { parts: allot(then, byPrice, own), atOwn: own };
    };
    const by = await postedByPrice(invoice, receipt, [...fits.keys()], () => {
      const now = atOwnPrice(invoice, priced, rows, then.inTurn);
      return { now: read(now), was: read(new Map()), items: [...now.keys()] };
    });
    for (const item of fits.keys()) if (!by.has(item)) fits.delete(item);
  }
  // Told by its line's order, a line that isn't listed takes none here.
  const from = every.filter((l) => fits.has(l.item) || lines.includes(l));
  const parts = allot(net, fits, atOwn, from).filter((p) =>
    lines.some((l) => l.index === p.index)
  );
  for (const back of opts.less ?? []) {
    let rest = back.quantity;
    let given = zero;
    for (const p of [...parts].reverse()) {
      if (rest <= 0 || p.item !== back.item) continue;
      const take = Math.min(p.units, rest);
      rest -= take;
      const d =
        rest <= 0
          ? back.discount.sub(given)
          : round(back.discount.mul(String(take)).div(String(back.quantity)));
      given = given.add(d);
      p.units -= take;
      p.discount = p.discount.sub(d);
    }
  }
  if (opts.less?.length) {
    const kept = parts.filter((p) => p.units > 0 && !p.discount.isZero());
    parts.splice(0, parts.length, ...kept);
    for (const p of parts) p.sold = p.discount;
  }
  if (!parts.length) return [];

  for (const l of lines) {
    const waiting = told.get(l.index);
    if (waiting !== undefined)
      atOwn.set(l.index, units(Math.abs(l.quantity) - waiting));
  }

  if (opts.storedIn)
    return storedSplit(
      fyo,
      opts.storedIn,
      parts,
      keyOf,
      receipt,
      undefined,
      [],
      atOwn
    );
  const byKept = kept?.at.size
    ? partsByKept(fyo, kept, parts, opts.asOf)
    : new Map<ReceiptDiscountPart, ReceiptDiscountPart>();
  if (!opts.asOf && (invoice.submitted || invoice.cancelled)) {
    const doc = {
      schemaName: invoice.schemaName,
      name: invoice.name!,
      date: invoice.date,
    };
    // One that posted before issue 330 is read as it posted.
    const apart =
      byKept.size && (await postedByKept(invoice, [...byKept.values()]))
        ? byKept
        : new Map<ReceiptDiscountPart, ReceiptDiscountPart>();
    const rest = parts.filter((p) => !apart.has(p) && !isEmpty(p));
    return [
      ...apart.values(),
      ...(rest.length
        ? await storedSplit(
            fyo,
            doc,
            rest,
            keyOf,
            receipt,
            invoice,
            [...apart.values()],
            atOwn,
            told
          )
        : []),
    ];
  }

  // Issue 346: beside another bill of these goods, on units it isn't for.
  // Issue 337: and beside another line, first in, first out.
  const beside = opts.less
    ? new Map<number, ReceiptDiscountPart[]>()
    : await partsBesideBills(
        invoice,
        receipt,
        lines.filter((l) =>
          parts.every((p) => p.index !== l.index || !byKept.has(p))
        ),
        new Map([...parts].reverse().map((p) => [p.index, p.location])),
        opts.asOf,
        told
      );
  if (beside.size) {
    const others = parts.filter((p) => !beside.has(p.index));
    parts.splice(0, parts.length, ...others);
  }
  const items = [...new Set(parts.map((p) => p.item))];
  const lots = await receiptLotsLeft(
    fyo,
    items,
    `${ModelNameEnum.PurchaseReceipt}:${receipt}`,
    opts.asOf
  );
  const left = new Map(
    lots.map((x) => [keyOf(x.item, x.location, x.batch), x.left])
  );
  // Issue 221 S3: units each line bills beyond the receipt's unbilled
  // units at the invoice's date (returns took them back before it).
  // Issue 324: whatever the dates. Issue 323: and units a debit note left in
  // stock, whose discount or VAT is on 3389 since.
  const beyond = new Map<number, number>();
  const noted = new Map<number, { units: number; off: Money }>();
  if (!opts.asOf) {
    const billing = await receiptBilling(fyo, receipt, EVERY_DAY, {
      schemaName: invoice.schemaName,
      name: invoice.name,
    });
    // Issue 337: those with nothing to put anywhere last, they take no `off`.
    const isPlain = (l: ReceiptLineDiscount) =>
      plain.has(l.item) && l.discount.isZero() && !l.raised;
    const inTurn = [
      ...lines.filter((l) => !isPlain(l)),
      ...lines.filter(isPlain),
    ].flatMap((line) => {
      const batch = (invoice.items?.[line.index]?.batch as string) || '';
      const s = billing.get(`${line.item}\u0000${batch}`);
      return s ? [{ line, s, units: Math.abs(line.quantity) }] : [];
    });
    const billed = billInTurn(
      fyo,
      inTurn.map((x) => ({ ...x, index: x.line.index })),
      atOwn,
      told
    );
    for (const { line } of inTurn) {
      const now = billed.get(line.index)!;
      if (now.beyond) beyond.set(line.index, now.beyond);
      if (now.noted && !isPlain(line))
        noted.set(line.index, { units: now.noted, off: now.off });
    }
  }
  /** What stays on 3389 for `most` units of a line: those noted, first. */
  const keepNoted = (index: number, most: number): Money => {
    const at = noted.get(index);
    const take = at ? Math.min(at.units, most) : 0;
    if (!at || !(take > 0)) return zero;
    const off = shareOff(fyo, at.off, take, at.units);
    at.units = units(at.units - take);
    at.off = at.off.sub(off);
    return off;
  };
  // Issues 287, 302: it follows the units that left the receipt's lot.
  const shared = sharing(parts.filter((p) => !byKept.has(p)));
  const follow = await unitsGone(fyo, receipt, items, opts.asOf);
  // Issue 343: and what debit notes took off goes back where they took it.
  const lowered = opts.asOf
    ? null
    : await loweredByNotes(fyo, receipt, items, follow, invoice.name);
  const since = lowered && goneSince(follow, lowered);
  const moved: ReceiptDiscountPart[] = [];
  const isNamed = (p: ReceiptDiscountPart) =>
    shared.has(p) || plain.has(p.item) || !!p.byPrice;
  if (isFifo && shared.size) {
    // Where it isn't told which units left (else partsBesideBills has them):
    // the first left first, so what is there has the last line's part.
    const last = [...shared].reverse();
    parts.forEach((p, i) => {
      if (shared.has(p)) parts[i] = last.shift()!;
    });
  }
  const lastUnits = unitsFromEnd(
    new Map(lots.map((x) => [keyOf(x.item, x.location, x.batch), x.runs]))
  );
  /**
   * Issue 421: of a part, the units still to come, where that is told by line.
   * They are the line's last ones, and none of the goods there.
   */
  const waitingIn = (p: ReceiptDiscountPart): number => {
    const all = told.has(p.index) ? beyond.get(p.index) ?? 0 : 0;
    const after = parts
      .slice(parts.indexOf(p) + 1)
      .reduce((a, x) => (x.index === p.index ? a + x.units : a), 0);
    return all ? Math.min(p.units, Math.max(0, units(all - after))) : 0;
  };
  /** Its units in stock, on others' stock or gone, and what each has of it. */
  const placePart = (p: ReceiptDiscountPart) => {
    const key = keyOf(p.item, p.location, p.batch);
    const there = Math.max(0, left.get(key) ?? 0);
    const waiting = waitingIn(p);
    p.left = Math.min(units(p.units - waiting), there);
    left.set(key, there - p.left);
    const gone = told.has(p.index)
      ? waiting
      : Math.min(beyond.get(p.index) ?? 0, p.units - p.left);
    for (const x of follow.moved) {
      if (x.key !== `${p.item}\u0000${p.batch}`) continue;
      const take = Math.min(x.left, units(p.units - p.left - gone));
      if (!(take > 0)) continue;
      x.left = units(x.left - take);
      const there = moveOut(
        p,
        x.location,
        x.lot,
        take,
        take >= p.units
          ? p.discount
          : round(p.discount.mul(String(take)).div(String(p.units)))
      );
      there.back = keepNoted(p.index, take);
      there.inStock = there.inStock.sub(there.back);
      moved.push(there);
    }
    if (!p.units) return;
    p.inStock = p.left
      ? round(p.discount.mul(String(p.left)).div(String(p.units)))
      : zero;
    if (gone > 0) {
      beyond.set(p.index, (beyond.get(p.index) ?? 0) - gone);
      p.back =
        p.left + gone >= p.units
          ? p.discount.sub(p.inStock)
          : round(p.discount.mul(String(gone)).div(String(p.units)));
    }
    p.sold = p.discount.sub(p.inStock).sub(p.back);
    const here = keepNoted(p.index, p.left);
    const rest = units(p.units - p.left - Math.max(0, gone));
    // Issue 343: noted units that have left since took their part with them,
    // so what is on the units gone is for the others, and goes where those are.
    const later = Math.min(noted.get(p.index)?.units ?? 0, rest);
    const others = units(rest - later);
    const forOthers =
      later > 0 ? round(p.sold.mul(String(others)).div(String(rest))) : p.sold;
    const away = keepNoted(p.index, rest);
    p.inStock = p.inStock.sub(here);
    p.sold = p.sold.sub(away);
    if (isNamed(p) && p.left)
      p.placed = [
        {
          units: p.left,
          amount: p.inStock,
          ...(isFifo ? { at: lastUnits(key, p.left) } : {}),
        },
      ];
    p.back = p.back.add(here).add(away);
    const itemAndBatch = `${p.item}\u0000${p.batch}`;
    const { issued, made } = shareGone(
      fyo,
      lowered ?? follow,
      itemAndBatch,
      others,
      forOthers
    );
    if (later > 0) {
      // Another price than the note's: the difference is on these.
      const more = shareGone(
        fyo,
        since ?? follow,
        itemAndBatch,
        later,
        p.sold.sub(forOthers)
      );
      for (const x of more.issued) addIssuedAmount(issued, x);
      made.push(...more.made);
    }
    if (issued.length) p.issued = issued;
    if (made.length) p.made = made;
  };
  const done = new Set<ReceiptDiscountPart>();
  for (const [i, p] of parts.entries()) {
    const own = byKept.get(p);
    if (own) parts[i] = own;
    if (own || done.has(p)) continue;
    // Issue 337: at average cost the lines' units are mixed, so each line is
    // for its share of the units in every place.
    const key = keyOf(p.item, p.location, p.batch);
    const mixed =
      !isFifo && shared.has(p)
        ? parts.filter(
            (x) => shared.has(x) && keyOf(x.item, x.location, x.batch) === key
          )
        : [];
    if (mixed.length < 2 || mixed.some((x) => noted.has(x.index))) {
      placePart(p);
      continue;
    }
    // Each line is placed as if it were for all units, then has its share of
    // them: only the units are rounded, by a millionth, never the amounts. All
    // that placing one changes is put back for the next; not `since`, which is
    // for noted units only (left out above), nor `lastUnits` (FIFO's).
    // Issue 379: units beyond the receipt are told by their line's price then,
    // so what is on them stays with that line.
    const aside = mixed.map((x) => {
      const n = told.has(x.index)
        ? waitingIn(x)
        : x.byPrice
        ? Math.min(beyond.get(x.index) ?? 0, x.units)
        : 0;
      if (!(n > 0)) return null;
      const off =
        n >= x.units
          ? x.discount
          : round(x.discount.mul(String(n)).div(String(x.units)));
      x.units = units(x.units - n);
      x.discount = x.discount.sub(off);
      beyond.set(x.index, units(beyond.get(x.index)! - n));
      return { units: n, off };
    });
    const all = units(mixed.reduce((a, x) => a + x.units, 0));
    const gone = mixed.reduce((a, x) => a + (beyond.get(x.index) ?? 0), 0);
    const counts = [follow, lowered].flatMap((g) =>
      [g?.issued, g?.made].flatMap(
        (m): { units: number }[] => m?.get(`${p.item}\u0000${p.batch}`) ?? []
      )
    );
    const before = {
      left: left.get(key) ?? 0,
      moved: follow.moved.map((x) => x.left),
      counts: counts.map((x) => x.units),
    };
    for (const x of mixed) {
      done.add(x);
      // All of them are beyond what the receipt has left.
      if (!(all > 0)) continue;
      left.set(key, before.left);
      follow.moved.forEach((m, j) => (m.left = before.moved[j]));
      counts.forEach((c, j) => (c.units = before.counts[j]));
      const share = x.units / all;
      const from = moved.length;
      x.units = all;
      beyond.set(x.index, gone);
      placePart(x);
      for (const y of [x, ...moved.slice(from)]) {
        y.units = units(y.units * share);
        y.left = units(y.left * share);
        if (y.left) y.placed = [{ units: y.left, amount: y.inStock }];
      }
    }
    aside.forEach((a, j) => {
      if (!a) return;
      const x = mixed[j];
      // With none of its units here, it wasn't placed, or for no amount.
      if (!x.units) x.sold = zero;
      x.units = units(x.units + a.units);
      x.discount = x.discount.add(a.off);
      x.back = x.back.add(a.off);
    });
  }
  return [
    ...parts.filter((p) => p.units && !isEmpty(p)),
    ...moved.filter((p) => !isEmpty(p)),
    ...[...beside.values()].flat().filter((p) => p.units && !isEmpty(p)),
  ];
}

/** `x` on the same account, cost centre and project, else as its own. */
export function addIssuedAmount(list: IssuedAmount[], x: IssuedAmount): void {
  const same = list.find(
    (y) =>
      y.account === x.account &&
      y.costCenter === x.costCenter &&
      y.project === x.project
  );
  if (same) same.amount = same.amount.add(x.amount);
  else list.push(x);
}

/** Issue 330: a line without VAT or discount that has nothing to fill. */
const isEmpty = (p: ReceiptDiscountPart) =>
  p.discount.isZero() && !p.raised && !p.outs;

const itemOf = (key: string) => key.split('\u0000')[0];

/**
 * Adds the bill's lines of `items` that have neither VAT nor a discount to
 * `lines`; the items that had some. Issue 330: they fill what is short, too.
 */
function withoutVat(
  invoice: Invoice,
  items: Set<string>,
  lines: ReceiptLineDiscount[]
): Set<string> {
  const { fyo } = invoice;
  const zero = fyo.pesa(0);
  const account = receivedNotBilledAccount(fyo);
  const added = new Set<string>();
  for (const [index, l] of (invoice.items ?? []).entries()) {
    const item = String(l.item ?? '');
    if (l.account !== account || !items.has(item)) continue;
    if (lines.some((x) => x.index === index)) continue;
    added.add(item);
    lines.push({
      index,
      row: String(l.name ?? ''),
      item,
      quantity: Number(l.quantity ?? 0),
      beforeDiscount: zero,
      posted: zero,
      discount: zero,
      vat: zero,
      raised: false,
    });
  }
  lines.sort((a, b) => a.index - b.index);
  return added;
}

/** Issue 330: whether the posted bill's stock entries are those of `parts`. */
async function postedByKept(
  bill: Invoice,
  parts: ReceiptDiscountPart[]
): Promise<boolean> {
  const { fyo } = bill;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'value'],
    filters: { referenceType: bill.schemaName, referenceName: bill.name! },
  })) as Record<string, unknown>[];
  const at = new Map<string, Money>();
  const add = (key: string, m: Money) =>
    at.set(key, (at.get(key) ?? fyo.pesa(0)).add(m));
  for (const p of parts) add(placeKey(p.item, p.location, p.batch), p.inStock);
  for (const r of rows) {
    const key = placeKey(
      String(r.item),
      String(r.location),
      (r.batch as string) || ''
    );
    if (at.has(key)) add(key, fyo.pesa(String(r.value ?? 0)));
  }
  return [...at.values()].every((m) => m.isZero());
}

/**
 * Issue 346: stock entries that name their line say what it put where. Its
 * first part gets those of the receipt's lot at one place, and what is on no
 * stock; every other place is a part of its own, as the draft had them.
 */
function readByLine(
  fyo: Fyo,
  entries: Record<string, unknown>[],
  parts: ReceiptDiscountPart[]
) {
  const read = new Set<Record<string, unknown>>();
  const lines = new Set<string>();
  const others = new Map<string, ReceiptDiscountPart>();
  const own = `${ModelNameEnum.PurchaseReceipt}:${parts[0]?.receipt}`;
  const rows = entries
    .map((e) => ({
      e,
      l: (JSON.parse(String(e.lots ?? '[]')) as LotPart[])[0],
      at: String(e.location),
    }))
    .filter((x) => x.l?.line)
    .sort(
      (a, b) =>
        Number(b.l.source === own) - Number(a.l.source === own) ||
        (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)
    );
  for (const { e, l, at } of rows) {
    const its = parts.filter((p) => p.row === l.line);
    const [first] = its;
    if (!first) continue;
    read.add(e);
    const isOwn = l.source === own;
    if (!lines.has(first.row)) {
      lines.add(first.row);
      first.named = true;
      for (const p of its.slice(1)) {
        first.units = units(first.units + p.units);
        first.discount = first.discount.add(p.discount);
        parts.splice(parts.indexOf(p), 1);
      }
      if (isOwn) first.location = at;
    }
    const n = l.billed ?? l.quantity;
    const value = fyo.pesa(String(e.value ?? 0)).neg();
    if (isOwn && first.location === at) {
      first.left = units(first.left + n);
      first.inStock = first.inStock.add(value);
      continue;
    }
    const key = JSON.stringify([first.row, at, l.source]);
    const there = moveOut(first, at, l.source, n, value);
    if (isOwn) delete there.lot;
    const same = others.get(key);
    if (!same) others.set(key, there);
    else {
      same.units = units(same.units + n);
      same.left = same.units;
      same.discount = same.discount.add(value);
      same.inStock = same.discount;
    }
  }
  // Parts of a unit: what rounding leaves isn't goods.
  for (const p of parts)
    if (lines.has(p.row) && Math.abs(p.units - p.left) < 1e-5) p.units = p.left;
  return { read, lines, others: [...others.values()] };
}

/**
 * Issue 346: parts of several lines of one bill for the same goods in the same
 * place. First in, first out, each is for units of its own.
 */
function sharing(parts: ReceiptDiscountPart[]): Set<ReceiptDiscountPart> {
  const key = (p: ReceiptDiscountPart) => placeKey(p.item, p.location, p.batch);
  return new Set(
    parts.filter((p) =>
      parts.some((x) => x.index !== p.index && key(x) === key(p))
    )
  );
}

/**
 * Names the last units of a lot that nobody asked for yet, call by call. Those
 * that a customer brought back come last: they had left first.
 */
function unitsFromEnd(lots: Map<string, LotLeft['runs']>) {
  const taken = new Map<string, number>();
  return (key: string, quantity: number): UnitsAt[] => {
    let skip = taken.get(key) ?? 0;
    taken.set(key, units(skip + quantity));
    let want = quantity;
    const behind = new Map<string | undefined, number>();
    const out: UnitsAt[] = [];
    const runs = [...(lots.get(key) ?? [])].reverse();
    for (const r of [
      ...runs.filter((x) => !x.back),
      ...runs.filter((x) => x.back),
    ]) {
      const passed = Math.min(skip, r.units);
      skip = units(skip - passed);
      const take = Math.min(want, units(r.units - passed));
      const before = behind.get(r.back) ?? 0;
      behind.set(r.back, units(before + r.units));
      if (!(take > 0)) continue;
      want = units(want - take);
      out.push({
        behind: units(before + passed),
        units: take,
        ...(r.back ? { back: r.back } : {}),
      });
    }
    return out;
  };
}

/** Issue 287: `quantity` units of `p` that are in another lot, as a part. */
function moveOut(
  p: ReceiptDiscountPart,
  location: string,
  lot: string,
  quantity: number,
  amount: Money
): ReceiptDiscountPart {
  p.units = units(p.units - quantity);
  p.discount = p.discount.sub(amount);
  const zero = amount.sub(amount);
  return {
    ...p,
    location,
    lot,
    units: quantity,
    left: quantity,
    discount: amount,
    inStock: amount,
    sold: zero,
    back: zero,
  };
}

/**
 * Issue 287: what a posted bill or debit note that adds VAT to its goods put
 * on them, besides the lines themselves: signed as a debit. Its row on
 * `account` (3389) less its lines there. Not read from the cost of goods sold
 * alone, as issued units go to their own accounts.
 */
export async function splitPosted(
  doc: Invoice,
  account: string
): Promise<{ total: Money; issued: IssuedAmount[]; sold: Money }> {
  const { fyo } = doc;
  const zero = fyo.pesa(0);
  const decimals = decimalsOf(fyo);
  await doc.loadTaxBase();
  const fx = doc.isMultiCurrency ? foreignBaseAmounts(doc) : null;
  const inCost = await vatInCostOf(doc);
  const own = new Map<string, Money>();
  const posted = doc.getPostedLineAmounts();
  (doc.items ?? []).forEach((item, i) => {
    const line =
      fx?.lines[i] ??
      toBooks(posted.lines[i] ?? zero, doc.exchangeRate || 1, decimals);
    const k = String(item.account);
    own.set(
      k,
      (own.get(k) ?? zero).add(line).add(inCost?.shares.get(i) ?? zero)
    );
  });
  const settings = fyo.singles.InventorySettings;
  const targetOf = (account: string, r: Record<string, unknown>) =>
    JSON.stringify([account, r.costCenter || null, r.project || null]);
  const byTarget = new Map<string, Money>();
  const others = new Set<unknown>([
    doc.account,
    settings?.stockInHand,
    settings?.costOfGoodsSold,
    doc.discountAccount,
    fyo.singles.AccountingSettings?.discountAccount,
    fyo.singles.AccountingSettings?.roundOffAccount,
    ...(doc.taxes ?? []).map((r) => r.account),
  ]);
  const rows = new Map<string, Money>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name!,
      reverted: false,
    },
  })) as Record<string, unknown>[]) {
    const k = String(r.account);
    const net = fyo
      .pesa(String(r.debit ?? 0))
      .sub(fyo.pesa(String(r.credit ?? 0)));
    rows.set(k, (rows.get(k) ?? zero).add(net));
    const to = targetOf(k, r);
    byTarget.set(to, (byTarget.get(to) ?? zero).add(net));
  }
  // Less its own lines. An account of the balance sheet keeps no cost centre.
  (doc.items ?? []).forEach((item, i) => {
    const line =
      fx?.lines[i] ??
      toBooks(posted.lines[i] ?? zero, doc.exchangeRate || 1, decimals);
    const k = String(item.account);
    const its = targetOf(k, item as unknown as Record<string, unknown>);
    const to = byTarget.has(its) ? its : targetOf(k, {});
    byTarget.set(
      to,
      (byTarget.get(to) ?? zero).sub(line).sub(inCost?.shares.get(i) ?? zero)
    );
  });
  const less = (k: string) => (rows.get(k) ?? zero).sub(own.get(k) ?? zero);
  // Under one unit of the currency per line: the lines' rounding.
  const nothing = (m: Money) =>
    m.abs().float * 10 ** decimals < (doc.items ?? []).length;
  const issued: IssuedAmount[] = [];
  for (const [to, amount] of byTarget) {
    const [k, costCenter, project] = JSON.parse(to) as [
      string,
      string | null,
      string | null
    ];
    if (k === account || others.has(k) || nothing(amount)) continue;
    if (nothing(less(k))) continue;
    issued.push({ account: k, costCenter, project, amount });
  }
  // On the cost of goods sold, besides lines of its own there.
  const sold = less(String(settings?.costOfGoodsSold));
  return { total: less(account).neg(), issued, sold };
}

/**
 * The same without what it moved between the lines' goods (noteSwaps.ts).
 * `swapped`: of that, on the cost of goods sold.
 */
export async function ownSplitPosted(doc: Invoice, account: string) {
  const { fyo } = doc;
  const { total, issued } = await splitPosted(doc, account);
  const swaps = await storedSwaps(doc, 'cents');
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  return {
    total: swaps.reduce((a, s) => a.sub(s.amount), total),
    issued: lessSwapped(issued, swaps),
    swapped: swaps
      .flatMap((s) => s.gone)
      .filter((g) => g.account === cost)
      .reduce((a, g) => a.add(g.amount), fyo.pesa(0)),
  };
}

/**
 * Issue 221 (verdict v26 S1): per unit of each item and batch (key
 * `item\u0000batch`), the discount before tax that the receipt's posted
 * invoices dated on or before `upTo` took off the goods: those that split it
 * when they posted, and those posted before issue 221 that a posted
 * correction split. A moving-average receipt return goes back at the
 * receipt's rate less this, the price its debit note clears.
 *
 * Issue 287: signed. VAT that a bill added to the goods makes it less than
 * nothing; an entry of 0 says a bill added just what its discount took off.
 *
 * Issue 343: with several bills, the bills' discount less the debit notes',
 * per unit billed and not noted, whatever their dates. `before`: when the
 * return that asks posted: it counts what had posted by then, so that a later
 * bill changes nothing that is read of it. A receipt with one bill by then
 * is read as it always was.
 */
export async function receiptDiscountPerUnit(
  fyo: Fyo,
  receipt: string,
  upTo: string,
  before?: string
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!receivedNotBilledAccount(fyo) || !isVietnamCompany(fyo)) return out;
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: [
      'name',
      'date',
      'returnAgainst',
      'vatPostedTo',
      'discountPostedTo',
    ],
    filters: { backReference: receipt, submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
  const settings = fyo.singles.InventorySettings;
  const splitAccounts = [
    settings?.stockInHand as string,
    settings?.costOfGoodsSold as string,
  ].filter(Boolean);
  type Sum = { discount: Money; units: number };
  const sums = new Map<string, Sum>();
  const { bills, notes } = await severalBills(
    fyo,
    invoices.filter((row) => !row.returnAgainst),
    before
  );
  // Issue 343: what notes took off and no later bill has yet, by item.
  const off = new Map<string, Sum>();
  const move = (from: Map<string, Sum>, key: string, count: number) => {
    const at = from.get(key);
    if (!at || !(count > 0)) return null;
    const take = Math.min(count, at.units);
    const discount =
      take >= at.units
        ? at.discount
        : at.discount.mul(String(take)).div(String(at.units));
    at.units = units(at.units - take);
    at.discount = at.discount.sub(discount);
    return { discount, units: take };
  };
  const add = (to: Map<string, Sum>, key: string, x: Sum | null) => {
    if (!x) return;
    const at = to.get(key) ?? { discount: fyo.pesa(0), units: 0 };
    at.discount = at.discount.add(x.discount);
    at.units += x.units;
    to.set(key, at);
  };
  for (const row of bills) {
    const name = String(row.name);
    if (notes.has(name)) {
      const note = (await fyo.doc.getDoc(
        ModelNameEnum.PurchaseInvoice,
        name
      )) as Invoice;
      for (const line of await receiptLineDiscounts(note)) {
        const batch = (note.items?.[line.index]?.batch as string) || '';
        const key = `${line.item}\u0000${batch}`;
        add(off, key, move(sums, key, Math.abs(line.quantity)));
      }
      continue;
    }
    const day =
      storedCalendarDate(row.date as Date | string) ??
      String(row.date ?? '').slice(0, 10);
    if (day > upTo && !notes.size) continue;
    const split = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: {
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: name,
        account: ['in', splitAccounts.length ? splitAccounts : ['']],
      },
    })) as unknown[];
    const corrected = split.length
      ? []
      : ((await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
          fields: ['name'],
          filters: {
            discountCorrectionOf: name,
            submitted: true,
            cancelled: false,
          },
        })) as unknown[]);
    const inCost = row.vatPostedTo === 'Cost';
    // Issue 302: all of it may have gone to accounts the goods were used on.
    const onGoods = row.discountPostedTo === 'Goods';
    // Issue 343: a bill that puts nothing on the goods leaves the units it is
    // for as they are, with what the first bill put on them.
    const asTheyAre = async () => {
      if (!notes.size) return;
      const bill = (await fyo.doc.getDoc(
        ModelNameEnum.PurchaseInvoice,
        name
      )) as Invoice;
      const account = receivedNotBilledAccount(fyo);
      for (const l of bill.items ?? []) {
        if (l.account !== account) continue;
        const key = `${l.item ?? ''}\u0000${(l.batch as string) || ''}`;
        add(sums, key, move(off, key, Number(l.quantity ?? 0)));
      }
    };
    if (!split.length && !corrected.length && !inCost && !onGoods) {
      await asTheyAre();
      continue;
    }
    const invoice = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    const lines = await receiptLineDiscounts(invoice);
    // Issue 287: a discount and a VAT that are equal post no split, and VAT
    // on issued units goes to their accounts.
    if (
      !split.length &&
      !corrected.length &&
      !onGoods &&
      !lines.some((l) => l.raised)
    ) {
      await asTheyAre();
      continue;
    }
    for (const line of lines) {
      const batch = (invoice.items?.[line.index]?.batch as string) || '';
      const key = `${line.item}\u0000${batch}`;
      const count = Math.abs(line.quantity);
      move(off, key, count);
      add(sums, key, { discount: line.discount, units: count });
    }
  }
  for (const [key, at] of sums)
    if (at.units) out.set(key, at.discount.div(String(at.units)));
  return out;
}

/**
 * Issue 343: what `receiptDiscountPerUnit` reads: a receipt's one bill, as
 * before; or, when several had posted by `before`, all of those and their
 * debit notes (`notes`: which rows are notes), in the order they posted. None
 * by then: the first one, though it posted later, as with one bill.
 */
async function severalBills(
  fyo: Fyo,
  bills: Record<string, unknown>[],
  before?: string
): Promise<{ bills: Record<string, unknown>[]; notes: Set<string> }> {
  const none = new Set<string>();
  if (bills.length < 2) return { bills, notes: none };
  const nameOf = (x: Record<string, unknown>) => String(x.name);
  const notes = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name'],
    filters: {
      returnAgainst: ['in', bills.map(nameOf)],
      submitted: true,
      cancelled: false,
    },
  })) as Record<string, unknown>[];
  const times = await postedAt(fyo, [...bills, ...notes].map(nameOf));
  const at = (x: Record<string, unknown>) => times.get(nameOf(x)) ?? '';
  const inOrder = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0;
  const known = (x: Record<string, unknown>) => !before || at(x) < before;
  const sorted = [...bills].sort(inOrder);
  if (sorted.filter(known).length < 2)
    return { bills: sorted.slice(0, 1), notes: none };
  // Without a note between them, each is for units of its own: added up.
  return {
    bills: [...bills, ...notes].filter(known).sort(inOrder),
    notes: new Set(notes.filter(known).map(nameOf)),
  };
}

/**
 * A posted invoice keeps the split it posted: what its value-only stock
 * entries hold is the part in stock. One posted before issue 221 (no such
 * entry and no cost-of-sales or stock row of its own) has none.
 */
async function storedSplit(
  fyo: Fyo,
  /** The invoice, or the correction that posted its split. */
  doc: { schemaName: string; name: string; date?: unknown },
  parts: ReceiptDiscountPart[],
  keyOf: (item: string, location: string, batch: string) => string,
  /** The invoice's receipt: its replay says what went back (S3). */
  receipt?: string,
  /** The invoice itself; none for a correction. */
  bill?: Invoice,
  /** Issue 330: its parts that are read already. */
  apart: ReceiptDiscountPart[] = [],
  /** Issue 379: units of each line at its own price, which are billed first. */
  atOwn = new Map<number, number>(),
  /** Issue 421: the lines of which `atOwn` has all units that came. */
  told = new Map<number, number>()
): Promise<ReceiptDiscountPart[]> {
  // Issue 287: when it adds VAT to its goods.
  const raising = parts.some((p) => p.raised) ? bill : undefined;
  const settings = fyo.singles.InventorySettings;
  const accounts = [
    settings?.stockInHand as string,
    settings?.costOfGoodsSold as string,
  ].filter(Boolean);
  const split = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name,
      account: ['in', accounts.length ? accounts : ['']],
    },
  })) as unknown[];
  const own = bill
    ? await ownSplitPosted(bill, receivedNotBilledAccount(fyo)!)
    : null;
  const inOthers = raising ? own : null;
  // Issue 302: what went to accounts its units were issued to.
  const issued =
    inOthers?.issued ??
    (!bill
      ? await issuedByEntry(fyo, doc.name, accounts)
      : discountOnGoods(bill)
      ? own!.issued
      : []);
  if (
    !split.length &&
    !issued.length &&
    !parts.some((p) => p.even) &&
    // Issue 343: all of it is on 3389, against what a debit note left there.
    !(bill && (await billedAgainBy(bill)))
  )
    return [];
  const apartAt = new Set(
    apart.map((p) => placeKey(p.item, p.location, p.batch))
  );
  const entries = (
    (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
      fields: ['item', 'location', 'batch', 'value', 'lots'],
      filters: {
        referenceType: doc.schemaName,
        referenceName: doc.name,
      },
    })) as Record<string, unknown>[]
  ).filter(
    (e) =>
      // Issue 358: those say what it moved between the lines' goods.
      !isSwap(parseLots(e.lots)) &&
      !apartAt.has(
        placeKey(String(e.item), String(e.location), (e.batch as string) || '')
      )
  );
  // Issue 221 S3: what it credited to the cost of goods sold; the rest of
  // a line's discount off neither stock nor sales stayed on 3389 (back).
  let toSales = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceType: doc.schemaName,
        referenceName: doc.name,
        account: settings?.costOfGoodsSold as string,
        reverted: false,
      },
    })) as Record<string, unknown>[]
  ).reduce(
    (a, r) =>
      a
        .add(fyo.pesa(String(r.credit ?? 0)))
        .sub(fyo.pesa(String(r.debit ?? 0))),
    own?.swapped ?? fyo.pesa(0)
  );
  // Issue 287: by its sign too, so a line that raises the goods and one that
  // lowers them don't read each other's.
  const side = (m: Money) => (m.isZero() ? '0' : m.isNegative() ? '-' : '+');
  const held = new Map<string, { value: Money; units: number }>();
  const lotOf = (e: Record<string, unknown>) =>
    (JSON.parse(String(e.lots ?? '[]')) as { source: string }[])[0]?.source;
  const madeLots = await inGoodsMade(fyo, entries.map(lotOf));
  const onMade = entries.filter((e) => madeLots.has(lotOf(e)));
  const made = onMade.map((e) => ({
    item: String(e.item),
    location: String(e.location),
    batch: (e.batch as string) || '',
    lot: lotOf(e),
    left: (JSON.parse(String(e.lots ?? '[]')) as { quantity: number }[]).reduce(
      (a, l) => a + l.quantity,
      0
    ),
    amount: fyo.pesa(String(e.value ?? 0)).neg(),
  }));
  const goods = entries.filter((e) => !onMade.includes(e));
  // Issue 287: with VAT added, all it put on its goods but the stock.
  if (inOthers)
    toSales = goods.reduce(
      (a, e) => a.add(fyo.pesa(String(e.value ?? 0))),
      inOthers.total.neg()
    );
  else {
    for (const x of issued) toSales = toSales.sub(x.amount);
    for (const x of made) toSales = toSales.add(x.amount);
  }
  // Issue 330: less what the parts read already have.
  for (const p of apart) {
    toSales = toSales.sub(inOthers ? p.discount : p.sold);
    for (const x of p.issued ?? []) {
      if (!inOthers) toSales = toSales.add(x.amount);
      const same = issued.find(
        (y) =>
          y.account === x.account &&
          (y.costCenter || null) === (x.costCenter || null) &&
          (y.project || null) === (x.project || null)
      );
      // Those are signed as a debit.
      if (same) same.amount = same.amount.add(x.amount);
    }
  }
  const moved: ReceiptDiscountPart[] = [];
  const byLine = readByLine(fyo, goods, parts);
  moved.push(...byLine.others);
  for (const e of goods) {
    if (byLine.read.has(e)) continue;
    const value = fyo.pesa(String(e.value ?? 0)).neg();
    const key =
      side(value) +
      keyOf(String(e.item), String(e.location), (e.batch as string) || '');
    const lots = JSON.parse(String(e.lots ?? '[]')) as { quantity: number }[];
    const lot = lotOf(e);
    if (
      receipt &&
      lot !== `${ModelNameEnum.PurchaseReceipt}:${String(receipt)}`
    ) {
      // Units moved before the bill: a part of their own, as drafted.
      const n = lots.reduce((a, l) => a + l.quantity, 0);
      const from = parts.find(
        (p) =>
          p.item === String(e.item) &&
          p.batch === ((e.batch as string) || '') &&
          side(p.discount) === side(value) &&
          p.units >= n
      );
      if (from)
        moved.push(moveOut(from, String(e.location), String(lot), n, value));
      continue;
    }
    const at = held.get(key) ?? { value: fyo.pesa(0), units: 0 };
    at.value = at.value.add(value);
    at.units += lots.reduce((a, l) => a + l.quantity, 0);
    held.set(key, at);
  }
  for (const p of parts) {
    if (byLine.lines.has(p.row)) continue;
    const at = held.get(side(p.discount) + keyOf(p.item, p.location, p.batch));
    if (at) {
      p.inStock = at.value.abs().lt(p.discount.abs()) ? at.value : p.discount;
      p.left = Math.min(p.units, at.units);
      at.value = at.value.sub(p.inStock);
      at.units -= p.left;
    }
  }
  // Verifier v38 S2-1, v39: an invoice posted under issue 221 S3 left on
  // 3389, per line, the discount on units it billed beyond what the
  // receipt held, worked out by its draft from what was posted before it
  // and dated on or before it: worked out again so (postedAt), not by
  // handing its cost-of-goods-sold credit out to the parts in order. An
  // older invoice (its credit doesn't match) is read as before.
  // With one part or none left over after stock, the credit says it all.
  const open = parts.filter((p) => !p.discount.sub(p.inStock).isZero());
  if (
    receipt &&
    open.length > 1 &&
    doc.schemaName === ModelNameEnum.PurchaseInvoice
  ) {
    const at = (await postedAt(fyo, [doc.name])).get(doc.name);
    const day =
      storedCalendarDate(doc.date as Date | string) ??
      String(doc.date ?? '').slice(0, 10);
    // Issue 324: by all that was entered, or by its day as before that.
    for (const upTo of at ? [EVERY_DAY, day] : [day]) {
      const billing = at
        ? await receiptBilling(
            fyo,
            receipt,
            upTo,
            { schemaName: doc.schemaName, name: doc.name },
            undefined,
            at
          )
        : new Map<string, ReceiptBilling>();
      const beyond = new Map<number, number>();
      const kept = new Map<number, { units: number; off: Money }>();
      const billed = billInTurn(
        fyo,
        linesOf(parts, billing, bill),
        atOwn,
        told
      );
      for (const p of parts) {
        const now = billed.get(p.index);
        beyond.set(p.index, now?.beyond ?? 0);
        if (now?.noted) kept.set(p.index, { units: now.noted, off: now.off });
      }
      const decimals = decimalsOf(fyo);
      const backs = parts.map((p) => {
        const at = kept.get(p.index);
        const noted = at ? Math.min(at.units, p.units) : 0;
        const off = at ? shareOff(fyo, at.off, noted, at.units) : fyo.pesa(0);
        if (at) {
          at.units = units(at.units - noted);
          at.off = at.off.sub(off);
        }
        const gone = Math.min(beyond.get(p.index) ?? 0, p.units - p.left);
        if (!(gone > 0)) return off;
        beyond.set(p.index, (beyond.get(p.index) ?? 0) - gone);
        return p.left + gone >= p.units && !noted
          ? p.discount.sub(p.inStock)
          : roundHalfAwayFromZero(
              p.discount.mul(String(gone)).div(String(p.units)),
              decimals
            ).add(off);
      });
      const sold = parts.reduce(
        (a, p, i) => a.add(p.discount.sub(p.inStock).sub(backs[i])),
        fyo.pesa(0)
      );
      if (sold.sub(toSales).abs().lte(parts.length)) {
        parts.forEach((p, i) => {
          p.back = backs[i];
          p.sold = p.discount.sub(p.inStock).sub(p.back);
        });
        return done();
      }
    }
  }
  for (const p of parts) {
    const rest = p.discount.sub(p.inStock);
    p.sold = within(rest, toSales);
    toSales = toSales.sub(p.sold);
    p.back = rest.sub(p.sold);
  }
  return done();

  // Issues 287, 302: with the units moved before the bill, the accounts, and
  // the goods made of its units.
  function done(): ReceiptDiscountPart[] {
    const out = [...parts.filter((p) => p.units), ...moved];
    handOut(
      out.map((p) => ({ p, item: p.item, rest: p.sold })),
      issued.map((x) => ({ ...x, amount: x.amount.neg() })),
      made,
      madeLots
    );
    return out;
  }
}

/**
 * Issue 302: gives each part of a posted split what it has on the accounts
 * and on the goods made: to one whose item went into those goods, first.
 */
export function handOut(
  to: {
    p: { issued?: IssuedAmount[]; made?: MadeAmount[] };
    item: string;
    rest: Money;
  }[],
  issued: IssuedAmount[],
  made: MadeAmount[],
  madeLots: Map<string, Set<string>>
): void {
  for (const x of made)
    for (const own of [true, false])
      for (const t of to) {
        if (own && !madeLots.get(x.lot)?.has(t.item)) continue;
        const amount = within(t.rest, x.amount);
        if (amount.isZero()) continue;
        x.amount = x.amount.sub(amount);
        t.rest = t.rest.sub(amount);
        (t.p.made ??= []).push({ ...x, amount });
      }
  for (const t of to)
    for (const x of issued) {
      const amount = within(t.rest, x.amount);
      if (amount.isZero()) continue;
      x.amount = x.amount.sub(amount);
      t.rest = t.rest.sub(amount);
      (t.p.issued ??= []).push({ ...x, amount });
    }
}

/**
 * Issue 302: whether a posted bill's discount went where its goods were. One
 * posted before that has all of it for goods that had left on the cost of
 * goods sold.
 */
export const discountOnGoods = (bill: Doc): boolean =>
  bill.get('discountPostedTo') === 'Goods';

/** What a correcting entry put on accounts units were issued to: a debit. */
async function issuedByEntry(
  fyo: Fyo,
  name: string,
  /** The stock's and the cost of goods sold. */
  known: string[]
): Promise<IssuedAmount[]> {
  const not = new Set([...known, receivedNotBilledAccount(fyo)]);
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit', 'costCenter', 'project'],
      filters: {
        referenceType: ModelNameEnum.JournalEntry,
        referenceName: name,
        reverted: false,
      },
    })) as Record<string, string | null>[]
  )
    .filter((r) => !not.has(r.account))
    .map((r) => ({
      account: String(r.account),
      costCenter: r.costCenter || null,
      project: r.project || null,
      amount: fyo
        .pesa(String(r.debit ?? 0))
        .sub(fyo.pesa(String(r.credit ?? 0))),
    }));
}

/**
 * Issue 221: the value-only stock entries of a split, one per place with
 * units still in stock (quantity 0, value −h on the receipt lot's last u
 * units: Valuer.lower), dated and referenced as `doc`, the invoice or its
 * correction. Written through fyo; `created` is left to the insert, so the
 * order puts each after the rows of its day posted before it (tz1, 184).
 */
export async function writeDiscountStock(
  doc: Doc,
  parts: ReceiptDiscountPart[]
): Promise<void> {
  await writeMadeStock(doc, parts, (m) => m.neg());
  for (const p of parts) {
    const rows: PlacedAmount[] = p.fill ? [p.fill] : [];
    const amount = p.fill ? p.inStock.sub(p.fill.amount) : p.inStock;
    // Issue 287: one of 0 still says which units were billed.
    if (p.left && (!amount.isZero() || p.even))
      rows.push(...(p.placed ?? [{ units: p.left, amount }]));
    for (const r of rows)
      await doc.fyo.doc
        .getNewDoc(ModelNameEnum.StockLedgerEntry, {
          date: doc.date,
          item: p.item,
          location: p.location,
          batch: p.batch || null,
          serialNumber: null,
          quantity: 0,
          rate: doc.fyo.pesa(0),
          value: r.amount.neg(),
          lots: JSON.stringify([lotPartOf(p, r)]),
          referenceType: doc.schemaName,
          referenceName: doc.name,
        } as DocValueMap)
        .sync();
  }
}

/** Which units a row of a bill's stock entry is for. */
function lotPartOf(p: ReceiptDiscountPart, r: PlacedAmount): LotPart {
  const source = p.lot ?? `${ModelNameEnum.PurchaseReceipt}:${p.receipt}`;
  const mark = {
    ...(p.byPrice ? { byPrice: p.byPrice } : {}),
    ...(p.vatByLine ? { vatByLine: p.vatByLine } : {}),
  };
  if (!p.placed) return { source, quantity: r.units, ...mark };
  const there = r.at ? units(r.at.reduce((a, x) => a + x.units, 0)) : r.units;
  return {
    source,
    quantity: there,
    ...(r.at ? { at: r.at } : {}),
    ...(there === r.units ? {} : { billed: r.units }),
    ...(p.swap ? { swap: p.swap } : { line: p.row }),
    ...mark,
  };
}

/**
 * Issue 302: the value-only entries on goods in stock made of the units.
 * `signed`: a bill takes the amount off them, a debit note puts it on.
 */
export async function writeMadeStock(
  doc: Doc,
  parts: { made?: MadeAmount[]; swap?: SwapMark }[],
  signed: (amount: Money) => Money
): Promise<void> {
  const byLot = new Map<string, MadeAmount>();
  const swap = parts.find((p) => p.swap)?.swap;
  for (const x of parts.flatMap((p) => p.made ?? [])) {
    const k = JSON.stringify([x.item, x.location, x.batch, x.lot]);
    const at = byLot.get(k);
    byLot.set(k, at ? { ...at, amount: at.amount.add(x.amount) } : x);
  }
  for (const x of byLot.values()) {
    if (x.amount.isZero()) continue;
    await doc.fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: x.item,
        location: x.location,
        batch: x.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: doc.fyo.pesa(0),
        value: signed(x.amount),
        lots: JSON.stringify([
          { source: x.lot, quantity: x.left, ...(swap ? { swap } : {}) },
        ]),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      } as DocValueMap)
      .sync();
  }
}

/** Its value-only stock entries go with a cancelled `doc`. */
export async function removeDiscountStock(doc: Doc): Promise<void> {
  await doc.fyo.db.deleteAll(ModelNameEnum.StockLedgerEntry, {
    referenceType: doc.schemaName,
    referenceName: doc.name!,
  });
}

/**
 * Issue 302: an older Pacioli has no `discountPostedTo`, and drops the column
 * when it opens a file. The rows still say which bills the new rule posted:
 * a discount on the lot of moved goods or of goods made, or on an account
 * that goods were issued to. The old rule wrote neither. Marks those again;
 * no figure and no ledger row changes. Returns the bills marked.
 */
export async function restoreDiscountOnGoods(fyo: Fyo): Promise<string[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const { PurchaseInvoice, PurchaseInvoiceItem, TaxSummary } = ModelNameEnum;
  const empty = new Map(
    (
      (await fyo.db.getAllRaw(PurchaseInvoice, {
        fields: ['name', 'account', 'returnAgainst', 'backReference'],
        filters: {
          submitted: true,
          discountPostedTo: null,
        },
      })) as Record<string, string | null>[]
    )
      .filter((r) => r.backReference && !r.returnAgainst)
      .map((r) => [r.name!, r])
  );
  if (!empty.size) return [];
  const found = new Set<string>();
  const ofBills = { referenceType: PurchaseInvoice };
  const movement = `${ModelNameEnum.StockMovement}:`;
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['referenceName', 'lots'],
    filters: ofBills,
  })) as { referenceName: string; lots?: string | null }[])
    if (
      empty.has(e.referenceName) &&
      (JSON.parse(e.lots || '[]') as { source: string }[]).some((l) =>
        l.source?.startsWith(movement)
      )
    )
      found.add(e.referenceName);

  const settings = fyo.singles.InventorySettings;
  const not = new Set<unknown>([
    account,
    settings?.stockInHand,
    settings?.costOfGoodsSold,
  ]);
  const usedOn = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['account'],
        filters: { referenceType: ModelNameEnum.StockMovement },
      })) as { account: string }[]
    )
      .map((r) => r.account)
      .filter((a) => !not.has(a))
  );
  if (usedOn.size) {
    // Accounts of its own lines and taxes say nothing.
    const own = new Set<string>();
    for (const schemaName of [PurchaseInvoiceItem, TaxSummary])
      for (const r of (await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', 'account'],
        filters: {
          parentSchemaName: PurchaseInvoice,
          account: ['in', [...usedOn]],
        },
      })) as { parent: string; account: string }[])
        own.add(JSON.stringify([r.parent, r.account]));
    for (const r of (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['referenceName', 'account'],
        filters: { ...ofBills, account: ['in', [...usedOn]] },
      }
    )) as { referenceName: string; account: string }[]) {
      const bill = empty.get(r.referenceName);
      if (!bill || bill.account === r.account) continue;
      if (!own.has(JSON.stringify([r.referenceName, r.account])))
        found.add(r.referenceName);
    }
  }
  // Such rows can come from VAT in the cost alone, or in one amount with the
  // discount: a line like that is read by its rows, marked or not.
  const names: string[] = [];
  for (const name of [...found].sort()) {
    const bill = (await fyo.doc.getDoc(PurchaseInvoice, name)) as Invoice;
    const lines = await receiptLineDiscounts(bill);
    if (lines.some((l) => !l.raised && !l.discount.isZero())) names.push(name);
  }
  if (names.length)
    await withDbTransaction(fyo, async () => {
      for (const name of names) {
        await fyo.db.update(PurchaseInvoice, {
          name,
          discountPostedTo: 'Goods',
        });
        // Read above, so kept in memory without the mark.
        fyo.doc.removeFromCache(PurchaseInvoice, name);
      }
    });
  return names;
}
