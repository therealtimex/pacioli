/**
 * Issue 330: a supplier's bill that is cancelled after its goods were sold
 * leaves its VAT in the cost of a sale that has to stay (an invoice, a till).
 * The goods in stock are then worth that much less than they came in at. When
 * the bill is entered again, that VAT belongs on them, not in the cost of
 * sales a second time.
 *
 * Where the receipt's goods are alone at their place, what each outflow has
 * of a cancelled bill is its stored cost less its units at what they came in
 * at: more for a sale that kept it, less for one that went out of the goods
 * it left too low. Each then gets its units' share of the new bill, less what
 * it has. The same answer comes before the bill posts and at any later
 * reading (`before`), so nothing new is stored. Read-only.
 *
 * Only at the receipt's price: a bill at another one leaves its VAT on the
 * account of goods received not yet billed, with the difference in price
 * (raiseByVat, `open`). Nothing counts twice then, and nothing is changed.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { unitsGone } from './receiptUnits';
import type { IssuedAmount, UnitsOut } from './receiptUnits';
import { atOtherPrice, receiptLineAmounts } from './receiptDiscount';
import type { ReceiptDiscountPart } from './receiptDiscount';
import { decimalsOf, sourceOf, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

/** One outflow of the receipt's goods, and what its cost has already. */
export interface HasVat {
  out: UnitsOut;
  units: number;
  has: Money;
}

export interface KeptVat {
  /** The cancelled bills, and the documents that kept their VAT. */
  bills: string[];
  documents: { schemaName: string; name: string }[];
  /**
   * Per item, place and batch (`placeKey`): the units in stock, and the
   * outflows in the order they left.
   */
  at: Map<string, { left: number; outs: HasVat[] }>;
  /** Places where it can't be told: they are posted as if nothing was kept. */
  unknown: string[];
}

export const placeKey = (item: string, location: string, batch: string) =>
  `${item}\u0000${location}\u0000${batch}`;
const goodsKey = (item: string, batch: string) => `${item}\u0000${batch}`;
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const day = (d: unknown) => String(d ?? '').slice(0, 10);

interface Cancelled {
  name: string;
  date: string;
  /** When it posted, and when it was cancelled. */
  from: string;
  to: string;
  discount: boolean;
  /** Item and batch of the goods it put its VAT on. */
  raised: Set<string>;
}

/** The receipt's cancelled bills with VAT in the cost, and when each stood. */
async function cancelledBills(fyo: Fyo, receipt: string): Promise<Cancelled[]> {
  const bills = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'returnAgainst'],
    filters: { backReference: receipt, cancelled: true, vatPostedTo: 'Cost' },
  })) as {
    name: string;
    date: string;
    returnAgainst: string | null;
  }[];
  const mine = bills.filter((b) => !b.returnAgainst);
  if (!mine.length) return [];
  const times = new Map<string, { from: string; to: string }>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'created', 'reverts'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: ['in', mine.map((b) => b.name)],
    },
  })) as { referenceName: string; created: string; reverts?: string }[]) {
    const at = times.get(r.referenceName) ?? { from: '', to: '' };
    const side = r.reverts ? 'to' : 'from';
    if (!at[side] || r.created < at[side]) at[side] = r.created;
    times.set(r.referenceName, at);
  }
  const out: Cancelled[] = [];
  for (const b of mine) {
    const { from, to } = times.get(b.name) ?? { from: '', to: '' };
    if (!from || !to) continue;
    const bill = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      b.name
    )) as Invoice;
    const raised = (await receiptLineAmounts(bill))
      .filter((l) => l.raised)
      .map((l) =>
        goodsKey(l.item, (bill.items?.[l.index]?.batch as string) || '')
      );
    if (!raised.length) continue;
    out.push({
      name: b.name,
      date: day(b.date),
      from,
      to,
      discount: !bill.getTotalDiscount().isZero(),
      raised: new Set(raised),
    });
  }
  return out;
}

