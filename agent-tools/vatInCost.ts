/**
 * Pacioli (issue 287, task wo1): what is said of a purchase invoice draft
 * whose VAT is part of the cost, in a company that can't deduct it
 * (models/baseModels/Invoice/vatInCost.ts posts it).
 *
 * - `amount`: the VAT that is in the cost.
 * - `left`: goods whose VAT, or a price difference, would stay on goods
 *   received not yet invoiced (3389), each with the way that clears it. Every
 *   way is run to the end in testVatInCostNote287.spec.ts. The bill adds its
 *   VAT only to goods of the receipt it was made from, at its price:
 *   - `price`: that receipt has another price than this bill, with or
 *     without its VAT: the difference stays;
 *   - `notTied`: the goods came in with receipts this bill wasn't made from
 *     (an order's bill, a typed one), at another price than the one with VAT;
 *   - `notReceived`: no receipt is known: it has to come in at the price with
 *     VAT, as one made from this bill does;
 *   - `billed` (issue 343): a receipt of these goods has a bill, and units
 *     that no bill is for now: they mustn't come in again;
 *   - `noted` (issue 343): the same for a receipt that was made from its bill:
 *     `units` that a debit note took off and that didn't go back. Such a
 *     receipt has the VAT in its price, so this bill clears them by itself;
 *   - `pricesAssumed` (issue 355): the receipt has these goods at several
 *     prices, and the bill fits them without its VAT and with it: taken as
 *     prices without VAT, and nothing stays;
 *   - `pricesOther` (issue 355): this bill shows that the receipt's prices
 *     include the VAT, and `bills`, posted before, were taken the other way;
 *   - `priceAgain` (issue 343): goods billed again after a debit note, at
 *     another price than their receipt: they keep their first price;
 *   - `toCome` (issue 421): `units` that the bill's receipt doesn't have.
 *     Received from this bill, nothing stays; on a receipt of their own,
 *     `amount` does. `receipts`: others of this supplier that have the goods
 *     and no bill, which they may have come in with.
 * - `selfOwed` (issue 351): the part that the company has to pay to the tax
 *   office itself. Also on the posted bill, less its debit notes: nothing
 *   else says it there.
 * - `earlierYear`: VAT on goods that left in an earlier financial year. It
 *   would be this year's cost, so the owner asks the accountant.
 *
 * Display only: neither hashed nor signed, and nothing is refused.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { foreignBaseAmounts } from 'models/baseModels/Invoice/foreignInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { vatDayOf, vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import { accountSideOf } from 'models/baseModels/Tax/taxSide';
import { fiscalYearOf, previousFiscalYear } from 'models/fiscalYear';
import { billedAgainBy, openUnits } from 'models/inventory/billedAgain';
import { canBeRate } from 'models/inventory/billedPrices';
import { billAtOtherPrice } from 'models/inventory/otherPrice';
import {
  billUnits,
  EVERY_DAY,
  postedAt,
  receiptBilling,
} from 'models/inventory/receiptBilling';
import { inOneRead } from 'models/inventory/readOnce';
import {
  receiptDiscountParts,
  receiptLineAmounts,
  receivedNotBilledAccount,
  unitsToCome,
} from 'models/inventory/receiptDiscount';
import { decimalsOf, receiptRatesOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { dateToISO, moneyToString } from './money';
import { cameWithoutBill } from './maybeReceived';
import { NoDeduction, noDeductionOn, whyNoDeduction } from './vatNotDeducted';

export interface VatLeft {
  item: string;
  kind:
    | 'price'
    | 'priceAgain'
    | 'pricesAssumed'
    | 'pricesOther'
    | 'notTied'
    | 'billed'
    | 'noted'
    | 'cameIn'
    | 'toCome'
    | 'notReceived';
  /** `pricesOther`: the bills posted before. */
  bills?: string[];
  /** `noted`, `toCome`: how many of them. */
  units?: number;
  receipts: string[];
  /** Several receipts fit, and not all of them brought the goods. */
  check: boolean;
  /**
   * What stays on 3389, in the company's currency: more than nothing when
   * the bill is dearer. Null when more than one receipt is behind it, for
   * `price` when the bill has more units than came, and for `pricesAssumed`. `pricesOther`: the VAT that `bills` counted twice; null when
   * goods went back since.
   */
  amount: string | null;
  /**
   * Issue 434, of `price`: the bill's currency, where its exchange rate alone
   * can be the reason.
   */
  byRate?: string;
}

export interface VatInCostNote extends NoDeduction {
  /** The day whose rule applies: the bill's own invoice date, else its date. */
  date: string;
  /** The bill's VAT, in the company's currency; posted, less its notes'. */
  amount: string;
  /** Issue 364: posted, with debit notes: what it was before them. */
  before?: string;
  /**
   * Issue 351: the part of it that the company has to pay to the tax office
   * itself, such as on a service from abroad; null when there is none.
   */
  selfOwed: string | null;
  left: VatLeft[];
  earlierYear: string | null;
  /** The agent's words. */
  message: string;
}

