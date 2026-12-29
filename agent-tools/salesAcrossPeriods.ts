/**
 * Pacioli (issue 258): sales delivered in one VAT period and invoiced in
 * another, and goods delivered that no invoice is for.
 *
 * The VAT return counts a sale by its invoice's date. The law names the
 * delivery or the invoice, so on which of the two returns the VAT belongs is
 * the accountant's to say. Both returns name the sale and ask:
 *
 * - `invoicedLater`: delivered in the period and invoiced after it. This
 *   return, filed first, doesn't have that VAT.
 * - `deliveredEarlier`: invoiced in the period and delivered before it. This
 *   return has that VAT.
 * - `notInvoiced`: posted shipments of the period with goods that no posted
 *   invoice bills, less what came back. With no invoice at all, their VAT is
 *   on no return. One that isn't linked to the shipment isn't found. A
 *   shipment invoiced in part is named with what is left of it (`partly`);
 *   less than 1% of goods that aren't counted in pieces is rounding (`small`).
 * - Around a change to or from the direct method (issue 336) the other return
 *   isn't there: `beforeDirect`, `maybeBeforeDirect` and `beforeDeduction`.
 *   A sale delivered in parts is cut at each change: each part by its own day.
 *
 * The day is a posted shipment's, else the one stated on the line
 * (deliveryDay.ts `saleDay`), at any rate. A day is stated only
 * on a sale that keeps 8% after the rate ended, so no other service is known. Lines without VAT aren't named. A part of a line counts by
 * its quantity. What was credited since comes off.
 *
 * Read-only: named, never counted. No figure of the return changes.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { taxRowShares } from 'models/baseModels/Invoice/vatInCost';
import {
  methodChangeDays,
  onRevenueSince,
  outputVatTaxes,
  paidAnotherWay,
  saleVatOn,
} from 'models/regionalModels/vn/deliveryDay';
import { deliveredOnOf, shipmentDays } from 'models/regionalModels/vn/vatCut';
import type { ShipmentDays } from 'models/regionalModels/vn/vatCut';
import { isSmallRest, unitsLeft } from 'models/inventory/uninvoiced';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { dayBefore } from 'models/vatMethod';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { quantityText } from 'models/inventory/quantities';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';
import { statedDay } from './vatCutLeft';
import { outputVatAccounts, vatOnSale } from './vatOnDirectSale';
import type {
  GoodsNotInvoiced,
  PartlyInvoiced,
  SaleAcross,
  SalesAcross,
  SalesAcrossPeriods,
  SmallRests,
} from './viewTypes';
import { paragraphs, partlyOnReturn, smallRests } from './shipmentRestWords';

export type Row = Record<string, unknown>;

const { Shipment, ShipmentItem, SalesInvoice, SalesInvoiceItem } =
  ModelNameEnum;
/** SQLite takes a limited number of values in one query. */
const PART = 500;
/** How many a list has; the page and `message` say how many more there are. */
const NAMED = 50;
/** A line that may end with `withDeliveredOn`'s day; read exactly after. */
const STATED = '%/____)%';

export async function inParts(
  fyo: Fyo,
  schemaName: string,
  fields: string[],
  field: string,
  values: Iterable<string>
): Promise<Row[]> {
  const all = [...new Set(values)].filter(Boolean);
  const out: Row[] = [];
  for (let i = 0; i < all.length; i += PART)
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields,
        filters: { [field]: ['in', all.slice(i, i + PART)] },
      })) as Row[])
    );
  return out;
}

export const dayOf = (r: Row) => storedCalendarDate(r.date as string) ?? '';
export const isLive = (r: Row) => !!Number(r.submitted) && !Number(r.cancelled);
const text = (v: unknown) => String(v ?? '');

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Posted, not a return, dated from `from` to `to`. */
export async function postedIn(
  fyo: Fyo,
  schemaName: string,
  fields: string[],
  from: string,
  to: string
): Promise<Row[]> {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields,
    filters: {
      submitted: true,
      cancelled: false,
      // A stored moment can be on the next day here: the day is read below.
      date: ['>=', addDays(from, -2), '<=', addDays(to, 2)],
    },
  })) as Row[];
  return rows.filter((r) => {
    const day = dayOf(r);
    return !r.returnAgainst && day >= from && day <= to;
  });
}

const SHIPMENT = [
  'name',
  'date',
  'party',
  'backReference',
  'returnAgainst',
  'submitted',
  'cancelled',
];
export const INVOICE = [
  'name',
  'date',
  'party',
  'backReference',
  'returnAgainst',
  'submitted',
  'cancelled',
];

/** The sales with a line that states a delivery day from `from` to `to`. */
async function statedSales(
  fyo: Fyo,
  from: string,
  to: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(SalesInvoiceItem, {
    fields: ['parent', 'description'],
    filters: { description: ['like', STATED] },
  })) as Row[];
  return parentsOf(
    rows.filter((r) => {
      const day = deliveredOnOf(r.description);
      return !!day && day >= from && day <= to;
    })
  );
}

/**
 * What of a sale's VAT is left after its posted credit notes, 0 to 1: by the
 * VAT on both. Goods without VAT on the same invoice change nothing.
 */
async function leftOf(
  fyo: Fyo,
  sales: Row[],
  accounts: Set<string>,
  schemaName: string = SalesInvoice
): Promise<Map<string, number>> {
  const names = sales.map((r) => text(r.name));
  const notes = (
    await inParts(
      fyo,
      schemaName,
      ['name', 'returnAgainst', 'submitted', 'cancelled'],
      'returnAgainst',
      names
    )
  ).filter(isLive);
  const vat = new Map<string, number>();
  for (const r of await inParts(
    fyo,
    ModelNameEnum.TaxSummary,
    ['parent', 'account', 'amount'],
    'parent',
    [...names, ...notes.map((n) => text(n.name))]
  )) {
    const of = text(r.parent);
    if (accounts.has(text(r.account)))
      vat.set(of, (vat.get(of) ?? 0) + Math.abs(Number(r.amount)));
  }
  const back = new Map<string, number>();
  for (const n of notes) {
    const of = text(n.returnAgainst);
    back.set(of, (back.get(of) ?? 0) + (vat.get(text(n.name)) ?? 0));
  }
  return new Map(
    names.map((name) => {
      const all = vat.get(name) ?? 0;
      return [name, all ? Math.max(0, 1 - (back.get(name) ?? 0) / all) : 0];
    })
  );
}

/**
 * Goods of a sale, by item, that left on shipments made from it; of a bill,
 * those that came on goods receipts made from it.
 */