/** The outflows with the VAT of a cancelled bill in their cost. */
async function keepers(
  invoice: Invoice,
  receipt: string,
  /** While it is being posted: marked as submitted, with no entries yet. */
  isDraft = !invoice.submitted && !invoice.cancelled
) {
  const { fyo } = invoice;
  if (!isVietnamCompany(fyo)) return null;
  let cancelled = await cancelledBills(fyo, receipt);
  if (!cancelled.length) return null;
  const posted = !isDraft;
  const before = posted ? await postedOn(fyo, [invoice.name!]) : '';
  if (posted && !before) return null;
  // One cancelled since can't change it: postedByKept reads its entries too.
  cancelled = cancelled.filter(
    (b) => b.name !== invoice.name && (!before || b.to < before)
  );
  const items = [
    ...new Set((invoice.items ?? []).map((l) => String(l.item ?? ''))),
  ].filter(Boolean);
  if (!cancelled.length || !items.length) return null;
  const lot = sourceOf(ModelNameEnum.PurchaseReceipt, receipt);
  const entries = (await valuedEntries(fyo, '9999-12-31', items)).filter(
    (e) => !before || (e.created && e.created < before)
  );
  const takes = (e: ValuedEntry) =>
    e.quantity < 0 && (e.lots ?? []).some((l) => l.source === lot);
  const found = (b: Cancelled, e: ValuedEntry) =>
    b.raised.has(goodsKey(e.item, e.batch)) &&
    e.created > b.from &&
    e.created < b.to;
  const other = await atOtherPrice(invoice, receipt);
  const kept = entries.filter(
    (e) =>
      takes(e) &&
      !other.has(goodsKey(e.item, e.batch)) &&
      cancelled.some((b) => found(b, e) && day(e.date) >= b.date)
  );
  return kept.length
    ? { kept, cancelled, found, before, items, lot, entries }
    : null;
}

/**
 * Issue 346: `item\u0000batch` of the goods that left with the VAT of a
 * cancelled bill, also when a bill entered since has put it right. Which of
 * the units a further bill is for isn't told by the bills that stand then.
 */
export async function keptGoods(
  invoice: Invoice,
  receipt: string,
  isDraft?: boolean
): Promise<Set<string>> {
  const its = await keepers(invoice, receipt, isDraft);
  return new Set(its?.kept.map((e) => goodsKey(e.item, e.batch)));
}

/**
 * What `invoice`, a bill of `receipt`, finds: null when no document kept the
 * VAT of a cancelled one. For a posted bill: as it was when it posted.
 */
export async function keptVat(
  fyo: Fyo,
  receipt: string,
  invoice: Invoice
): Promise<KeptVat | null> {
  const its = await keepers(invoice, receipt);
  if (!its) return null;
  const { kept, cancelled, found, before, items, lot, entries } = its;
  const bills = cancelled.filter((b) => kept.some((e) => found(b, e)));
  // The same with the other sign, and only from a Frappe Books file.
  if (bills.some((b) => b.discount)) return null;
  const others = await otherBills(fyo, receipt, invoice.name!, before);

  const returns = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
        fields: ['name', 'returnAgainst'],
        filters: {
          submitted: true,
          cancelled: false,
          returnAgainst: ['!=', ''],
        },
      })) as { name: string; returnAgainst: string | null }[]
    )
      .filter((r) => r.returnAgainst)
      .map((r) => [r.name, r.returnAgainst!])
  );
  const gone = await unitsGone(
    fyo,
    receipt,
    items,
    undefined,
    (its) => Promise.resolve(entries.filter((e) => its.includes(e.item))),
    returns
  );
  const out: KeptVat = {
    bills: bills.map((b) => b.name),
    documents: [
      ...new Map(kept.map((e) => [e.referenceName, e.referenceType])),
    ].map(([name, schemaName]) => ({ schemaName, name })),
    at: new Map(),
    unknown: [],
  };
  const decimals = decimalsOf(fyo);
  // Less than two of the smallest unit is rounding.
  const slack = fyo.pesa(2).div(String(10 ** decimals));
  const smallest = (m: Money) => m.abs().lt(slack);
  let any = false;
  for (const key of new Set(
    kept.map((e) => placeKey(e.item, e.location, e.batch))
  )) {
    const here = entries.filter(
      (e) => placeKey(e.item, e.location, e.batch) === key
    );
    const [item, location, batch] = key.split('\u0000');
    const last = bills.reduce((a, b) => (b.to > a ? b.to : a), '');
    const beside = others.filter((o) => o.item === item);
    // One entered since found it, and it isn't there any more.
    if (beside.some((o) => o.created > last)) continue;
    const at = atItsPlace(fyo, here, lot);
    if (!at || beside.length || bills.length > 1) {
      out.unknown.push(key);
      any = true;
      continue;
    }
    const outs: HasVat[] = [];
    for (const x of gone.out.get(goodsKey(item, batch)) ?? []) {
      if (x.location !== location || !(x.units > 0)) continue;
      const e = here.find((r) => r.name === x.row)!;
      const units = -e.quantity;
      const more = e.value.neg().sub(at.each.mul(String(units)));
      const has = roundHalfAwayFromZero(
        more.mul(String(x.units)).div(String(units)),
        decimals
      );
      outs.push({
        out: x,
        units: x.units,
        has: smallest(has) ? zero(fyo) : has,
      });
    }
    if (outs.every((x) => x.has.isZero())) continue;
    const left = round(here.reduce((a, e) => a + e.quantity, 0));
    const worth = here.reduce((a, e) => a.add(e.value), zero(fyo));
    const short = at.each.mul(String(left)).sub(worth);
    const had = outs.reduce((a, x) => a.add(x.has), zero(fyo));
    any = true;
    // Something else moved these costs as well (one đồng a document is not).
    // No order of today's documents alone gives it: a file from before may.
    const near = slack.mul(String(here.length));
    // Goods moved, made or sent back to the supplier are in neither.
    const known = round(left + outs.reduce((a, x) => a + x.units, 0));
    if (
      known !== at.units ||
      outs.some((x) => x.out.went === 'made') ||
      short.sub(had).abs().gt(near)
    )
      out.unknown.push(key);
    else out.at.set(key, { left, outs });
  }
  return any ? out : null;
}