interface GoodsLine {
  item: string;
  batch: string;
  orderItem: string;
  quantity: number;
  /** Company currency: before tax, and with its VAT. */
  net: Money;
  gross: Money;
}

const LIVE = { submitted: true, cancelled: false };

/**
 * Posted receipts of the units this bill bills, by its own link or its
 * order's. An order's bill names no receipt, so its units are taken in the
 * order they came, after those its posted bills cover.
 */
async function linkedReceipts(doc: Invoice, goods: GoodsLine[]) {
  const { fyo } = doc;
  const own = doc.backReference
    ? await liveReceipts(fyo, { name: String(doc.backReference) })
    : [];
  if (own.length) return own.map((r) => r.name);
  const names = new Set<string>();
  const billing = new Map<string, number>();
  for (const g of goods)
    if (g.orderItem)
      billing.set(
        g.orderItem,
        (billing.get(g.orderItem) ?? 0) + Math.abs(g.quantity)
      );
  for (const [orderItem, quantity] of billing) {
    const rowsOf = async (schemaName: string) =>
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', 'quantity'],
        filters: { orderItem },
      })) as { parent: string; quantity: unknown }[];
    const received = await rowsOf('PurchaseReceiptItem');
    const receipts = await liveReceipts(fyo, {
      name: ['in', received.map((r) => r.parent)],
    });
    const billed = await rowsOf('PurchaseInvoiceItem');
    const posted = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
          fields: ['name', 'returnAgainst'],
          filters: { name: ['in', billed.map((r) => r.parent)], ...LIVE },
        } as never)) as { name: string; returnAgainst?: string | null }[]
      )
        .filter((i) => !i.returnAgainst)
        .map((i) => i.name)
    );
    const from = billed
      .filter((r) => posted.has(r.parent))
      .reduce((a, r) => a + Number(r.quantity ?? 0), 0);
    let at = 0;
    for (const { name } of receipts) {
      const units = received
        .filter((r) => r.parent === name)
        .reduce((a, r) => a + Number(r.quantity ?? 0), 0);
      if (at + units > from && at < from + quantity) names.add(name);
      at += units;
    }
  }
  return [...names];
}

/** Live receipts that aren't returns, in the order the goods came. */
async function liveReceipts(fyo: Fyo, filters: Record<string, unknown>) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date', 'created', 'returnAgainst', 'backReference'],
    filters: { ...filters, ...LIVE } as never,
  })) as {
    name: string;
    date: string;
    created: string;
    returnAgainst?: string | null;
    backReference?: string | null;
  }[];
  const when = (r: { date: string; created: string }) =>
    `${dateToISO(r.date) ?? ''} ${String(r.created)}`;
  return rows
    .filter((r) => !r.returnAgainst)
    .sort((a, b) => when(a).localeCompare(when(b)));
}

/** The same amount but for a unit price's own rounding. */
const same = (a: Money, b: Money) => a.sub(b).abs().float < 1;

/**
 * The posted receipts of a line's goods that this bill wasn't made from, at
 * another price than the one with VAT. Tied by an order, whatever their price
 * is; not tied, only when the supplier's receipt of the same goods has no
 * bill and is at the bill's price before VAT. Null: none is known at all.
 */
async function otherReceipts(
  doc: Invoice,
  line: GoodsLine
): Promise<Omit<VatLeft, 'item' | 'kind'> | null> {
  const { fyo } = doc;
  const at = async (name: string) =>
    (await receiptRatesOf(fyo, name)).get(`${line.item}\u0000${line.batch}`);
  const value = (rate: Money) => rate.mul(String(line.quantity));
  const linked = await linkedReceipts(doc, [line]);
  if (linked.length) {
    const apart: string[] = [];
    let amount: Money | null = null;
    for (const name of linked) {
      const rate = (await at(name))?.rate;
      if (rate && same(value(rate), line.gross)) continue;
      apart.push(name);
      if (rate) amount = line.gross.sub(value(rate));
    }
    return {
      receipts: apart.sort(),
      check: false,
      amount: linked.length === 1 && amount ? moneyToString(amount) : null,
    };
  }
  const own = (await liveReceipts(fyo, { party: doc.party ?? '' })).filter(
    (r) => !r.backReference
  );
  const out: string[] = [];
  for (const { name } of own) {
    const billed = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name'],
      filters: { backReference: name, cancelled: false },
    })) as unknown[];
    if (billed.length) continue;
    const rate = await at(name);
    if (
      rate &&
      rate.received === line.quantity &&
      same(value(rate.rate), line.net)
    )
      out.push(name);
  }
  if (!out.length) return null;
  return {
    receipts: out.sort(),
    check: out.length > 1,
    amount: out.length > 1 ? null : moneyToString(line.gross.sub(line.net)),
  };
}