async function shippedFrom(
  fyo: Fyo,
  sale: string,
  isBill: boolean
): Promise<(item: string, quantity: number) => ShipmentDays | null> {
  const { PurchaseReceipt, PurchaseReceiptItem } = ModelNameEnum;
  const move = isBill ? PurchaseReceipt : Shipment;
  const moved = isBill ? PurchaseReceiptItem : ShipmentItem;
  const days = new Map(
    (await inParts(fyo, move, SHIPMENT, 'backReference', [sale]))
      .filter((r) => isLive(r) && !r.returnAgainst)
      .map((r) => [text(r.name), dayOf(r)])
  );
  const left = (await inParts(fyo, moved, LINE, 'parent', days.keys()))
    .map(lineOf)
    .map((l) => ({ ...l, day: days.get(l.of) ?? '' }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const taken = new Map<string, number>();
  /** The next `quantity` units of the item, the first ones first. */
  return (item, quantity) => {
    const its = left.filter((l) => l.item === item);
    if (!its.length) return null;
    const before = taken.get(item) ?? 0;
    taken.set(item, before + quantity);
    const leftBy = (day: string) => {
      const n = its
        .filter((l) => l.day <= day)
        .reduce((sum, l) => sum + l.quantity, -before);
      return Math.max(0, Math.min(quantity, n));
    };
    const dayOfUnit = (n: number) => {
      let need = before + n;
      for (const l of its) if ((need -= l.quantity) <= EPS) return l.day;
      return null;
    };
    return {
      first: dayOfUnit(EPS),
      last: dayOfUnit(quantity),
      leftBy,
      lastBy: (day) => (leftBy(day) > 0 ? dayOfUnit(leftBy(day)) : null),
    };
  };
}

/** A line with VAT, its amounts whole, and its units by the day they left. */
interface LineOut {
  item: string;
  units: number;
  vat: number;
  net: number;
  leftBy: (day: string) => number;
}
interface Delivered {
  vat: Money;
  net: Money;
  /** The first and the last day of what was delivered. */
  first: string;
  day: string;
  /** All lines with VAT, whenever they were delivered. */
  lines: LineOut[];
}

/**
 * What is left of the VAT and the net delivered from `from` to `to` when
 * `left` of the sale's VAT is, 0 to 1. A credit comes off the day that the
 * goods had left on, as far as a posted return names its shipment and this
 * sale has units of that day; the rest of it off everything alike. So over all
 * days it is never more than the sale has left.
 */
async function leftOfPart(
  doc: Doc,
  { vat, net, lines }: Delivered,
  left: number,
  from: string | null,
  to: string
): Promise<{ vat: Money; net: Money }> {
  const part = quantityText(left);
  const alike = { vat: vat.mul(part), net: net.mul(part) };
  if (left >= 1 || doc.schemaName !== SalesInvoice) return alike;
  const { fyo } = doc;
  const invoiced = storedCalendarDate(doc.date as string) ?? '';
  const orders = ((doc.items ?? []) as Doc[]).map((r) => text(r.orderItem));
  const sent = [
    ...(await inParts(fyo, Shipment, SHIPMENT, 'name', [
      text(doc.backReference),
      ...parentsOf(
        await inParts(fyo, ShipmentItem, ['parent'], 'orderItem', orders)
      ),
    ])),
    ...(await inParts(fyo, Shipment, SHIPMENT, 'backReference', [
      text(doc.name),
    ])),
  ].filter((r) => isLive(r) && !r.returnAgainst);
  const days = new Map(sent.map((r) => [text(r.name), dayOf(r)]));
  const sentBack = await inParts(
    fyo,
    Shipment,
    SHIPMENT,
    'returnAgainst',
    days.keys()
  );
  // Made for the credit note of another invoice of the order.
  const others = new Set(
    (
      await inParts(
        fyo,
        SalesInvoice,
        INVOICE,
        'name',
        sentBack.map((r) => text(r.backReference))
      )
    )
      .filter((r) => r.returnAgainst && r.returnAgainst !== doc.name)
      .map((r) => text(r.name))
  );
  // What came back before the invoice isn't on it.
  const returns = new Map(
    sentBack
      .filter(
        (r) =>
          isLive(r) &&
          dayOf(r) >= invoiced &&
          !others.has(text(r.backReference))
      )
      .map((r) => [text(r.name), days.get(text(r.returnAgainst)) ?? ''])
  );
  const units = new Map<string, Map<string, number>>();
  for (const r of await inParts(
    fyo,
    ShipmentItem,
    LINE,
    'parent',
    returns.keys()
  )) {
    const day = returns.get(text(r.parent)) ?? '';
    const its = units.get(day) ?? new Map<string, number>();
    const item = text(r.item);
    its.set(item, (its.get(item) ?? 0) + Math.abs(Number(r.quantity ?? 0)));
    units.set(day, its);
  }
  const all = { vat: 0, net: 0 };
  const here = { vat: 0, net: 0 };
  for (const [day, its] of units)
    for (const l of lines) {
      const open = its.get(l.item) ?? 0;
      const ofDay = l.leftBy(day) - l.leftBy(dayBefore(day));
      const took = Math.max(0, Math.min(open, ofDay));
      its.set(l.item, open - took);
      const isHere = day <= to && (!from || day >= from);
      for (const of of ['vat', 'net'] as const) {
        const amount = (l[of] * took) / l.units;
        all[of] += amount;
        if (isHere) here[of] += amount;
      }
    }
  if (!all.vat) return alike;
  const rest = (of: 'vat' | 'net', delivered: number) => {
    const whole = lines.reduce((n, l) => n + l[of], 0);
    const credit = whole * (1 - left);
    const known = Math.min(credit, all[of]);
    const own = all[of] ? (here[of] * known) / all[of] : 0;
    const others = whole - known;
    const kept = others > 0 ? 1 - (credit - known) / others : 0;
    // As an amount: a share next to zero is one that Money can't multiply by.
    return fyo.pesa(Math.max(0, (delivered - own) * kept).toFixed(6));
  };
  return { vat: rest('vat', vat.float), net: rest('net', net.float) };
}

/**
 * The part of a sale's VAT delivered from `from` (null: from the beginning)
 * to `to`, in the books' currency, and the last such day. The same of a bill,
 * by the days on which its goods came (issue 450).
 */
export async function deliveredVat(
  doc: Doc,
  accounts: Set<string>,
  from: string | null,
  to: string
): Promise<Delivered | null> {
  const { fyo } = doc;
  const rows = new Set(
    ((doc.taxes ?? []) as Doc[]).flatMap((r, i) =>
      accounts.has(text(r.account)) ? [i] : []
    )
  );
  if (!rows.size) return null;
  const shares = (await taxRowShares(doc as Invoice, rows))?.shares;
  const isBill = doc.schemaName === ModelNameEnum.PurchaseInvoice;
  const own = await shippedFrom(fyo, text(doc.name), isBill);
  const posted = (doc as Invoice).getPostedLineAmounts().lines;
  const rate = (doc as Invoice).exchangeRate ?? 1;
  let vat = fyo.pesa(0);
  let net = fyo.pesa(0);
  let last = '';
  let first = '';
  const lines: LineOut[] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries()) {
    const share = shares?.get(i);
    const quantity = Number(row.quantity ?? 0);
    if (quantity <= 0) continue;
    // Every line takes its own units, one without VAT too.
    const days =
      own(text(row.item), quantity) ?? (await shipmentDays(fyo, doc, row));
    if (!share || share.isZero()) continue;
    const lineNet = posted[i].mul(rate);
    const stated = deliveredOnOf(row.description);
    lines.push({
      ...{ item: text(row.item), units: quantity },
      ...{ vat: share.float, net: lineNet.float },
      leftBy: (day) =>
        days.first ? days.leftBy(day) : stated && stated <= day ? quantity : 0,
    });
    let part = 0;
    let day = '';
    if (days.first) {
      part = days.leftBy(to) - (from ? days.leftBy(dayBefore(from)) : 0);
      day = days.lastBy(to) ?? '';
    } else if (stated && stated <= to && (!from || stated >= from)) {
      part = quantity;
      day = stated;
    }
    if (part <= 0) continue;
    vat = vat.add(share.mul(quantityText(part / quantity)));
    net = net.add(lineNet.mul(quantityText(part / quantity)));
    if (day > last) last = day;
    const began = days.first ?? day;
    if (!first || began < first) first = began;
  }
  return vat.isZero() ? null : { vat, net, first, day: last, lines };
}

export async function acrossOf(
  fyo: Fyo,
  sales: Row[],
  from: string | null,
  to: string,
  /** Bills instead of sales, with the accounts of their VAT (issue 450). */
  bills?: { accounts: Set<string> },
  /** Filled in: by sale, the first day of what was delivered. */
  firstDays?: Map<string, string>
): Promise<SaleAcross[]> {
  const schemaName = bills ? ModelNameEnum.PurchaseInvoice : SalesInvoice;
  const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
  if (!sales.length) return [];
  const accounts = bills?.accounts ?? (await outputVatAccounts(fyo));
  const left = await leftOf(fyo, sales, accounts, schemaName);
  const found: SaleAcross[] = [];
  for (const r of sales) {
    const name = text(r.name);
    const factor = left.get(name) ?? 1;
    if (factor <= 0) continue;
    const doc = await fyo.doc.getDoc(schemaName, name);
    const its = await deliveredVat(doc, accounts, from, to);
    if (!its) continue;
    const rest = await leftOfPart(doc, its, factor, from, to);
    const vat = roundHalfAwayFromZero(rest.vat, decimals);
    if (vat.isZero()) continue;
    firstDays?.set(name, its.first);
    found.push({
      name,
      party: text(r.party),
      invoiceDate: dayOf(r),
      delivered: its.day,
      vat: moneyToString(vat),
      net: moneyToString(roundHalfAwayFromZero(rest.net, decimals)),
    });
  }
  return found;
}

/** One line for a sale, also where two of its parts are in the list. */
function joined(fyo: Fyo, ...parts: SaleAcross[][]): SaleAcross[] {
  const out = new Map<string, SaleAcross>();
  for (const x of parts.flat()) {
    const its = out.get(x.name);
    const sum = (of: 'vat' | 'net') =>
      its ? moneyToString(fyo.pesa(its[of]).add(x[of])) : x[of];
    out.set(x.name, {
      ...x,
      ...{ vat: sum('vat'), net: sum('net') },
      delivered:
        its && its.delivered > x.delivered ? its.delivered : x.delivered,
    });
  }
  return [...out.values()];
}

/** The list as the answer has it; null for none. */
export function listOf(
  fyo: Fyo,
  found: SaleAcross[],
  most = NAMED
): SalesAcross | null {
  if (!found.length) return null;
  const total = (of: 'vat' | 'net') =>
    moneyToString(found.reduce((a, x) => a.add(x[of]), fyo.pesa(0)));
  found.sort(
    (a, b) =>
      a.invoiceDate.localeCompare(b.invoiceDate) ||
      a.name.localeCompare(b.name, 'en', { numeric: true })
  );
  return {
    count: found.length,
    vat: total('vat'),
    net: total('net'),
    currency: companyCurrency(fyo),
    sales: found.slice(0, most),
  };
}

/** Sales to look at, and the days of delivery that count. */
interface Asked {
  sales: Row[];
  from: string | null;
  to: string;
}
type Way = 'usual' | 'owed' | 'askMethod' | 'notOwed';

/**
 * Issue 336: those whose VAT goes another way on the two days, apart: `owed`
 * for delivered while the company deducted, `askMethod` for the other way,
 * `notOwed` for a percentage of revenue on both. A sale delivered in parts
 * goes by the day of each part.
 */
async function byMethod(fyo: Fyo, { sales, from, to }: Asked) {
  const out: Record<Way, SaleAcross[]> = {
    usual: [],
    owed: [],
    askMethod: [],
    notOwed: [],
  };
  const cuts = (await methodChangeDays(fyo)).filter(
    (day) => day > (from ?? '') && day <= to
  );
  const rows = new Map(sales.map((r) => [text(r.name), r]));
  const spans = [from, ...cuts].map((first, i) => ({
    first,
    last: cuts[i] ? dayBefore(cuts[i]) : to,
  }));
  const firstDays = new Map<string, string>();
  for (const whole of await acrossOf(
    fyo,
    sales,
    from,
    to,
    undefined,
    firstDays
  )) {
    const row = rows.get(whole.name);
    // Most sales are on one side of every change: read only once.
    const first = firstDays.get(whole.name) ?? '';
    const isCut = cuts.some((day) => first < day && day <= whole.delivered);
    const parts = new Map<Way, SaleAcross[]>();
    for (const { first, last } of isCut ? spans : []) {
      const [x] = await acrossOf(fyo, row ? [row] : [], first, last);
      if (!x) continue;
      const way = await wayOf(fyo, x);
      parts.set(way, [...(parts.get(way) ?? []), x]);
    }
    if (!parts.size) {
      out[await wayOf(fyo, whole)].push(whole);
      continue;
    }
    // The last part is the whole less the others: no dong is lost.
    const rest = { vat: fyo.pesa(whole.vat), net: fyo.pesa(whole.net) };
    const all = [...parts];
    for (const [i, [way, its]] of all.entries()) {
      const own = (of: 'vat' | 'net') => {
        if (i === all.length - 1) return moneyToString(rest[of]);
        const sum = its.reduce((a, x) => a.add(x[of]), fyo.pesa(0));
        rest[of] = rest[of].sub(sum);
        return moneyToString(sum);
      };
      out[way].push({
        ...whole,
        delivered: its[its.length - 1].delivered,
        ...{ vat: own('vat'), net: own('net') },
      });
    }
  }
  return out;
}

/** What of these sales was delivered up to `to` on the direct method. */
export const onRevenueOf = async (fyo: Fyo, sales: Row[], to: string) =>
  (await byMethod(fyo, { sales, from: null, to })).askMethod;

async function wayOf(fyo: Fyo, x: SaleAcross): Promise<Way> {
  const vat = await saleVatOn(fyo, x.delivered, x.invoiceDate);
  if (vat === 'askMethod' || vat === 'notOwed') return vat;
  return vat === 'owed' &&
    (await paidAnotherWay(fyo, x.delivered, x.invoiceDate))
    ? vat
    : 'usual';
}

/** How long after the change a sale is asked about, in days. */
export const ASKED_DAYS = 92;

/**
 * Sales of the first months on the direct method whose day of delivery the
 * books don't know, for the last return before it.
 */
async function maybeBefore(fyo: Fyo, from: string, to: string) {
  const next = addDays(to, 1);
  const since = await onRevenueSince(fyo, next);
  if (!since || since.taxpayer || since.day <= from)
    return { asked: null, said: null };
  const sales = await postedIn(
    fyo,
    SalesInvoice,
    [...INVOICE, 'tillSession'],
    next,
    addDays(since.day, ASKED_DAYS)
  );
  const accounts = await outputVatAccounts(fyo);
  const left = await leftOf(fyo, sales, accounts);
  const found: SaleAcross[] = [];
  const said: SaleAcross[] = [];
  for (const r of sales) {
    const name = text(r.name);
    if (r.tillSession || !((left.get(name) ?? 1) > 0)) continue;
    const doc = await fyo.doc.getDoc(SalesInvoice, name);
    const vat = await vatOnSale(doc, accounts);
    if (!vat?.dayUnknown || vat.ask) continue;
    const posted = (doc as Invoice).getPostedLineAmounts().lines;
    const net = vat.lines
      .reduce((a, i) => a.add(posted[i]), fyo.pesa(0))
      .mul((doc as Invoice).exchangeRate ?? 1);
    const decimals = getCurrencyMinorUnit(companyCurrency(fyo))?.decimals ?? 2;
    const rest = (m: Money) =>
      moneyToString(
        roundHalfAwayFromZero(
          m.mul(quantityText(left.get(name) ?? 1)),
          decimals
        )
      );
    if (!Number(rest(vat.amount))) continue;
    // Kept in the recorded call only, as it changes no VAT: said, not asked.
    const day = (await statedDay(fyo, name, Infinity)) ?? '';
    const isAfter = day >= since.day && day <= dayOf(r);
    (isAfter ? said : found).push({
      name,
      party: text(r.party),
      invoiceDate: dayOf(r),
      delivered: isAfter ? day : '',
      vat: rest(vat.amount),
      net: rest(net),
    });
  }
  const withSince = (x: SalesAcross | null) =>
    x ? { ...x, since: since.day } : null;
  return {
    asked: withSince(listOf(fyo, found)),
    said: withSince(listOf(fyo, said)),
  };
}

const parentsOf = (rows: Row[]) => rows.map((r) => text(r.parent));
const ordersOf = (rows: Row[]) =>
  rows.map((r) => text(r.orderItem)).filter(Boolean);

/** Delivered from `from` to `to`, and invoiced after it. */
async function invoicedLater(
  fyo: Fyo,
  from: string,
  to: string,
  out: Row[]
): Promise<Asked> {
  const shipped = out.map((r) => text(r.name));
  const lines = await inParts(
    fyo,
    ShipmentItem,
    ['orderItem'],
    'parent',
    shipped
  );
  const names = [
    ...parentsOf(
      await inParts(
        fyo,
        SalesInvoiceItem,
        ['parent'],
        'orderItem',
        ordersOf(lines)
      )
    ),
    ...(await statedSales(fyo, from, to)),
  ];
  const sales = [
    ...(await inParts(fyo, SalesInvoice, INVOICE, 'backReference', shipped)),
    ...(await inParts(fyo, SalesInvoice, INVOICE, 'name', [
      ...names,
      // A shipment made from the sale, with the day the goods had left.
      ...out.map((r) => text(r.backReference)),
    ])),
  ].filter((r) => isLive(r) && !r.returnAgainst && dayOf(r) > to);
  return { sales: byName(sales), from, to };
}

/** Units as a person has them, without float noise. */
const tidy = (n: number) => Number(n.toFixed(6));

const byName = (rows: Row[]) => [
  ...new Map(rows.map((r) => [text(r.name), r])).values(),
];

/** Invoiced from `from` to `to`, and delivered before it. */
async function deliveredEarlier(
  fyo: Fyo,
  from: string,
  to: string
): Promise<Asked> {
  const sales = await postedIn(fyo, SalesInvoice, INVOICE, from, to);
  const names = sales.map((r) => text(r.name));
  const lines = (
    await inParts(
      fyo,
      SalesInvoiceItem,
      ['parent', 'orderItem', 'description'],
      'parent',
      names
    )
  ).filter((r) => r.orderItem || deliveredOnOf(r.description));
  const moved = await inParts(
    fyo,
    ShipmentItem,
    ['parent', 'orderItem'],
    'orderItem',
    ordersOf(lines)
  );
  const before = new Set(
    (
      await inParts(fyo, Shipment, SHIPMENT, 'name', [
        ...parentsOf(moved),
        ...sales.map((r) => text(r.backReference)),
      ])
    )
      .filter((r) => isLive(r) && !r.returnAgainst && dayOf(r) < from)
      .map((r) => text(r.name))
  );
  const orders = new Set(
    ordersOf(moved.filter((r) => before.has(text(r.parent))))
  );
  // Those with a shipment made from them, with the day the goods had left.
  const madeFrom = new Set(
    (await inParts(fyo, Shipment, SHIPMENT, 'backReference', names))
      .filter((r) => isLive(r) && !r.returnAgainst && dayOf(r) < from)
      .map((r) => text(r.backReference))
  );
  const found = new Set(
    lines
      .filter(
        (r) =>
          orders.has(text(r.orderItem)) ||
          (deliveredOnOf(r.description) ?? from) < from
      )
      .map((r) => text(r.parent))
  );
  return {
    sales: sales.filter(
      (r) =>
        found.has(text(r.name)) ||
        madeFrom.has(text(r.name)) ||
        before.has(text(r.backReference))
    ),
    from: null,
    to: dayBefore(from),
  };
}

type Line = { of: string; item: string; order: string; quantity: number };
const EPS = 1e-6;
const lineOf = (r: Row): Line => ({
  of: text(r.parent),
  item: text(r.item),
  order: text(r.orderItem),
  quantity: Number(r.quantity ?? 0),
});
const LINE = ['parent', 'item', 'orderItem', 'quantity'];

const byKey = <T>(xs: T[], key: (x: T) => string) => {
  const out = new Map<string, T[]>();
  for (const x of xs) {
    const its = out.get(key(x));
    if (its) its.push(x);
    else out.set(key(x), [x]);
  }
  return out;
};
const byOrder = (lines: Line[]) => byKey(lines, (l) => l.order);
const keyOf = (l: Line) => `${l.of}\n${l.order}`;

/** How many of `n` units of a shipment's line came back; taken once. */
function takeBack(back: Line[], l: Line, n: number): number {
  let took = 0;
  for (const b of back) {
    if (b.of !== l.of || b.item !== l.item || b.order !== l.order) continue;
    const units = Math.min(n - took, b.quantity);
    b.quantity -= units;
    took += units;
  }
  return took;
}

const restKey = (l: Line) => `${keyOf(l)}\n${l.item}`;
const goodsOf = (l: Line) => `${l.of}\n${l.item}`;
const sumBy = (lines: Line[], key: (l: Line) => string) => {
  const out = new Map<string, number>();
  for (const l of lines)
    out.set(key(l), (out.get(key(l)) ?? 0) + Math.abs(l.quantity));
  return out;
};

/**
 * What the invoices made from these shipments leave of them, by the
 * shipment's lines (`restKey`), as the draft for the rest counts it
 * (models/inventory/uninvoiced.ts). `forOrder`: units that came back on a
 * return that names a credit note of the order's own invoice, by order line,
 * less those that the shipment's own invoices have (`kept`). `above`: units
 * of those invoices beyond their shipment, for others of the order.
 */
async function restOfBilled(fyo: Fyo, names: string[]) {
  const ofShipments = async (schemaName: string, itemSchema: string) => {
    const rows = await inParts(
      fyo,
      schemaName,
      INVOICE,
      schemaName === SalesInvoice ? 'backReference' : 'name',
      names
    );
    const of = new Map(
      rows
        .filter((r) => isLive(r) && !r.returnAgainst)
        .map((r) => [text(r.name), text(r.backReference)])
    );
    if (schemaName !== SalesInvoice) for (const n of of.keys()) of.set(n, n);
    return {
      of,
      lines: (await inParts(fyo, itemSchema, LINE, 'parent', of.keys()))
        .map(lineOf)
        .map((l) => ({ ...l, doc: l.of, of: of.get(l.of)! })),
    };
  };
  const shipped = await ofShipments(Shipment, ShipmentItem);
  const billed = await ofShipments(SalesInvoice, SalesInvoiceItem);
  const notes = new Map(
    (
      await inParts(
        fyo,
        SalesInvoice,
        INVOICE,
        'returnAgainst',
        billed.of.keys()
      )
    )
      .filter(isLive)
      .map((r) => [text(r.name), billed.of.get(text(r.returnAgainst))!])
  );
  const credited = sumBy(
    (await inParts(fyo, SalesInvoiceItem, LINE, 'parent', notes.keys()))
      .map(lineOf)
      .map((l) => ({ ...l, of: notes.get(l.of)! })),
    goodsOf
  );
  const returns = await returnsOf(fyo, names);
  const back = sumBy(returns, goodsOf);
  const others = new Set(
    (
      await inParts(
        fyo,
        SalesInvoice,
        INVOICE,
        'name',
        returns.map((l) => l.note)
      )
    )
      .filter((r) => isLive(r) && r.returnAgainst && !notes.has(text(r.name)))
      .map((r) => text(r.name))
  );
  const forOrders = returns.filter((l) => others.has(l.note));
  const backForOrder = sumBy(forOrders, goodsOf);
  const forOrdersOf = byKey(forOrders, goodsOf);
  const forOrder = new Map<string, number>();
  const kept = new Map<string, number>();
  const above = new Map<string, { units: number; names: string[] }>();
  const came = sumBy(shipped.lines, goodsOf);
  const invoiced = sumBy(billed.lines, goodsOf);
  const rest = new Map<string, number>();
  const billedOf = byKey(billed.lines, goodsOf);
  for (const [key, lines] of byKey(shipped.lines, goodsOf)) {
    const x = {
      shipped: came.get(key) ?? 0,
      back: back.get(key) ?? 0,
      invoiced: invoiced.get(key) ?? 0,
      credited: credited.get(key) ?? 0,
      backForOrder: backForOrder.get(key) ?? 0,
    };
    let left = unitsLeft(x);
    const own = x.invoiced - Math.min(x.credited, x.back - x.backForOrder);
    let over = Math.max(0, own - (x.shipped - x.back));
    // As the year's list has it (goodsAcrossYearEnd, `pair`): billed beyond
    // what was shipped, less what is credited for goods that didn't come back.
    const goods = x.back - x.backForOrder + Math.min(x.backForOrder, over);
    let beyond =
      x.invoiced - x.shipped - Math.max(0, x.credited - Math.max(0, goods));
    for (const l of forOrdersOf.get(key) ?? []) {
      const took = Math.min(l.quantity, over);
      over -= took;
      forOrder.set(l.order, (forOrder.get(l.order) ?? 0) + l.quantity - took);
      kept.set(l.order, (kept.get(l.order) ?? 0) + took);
    }
    // The line of the invoice's own order first, as the year's list has it.
    const claims = (billedOf.get(key) ?? []).map((l) => ({ ...l }));
    const open = lines.map((l) => {
      let n = l.quantity;
      for (const c of claims) {
        if (c.order !== l.order) continue;
        const took = Math.min(n, c.quantity);
        c.quantity -= took;
        n -= took;
      }
      return { l, n };
    });
    for (const c of claims) {
      const took = Math.min(c.quantity, beyond);
      if (!c.order || took <= EPS) continue;
      beyond -= took;
      const its = above.get(c.order) ?? { units: 0, names: [] };
      its.units += took;
      its.names.push(c.doc);
      above.set(c.order, its);
    }
    for (const { l, n } of [...open].reverse()) {
      const took = Math.min(n, left);
      left -= took;
      rest.set(restKey(l), (rest.get(restKey(l)) ?? 0) + took);
    }
  }
  return { rest, forOrder, kept, above, invoices: billed.of };
}

/** A shipment's own price of an item, each unit; before tax. */
export async function pricesOn(fyo: Fyo, shipments: Iterable<string>) {
  const sums = new Map<string, { units: number; amount: Money }>();
  for (const r of await inParts(
    fyo,
    ShipmentItem,
    ['parent', 'item', 'quantity', 'amount'],
    'parent',
    shipments
  )) {
    const key = goodsOf(lineOf(r));
    const its = sums.get(key) ?? { units: 0, amount: fyo.pesa(0) };
    its.units += Number(r.quantity ?? 0);
    its.amount = its.amount.add(fyo.pesa(text(r.amount) || 0));
    sums.set(key, its);
  }
  return (shipment: string, item: string, units: number) => {
    const its = sums.get(`${shipment}\n${item}`);
    return its?.units
      ? its.amount.mul(quantityText(units / its.units))
      : fyo.pesa(0);
  };
}

/** Which items are counted in whole pieces. */
export async function wholeItems(fyo: Fyo, items: Iterable<string>) {
  const units = await inParts(
    fyo,
    ModelNameEnum.Item,
    ['name', 'unit'],
    'name',
    items
  );
  const whole = new Set(
    (
      await inParts(
        fyo,
        ModelNameEnum.UOM,
        ['name', 'isWhole'],
        'name',
        units.map((r) => text(r.unit))
      )
    )
      .filter((r) => Number(r.isWhole))
      .map((r) => text(r.name))
  );
  return new Set(
    units.filter((r) => whole.has(text(r.unit))).map((r) => text(r.name))
  );
}

/** Goods that left in the period and that no posted invoice bills. */
async function notInvoiced(
  fyo: Fyo,
  out: Row[]
): Promise<GoodsNotInvoiced | null> {
  const names = out.map((r) => text(r.name));
  const made = await billedDirectly(fyo, out);
  const open = out.filter((r) => !made.fromInvoice.has(text(r.name)));
  if (!open.length) return null;
  const lines = (await inParts(fyo, ShipmentItem, LINE, 'parent', names)).map(
    lineOf
  );
  const back = await returnsOf(fyo, names);
  const left = await unbilledOrders(
    fyo,
    lines.map((l) => l.order)
  );
  const own = await restOfBilled(fyo, [...made.billed]);
  const vat = await withVat(fyo, lines);
  const cameBack = sumBy(back, goodsOf);
  /** By shipment, then item. */
  type Its = Map<string, { n: number; shipped: number }>;
  const found = new Map<string, Its>();
  // A line's rest, once for the lines that have it together.
  const once = (from: Map<string, number>, key: string) => {
    const n = from.get(key) ?? 0;
    from.delete(key);
    return n;
  };
  for (const l of lines) {
    if (made.fromInvoice.has(l.of) || !vat(l)) continue;
    const n = l.order
      ? once(left.rest, keyOf(l))
      : made.billed.has(l.of)
      ? once(own.rest, restKey(l))
      : l.quantity - takeBack(back, l, l.quantity);
    const its: Its = found.get(l.of) ?? new Map<string, never>();
    const it = its.get(l.item) ?? { n: 0, shipped: 0 };
    its.set(l.item, { n: it.n + n, shipped: it.shipped + l.quantity });
    found.set(l.of, its);
  }
  const whole = await wholeItems(
    fyo,
    lines.map((l) => l.item)
  );
  const small: { name: string; item: string; n: number }[] = [];
  for (const [name, its] of found) {
    for (const [item, { n, shipped }] of its) {
      const kept = shipped - (cameBack.get(`${name}\n${item}`) ?? 0);
      const isSmall = isSmallRest(n, kept, whole.has(item));
      if (n > EPS && isSmall) small.push({ name, item, n });
      if (n <= EPS || isSmall) its.delete(item);
    }
    if (!its.size) found.delete(name);
  }
  const madeOf = byKey([...own.invoices], ([, of]) => of);
  const partlyOf = (name: string): PartlyInvoiced | null => {
    const invoices = [
      ...(madeOf.get(name) ?? []).map(([n]) => n),
      ...(left.invoices.get(name) ?? []),
    ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (!invoices.length) return null;
    return {
      invoices: [...new Set(invoices)],
      goods: [...found.get(name)!].map(([item, { n, shipped }]) => ({
        ...{ item, rest: tidy(n), shipped: tidy(shipped) },
      })),
    };
  };
  const rows = open
    .filter((r) => found.has(text(r.name)))
    .map((r) => {
      const partly = partlyOf(text(r.name));
      return {
        ...{ name: text(r.name), party: text(r.party), date: dayOf(r) },
        ...(partly ? { partly } : {}),
      };
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.name.localeCompare(b.name, 'en', { numeric: true })
    );
  if (!rows.length) return null;
  // A list of nothing but these is the year's end's to give.
  const tiny = small.length ? await smallRestsOf(fyo, small) : null;
  const words = [
    ...(rows.some((r) => r.partly) ? partlyOnReturn(fyo) : []),
    ...(tiny ? [tiny.words] : []),
  ];
  return {
    count: rows.length,
    shipments: rows.slice(0, NAMED),
    ...(tiny ? { small: tiny } : {}),
    ...(words.length ? { words: paragraphs(words) } : {}),
  };
}

/** Shipments with less than 1% of an item left: one line for all of them. */
export async function smallRestsOf(
  fyo: Fyo,
  rests: { name: string; item: string; n: number }[]
): Promise<SmallRests> {
  const names = [...new Set(rests.map((r) => r.name))].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true })
  );
  const price = await pricesOn(fyo, names);
  const amount = rests.reduce(
    (n, r) => n.add(price(r.name, r.item, r.n)),
    fyo.pesa(0)
  );
  return smallRests(fyo, 'smallNotInvoiced', names, amount);
}