const zero = (fyo: Fyo) => fyo.pesa(0);

/**
 * What one unit of the receipt came in at, when its goods are alone at this
 * place from the first that left to now, and only sold, issued or brought
 * back by customers; else null.
 */
export function atItsPlace(
  fyo: Fyo,
  here: ValuedEntry[],
  lot: string
): { each: Money; units: number } | null {
  const own = (e: ValuedEntry) =>
    e.quantity > 0 && sourceOf(e.referenceType, e.referenceName) === lot;
  const mine = here.filter(own);
  if (!mine.length) return null;
  const units = mine.reduce((a, e) => a + e.quantity, 0);
  const each = mine
    .reduce((a, e) => a.add(e.value), zero(fyo))
    .div(String(units));
  // Lines of it at another price: which of them left isn't in the cost.
  if (
    mine.some(
      (e) =>
        !e.value
          .sub(each.mul(String(e.quantity)))
          .abs()
          .lt(1)
    )
  )
    return null;
  // In the order of the days, and in the order they were entered.
  const entered = [...here].sort((a, b) =>
    // One that isn't posted yet has no time: it is the last.
    (a.created || '9') < (b.created || '9') ? -1 : 1
  );
  for (const order of [here, entered]) {
    let others = 0;
    let worth = zero(fyo);
    let begun = false;
    for (const e of order) {
      const lots = (e.lots ?? []).map((l) => l.source);
      const its = own(e) || (lots.length > 0 && lots.every((s) => s === lot));
      if (!its) {
        // A bill's, a note's or a supplier's return's, or several lots.
        if (lots.includes(lot) || e.lot) return null;
        others = round(others + e.quantity);
        worth = worth.add(e.value);
      } else if (e.quantity === 0) return null;
      else if (e.quantity < 0) begun = true;
      if (begun && (others !== 0 || worth.abs().gte(1))) return null;
    }
  }
  return { each, units };
}

/** When the first of these purchase invoices posted, or ''. */
async function postedOn(fyo: Fyo, names: string[]): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['created'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: ['in', names],
    },
  })) as { created: string }[];
  return rows.reduce((a, r) => (!a || r.created < a ? r.created : a), '');
}

/** The receipt's other bills that stand, by item, and when each posted. */
async function otherBills(
  fyo: Fyo,
  receipt: string,
  invoice: string,
  before: string
): Promise<{ item: string; created: string }[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { backReference: receipt, submitted: true, cancelled: false },
  })) as { name: string; returnAgainst: string | null }[];
  const out: { item: string; created: string }[] = [];
  for (const r of rows) {
    if (r.returnAgainst || r.name === invoice) continue;
    const created = await postedOn(fyo, [r.name]);
    if (before && created >= before) continue;
    for (const l of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
      fields: ['item'],
      filters: { parent: r.name },
    })) as { item: string }[])
      out.push({ item: l.item, created });
  }
  return out;
}

