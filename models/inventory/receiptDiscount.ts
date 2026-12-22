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
import { toBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { ModelNameEnum } from 'models/types';
import { decimalsOf, receiptLotsLeft } from './valuation';
import { postedAt, receiptBilling } from './receiptBilling';
import type { ReceiptBilling } from './receiptBilling';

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
  const base = (m: Money) => toBooks(m, rate, decimals);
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
  /**
   * Issue 221 S3: the discount on units billed beyond what the receipt
   * still held after its returns (gone back to the supplier): it stays on
   * 3389 until the debit note takes them back at net.
   */
  back: Money;
}

/** The receipt `invoice` was made from, if it is posted and not a return. */
export async function receiptOf(invoice: Invoice): Promise<string | null> {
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
        back: zero,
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
      receipt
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
  for (const p of parts) {
    const key = keyOf(p.item, p.location, p.batch);
    const there = Math.max(0, left.get(key) ?? 0);
    p.left = Math.min(p.units, there);
    left.set(key, there - p.left);
    p.inStock = p.left
      ? round(p.discount.mul(String(p.left)).div(String(p.units)))
      : zero;
    const gone = Math.min(beyond.get(p.index) ?? 0, p.units - p.left);
    if (gone > 0) {
      beyond.set(p.index, (beyond.get(p.index) ?? 0) - gone);
      p.back =
        p.left + gone >= p.units
          ? p.discount.sub(p.inStock)
          : round(p.discount.mul(String(gone)).div(String(p.units)));
    }
    p.sold = p.discount.sub(p.inStock).sub(p.back);
  }
  return parts;
}

/**
 * Issue 221 (verdict v26 S1): per unit of each item and batch (key
 * `item\u0000batch`), the discount before tax that the receipt's posted
 * invoices dated on or before `upTo` took off the goods: those that split it
 * when they posted, and those posted before issue 221 that a posted
 * correction split. A moving-average receipt return goes back at the
 * receipt's rate less this, the price its debit note clears.
 */
export async function receiptDiscountPerUnit(
  fyo: Fyo,
  receipt: string,
  upTo: string
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  if (!receivedNotBilledAccount(fyo) || !isVietnamCompany(fyo)) return out;
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'returnAgainst'],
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
    if (!split.length && !corrected.length) continue;
    const invoice = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    for (const line of await receiptLineDiscounts(invoice)) {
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
  receipt?: string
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
  if (!split.length) return [];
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
  const open = parts.filter((p) => p.discount.sub(p.inStock).isPositive());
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
      return parts;
    }
  }
  for (const p of parts) {
    const rest = p.discount.sub(p.inStock);
    p.sold = toSales.lt(rest)
      ? toSales.isNegative()
        ? fyo.pesa(0)
        : toSales
      : rest;
    toSales = toSales.sub(p.sold);
    p.back = rest.sub(p.sold);
  }
  return parts;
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
    if (p.inStock.isZero() || !p.left) continue;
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
            source: `${ModelNameEnum.PurchaseReceipt}:${p.receipt}`,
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
