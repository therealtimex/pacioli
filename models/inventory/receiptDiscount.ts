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
 */
import type { Fyo } from 'fyo';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { ModelNameEnum } from 'models/types';
import { decimalsOf, receiptLotsLeft } from './valuation';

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
  /** beforeDiscount − posted. */
  discount: Money;
}

/** The account goods received not yet invoiced go to, or null. */
export const receivedNotBilledAccount = (fyo: Fyo): string | null =>
  (fyo.singles.InventorySettings?.stockReceivedButNotBilled as string) || null;

export async function receiptLineDiscounts(
  invoice: Invoice
): Promise<ReceiptLineDiscount[]> {
  const fyo = invoice.fyo;
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo) || !invoice.enableDiscounting) {
    return [];
  }
  await invoice.loadTaxBase();
  const posted = invoice.getPostedLineAmounts();
  // As the posting has them (PurchaseInvoice.getPosting).
  const fx = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
  const decimals = decimalsOf(fyo);
  const rate = invoice.exchangeRate || 1;
  const base = (m: Money) => roundHalfAwayFromZero(m.mul(rate), decimals);
  const out: ReceiptLineDiscount[] = [];
  for (const [index, item] of (invoice.items ?? []).entries()) {
    if (item.account !== account) continue;
    const zero = fyo.pesa(0);
    const before = base((item.rate ?? zero).mul(String(item.quantity ?? 0)));
    const line = fx?.lines[index] ?? base(posted.lines[index] ?? zero);
    const discount = before.sub(line);
    if (discount.isZero()) continue;
    out.push({
      index,
      row: String(item.name ?? ''),
      item: String(item.item ?? ''),
      quantity: Number(item.quantity ?? 0),
      beforeDiscount: before,
      posted: line,
      discount,
    });
  }
  return out;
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
 *   invoice took.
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
}

/** The receipt `invoice` was made from, if it is posted and not a return. */
async function receiptOf(invoice: Invoice): Promise<string | null> {
  const name = invoice.backReference as string | undefined;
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
  invoice: Invoice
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
    const batch = (invoiceLine?.batch as string | undefined) ?? '';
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
      });
    });
  }
  if (!parts.length) return [];

  if (invoice.submitted || invoice.cancelled) {
    return storedSplit(invoice, parts, keyOf);
  }

  const items = [...new Set(parts.map((p) => p.item))];
  const left = new Map(
    (
      await receiptLotsLeft(
        fyo,
        items,
        `${ModelNameEnum.PurchaseReceipt}:${receipt}`
      )
    ).map((x) => [keyOf(x.item, x.location, x.batch), x.left])
  );
  for (const p of parts) {
    const key = keyOf(p.item, p.location, p.batch);
    const there = Math.max(0, left.get(key) ?? 0);
    p.left = Math.min(p.units, there);
    left.set(key, there - p.left);
    p.inStock = p.left
      ? round(p.discount.mul(String(p.left)).div(String(p.units)))
      : zero;
    p.sold = p.discount.sub(p.inStock);
  }
  return parts;
}

/**
 * A posted invoice keeps the split it posted: what its value-only stock
 * entries hold is the part in stock. One posted before issue 221 (no such
 * entry and no cost-of-sales or stock row of its own) has none.
 */
async function storedSplit(
  invoice: Invoice,
  parts: ReceiptDiscountPart[],
  keyOf: (item: string, location: string, batch: string) => string
): Promise<ReceiptDiscountPart[]> {
  const fyo = invoice.fyo;
  const settings = fyo.singles.InventorySettings;
  const accounts = [
    settings?.stockInHand as string,
    settings?.costOfGoodsSold as string,
  ].filter(Boolean);
  const split = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: {
      referenceType: invoice.schemaName,
      referenceName: invoice.name!,
      account: ['in', accounts.length ? accounts : ['']],
    },
  })) as unknown[];
  if (!split.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'value', 'lots'],
    filters: {
      referenceType: invoice.schemaName,
      referenceName: invoice.name!,
    },
  })) as Record<string, unknown>[];
  const held = new Map<string, { value: Money; units: number }>();
  for (const e of entries) {
    const key = keyOf(
      String(e.item),
      String(e.location),
      (e.batch as string) || ''
    );
    const lots = JSON.parse(String(e.lots ?? '[]')) as { quantity: number }[];
    const at = held.get(key) ?? { value: fyo.pesa(0), units: 0 };
    at.value = at.value.add(fyo.pesa(String(e.value ?? 0)).neg());
    at.units += lots.reduce((a, l) => a + l.quantity, 0);
    held.set(key, at);
  }
  for (const p of parts) {
    const at = held.get(keyOf(p.item, p.location, p.batch));
    if (!at) continue;
    p.inStock = at.value.abs().lt(p.discount.abs()) ? at.value : p.discount;
    p.left = Math.min(p.units, at.units);
    at.value = at.value.sub(p.inStock);
    at.units -= p.left;
    p.sold = p.discount.sub(p.inStock);
  }
  return parts;
}
