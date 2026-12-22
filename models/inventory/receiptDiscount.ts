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
import { toBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import { vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { ModelNameEnum } from 'models/types';
import { decimalsOf, receiptLotsLeft, receiptRatesOf } from './valuation';
import { postedAt, receiptBilling } from './receiptBilling';
import type { ReceiptBilling } from './receiptBilling';
import { shareGone, unitsGone } from './receiptUnits';
import type { IssuedAmount } from './receiptUnits';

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
   * Issue 287: what stays on the account for the goods, over all lines of the
   * same item and batch, as the receipt came in at a price that is neither
   * this one with its VAT nor without it. Signed: more than nothing when the
   * bill is dearer. Only with VAT in the cost.
   */
  open?: { receipt: string; amount: Money };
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
  const fyo = invoice.fyo;
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const inCost = await vatInCostOf(invoice);
  if (!invoice.enableDiscounting && !inCost) return [];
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
    const before = invoice.enableDiscounting
      ? base((item.rate ?? zero).mul(String(item.quantity ?? 0)))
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
  if (inCost) await raiseByVat(invoice, account, out);
  return out;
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
  const raise = (line: ReceiptLineDiscount) => {
    line.raised = true;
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
      if (!line.vat.isZero() && same.some((b) => b.raised)) raise(line);
    }
    return;
  }
  const receipt = await receiptOf(invoice);
  if (!receipt) return;
  const rates = await receiptRatesOf(fyo, receipt);
  const decimals = decimalsOf(fyo);
  const unit = fyo.pesa(1).div(String(10 ** decimals));
  const zero = fyo.pesa(0);
  const keyOf = (index: number) =>
    `${String(invoice.items?.[index]?.item ?? '')}\u0000${batchOf(
      invoice,
      index
    )}`;
  const byIndex = new Map(lines.map((l) => [l.index, l]));
  await invoice.loadTaxBase();
  const base = (m: Money) => toBooks(m, invoice.exchangeRate || 1, decimals);
  for (const key of new Set(lines.map((l) => keyOf(l.index)))) {
    const at = rates.get(key);
    // Every line of the goods, those without VAT or discount too.
    const mine = (invoice.items ?? [])
      .map((item, index) => ({ item, index }))
      .filter((x) => x.item.account === account && keyOf(x.index) === key);
    const vat = mine.reduce(
      (a, x) => a.add(byIndex.get(x.index)?.vat ?? zero),
      zero
    );
    if (!at || vat.isZero()) continue;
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
    if (isNear(amount)) continue;
    const raises = isNear(amount.sub(vat));
    for (const x of mine) {
      const line = byIndex.get(x.index);
      if (!line) continue;
      if (!raises) line.open = { receipt, amount };
      else if (!line.vat.isZero()) raise(line);
    }
  }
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
 *   receipt has one (draftInvoiceFromStockTransfer refuses a second). If two
 *   are ever allowed, each would put its discount or VAT on the same units.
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
  /** Issue 287: of `sold`, what goes to accounts its units were issued to. */
  issued?: IssuedAmount[];
  /** Issue 287: of the units in `sold`, those used in production. */
  made?: number;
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

export async function receiptDiscountParts(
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
  if (!lines.length) return [];
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['item', 'location', 'batch', 'quantity', 'idx'],
    filters: { parent: receipt },
    orderBy: 'idx',
    order: 'asc',
  })) as Record<string, unknown>[];
  const decimals = decimalsOf(fyo);
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const zero = fyo.pesa(0);
  const keyOf = (item: string, location: string, batch: string) =>
    `${item}\u0000${location}\u0000${batch}`;

  // How much of each receipt row earlier lines of this invoice billed.
  const billed = rows.map(() => 0);
  const parts: ReceiptDiscountPart[] = [];
  for (const line of lines) {
    const invoiceLine = invoice.items?.[line.index];
    const batch = invoiceLine?.batch ?? '';
    const whole = Math.abs(line.quantity);
    if (!whole) continue;
    let rest = whole;
    const mine: { location: string; batch: string; units: number }[] = [];
    rows.forEach((r, i) => {
      if (rest <= 0 || String(r.item) !== line.item) return;
      const rBatch = (r.batch as string) || '';
      if (batch && rBatch !== batch) return;
      const free = Number(r.quantity ?? 0) - billed[i];
      if (free <= 0) return;
      const take = Math.min(rest, free);
      billed[i] += take;
      rest -= take;
      const at = mine.find(
        (m) => m.location === String(r.location) && m.batch === rBatch
      );
      if (at) at.units += take;
      else
        mine.push({ location: String(r.location), batch: rBatch, units: take });
    });
    // Units the receipt doesn't have (billed more than received) go with
    // its last place: their discount is a price difference there too.
    if (rest > 0 && mine.length) mine[mine.length - 1].units += rest;
    let given = zero;
    mine.forEach((m, j) => {
      const d =
        j === mine.length - 1
          ? line.discount.sub(given)
          : round(line.discount.mul(String(m.units)).div(String(whole)));
      given = given.add(d);
      parts.push({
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
        ...(line.raised && line.discount.isZero() ? { even: true } : {}),
      });
    });
  }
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

  if (opts.storedIn) return storedSplit(fyo, opts.storedIn, parts, keyOf);
  if (!opts.asOf && (invoice.submitted || invoice.cancelled)) {
    return storedSplit(
      fyo,
      {
        schemaName: invoice.schemaName,
        name: invoice.name!,
        date: invoice.date,
      },
      parts,
      keyOf,
      receipt,
      parts.some((p) => p.raised) ? invoice : undefined
    );
  }

  const items = [...new Set(parts.map((p) => p.item))];
  const left = new Map(
    (
      await receiptLotsLeft(
        fyo,
        items,
        `${ModelNameEnum.PurchaseReceipt}:${receipt}`,
        opts.asOf
      )
    ).map((x) => [keyOf(x.item, x.location, x.batch), x.left])
  );
  // Issue 221 S3: units each line bills beyond the receipt's unbilled
  // units at the invoice's date (returns took them back before it).
  const beyond = new Map<number, number>();
  if (!opts.asOf) {
    const day =
      storedCalendarDate(invoice.date as Date | string) ??
      String(invoice.date ?? '').slice(0, 10);
    const billing = await receiptBilling(fyo, receipt, day, {
      schemaName: invoice.schemaName,
      name: invoice.name,
    });
    for (const line of lines) {
      const batch = (invoice.items?.[line.index]?.batch as string) || '';
      const s = billing.get(`${line.item}\u0000${batch}`);
      if (!s) continue;
      const q = Math.abs(line.quantity);
      const taken = Math.min(q, Math.max(0, s.unbilled));
      s.unbilled -= taken;
      if (q > taken) beyond.set(line.index, q - taken);
    }
  }
  // Issue 287: VAT follows the units that left the receipt's lot.
  const follow = parts.some((p) => p.raised)
    ? await unitsGone(fyo, receipt, items, opts.asOf)
    : null;
  const moved: ReceiptDiscountPart[] = [];
  for (const p of parts) {
    const key = keyOf(p.item, p.location, p.batch);
    const there = Math.max(0, left.get(key) ?? 0);
    p.left = Math.min(p.units, there);
    left.set(key, there - p.left);
    const gone = Math.min(beyond.get(p.index) ?? 0, p.units - p.left);
    for (const x of (p.raised && follow?.moved) || []) {
      if (x.key !== `${p.item}\u0000${p.batch}`) continue;
      const take = Math.min(x.left, units(p.units - p.left - gone));
      if (!(take > 0)) continue;
      x.left = units(x.left - take);
      moved.push(
        moveOut(
          p,
          x.location,
          x.lot,
          take,
          take >= p.units
            ? p.discount
            : round(p.discount.mul(String(take)).div(String(p.units)))
        )
      );
    }
    if (!p.units) continue;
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
    if (p.raised && follow) {
      const { issued, made } = shareGone(
        fyo,
        follow,
        `${p.item}\u0000${p.batch}`,
        units(p.units - p.left - Math.max(0, gone)),
        p.sold
      );
      if (issued.length) p.issued = issued;
      if (made) p.made = made;
    }
  }
  return [...parts.filter((p) => p.units), ...moved];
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
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name!,
      reverted: false,
    },
  })) as Record<string, unknown>[]) {
    const k = String(r.account);
    rows.set(
      k,
      (rows.get(k) ?? zero)
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0)))
    );
  }
  const less = (k: string) => (rows.get(k) ?? zero).sub(own.get(k) ?? zero);
  const issued = [...rows.keys()].flatMap((k) => {
    if (k === account || others.has(k)) return [];
    const amount = less(k);
    // Under one unit of the currency per line: the lines' rounding.
    return amount.abs().float * 10 ** decimals < (doc.items ?? []).length
      ? []
      : [{ account: k, amount }];
  });
  // On the cost of goods sold, besides lines of its own there.
  const sold = less(String(settings?.costOfGoodsSold));
  return { total: less(account).neg(), issued, sold };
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
 */