/** Units of `line`'s goods on each of these documents. */
async function unitsOn(
  fyo: Fyo,
  line: GoodsLine,
  schemaName: string,
  parents: string[]
): Promise<Map<string, number>> {
  const by = new Map<string, number>();
  if (!parents.length) return by;
  for (const l of (await fyo.db.getAllRaw(schemaName, {
    fields: ['parent', 'batch', 'quantity'],
    filters: { item: line.item, parent: ['in', parents] },
  })) as { parent: string; batch: string | null; quantity: unknown }[])
    if ((l.batch || '') === line.batch)
      by.set(
        l.parent,
        (by.get(l.parent) ?? 0) + Math.abs(Number(l.quantity ?? 0))
      );
  return by;
}

/** Posted returns of these documents: each with the one it returns. */
async function returnsOf(fyo: Fyo, schemaName: string, names: string[]) {
  if (!names.length) return [];
  return (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'returnAgainst'],
    filters: { returnAgainst: ['in', names], ...LIVE },
  } as never)) as { name: string; returnAgainst: string }[];
}

/**
 * Issue 343: the supplier's receipts made from their bill, with units of a
 * line's goods that a debit note took off and that didn't go back.
 */
async function notedReceipts(doc: Invoice, line: GoodsLine) {
  const { fyo } = doc;
  const receipts = (await liveReceipts(fyo, { party: doc.party ?? '' })).filter(
    (r) => r.backReference
  );
  const received = await unitsOn(
    fyo,
    line,
    'PurchaseReceiptItem',
    receipts.map((r) => r.name)
  );
  const own = receipts.filter((r) => received.has(r.name));
  const bills = [...new Set(own.map((r) => String(r.backReference)))];
  const notes = await returnsOf(fyo, ModelNameEnum.PurchaseInvoice, bills);
  if (!notes.length) return null;
  const names = own.map((r) => r.name);
  const backs = await returnsOf(fyo, ModelNameEnum.PurchaseReceipt, names);
  const noted = await unitsOn(
    fyo,
    line,
    'PurchaseInvoiceItem',
    notes.map((n) => n.name)
  );
  const back = await unitsOn(
    fyo,
    line,
    'PurchaseReceiptItem',
    backs.map((r) => r.name)
  );
  const out = { receipts: [] as string[], units: 0 };
  for (const bill of bills) {
    const of = own.filter((r) => r.backReference === bill).map((r) => r.name);
    const off = notes
      .filter((n) => n.returnAgainst === bill)
      .reduce((a, n) => a + (noted.get(n.name) ?? 0), 0);
    const gone = backs
      .filter((r) => of.includes(r.returnAgainst))
      .reduce((a, r) => a + (back.get(r.name) ?? 0), 0);
    const here = of.reduce((a, name) => a + (received.get(name) ?? 0), 0);
    const open = Math.round((Math.min(off, here) - gone) * 1000) / 1000;
    if (!(open > 0)) continue;
    out.receipts.push(...of);
    out.units += open;
  }
  return out.receipts.length ? { ...out, receipts: out.receipts.sort() } : null;
}

/**
 * Issue 343: the supplier's receipts of a line's goods that have a posted bill
 * and units that no bill is for now (never billed, or taken off by a debit
 * note and not sent back). This bill may be for those.
 */
async function openReceipts(doc: Invoice, line: GoodsLine): Promise<string[]> {
  const { fyo } = doc;
  const key = `${line.item}\u0000${line.batch}`;
  const rows = (schemaName: string, parents: string[]) =>
    unitsOn(fyo, line, schemaName, parents);
  const account = receivedNotBilledAccount(fyo);
  if (!account) return [];
  const receipts = (await liveReceipts(fyo, { party: doc.party ?? '' }))
    .filter((r) => !r.backReference)
    .map((r) => r.name);
  const received = await rows('PurchaseReceiptItem', receipts);
  if (!received.size) return [];
  const type = ModelNameEnum.PurchaseInvoice;
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'backReference', 'returnAgainst'],
      filters: { backReference: ['in', [...received.keys()]], ...LIVE },
    } as never)) as {
      name: string;
      backReference: string;
      returnAgainst: string | null;
    }[]
  ).filter((b) => !b.returnAgainst);
  const names = bills.map((b) => b.name);
  const notes = await returnsOf(fyo, type, names);
  const units = await rows('PurchaseInvoiceItem', [
    ...names,
    ...notes.map((n) => n.name),
  ]);
  const out: string[] = [];
  for (const [receipt, all] of received) {
    const own = bills.filter((b) => b.backReference === receipt);
    if (!own.length) continue;
    // Only these can have some open: no other is asked.
    const billed = own.reduce(
      (a, b) =>
        notes
          .filter((n) => n.returnAgainst === b.name)
          .reduce(
            (x, n) => x - (units.get(n.name) ?? 0),
            a + (units.get(b.name) ?? 0)
          ),
      0
    );
    if (billed >= all) continue;
    const open = await openUnits(fyo, receipt, account);
    if ((open.get(key) ?? 0) > 0) out.push(receipt);
  }
  return out.sort();
}