/**
 * The shipments that a posted invoice was made from (`billed`), and those that
 * were made from one: these count as invoiced whatever their quantity.
 */
async function billedDirectly(
  fyo: Fyo,
  out: Row[]
): Promise<{ billed: Set<string>; fromInvoice: Set<string> }> {
  const names = out.map((r) => text(r.name));
  const from = await inParts(
    fyo,
    SalesInvoice,
    INVOICE,
    'backReference',
    names
  );
  const own = new Set(
    (
      await inParts(
        fyo,
        SalesInvoice,
        INVOICE,
        'name',
        out.map((r) => text(r.backReference))
      )
    )
      .filter(isLive)
      .map((r) => text(r.name))
  );
  const fromInvoice = new Set(
    out.filter((r) => own.has(text(r.backReference))).map((r) => text(r.name))
  );
  const billed = new Set(
    from
      .filter((r) => isLive(r) && !r.returnAgainst)
      .map((r) => text(r.backReference))
      .filter((name) => !fromInvoice.has(name))
  );
  return { billed, fromInvoice };
}

/** What came back, as units of the shipment it had left on. */
async function returnsOf(
  fyo: Fyo,
  names: string[]
): Promise<(Line & { note: string })[]> {
  const returns = new Map(
    (await inParts(fyo, Shipment, SHIPMENT, 'returnAgainst', names))
      .filter(isLive)
      .map((r) => [text(r.name), r])
  );
  return (await inParts(fyo, ShipmentItem, LINE, 'parent', returns.keys())).map(
    (r) => {
      const l = lineOf(r);
      const its = returns.get(l.of)!;
      return {
        ...{ ...l, of: text(its.returnAgainst), quantity: -l.quantity },
        /** The credit note it names. */
        note: text(its.backReference),
      };
    }
  );
}