export async function receiptDiscountPerUnit(
  fyo: Fyo,
  receipt: string,
  upTo: string
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!receivedNotBilledAccount(fyo) || !isVietnamCompany(fyo)) return out;
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'returnAgainst', 'vatPostedTo'],
    filters: { backReference: receipt, submitted: true, cancelled: false },
  })) as Record<string, unknown>[];
  const settings = fyo.singles.InventorySettings;
  const splitAccounts = [
    settings?.stockInHand as string,
    settings?.costOfGoodsSold as string,
  ].filter(Boolean);
  const sums = new Map<string, { discount: Money; units: number }>();
  for (const row of invoices) {
    if (row.returnAgainst) continue;
    const name = String(row.name);
    const day =
      storedCalendarDate(row.date as Date | string) ??
      String(row.date ?? '').slice(0, 10);
    if (day > upTo) continue;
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
    if (!split.length && !corrected.length && !inCost) continue;
    const invoice = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    const lines = await receiptLineDiscounts(invoice);
    // Issue 287: a discount and a VAT that are equal post no split, and VAT
    // on issued units goes to their accounts.
    if (!split.length && !corrected.length && !lines.some((l) => l.raised))
      continue;
    for (const line of lines) {
      const batch = (invoice.items?.[line.index]?.batch as string) || '';
      const key = `${line.item}\u0000${batch}`;
      const at = sums.get(key) ?? { discount: fyo.pesa(0), units: 0 };
      at.discount = at.discount.add(line.discount);
      at.units += Math.abs(line.quantity);
      sums.set(key, at);
    }
  }
  for (const [key, at] of sums)
    if (at.units) out.set(key, at.discount.div(String(at.units)));
  return out;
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
  /** Issue 287: the invoice, when it adds VAT to its goods. */
  raising?: Invoice
): Promise<ReceiptDiscountPart[]> {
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
  const inOthers = raising
    ? await splitPosted(raising, receivedNotBilledAccount(fyo)!)
    : null;
  if (!split.length && !inOthers?.issued.length && !parts.some((p) => p.even))
    return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'value', 'lots'],
    filters: {
      referenceType: doc.schemaName,
      referenceName: doc.name,
    },
  })) as Record<string, unknown>[];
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
    fyo.pesa(0)
  );
  // Issue 287: by its sign too, so a line that raises the goods and one that
  // lowers them don't read each other's.
  const side = (m: Money) => (m.isZero() ? '0' : m.isNegative() ? '-' : '+');
  const held = new Map<string, { value: Money; units: number }>();
  // Issue 287: with VAT added, all it put on its goods but the stock.
  if (inOthers)
    toSales = entries.reduce(
      (a, e) => a.add(fyo.pesa(String(e.value ?? 0))),
      inOthers.total.neg()
    );
  const moved: ReceiptDiscountPart[] = [];
  for (const e of entries) {
    const value = fyo.pesa(String(e.value ?? 0)).neg();
    const key =
      side(value) +
      keyOf(String(e.item), String(e.location), (e.batch as string) || '');
    const lots = JSON.parse(String(e.lots ?? '[]')) as { quantity: number }[];
    const lot = (JSON.parse(String(e.lots ?? '[]')) as { source: string }[])[0]
      ?.source;
    if (
      raising &&
      lot !== `${ModelNameEnum.PurchaseReceipt}:${String(receipt)}`
    ) {
      // Units moved before the bill: a part of their own, as drafted.
      const n = lots.reduce((a, l) => a + l.quantity, 0);
      const from = parts.find(
        (p) =>
          p.raised &&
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
    const billing = at
      ? await receiptBilling(
          fyo,
          receipt,
          day,
          { schemaName: doc.schemaName, name: doc.name },
          undefined,
          at
        )
      : new Map<string, ReceiptBilling>();
    const beyond = new Map<number, number>();
    for (const p of parts) {
      if (beyond.has(p.index)) continue;
      // The line's units (its parts' over the places), as the draft.
      const q = parts
        .filter((x) => x.index === p.index)
        .reduce((a, x) => a + x.units, 0);
      const s = billing.get(`${p.item}\u0000${p.batch}`);
      const taken = s ? Math.min(q, Math.max(0, s.unbilled)) : q;
      if (s) s.unbilled -= taken;
      beyond.set(p.index, q - taken);
    }
    const decimals = decimalsOf(fyo);
    const backs = parts.map((p) => {
      const gone = Math.min(beyond.get(p.index) ?? 0, p.units - p.left);
      if (!(gone > 0)) return fyo.pesa(0);
      beyond.set(p.index, (beyond.get(p.index) ?? 0) - gone);
      return p.left + gone >= p.units
        ? p.discount.sub(p.inStock)
        : roundHalfAwayFromZero(
            p.discount.mul(String(gone)).div(String(p.units)),
            decimals
          );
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
  for (const p of parts) {
    const rest = p.discount.sub(p.inStock);
    p.sold = within(rest, toSales);
    toSales = toSales.sub(p.sold);
    p.back = rest.sub(p.sold);
  }
  return done();

  // Issue 287: with the units moved before the bill, and the accounts.
  function done(): ReceiptDiscountPart[] {
    if (!raising) return parts;
    const left = (inOthers?.issued ?? []).map((x) => ({
      account: x.account,
      amount: x.amount.neg(),
    }));
    const out = [...parts.filter((p) => p.units), ...moved];
    for (const p of out) {
      let rest = p.sold;
      for (const x of left) {
        const amount = within(rest, x.amount);
        if (!p.raised || amount.isZero()) continue;
        x.amount = x.amount.sub(amount);
        rest = rest.sub(amount);
        (p.issued ??= []).push({ account: x.account, amount });
      }
    }
    return out;
  }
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
  for (const p of parts) {
    // Issue 287: one of 0 still says which units were billed.
    if ((p.inStock.isZero() && !p.even) || !p.left) continue;
    await doc.fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: p.item,
        location: p.location,
        batch: p.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: doc.fyo.pesa(0),
        value: p.inStock.neg(),
        lots: JSON.stringify([
          {
            source: p.lot ?? `${ModelNameEnum.PurchaseReceipt}:${p.receipt}`,
            quantity: p.left,
          },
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
 * Issue 287 (core-dev S2-1): refuses cancelling a movement, a sale or a
 * return that a posted bill or debit note read to say where its goods were.
 * The bill added its VAT to them there. With the document cancelled, the VAT
 * would stay behind: on a lot that is gone, or on the account of an issue
 * that never was. A discount alone (issue 221) is not checked.
 */
export async function assertNoVatSplitReads(doc: Doc): Promise<void> {
  const { fyo } = doc;
  const cancelling = String(doc.name);
  if (!receivedNotBilledAccount(fyo) || !isVietnamCompany(fyo)) return;
  const live = { submitted: true, cancelled: false, vatPostedTo: 'Cost' };
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'backReference', 'returnAgainst'],
    filters: live,
  })) as Record<string, string | null>[];
  const bills = invoices.filter((i) => !i.returnAgainst && i.backReference);
  if (!bills.length) return;
  const items = [
    ...new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
          fields: ['item'],
          filters: { referenceType: doc.schemaName, referenceName: doc.name! },
        })) as { item: string }[]
      ).map((r) => r.item)
    ),
  ];
  if (!items.length) return;
  const names = invoices.map((i) => i.name!);
  const times = await postedAt(fyo, [...names, doc.name!]);
  const mine = times.get(doc.name!) ?? (await stockPostedAt(doc));
  const reading: string[] = [];
  for (const bill of bills) {
    const receipt = bill.backReference!;
    // The bill, and the notes against it, that posted after the document.
    const after = [
      bill,
      ...invoices.filter((n) => n.returnAgainst === bill.name),
    ].filter((i) => (times.get(i.name!) ?? '') > mine);
    if (!after.length || receipt === doc.name) continue;
    const invoice = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      bill.name!
    )) as Invoice;
    const raised = (await receiptLineDiscounts(invoice))
      .filter((l) => l.raised && items.includes(l.item))
      .map((l) => l.item);
    if (!raised.length) continue;
    const { documents } = await unitsGone(fyo, receipt, [...new Set(raised)]);
    if (documents.has(doc.name!))
      reading.push(...after.map((i) => i.name!).reverse());
  }
  if (!reading.length) return;
  const list = reading.join(', ');
  throw new ValidationError(
    `${cancelling} can't be cancelled while ${list} ${
      reading.length > 1 ? 'stand' : 'stands'
    }: the VAT on ${
      reading.length > 1 ? 'them' : 'it'
    } is part of the goods' cost, and it was put where ${cancelling} says the goods went. Cancel ${list} first${
      reading.length > 1 ? ', in that order' : ''
    }, then ${cancelling}. Then record ${
      reading.length > 1
        ? 'those that are still right again, the earliest first'
        : `${list} again, if it is still right`
    }.`
  );
}

/** When a document with no ledger row (a move) posted: its stock entries. */
async function stockPostedAt(doc: Doc): Promise<string> {
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['created'],
    filters: { referenceType: doc.schemaName, referenceName: doc.name! },
  })) as { created: string }[];
  return rows.map((r) => String(r.created)).sort()[0] ?? '';
}