/**
 * Issue 343: of `amount`, what a bill at another price leaves on 3389 for
 * goods billed again: its noted units have their VAT or discount there since
 * their debit note.
 */
async function leftAgain(
  doc: Invoice,
  receipt: string,
  key: string,
  amount: Money
): Promise<Money> {
  const s = (
    await receiptBilling(doc.fyo, receipt, EVERY_DAY, {
      schemaName: doc.schemaName,
      name: doc.name,
    })
  ).get(key);
  if (!s) return amount;
  const quantity = (doc.items ?? [])
    .filter((l) => `${l.item ?? ''}\u0000${(l.batch as string) || ''}` === key)
    .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
  return amount.add(billUnits(doc.fyo, s, quantity).off);
}

/**
 * Issue 355: the VAT that `bills` put on these goods, less debit notes. Null
 * when goods went back since without one: some of the VAT left with them.
 */
async function countedTwice(
  fyo: Fyo,
  receipt: string,
  bills: string[],
  key: string
): Promise<Money | null> {
  const type = ModelNameEnum.PurchaseInvoice;
  const notes = (await returnsOf(fyo, type, bills)).map((n) => n.name);
  const back = (
    await returnsOf(fyo, ModelNameEnum.PurchaseReceipt, [receipt])
  ).map((r) => r.name);
  const posted = await postedAt(fyo, [...bills, ...back]);
  const at = (name: string) => posted.get(name) ?? '';
  const first = bills.map(at).sort()[0];
  const unitsOf = async (schemaName: string, names: string[]) => {
    if (!names.length) return 0;
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['item', 'batch', 'quantity'],
      filters: { parent: ['in', names] },
    })) as { item: string; batch: string | null; quantity: number }[];
    return rows
      .filter((l) => `${l.item}\u0000${l.batch ?? ''}` === key)
      .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
  };
  const gone = await unitsOf(
    ModelNameEnum.PurchaseReceiptItem,
    back.filter((name) => at(name) > first)
  );
  if (gone > (await unitsOf(ModelNameEnum.PurchaseInvoiceItem, notes)) + 1e-6)
    return null;
  let sum = fyo.pesa(0);
  for (const name of [...bills, ...notes]) {
    const doc = (await fyo.doc.getDoc(type, name)) as Invoice;
    for (const l of await receiptLineAmounts(doc))
      if (
        l.raised &&
        `${l.item}\u0000${String(doc.items?.[l.index]?.batch ?? '')}` === key
      )
        sum = notes.includes(name) ? sum.sub(l.vat.abs()) : sum.add(l.vat);
  }
  return sum;
}

/** Issue 421: the bill has more units of `key` than are left to bill. */
async function hasMoreThan(doc: Invoice, receipt: string, key: string) {
  const { fyo } = doc;
  const { schemaName, name } = doc;
  const own = { schemaName, name };
  const its = (await receiptBilling(fyo, receipt, EVERY_DAY, own)).get(key);
  const units = (doc.items ?? [])
    .filter((l) => `${l.item ?? ''}\u0000${String(l.batch ?? '')}` === key)
    .reduce((a, l) => a + Math.abs(Number(l.quantity ?? 0)), 0);
  return !!its && billUnits(fyo, its, units).beyond > 0;
}

/**
 * Issue 434: the items of a bill in another currency whose price is so near to
 * their goods receipt's that the exchange rate alone can be the reason.
 */
async function ratesOnly(doc: Invoice): Promise<Set<string> | null> {
  if (!doc.isMultiCurrency) return null;
  const its = (await billAtOtherPrice(doc))?.differences ?? [];
  const far = new Set(its.filter((x) => !canBeRate(x)).map((x) => x.item));
  return new Set(its.map((x) => x.item).filter((item) => !far.has(item)));
}