/**
 * Units of an order line that left on a shipment and no posted invoice bills,
 * by both. What is billed was for the goods that left first, in any period.
 */
async function unbilledOrders(
  fyo: Fyo,
  orders: string[]
): Promise<{ rest: Map<string, number>; invoices: Map<string, string[]> }> {
  const moved = await inParts(fyo, ShipmentItem, LINE, 'orderItem', orders);
  const moves = new Map(
    (await inParts(fyo, Shipment, SHIPMENT, 'name', parentsOf(moved)))
      .filter(isLive)
      .map((r) => [text(r.name), r])
  );
  // Of those with an invoice of their own, the order's has what that leaves.
  const { billed: billedOwn, fromInvoice } = await billedDirectly(
    fyo,
    [...moves.values()].filter((r) => !r.returnAgainst)
  );
  const own = new Set([...billedOwn, ...fromInvoice]);
  const after = await restOfBilled(fyo, [...billedOwn]);
  const billed = await inParts(
    fyo,
    SalesInvoiceItem,
    LINE,
    'orderItem',
    orders
  );
  const bills = new Map(
    (await inParts(fyo, SalesInvoice, INVOICE, 'name', parentsOf(billed)))
      .filter(isLive)
      .map((r) => [text(r.name), r])
  );
  const ofShipment = (r: Row | undefined): boolean =>
    !!r &&
    (own.has(text(r.backReference)) ||
      ofShipment(bills.get(text(r.returnAgainst))));
  const lines = byOrder(moved.map(lineOf).filter((l) => l.quantity > 0));
  const claims = byOrder(billed.map(lineOf));
  const back = await returnsOf(fyo, [...moves.keys()]);
  const left = new Map<string, number>();
  const invoices = new Map<string, string[]>();
  for (const [order, shipped] of lines) {
    const its = shipped.filter((l) => moves.has(l.of));
    let returned = after.forOrder.get(order) ?? 0;
    const stays = its
      .filter((l) => !fromInvoice.has(l.of))
      .map((l) => {
        if (billedOwn.has(l.of)) {
          const quantity = after.rest.get(restKey(l)) ?? 0;
          after.rest.delete(restKey(l));
          return { ...l, quantity };
        }
        const took = takeBack(back, l, l.quantity);
        returned += took;
        return { ...l, quantity: l.quantity - took };
      })
      .sort((a, b) => {
        const [x, y] = [a, b].map((l) => dayOf(moves.get(l.of)!));
        return x === y ? (a.of < b.of ? -1 : 1) : x < y ? -1 : 1;
      });
    let claimed = after.above.get(order)?.units ?? 0;
    let credited = -(after.kept.get(order) ?? 0);
    const names = new Set(after.above.get(order)?.names);
    for (const l of claims.get(order) ?? []) {
      const b = bills.get(l.of);
      if (!b || ofShipment(b)) continue;
      if (l.quantity > 0) {
        claimed += l.quantity;
        names.add(l.of);
      } else credited -= l.quantity;
    }
    // A credit note for goods that stayed with the customer unbills nothing.
    claimed -= Math.min(Math.max(0, credited), returned);
    // An invoice that a shipment was made from is for that shipment.
    for (const l of its)
      if (bills.has(text(moves.get(l.of)!.backReference)))
        claimed -= l.quantity;
    claimed = Math.max(0, claimed);
    for (const l of stays) {
      const took = Math.min(l.quantity, claimed);
      claimed -= took;
      if (took > EPS)
        invoices.set(l.of, [...(invoices.get(l.of) ?? []), ...names]);
      left.set(keyOf(l), (left.get(keyOf(l)) ?? 0) + l.quantity - took);
    }
  }
  return { rest: left, invoices };
}