/** What the bill puts on one outflow's cost; below zero when it lowers it. */
export interface OutPart {
  out: UnitsOut;
  /** All its units, on each of the bill's lines that it has a part of. */
  units: number;
  amount: Money;
}

/**
 * The parts of a bill at the places in `kept`, worked out by the rule above;
 * null for one the rule isn't for, which is posted and read as before.
 * `parts` have their units and their discount, signed as a credit.
 */
export function partsByKept(
  fyo: Fyo,
  kept: KeptVat,
  parts: ReceiptDiscountPart[],
  /** Only what left up to this day: as the bill would have found it then. */
  asOf?: string
): Map<ReceiptDiscountPart, ReceiptDiscountPart> {
  const out = new Map<ReceiptDiscountPart, ReceiptDiscountPart>();
  const decimals = decimalsOf(fyo);
  const unit = fyo.pesa(1).div(String(10 ** decimals));
  for (const [key, at] of kept.at) {
    const mine = parts.filter(
      (p) => placeKey(p.item, p.location, p.batch) === key
    );
    // As a bill has it without a cancelled one (receiptUnits.shareGone): what
    // it bills of the goods gone is those used first, then those sold.
    const left = at.outs.filter((x) => !asOf || day(x.out.date) <= asOf);
    const used = (x: HasVat) => typeof x.out.went !== 'string';
    const outs = [...left.filter(used), ...left.filter((x) => !used(x))];
    const gone = round(outs.reduce((a, x) => a + x.units, 0));
    const all = round(at.left + at.outs.reduce((a, x) => a + x.units, 0));
    // Billed beyond what came in: as before.
    if (!mine.length || round(mine.reduce((a, p) => a + p.units, 0)) > all)
      continue;
    let there = round(all - gone);
    let skip = 0;
    mine.forEach((p, n) => {
      const left = Math.min(p.units, there);
      there = round(there - left);
      let rest = round(p.units - left);
      let passed = skip;
      skip = round(skip + rest);
      let sold = zero(fyo);
      // By what was given so far, so the shares add up to the whole.
      let taken = 0;
      const upTo = (n: number) =>
        n === p.units
          ? p.discount
          : roundHalfAwayFromZero(
              p.discount.mul(String(n)).div(String(p.units)),
              decimals
            );
      const each: OutPart[] = [];
      for (const x of outs) {
        const before = Math.min(passed, x.units);
        passed = round(passed - before);
        const take = Math.min(rest, round(x.units - before));
        rest = round(rest - take);
        let amount = upTo(round(taken + take)).sub(upTo(taken));
        taken = round(taken + take);
        // What its cost has already, once.
        if (n === 0 && !x.has.isZero()) {
          amount = amount.add(x.has);
          if (amount.abs().lte(unit)) amount = zero(fyo);
        }
        if (amount.isZero()) continue;
        sold = sold.add(amount);
        each.push({ out: x.out, units: x.units, amount: amount.neg() });
      }
      // Nothing is there to take what the documents' own rounding left over.
      const over = p.discount.sub(sold);
      if (n === 0 && round(all - gone) === 0 && !over.isZero()) {
        const { out: last, units } = outs[outs.length - 1];
        const its = each.find((x) => x.out === last);
        if (its) its.amount = its.amount.sub(over);
        else each.push({ out: last, units, amount: over.neg() });
        sold = p.discount;
      }
      const inStock = p.discount.sub(sold);
      // What was short was short on every unit left; its own part is for the
      // last ones (Valuer.lower).
      const fill = inStock.sub(
        roundHalfAwayFromZero(
          p.discount.mul(String(left)).div(String(p.units)),
          decimals
        )
      );
      const onAll = n === 0 && left < all - gone && !fill.isZero();
      const issued: IssuedAmount[] = [];
      for (const x of each) {
        const to = x.out.went;
        if (typeof to === 'string') continue;
        const same = issued.find(
          (i) =>
            i.account === to.account &&
            i.costCenter === to.costCenter &&
            i.project === to.project
        );
        if (same) same.amount = same.amount.sub(x.amount);
        else issued.push({ ...to, amount: x.amount.neg() });
      }
      out.set(p, {
        ...p,
        left,
        sold,
        inStock,
        back: zero(fyo),
        outs: each,
        ...(onAll ? { fill: { units: round(all - gone), amount: fill } } : {}),
        ...(issued.length ? { issued } : {}),
      });
    });
  }
  return out;
}