/** What the bill leaves on 3389, per item and batch. */
async function leftOf(doc: Invoice): Promise<VatLeft[]> {
  const out: VatLeft[] = [];
  const seen = new Set<string>();
  const byKey = new Map<string, GoodsLine>();
  const again = Boolean(await billedAgainBy(doc));
  let byRate: Set<string> | null = null;
  for (const l of await receiptLineAmounts(doc)) {
    const row = doc.items?.[l.index];
    const batch = String(row?.batch ?? '');
    const key = `${l.item}\u0000${batch}`;
    if (l.priced && !seen.has(key)) {
      seen.add(key);
      const { receipt, against } = l.priced;
      const twice =
        against && (await countedTwice(doc.fyo, receipt, against, key));
      out.push({
        item: l.item,
        kind: against ? 'pricesOther' : 'pricesAssumed',
        receipts: [receipt],
        check: !against,
        amount: twice ? moneyToString(twice) : null,
        ...(against ? { bills: against } : {}),
      });
    }
    if (l.vat.isZero() || l.raised) continue;
    if (l.open) {
      if (seen.has(key)) continue;
      seen.add(key);
      const { receipt } = l.open;
      byRate ??= (await ratesOnly(doc)) ?? new Set();
      const amount = again
        ? await leftAgain(doc, receipt, key, l.open.amount)
        : l.open.amount;
      if (again && amount.isZero()) continue;
      out.push({
        item: l.item,
        kind: again ? 'priceAgain' : 'price',
        receipts: [receipt],
        check: false,
        // Issue 421: with goods still to come it isn't known how much of it is
        // for those that came.
        amount:
          !again && (await hasMoreThan(doc, receipt, key))
            ? null
            : moneyToString(amount),
        ...(!again && byRate.has(l.item) ? { byRate: doc.currency } : {}),
      });
      continue;
    }
    if (doc.backReference) {
      // The receipt it was made from had the VAT in its price already; or it
      // doesn't have these goods.
      const made = await receiptRatesOf(doc.fyo, String(doc.backReference));
      if (!made.has(key) && !seen.has(key))
        out.push({
          item: l.item,
          kind: 'notReceived',
          receipts: [],
          check: false,
          amount: null,
        });
      seen.add(key);
      continue;
    }
    const orderItem = String((row as unknown as Doc)?.orderItem ?? '');
    const at = `${key}\u0000${orderItem}`;
    const line = byKey.get(at) ?? {
      item: l.item,
      batch,
      orderItem,
      quantity: 0,
      net: doc.fyo.pesa(0),
      gross: doc.fyo.pesa(0),
    };
    line.quantity += l.quantity;
    line.net = line.net.add(l.beforeDiscount);
    line.gross = line.gross.add(l.beforeDiscount).add(l.vat);
    byKey.set(at, line);
  }
  for (const x of await unitsToCome(doc))
    out.push({
      item: x.item,
      kind: 'toCome',
      units: x.units,
      receipts: await receiptsWithout(doc, x),
      check: false,
      amount: moneyToString(x.vat),
    });
  let came: Awaited<ReturnType<typeof cameWithoutBill>> | null = null;
  for (const line of byKey.values()) {
    const found = await otherReceipts(doc, line);
    if (!found) {
      const receipts = await openReceipts(doc, line);
      const noted = receipts.length ? null : await notedReceipts(doc, line);
      // Issue 460: they may have come in with a receipt that has no bill.
      came ??= await cameWithoutBill(doc);
      const here = came.filter((x) => x.item === line.item);
      if (!receipts.length && !noted && here.length) {
        out.push({
          item: line.item,
          kind: 'cameIn',
          check: here.length > 1,
          amount: null,
          units: here.reduce((n, x) => n + x.units, 0),
          receipts: here.map((x) => x.name),
        });
        continue;
      }
      out.push({
        item: line.item,
        kind: receipts.length ? 'billed' : noted ? 'noted' : 'notReceived',
        check: false,
        amount: null,
        receipts,
        ...noted,
      });
    }
    if (found?.receipts.length)
      out.push({ item: line.item, kind: 'notTied', ...found });
  }
  return out;
}

/** Issue 421: other receipts of this supplier with these goods, no bill yet. */
async function receiptsWithout(
  doc: Invoice,
  { item, batch, receipt }: { item: string; batch: string; receipt: string }
): Promise<string[]> {
  const { fyo } = doc;
  const own = (await liveReceipts(fyo, { party: doc.party ?? '' }))
    .filter((r) => !r.backReference && r.name !== receipt)
    .map((r) => r.name);
  if (!own.length) return [];
  const billed = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
        fields: ['backReference'],
        filters: { backReference: ['in', own], cancelled: false },
      })) as { backReference: string }[]
    ).map((b) => b.backReference)
  );
  const rows = (await fyo.db.getAllRaw('PurchaseReceiptItem', {
    fields: ['parent', 'batch'],
    filters: { item, parent: ['in', own.filter((n) => !billed.has(n))] },
  })) as { parent: string; batch: string | null }[];
  return [
    ...new Set(
      rows.filter((r) => (r.batch || '') === batch).map((r) => r.parent)
    ),
  ].sort();
}