/** Whether a line's goods are sold with VAT; so is one with no tax set. */
async function withVat(fyo: Fyo, lines: Line[]) {
  const items = new Map(
    (
      await inParts(
        fyo,
        ModelNameEnum.Item,
        ['name', 'tax'],
        'name',
        lines.map((l) => l.item)
      )
    ).map((r) => [text(r.name), text(r.tax)])
  );
  const orders = new Map(
    (
      await inParts(
        fyo,
        ModelNameEnum.SalesOrderItem,
        ['name', 'tax'],
        'name',
        lines.map((l) => l.order)
      )
    ).map((r) => [text(r.name), text(r.tax)])
  );
  const taxOf = (l: Line) => orders.get(l.order) || items.get(l.item) || '';
  const taxed = await outputVatTaxes(fyo, lines.map(taxOf));
  return (l: Line) => {
    const tax = taxOf(l);
    return !tax || taxed.has(tax);
  };
}

const dmy = (d: string) =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const namesOf = (rows: { name: string; at: string }[], count: number) =>
  rows
    .slice(0, 20)
    .map((r) => `${r.name} (${dmy(r.at)})`)
    .join(', ') + (count > 20 ? `, and ${count - 20} more` : '');
const salesNames = (x: SalesAcross, at: 'invoiceDate' | 'delivered') =>
  namesOf(
    x.sales.map((r) => ({ name: r.name, at: r[at] })),
    x.count
  );