/** The VAT on goods that left before the bill's financial year. */
async function earlierYearOf(doc: Invoice): Promise<Money | null> {
  const { fyo } = doc;
  const day = dateToISO(doc.date);
  if (!day) return null;
  const now = (await receiptDiscountParts(doc)).filter((p) => p.raised);
  if (!now.length) return null;
  const received = dateToISO(
    await fyo.getValue(ModelNameEnum.PurchaseReceipt, now[0].receipt, 'date')
  );
  const year = await fiscalYearOf(fyo, day);
  if (!received || received >= year.start) return null;
  const { end } = await previousFiscalYear(fyo, year);
  const then = (await receiptDiscountParts(doc, { asOf: end })).filter(
    (p) => p.raised
  );
  const sold = (parts: typeof now) =>
    parts.reduce((a, p) => a.add(p.sold), fyo.pesa(0)).neg();
  // Units back with the supplier by then aren't in what is sold now.
  const [a, b] = [sold(then), sold(now)];
  const amount = a.lt(b) ? a : b;
  return amount.isZero() || amount.isNegative() ? null : amount;
}

export const AGAIN =
  'If a request holds the draft (DRAFT_IN_APPROVAL): the approver rejects a waiting one first; for an approved one, update_draft_invoice with the same content but another line description takes it out of date, and then discard_draft works.';
const SOLD_FIRST =
  'If some of the goods are already sold, or a period is closed or a return filed, the owner asks the accountant first; what left the stock since is cancelled before the receipt and made again after it, on its own date.';

/** Issue 434 (finance-architect): what a later rate does and doesn't mean. */
export const RATE_ALONE =
  "Don't cancel the goods receipt because of the rate alone: a later rate doesn't make it wrong. Only if the accountant says that its cost is wrong, and nothing of it was billed, sold, used, moved or sent back, its month is open and no tax return is filed for it: with the Human's go-ahead discard_draft this bill, ask for the cancel of the goods receipt, enter it again with its own date at the cost that the accountant confirms, not rounded, and make the bill from that one with draft_invoice_from_receipt.";