/** For the agent, in English; the page has its own words. */
function messageOf(x: Omit<SalesAcrossPeriods, 'message'>): string {
  const out: string[] = [];
  if (x.invoicedLater)
    out.push(
      `Delivered or completed in this period and invoiced after it: ${
        x.invoicedLater.count
      }, with ${x.invoicedLater.vat} ${
        x.invoicedLater.currency
      } of VAT after credit notes (invoice dates: ${salesNames(
        x.invoicedLater,
        'invoiceDate'
      )}). This return doesn't have that VAT; the return for the invoice's period does.`
    );
  if (x.deliveredEarlier)
    out.push(
      `Invoiced in this period and delivered or completed before it: ${
        x.deliveredEarlier.count
      }, with ${x.deliveredEarlier.vat} ${
        x.deliveredEarlier.currency
      } of VAT after credit notes (delivery days: ${salesNames(
        x.deliveredEarlier,
        'delivered'
      )}). This return has that VAT.`
    );
  if (out.length)
    out.push(
      'The accountant says on which return it belongs. It goes on one only: put on the one, it comes off the other. Tell the Human before anything is filed, or if the earlier return is filed already.'
    );
  for (const s of x.beforeDirect?.sales ?? [])
    out.push(
      `${s.name}: delivered on ${dmy(s.delivered)}, invoiced on ${dmy(
        s.invoiceDate
      )}, after the change to the direct method. As we read the law, its ${
        s.net
      } and ${s.vat} ${
        x.beforeDirect!.currency
      } of VAT belong on this return: the lines of its rate would be higher by them, and with them the tax in [40], or the credit in [43] lower. No other return of this form has them.`
    );
  if (x.beforeDirect)
    out.push(
      `${
        x.beforeDirect.count > NAMED
          ? `There are ${x.beforeDirect.count - NAMED} more of these. `
          : ''
      }The Human asks the accountant before this is filed. If this return is filed already, they ask about a supplementary one. If the accountant puts these sales on this return, they must stay out of 04/GTGT, or they are taxed twice. Don't take the VAT off, and don't change the invoice's date.`
    );
  if (x.maybeBeforeDirect)
    out.push(
      `Invoiced soon after the change to the direct method on ${dmy(
        x.maybeBeforeDirect.since
      )}, with ${x.maybeBeforeDirect.vat} ${
        x.maybeBeforeDirect.currency
      } of VAT, and the books don't say when they were delivered: ${salesNames(
        x.maybeBeforeDirect,
        'invoiceDate'
      )}. Ask the Human for the day. Delivered before the change: as we read the law, their VAT belongs on the return for that day, so the Human asks the accountant before this is filed. Otherwise they have no VAT line: see get_sales_vat_check.`
    );
  for (const s of x.saidAfterDirect?.sales ?? [])
    out.push(
      `${s.name}: you gave ${dmy(
        s.delivered
      )} as the day of delivery, after the change to the direct method on ${dmy(
        x.saidAfterDirect!.since
      )}. If that is right, there is nothing to do.`
    );
  if (x.beforeDeduction)
    out.push(
      `Delivered before the change from the direct method, and invoiced in this period: ${salesNames(
        x.beforeDeduction,
        'delivered'
      )}. This return has their VAT, ${x.beforeDeduction.vat} ${
        x.beforeDeduction.currency
      }. As we read the law, they belong on the last 04/GTGT, by the percentage of revenue. The Human asks the accountant before this is filed. Change nothing.`
    );
  if (x.notInvoiced)
    out.push(
      `Delivered in this period, and Pacioli finds no posted invoice for some or all of it: ${namesOf(
        x.notInvoiced.shipments.map((r) => ({ name: r.name, at: r.date })),
        x.notInvoiced.count
      )}.${
        x.notInvoiced.words
          ? ` ${x.notInvoiced.words.en.replace(/\n/g, ' ')}`
          : ''
      } First look for an invoice to that customer for these goods that isn't linked to the shipment (made by hand or imported), or that is still a draft, and don't draft a second one. If there is a posted one, its VAT is on the return for the invoice's date. The VAT on goods without any is on no return. The invoice for goods is due on the day of delivery: the Human asks the accountant before you draft it and before the return is filed.`
    );
  out.push('No figure is changed.');
  return out.join(' ');
}

/**
 * Whether goods were received in the period that no bill until its end is for
 * (issue 336): something was bought then, so [21] isn't ticked.
 */
export async function receivedNotBilled(
  fyo: Fyo,
  from: string,
  to: string
): Promise<boolean> {
  const { PurchaseReceipt, PurchaseReceiptItem } = ModelNameEnum;
  const { PurchaseInvoice, PurchaseInvoiceItem } = ModelNameEnum;
  const receipts = await postedIn(fyo, PurchaseReceipt, SHIPMENT, from, to);
  if (!receipts.length) return false;
  const names = receipts.map((r) => text(r.name));
  const linesOf = (schema: string, field: string, of: string[]) =>
    inParts(fyo, schema, ['parent', 'orderItem'], field, of);
  const lines = await linesOf(PurchaseReceiptItem, 'parent', names);
  const itsOrders = ordersOf(lines);
  const onOrder = await linesOf(PurchaseInvoiceItem, 'orderItem', itsOrders);
  const bills = [
    ...(await inParts(fyo, PurchaseInvoice, INVOICE, 'backReference', names)),
    ...(await inParts(fyo, PurchaseInvoice, INVOICE, 'name', [
      ...receipts.map((r) => text(r.backReference)),
      ...parentsOf(onOrder),
    ])),
  ].filter((r) => isLive(r) && !r.returnAgainst && dayOf(r) <= to);
  const billed = new Set(bills.map((r) => text(r.name)));
  const ofReceipt = new Set(bills.map((r) => text(r.backReference)));
  const orders = new Set(
    ordersOf(onOrder.filter((l) => billed.has(text(l.parent))))
  );
  return receipts.some(
    (r) =>
      !ofReceipt.has(text(r.name)) &&
      !billed.has(text(r.backReference)) &&
      !lines.some(
        (l) => text(l.parent) === text(r.name) && orders.has(text(l.orderItem))
      )
  );
}