function leftWords(l: VatLeft): string {
  const names = l.receipts.join(', ');
  const stays = l.amount
    ? `${l.amount} would stay on goods received not yet invoiced (3389)`
    : 'a difference would stay on goods received not yet invoiced (3389)';
  if (l.kind === 'price' && l.byRate)
    return `${l.item}: receipt ${names} has another price than this bill, so ${stays}, and the VAT isn't added to the goods. The bill is in ${l.byRate}, so the exchange rate alone can be the reason. Compare the price in ${l.byRate} and exchangeRate with the supplier's invoice. One of them is wrong: correct it with update_draft_invoice. Both are right: before request_approval the owner asks the accountant which rate applies to this purchase, with the bill, the goods receipt and any advance payment. ${RATE_ALONE}`;
  if (l.kind === 'price' && !l.amount)
    return `${l.item}: this bill has other prices than receipt ${names}, and more units, so ${stays}, and the VAT isn't added to the goods. Check both against the supplier's invoice. If the price on the receipt is wrong, or the supplier changed it: tell the owner; with their go-ahead discard this bill, cancel the receipt, receive the goods that came again at the invoice's price, and make the bill from the new receipt with draft_invoice_from_receipt. If some of the goods are already sold, the owner asks the accountant first.`;
  if (l.kind === 'price')
    return `${l.item}: receipt ${names} has another price than this bill, so ${stays}, and the VAT isn't added to the goods. Check both against the supplier's invoice. The bill is wrong: correct it with update_draft_invoice. The receipt is wrong: tell the owner; with their go-ahead discard this bill, cancel the receipt, receive the goods again at the invoice's price, and make the bill from the new receipt with draft_invoice_from_receipt. ${SOLD_FIRST}`;
  if (l.kind === 'pricesAssumed')
    return `${l.item}: ${names} has these goods at several prices, and this bill fits them without its VAT and with it. Pacioli takes the receipt's prices as prices without VAT. If they include it, the VAT is counted twice. Ask the owner before request_approval. If they include it: post first a bill of ${names} for goods at a price that fits one way only, if there is one, then this bill is taken the right way; else, with the owner's go-ahead, discard this bill, cancel the receipt, receive the goods again at the prices without VAT, and make the bill from the new receipt with draft_invoice_from_receipt. ${SOLD_FIRST}`;
  if (l.kind === 'pricesOther') {
    const bills = (l.bills ?? []).join(', ');
    const shows = `${l.item}: this bill shows that the prices on ${names} include the VAT. ${bills} took them as prices without it, so`;
    const entry = `with the number ${names} in the entry's remark, or Month end asks for it again`;
    if (!l.amount)
      return `${shows} VAT is counted twice in the cost. Goods went back since, with some of that VAT, so Pacioli names no amount, and ${bills} can't be cancelled while that goods return stands. Tell the owner: the accountant works out the VAT on the goods that didn't go back, debits 3389 and credits 632 by it, ${entry}.`;
    return `${shows} ${l.amount} of VAT is counted twice in the cost. Tell the owner. Have any goods on ${bills} been sold or used since it was posted? If so, the owner asks the accountant before it is cancelled. If not, with their go-ahead: cancel ${bills}, post this bill, then enter ${bills} again: it is taken the right way then. If it can't be cancelled, the accountant debits 3389 and credits 632 by ${l.amount}, ${entry}.`;
  }
  if (l.kind === 'priceAgain')
    return `${
      l.item
    }: this bill has another price than ${names}. If the supplier's bill says so, keep it: don't cancel the receipt. The goods keep their first price, and ${
      l.amount ?? 'a difference'
    } stays on goods received not yet invoiced (3389): tell the Human, and ask the accountant where it goes.`;
  if (l.kind === 'noted')
    return `${l.item}: the goods came in with ${names}, and a debit note took ${
      l.units ?? 0
    } of them off their bill. If this bill is for those, don't receive the goods again. At the first bill's price nothing else is needed; at another price the difference stays on goods received not yet invoiced (3389), for the accountant. Only if these goods came in another delivery that isn't recorded yet, receive them from this bill with draft_receipt_from_invoice once it is posted.`;
  if (l.kind === 'billed')
    return `${l.item}: ${names} ${
      l.receipts.length > 1 ? 'have' : 'has'
    } a bill already, and units that no bill is for now. If this bill is for those, don't receive the goods again: discard_draft this bill and make it from the receipt with draft_invoice_from_receipt (the same invoiceSeries, invoiceNumber and invoiceDate); that adds the VAT to the goods. If that is refused, enter this bill again as it was: its VAT isn't added to the goods, so once it is posted, ask the accountant about what stays on goods received not yet invoiced (3389). Only if these goods came in another delivery that isn't recorded yet, receive them from this bill with draft_receipt_from_invoice once it is posted.`;
  if (l.kind === 'toCome') {
    const those = `${l.item}: ${l.units ?? 0} on this bill`;
    const vat = `${
      l.amount ?? ''
    } of VAT would stay on goods received not yet invoiced (3389)`;
    return l.receipts.length
      ? `${those} aren't on the receipt it was made from. Ask the owner whether they came in with ${names}. If so, don't post this bill, as ${vat}: with the owner's go-ahead make one bill for each receipt with draft_invoice_from_receipt, both with the supplier's invoice number (the second one with partOfInvoice: true and partOfInvoiceTotal, the total printed on it). If not, receive them from this bill with draft_receipt_from_invoice when they come.`
      : `${those} haven't come in yet. When they do, receive them from this bill with draft_receipt_from_invoice. On a receipt of their own, ${vat} and be missing from their cost.`;
  }
  if (l.kind === 'cameIn')
    return `${l.item}: ${
      l.units ?? 0
    } came in with ${names}, and Pacioli has no bill for them. Ask the owner whether this bill is for those. If it is, don't receive the goods again: discard_draft this bill and make it from the receipt with draft_invoice_from_receipt (the same VAT in lineTaxes, invoiceSeries, invoiceNumber and invoiceDate). If the price on the bill is another one, tell the owner and the accountant first. If it has fewer goods than came with ${names}, lower the new draft to them with update_draft_invoice. If it has more, tell the owner: the rest is still to come, or came with another receipt, and gets a bill made from that receipt, with the same invoice number, partOfInvoice: true and partOfInvoiceTotal, the total printed on the invoice. Only if these goods came in another delivery that isn't recorded yet, receive them from this bill with draft_receipt_from_invoice once it is posted.`;
  if (l.kind === 'notReceived')
    return `${l.item}: no receipt is known. Once this bill is posted, receive the goods from it with draft_receipt_from_invoice: that takes the price with VAT. A receipt at the price without VAT would leave the VAT on 3389.`;
  if (l.receipts.length === 1)
    return `${l.item}: the goods came in with ${names}, which this bill wasn't made from, so ${stays}. discard_draft this bill and make it from the receipt with draft_invoice_from_receipt (the same invoiceSeries, invoiceNumber and invoiceDate): that adds the VAT to the goods.`;
  return `${l.item}: ${
    l.check
      ? `several receipts fit (${names}); ask the owner which one brought these goods`
      : `the goods came in with ${names}, which this bill wasn't made from`
  }, so ${stays}. ${
    l.check
      ? 'Then discard_draft this bill and make it from that receipt with draft_invoice_from_receipt (the same invoiceSeries, invoiceNumber and invoiceDate): that adds the VAT to the goods.'
      : `A bill can be made from one receipt only. Tell the owner. With their go-ahead: discard this bill, cancel those receipts and receive the goods again at the price including VAT, then make the bill again. ${SOLD_FIRST}`
  }`;
}

/** What a bill's own tax rows put on the output VAT account (33311) below zero. */
async function reverseChargeOf(invoice: Invoice): Promise<Money> {
  const fx = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
  let owed = invoice.fyo.pesa(0);
  for (const [j, row] of (invoice.taxes ?? []).entries())
    if (
      Number(row.rate) < 0 &&
      (await accountSideOf(invoice.fyo, row.account)) === 'sales'
    )
      owed = owed.sub(
        fx?.taxes[j] ?? row.amount!.mul(invoice.exchangeRate ?? 1)
      );
  return owed;
}

/** The bill's posted debit notes. */
async function postedNotesOf(invoice: Invoice): Promise<Invoice[]> {
  const { fyo } = invoice;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name'],
    filters: { returnAgainst: invoice.name!, ...LIVE },
  })) as { name: string }[];
  return await Promise.all(
    rows.map(
      async ({ name }) =>
        (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)) as Invoice
    )
  );
}

/**
 * Issue 351: how much of the VAT in the cost the company owes itself, less
 * what the bill's posted debit notes took back. Null when nothing is left.
 */
async function selfOwedOf(
  invoice: Invoice,
  inCost: Money
): Promise<Money | null> {
  const { fyo } = invoice;
  const own = await reverseChargeOf(invoice);
  if (!own.isPositive() || own.isZero()) return null;
  let left = own;
  for (const note of invoice.submitted ? await postedNotesOf(invoice) : [])
    left = left.add(await reverseChargeOf(note));
  if (own.gt(inCost))
    left = roundHalfAwayFromZero(inCost.mul(left).div(own), decimalsOf(fyo));
  return left.isPositive() && !left.isZero() ? left : null;
}

/** The note on a draft; null when no VAT of it is in the cost. */
export function vatInCostNote(
  ...args: Parameters<typeof noteOfVat>
): ReturnType<typeof noteOfVat> {
  return inOneRead(args[0].fyo, () => noteOfVat(...args));
}

async function noteOfVat(
  doc: Doc,
  /** A posted bill too, when it has VAT that the company owes itself. */
  posted = false
): Promise<VatInCostNote | null> {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    (doc.submitted && !posted) ||
    doc.cancelled ||
    doc.isReturn
  )
    return null;
  const invoice = doc as Invoice;
  // An ordinary posted bill has nothing to say: known before anything loads.
  if (doc.submitted && !(invoice.taxes ?? []).some((r) => Number(r.rate) < 0))
    return null;
  const inCost = await vatInCostOf(invoice);
  if (!inCost) return null;
  const sum = (its: NonNullable<Awaited<ReturnType<typeof vatInCostOf>>>) =>
    [...its.shares.values()].reduce((a, m) => a.add(m), doc.fyo.pesa(0));
  const all = sum(inCost);
  const date = vatDayOf(invoice);
  if (all.isZero() || !date) return null;
  const who = await noDeductionOn(doc.fyo, date);
  if (!who) return null;
  const selfOwed = await selfOwedOf(invoice, all);
  // Issue 364: a posted bill's, less what its debit notes took off the cost.
  let amount = all;
  for (const debitNote of doc.submitted ? await postedNotesOf(invoice) : []) {
    const its = await vatInCostOf(debitNote);
    if (its) amount = amount.sub(sum(its).abs());
  }
  if (doc.submitted && !selfOwed) return null;
  const left = doc.submitted ? [] : await leftOf(invoice);
  const earlier = doc.submitted ? null : await earlierYearOf(invoice);
  const note = {
    ...who,
    date,
    amount: moneyToString(amount),
    ...(amount.eq(all) ? {} : { before: moneyToString(all) }),
    selfOwed: selfOwed ? moneyToString(selfOwed) : null,
    left,
    earlierYear: earlier ? moneyToString(earlier) : null,
  };
  return {
    ...note,
    message: [
      `${whyNoDeduction(note)} ${
        selfOwed?.eq(amount)
          ? 'The bill keeps its VAT'
          : 'The bill keeps its VAT as the supplier printed it'
      }; ${note.amount} ${doc.submitted ? 'is in' : 'posts to'} the cost, not ${
        doc.submitted ? 'on' : 'to'
      } 133.${
        note.before
          ? ` It was ${note.before} before the bill's debit notes.`
          : ''
      }`,
      ...(note.selfOwed
        ? [
            `${note.selfOwed} of it is VAT that the company has to pay to the tax office itself; the supplier didn't charge it. If it isn't declared yet, tell the owner to ask the accountant on which return to declare it, and by when.`,
          ]
        : []),
      ...left.map(leftWords),
      ...(left.some((l) => ['price', 'notTied', 'billed'].includes(l.kind))
        ? [AGAIN]
        : []),
      ...(note.earlierYear
        ? [
            `${note.earlierYear} of the VAT is on goods that left in an earlier financial year, and this bill puts it in this year's cost. Tell the owner to ask the accountant before it is approved.`,
          ]
        : []),
    ].join(' '),
  };
}

/** `{ vatInCost }` for an answer, only when there is something to say. */
export async function vatInCostField(
  doc: Doc
): Promise<{ vatInCost?: VatInCostNote }> {
  const note = await vatInCostNote(doc, true);
  return note ? { vatInCost: note } : {};
}