/**
 * Issue 336: delivered on the direct method, and invoiced from `from` to `to`
 * after it. A change inside the period parts it: by the quarter, both days can
 * be on the one return, and its VAT belongs on 04/GTGT all the same.
 */
async function deliveredOnRevenue(
  fyo: Fyo,
  from: string,
  to: string,
  /** Those delivered before `from`: all there are without a change. */
  before: SaleAcross[]
) {
  const cuts = (await methodChangeDays(fyo)).filter(
    (day) => day > from && day <= to
  );
  if (!cuts.length) return before;
  const found: SaleAcross[] = [];
  for (const [i, first] of [from, ...cuts].entries()) {
    const last = cuts[i] ? dayBefore(cuts[i]) : to;
    const its = await byMethod(fyo, await deliveredEarlier(fyo, first, last));
    found.push(...its.askMethod);
  }
  return found;
}

/** What the return of `fromDate` to `toDate` has to ask; null for nothing. */
export async function salesAcrossPeriods(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<SalesAcrossPeriods | null> {
  const out = await postedIn(fyo, Shipment, SHIPMENT, fromDate, toDate);
  const later = await byMethod(
    fyo,
    await invoicedLater(fyo, fromDate, toDate, out)
  );
  const earlier = await byMethod(
    fyo,
    await deliveredEarlier(fyo, fromDate, toDate)
  );
  const maybe = await maybeBefore(fyo, fromDate, toDate);
  const lists = {
    // On revenue on both days (`notOwed`): on no return of this form.
    invoicedLater: listOf(fyo, joined(fyo, later.usual, later.askMethod)),
    beforeDirect: listOf(fyo, later.owed),
    maybeBeforeDirect: maybe.asked,
    saidAfterDirect: maybe.said,
    deliveredEarlier: listOf(
      fyo,
      joined(fyo, earlier.usual, earlier.owed, earlier.notOwed)
    ),
    beforeDeduction: listOf(
      fyo,
      await deliveredOnRevenue(fyo, fromDate, toDate, earlier.askMethod)
    ),
    notInvoiced: await notInvoiced(fyo, out),
  };
  const some = Object.entries(lists).filter(([, x]) => x);
  if (!some.length) return null;
  const found = Object.fromEntries(some) as Omit<SalesAcrossPeriods, 'message'>;
  return { ...found, message: messageOf(found) };
}
