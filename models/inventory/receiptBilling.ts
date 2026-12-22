/**
 * Issue 221 S3 (team/task/vn12/DESIGN-221-s3.md, the lead's OK): what a
 * receipt's units are, per item and batch, at a date, read from the
 * receipt's own history: nothing new is stored.
 *
 * - `unbilled`: units received and not invoiced (what 3389 holds at the
 *   receipt's rate): the receipt's units, less those returns took as
 *   unbilled and those invoices billed, plus those a debit note took back
 *   at the receipt's rate (billed no longer).
 * - `atNet`: billed units already gone back to the supplier at the price
 *   less their discount and not yet taken back by a debit note: those a
 *   receipt return took as billed, and those an invoice billed beyond what
 *   the receipt still held after its returns (their discount stayed on
 *   3389).
 *
 * The rule: a receipt return takes unbilled units first, at the receipt's
 * rate, then billed ones at the rate less their discount per unit; a debit
 * note takes back at net what is `atNet`, and the rest at the receipt's
 * rate, its discount going back to stock (or the cost of goods sold).
 *
 * Each posted document says what it did: a return by its stock value
 * (FIFO takes the lot's head, unlowered units first; an earlier moving-
 * average return went at the net rate), a note by its debits to stock and
 * the cost of goods sold. An invoice's units beyond the receipt are worked
 * out as its posting worked them out. Read-only.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { ModelNameEnum } from 'models/types';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  discountOnGoods,
  handOut,
  receiptDiscountParts,
  receiptDiscountPerUnit,
  receiptLineDiscounts,
  splitPosted,
  within,
  writeMadeStock,
  receiptOf,
  receivedNotBilledAccount,
} from './receiptDiscount';
import { inGoodsMade, shareGone, unitsGone } from './receiptUnits';
import type { IssuedAmount, MadeAmount } from './receiptUnits';
import { decimalsOf, receiptLotsLeft, receiptRatesOf } from './valuation';

export interface ReceiptBilling {
  /** The receipt's rate per unit (its stock entries). */
  rate: Money;
  /** Its invoices' discount per unit up to the date (0 with none). */
  perUnit: Money;
  received: number;
  unbilled: number;
  atNet: number;
}

/** Units, rounded off money's leftovers (a thousandth of a unit). */
const units = (x: number) => Math.round(x * 1000) / 1000;
const keyOf = (item: string, batch: unknown) =>
  `${item}\u0000${(batch as string) || ''}`;
const dayOf = (d: unknown) =>
  storedCalendarDate(d as Date | string) ?? String(d ?? '').slice(0, 10);

/**
 * Verifier v38 S2-1: what the replay worked out for each posted document,
 * so a posted note's or invoice's split is read the way it was posted:
 * a note's units at the receipt's rate per line (in `noteLines`' order),
 * an invoice's units billed beyond what the receipt held, per item\0batch.
 */
export interface ReplaySeen {
  notes: Map<string, number[]>;
  invoices: Map<string, Map<string, number>>;
}

interface Event {
  date: string;
  created: string;
  kind: 'return' | 'invoice' | 'note';
  name: string;
}

/**
 * Per `item\u0000batch`, the receipt's units after every posted document
 * dated on or before `upTo`, but `exclude` (the document being posted).
 * Empty outside a Vietnam company keeping 3389.
 */
/** How many replays ran (receiptBilling calls): tests pin it linear. */
export const replayRuns = { count: 0 };

export async function receiptBilling(
  fyo: Fyo,
  receipt: string,
  upTo: string,
  exclude?: { schemaName: string; name?: string | null },
  /** Filled in: what the replay worked out for each note and invoice. */
  seen?: ReplaySeen,
  /**
   * Verifier v39: only documents posted before this time (their first
   * ledger row's `created`), so the state a posted document's draft saw
   * (postedAt), whatever posted after it, dated before it or not.
   */
  postedBefore?: string,
  /**
   * Verifier v40: each posted note's split, worked out once. It never
   * changes (it is what the note posted, read with what its draft saw), so
   * the replays nested for one reading share it, and each note's
   * draft-state replay runs once: linear in the notes, not doubling.
   */
  splits: Map<string, number[]> = new Map()
): Promise<Map<string, ReceiptBilling>> {
  replayRuns.count++;
  const out = new Map<string, ReceiptBilling>();
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return out;
  const rates = await receiptRatesOf(fyo, receipt);
  if (!rates.size) return out;
  const perUnitNow = await receiptDiscountPerUnit(fyo, receipt, upTo);
  const zero = fyo.pesa(0);
  for (const [k, r] of rates)
    out.set(k, {
      rate: r.rate,
      perUnit: perUnitNow.get(k) ?? zero,
      received: r.received,
      unbilled: r.received,
      atNet: 0,
    });
  const skip = (schemaName: string, name: unknown) =>
    exclude?.schemaName === schemaName && exclude.name === String(name);

  const events: Event[] = [];
  const live = { submitted: true, cancelled: false };
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date', 'created'],
    filters: { returnAgainst: receipt, ...live },
  })) as Record<string, unknown>[]) {
    if (skip(ModelNameEnum.PurchaseReceipt, r.name)) continue;
    events.push({
      date: dayOf(r.date),
      created: String(r.created ?? ''),
      kind: 'return',
      name: String(r.name),
    });
  }
  const invoices = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['name', 'date', 'created', 'returnAgainst'],
    filters: { backReference: receipt, ...live },
  })) as Record<string, unknown>[];
  const billing = invoices.filter((i) => !i.returnAgainst).map((i) => i.name);
  for (const i of invoices) {
    if (i.returnAgainst || skip(ModelNameEnum.PurchaseInvoice, i.name))
      continue;
    events.push({
      date: dayOf(i.date),
      created: String(i.created ?? ''),
      kind: 'invoice',
      name: String(i.name),
    });
  }
  if (billing.length)
    for (const n of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'date', 'created'],
      filters: { returnAgainst: ['in', billing as string[]], ...live },
    })) as Record<string, unknown>[]) {
      if (skip(ModelNameEnum.PurchaseInvoice, n.name)) continue;
      events.push({
        date: dayOf(n.date),
        created: String(n.created ?? ''),
        kind: 'note',
        name: String(n.name),
      });
    }
  events.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.created < b.created
      ? -1
      : a.created > b.created
      ? 1
      : 0
  );

  const posted = postedBefore
    ? await postedAt(
        fyo,
        events.map((e) => e.name)
      )
    : undefined;
  for (const e of events) {
    if (e.date > upTo) break;
    if (posted && !((posted.get(e.name) ?? '\uffff') < (postedBefore ?? '')))
      continue;
    if (e.kind === 'return') {
      const perUnit = await receiptDiscountPerUnit(fyo, receipt, e.date);
      for (const [k, q, value] of await returnedOf(fyo, e.name)) {
        const s = out.get(k);
        if (!s) continue;
        const p = perUnit.get(k) ?? zero;
        const atRate = s.rate.mul(String(q));
        // Issue 287: billed at the receipt's own rate (its VAT is as much as
        // its discount), the value can't tell them: units not yet billed go
        // back first.
        const billed = p.isZero()
          ? perUnit.has(k)
            ? Math.max(0, units(q - s.unbilled))
            : 0
          : Math.min(q, Math.max(0, units(atRate.sub(value).float / p.float)));
        s.unbilled = Math.max(0, units(s.unbilled - (q - billed)));
        s.atNet = units(s.atNet + billed);
      }
    } else if (e.kind === 'invoice') {
      const beyond = new Map<string, number>();
      for (const [k, q] of await billedOf(fyo, e.name, account)) {
        const s = out.get(k);
        if (!s) continue;
        const taken = Math.min(q, s.unbilled);
        s.unbilled = units(s.unbilled - taken);
        s.atNet = units(s.atNet + q - taken);
        beyond.set(k, units(q - taken));
      }
      seen?.invoices.set(e.name, beyond);
    } else {
      const lines = await noteLines(fyo, e.name);
      const known = splits.get(e.name);
      const rated = known ?? (await noteSplit(e, lines));
      splits.set(e.name, rated);
      seen?.notes.set(e.name, rated);
      for (const [i, l] of lines.entries()) {
        const s = out.get(l.key);
        if (!s) continue;
        s.atNet = Math.max(0, units(s.atNet - (l.units - rated[i])));
        s.unbilled = units(s.unbilled + rated[i]);
      }
    }
  }
  return out;

  async function noteSplit(e: Event, lines: NoteLine[]): Promise<number[]> {
    const done = await notePosted(fyo, e.name);
    // Which lines its cost-of-goods-sold debit was for is told by the
    // rule, from the state its draft saw (not what posted after it).
    const saw = async () => {
      const at = (await postedAt(fyo, [e.name])).get(e.name);
      if (!at) return out;
      return receiptBilling(
        fyo,
        receipt,
        e.date,
        { schemaName: ModelNameEnum.PurchaseInvoice, name: e.name },
        undefined,
        at,
        splits
      );
    };
    // Needed only when two or more lines could have taken it.
    const inStock = new Map(done.stock);
    const could = lines.filter((l) => {
      const r = Math.min(l.units, Math.max(0, inStock.get(l.key) ?? 0));
      inStock.set(l.key, units((inStock.get(l.key) ?? 0) - r));
      return l.perUnit !== 0 && r < l.units;
    }).length;
    const state =
      (Math.abs(done.sales) > lines.length && could > 1) || byRule(lines)
        ? await saw()
        : out;
    return splitNote(lines, done, (k) => state.get(k)?.atNet ?? 0);
  }
}

/** A receipt return's units and stock value out, per item and batch. */
async function returnedOf(
  fyo: Fyo,
  name: string
): Promise<[string, number, Money][]> {
  const by = new Map<string, { q: number; v: Money }>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: name,
    },
  })) as Record<string, unknown>[]) {
    const q = Number(r.quantity);
    if (!(q < 0)) continue;
    const k = keyOf(String(r.item), r.batch);
    const at = by.get(k) ?? { q: 0, v: fyo.pesa(0) };
    at.q += -q;
    at.v = at.v.add(fyo.pesa(String(r.value ?? 0)).abs());
    by.set(k, at);
  }
  return [...by].map(([k, x]) => [k, x.q, x.v]);
}

/** An invoice's units on 3389, per item and batch. */
async function billedOf(
  fyo: Fyo,
  name: string,
  account: string
): Promise<[string, number][]> {
  const by = new Map<string, number>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
    fields: ['item', 'batch', 'quantity', 'account'],
    filters: { parent: name },
  })) as Record<string, unknown>[]) {
    if (r.account !== account) continue;
    const k = keyOf(String(r.item), r.batch);
    by.set(k, (by.get(k) ?? 0) + Math.abs(Number(r.quantity ?? 0)));
  }
  return [...by];
}

/**
 * When each document posted: the `created` of its first ledger row (the
 * document's own `created` is when its draft was first saved).
 */
export async function postedAt(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!names.length) return out;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'created'],
    filters: { referenceName: ['in', names] },
  })) as Record<string, unknown>[]) {
    const name = String(r.referenceName);
    const at = String(r.created ?? '');
    if (!out.has(name) || at < out.get(name)!) out.set(name, at);
  }
  return out;
}

/**
 * What a posted debit note took back at the receipt's rate, as it posted
 * it: per item and batch, the units its value-only stock entries raised
 * (1561), and its debit to the cost of goods sold (632), which carries no
 * item.
 */
export async function notePosted(
  fyo: Fyo,
  name: string
): Promise<{ stock: Map<string, number>; sales: number }> {
  const stock = new Map<string, number>();
  let inStock = 0;
  let onMade = 0;
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: name,
    },
  })) as Record<string, unknown>[]) {
    if (Number(e.quantity ?? 0) !== 0) continue;
    const k = keyOf(String(e.item), e.batch);
    const lots = JSON.parse(String(e.lots ?? '[]')) as {
      source: string;
      quantity: number;
    }[];
    // Issue 302: on goods made of its units, which had left the stock.
    if ((await inGoodsMade(fyo, [lots[0]?.source])).size) {
      onMade += Number(e.value ?? 0);
      continue;
    }
    inStock += Number(e.value ?? 0);
    stock.set(
      k,
      units((stock.get(k) ?? 0) + lots.reduce((a, l) => a + l.quantity, 0))
    );
  }
  // Issues 287, 302: a note may post to the accounts the goods were issued to
  // as well. `sales`: all of it but the stock.
  const split = await noteSplitPosted(fyo, name);
  if (split.vat) return { stock, sales: split.total.float - inStock };
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold as string;
  const sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceType: ModelNameEnum.PurchaseInvoice,
        referenceName: name,
        account: cost || '',
        reverted: false,
      },
    })) as Record<string, unknown>[]
  ).reduce((a, r) => a + Number(r.debit ?? 0) - Number(r.credit ?? 0), 0);
  const issued = split.issued.reduce((a, x) => a + x.amount.float, 0);
  return { stock, sales: sales + issued + onMade };
}

/** `splitPosted` of a note; `vat`: its VAT is in the cost (issue 287). */
async function noteSplitPosted(fyo: Fyo, name: string) {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['vatPostedTo'],
      filters: { name },
    })) as { vatPostedTo?: string | null }[]
  )[0];
  const note = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name);
  const account = receivedNotBilledAccount(fyo)!;
  return {
    ...(await splitPosted(note as Invoice, account)),
    vat: row?.vatPostedTo === 'Cost',
  };
}

/**
 * How many of a posted note's units, per line, it took back at the
 * receipt's rate (verifier v38 S2-1, v39 S3-1), read from what it posted,
 * not worked out again: a document dated before the note but posted after
 * it changes the replay's state, not what the note did.
 *
 * Its value-only stock entries give, per item, the units it raised in
 * stock; they go to its lines of that item in order. The rest of its
 * units at the rate went to the cost of goods sold, one debit with no
 * item. Which lines those were: the rule's split (the replay's state
 * before the note, `atNetOf`) when it adds up to that debit; else in line
 * order. An older note (before S3) posted neither, so it took all its
 * units at net.
 */
export function splitNote(
  lines: Omit<NoteLine, 'item'>[],
  posted: { stock: Map<string, number>; sales: number },
  atNetOf: (key: string) => number
): number[] {
  const near = (a: number, b: number) => Math.abs(a - b) <= lines.length;
  const inStock = new Map(posted.stock);
  const rated = lines.map((l) => {
    const r = Math.min(l.units, Math.max(0, inStock.get(l.key) ?? 0));
    inStock.set(l.key, units((inStock.get(l.key) ?? 0) - r));
    return r;
  });
  const cap = lines.map((l, i) => units(l.units - rated[i]));
  const of = (g: number[]) =>
    g.reduce((a, x, i) => a + x * lines[i].perUnit, 0);
  const left = new Map<string, number>();
  const rule = lines.map((l, i) => {
    const p = left.has(l.key) ? left.get(l.key)! : atNetOf(l.key);
    const atNet = Math.min(l.units, Math.max(0, p));
    left.set(l.key, units(p - atNet));
    return Math.min(cap[i], Math.max(0, units(l.units - atNet - rated[i])));
  });
  // Issue 287: a line with nothing per unit posted nothing to read back.
  const add = (g: number[]) =>
    rated.map((r, i) => units(r + (lines[i].even ? rule[i] : g[i])));
  if (byRule(lines) && near(posted.sales, of(rule))) return add(rule);
  if (near(posted.sales, 0)) return add(lines.map(() => 0));
  if (near(posted.sales, of(rule))) return add(rule);
  let rest = posted.sales;
  return add(
    lines.map((l, i) => {
      const g =
        rest / l.perUnit > 0 ? Math.min(cap[i], units(rest / l.perUnit)) : 0;
      rest -= g * l.perUnit;
      return g;
    })
  );
}

/** A debit note's line on 3389. */
export interface NoteLine {
  key: string;
  item: string;
  units: number;
  /** The discount per unit, less the VAT added to the goods (issue 287). */
  perUnit: number;
  /** Issue 287: those two are equal, so `perUnit` is 0 though both are there. */
  even?: boolean;
}

/**
 * Issue 287: what the note posted to the cost of goods sold can't tell its
 * lines' units apart: a line posts nothing, or two post opposite ways. The
 * rule (the state its draft saw) does.
 */
const byRule = (lines: { perUnit: number; even?: boolean }[]) =>
  lines.some((l) => l.even) ||
  (lines.some((l) => l.perUnit < 0) && lines.some((l) => l.perUnit > 0));

/** A debit note's lines on 3389: units and discount per unit, in order. */
export async function noteLines(fyo: Fyo, name: string): Promise<NoteLine[]> {
  const account = receivedNotBilledAccount(fyo);
  const out: NoteLine[] = [];
  const note = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    name
  )) as Invoice;
  const discounts = await receiptLineDiscounts(note);
  for (const [index, item] of (
    (note.items ?? []) as Record<string, unknown>[]
  ).entries()) {
    if (item.account !== account) continue;
    const n = Math.abs(Number(item.quantity ?? 0));
    const d = discounts.find((x) => x.index === index);
    out.push({
      key: keyOf(String(item.item), item.batch),
      item: String(item.item),
      units: n,
      perUnit: d && n ? d.discount.float / Number(item.quantity) : 0,
      ...(d && d.discount.isZero() ? { even: true } : {}),
    });
  }
  return out;
}

/**
 * Issue 221 S3: what a debit note against an invoice made from a receipt
 * takes back at the receipt's rate, per line and place: its units beyond
 * those already gone back at net (`atNet`). Their discount (`extra`) is
 * credited to 3389 with the line, and debited back to stock for the units
 * the receipt's lot still holds there (`toStock`, a value-only entry raising
 * the lot's first lowered units: Valuer.raise), to the cost of goods sold
 * for the rest (`toSales`).
 * Empty when the invoice's discount wasn't split (posted before issue 221,
 * or none). A posted note's is what it posted.
 */
export interface NoteBackPart {
  index: number;
  item: string;
  location: string;
  batch: string;
  receipt: string;
  units: number;
  atNet: number;
  rated: number;
  extra: Money;
  stockUnits: number;
  toStock: Money;
  toSales: Money;
  /** Issue 287: nothing to post, but the units are no longer billed. */
  even?: boolean;
  /** Issue 287: the lot of units moved to `location`; else the receipt's. */
  lot?: string;
  /** Issue 302: of `toSales`, what goes to accounts units were issued to. */
  issued?: IssuedAmount[];
  /** Issue 302: of `toSales`, what goes on goods in stock made of its units. */
  made?: MadeAmount[];
}

export async function noteBackParts(note: Invoice): Promise<NoteBackPart[]> {
  const fyo = note.fyo;
  if (note.schemaName !== ModelNameEnum.PurchaseInvoice) return [];
  if (!note.isReturn || !note.returnAgainst) return [];
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const invoice = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    note.returnAgainst
  )) as Invoice;
  const receipt = await receiptOf(invoice);
  if (!receipt) return [];
  const billParts = await receiptDiscountParts(invoice);
  if (!billParts.length) return [];
  if (note.submitted || note.cancelled) return storedNoteBack(note, receipt);

  const day = dayOf(note.date);
  const billing = await receiptBilling(fyo, receipt, day, {
    schemaName: note.schemaName,
    name: note.name,
  });
  const discounts = await receiptLineDiscounts(note);
  // Issues 287, 302: it goes back to where the goods are now, if the bill
  // took it from there. One posted before that took it off the cost of goods
  // sold, so it goes back there.
  const onGoods = discountOnGoods(invoice);
  const follow = discounts.some((d) => d.raised || onGoods)
    ? await unitsGone(
        fyo,
        receipt,
        [...new Set(discounts.map((d) => d.item))],
        day
      )
    : null;
  const decimals = decimalsOf(fyo);
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const zero = fyo.pesa(0);
  const lot = `${ModelNameEnum.PurchaseReceipt}:${receipt}`;
  const out: NoteBackPart[] = [];
  for (const [index, line] of (note.items ?? []).entries()) {
    if (line.account !== account) continue;
    const item = String(line.item ?? '');
    const batch = (line.batch as string) || '';
    const s = billing.get(keyOf(item, batch));
    const n = Math.abs(Number(line.quantity ?? 0));
    if (!s || !n) continue;
    const atNet = Math.min(n, s.atNet);
    s.atNet = units(s.atNet - atNet);
    const rated = units(n - atNet);
    // Issue 287: signed; less than nothing takes the VAT back off the goods.
    const mine = discounts.find((x) => x.index === index);
    const d = mine?.discount.neg();
    if (!rated || !d) continue;
    const raised = mine?.raised || onGoods ? follow : null;
    const even = d.isZero() ? { even: true } : {};
    s.unbilled = units(s.unbilled + rated);
    const extra = rated >= n ? d : round(d.mul(String(rated)).div(String(n)));
    // Where the lot still holds units, by place; the rest went to sales.
    let want = rated;
    let given = zero;
    const places: { location: string; left: number; lot?: string }[] = [
      ...(await receiptLotsLeft(fyo, [item], lot, day)).filter(
        (p) => p.batch === batch && p.left > 0
      ),
      ...(raised?.moved ?? []).filter((p) => p.key === keyOf(item, batch)),
    ];
    const parts: NoteBackPart[] = [];
    for (const p of places) {
      if (want <= 0) break;
      const take = Math.min(want, p.left);
      want = units(want - take);
      const toStock =
        want <= 0
          ? extra.sub(given)
          : round(extra.mul(String(take)).div(String(rated)));
      given = given.add(toStock);
      parts.push({
        index,
        item,
        location: p.location,
        batch,
        receipt,
        units: n,
        atNet,
        rated,
        extra,
        stockUnits: take,
        toStock,
        toSales: zero,
        ...even,
        ...(p.lot ? { lot: p.lot } : {}),
      });
    }
    const rest = extra.sub(given);
    if (!rest.isZero() || !parts.length) {
      const location =
        String(
          (
            (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
              fields: ['location'],
              filters: { parent: receipt, item },
            })) as Record<string, unknown>[]
          )[0]?.location ?? ''
        ) || '';
      parts.push({
        index,
        item,
        location,
        batch,
        receipt,
        units: n,
        atNet,
        rated,
        extra,
        stockUnits: 0,
        toStock: zero,
        toSales: rest,
      });
      if (raised && want > 0) {
        const last = parts[parts.length - 1];
        const { issued, made } = shareGone(
          fyo,
          raised,
          keyOf(item, batch),
          want,
          rest
        );
        if (issued.length) last.issued = asTheBill(issued, billParts);
        if (made.length) last.made = made;
      }
    }
    out.push(...parts);
  }
  return out;
}

/**
 * Issue 302: an account's part goes back under the cost centre and project
 * its bill has it under there, when the bill has none of the issue's own.
 */
function asTheBill(
  issued: IssuedAmount[],
  billParts: { issued?: IssuedAmount[] }[]
): IssuedAmount[] {
  const its = billParts.flatMap((p) => p.issued ?? []);
  return issued.map((x) => {
    const there = its.filter((b) => b.account === x.account);
    const same = there.some(
      (b) => b.costCenter === x.costCenter && b.project === x.project
    );
    if (same || !there.length) return x;
    const { costCenter, project } = there[0];
    return { ...x, costCenter, project };
  });
}

/** A posted note's: its value-only stock entries and its debit to sales. */
async function storedNoteBack(
  note: Invoice,
  receipt: string
): Promise<NoteBackPart[]> {
  const fyo = note.fyo;
  const zero = fyo.pesa(0);
  const settings = fyo.singles.InventorySettings;
  let sales = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceType: note.schemaName,
        referenceName: note.name!,
        account: (settings?.costOfGoodsSold as string) || '',
        reverted: false,
      },
    })) as Record<string, unknown>[]
  ).reduce(
    (a, r) =>
      a
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0))),
    zero
  );
  const all = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'location', 'batch', 'value', 'lots'],
    filters: { referenceType: note.schemaName, referenceName: note.name! },
  })) as Record<string, unknown>[];
  const lotsOf = (e: Record<string, unknown>) =>
    JSON.parse(String(e.lots ?? '[]')) as {
      source: string;
      quantity: number;
    }[];
  const madeLots = await inGoodsMade(
    fyo,
    all.map((e) => lotsOf(e)[0]?.source)
  );
  const made: MadeAmount[] = all
    .filter((e) => madeLots.has(lotsOf(e)[0]?.source))
    .map((e) => ({
      item: String(e.item),
      location: String(e.location),
      batch: (e.batch as string) || '',
      lot: lotsOf(e)[0].source,
      left: lotsOf(e).reduce((a, l) => a + l.quantity, 0),
      amount: fyo.pesa(String(e.value ?? 0)),
    }));
  const entries = all.filter((e) => !madeLots.has(lotsOf(e)[0]?.source));
  // Issues 287, 302: and the accounts its units were issued to.
  const posted = await noteSplitPosted(fyo, note.name!);
  if (posted.vat)
    sales = entries.reduce(
      (a, e) => a.sub(fyo.pesa(String(e.value ?? 0))),
      posted.total
    );
  else
    sales = [...posted.issued, ...made].reduce(
      (a, x) => a.add(x.amount),
      sales
    );
  const lines = await noteLines(fyo, note.name!);
  const seen: ReplaySeen = { notes: new Map(), invoices: new Map() };
  await receiptBilling(fyo, receipt, '9999-12-31', undefined, seen);
  const split = seen.notes.get(note.name!) ?? lines.map(() => 0);
  const rated = lines.map(
    (l, i) => [l.key, l.units, split[i] ?? 0] as [string, number, number]
  );
  const out: NoteBackPart[] = [];
  let salesLeft = sales;
  for (const [i, l] of lines.entries()) {
    const [, n, r] = rated[i] ?? [l.key, l.units, 0];
    if (!r) continue;
    const mine = entries.filter((e) => String(e.item) === l.item);
    for (const e of mine) {
      const lots = JSON.parse(String(e.lots ?? '[]')) as { quantity: number }[];
      out.push({
        index: i,
        item: l.item,
        location: String(e.location),
        batch: (e.batch as string) || '',
        receipt,
        units: n,
        atNet: units(n - r),
        rated: r,
        extra: zero,
        stockUnits: lots.reduce((a, x) => a + x.quantity, 0),
        toStock: fyo.pesa(String(e.value ?? 0)),
        toSales: zero,
      });
    }
    const share = fyo.pesa(r * l.perUnit);
    const fromStock = out
      .filter((p) => p.item === l.item)
      .reduce((a, p) => a.add(p.toStock), zero);
    const toSales = within(share.sub(fromStock), salesLeft);
    if (!toSales.isZero()) {
      salesLeft = salesLeft.sub(toSales);
      out.push({
        index: i,
        item: l.item,
        location: '',
        batch: '',
        receipt,
        units: n,
        atNet: units(n - r),
        rated: r,
        extra: zero,
        stockUnits: 0,
        toStock: zero,
        toSales,
      });
    }
  }
  handOut(
    out.map((p) => ({ p, item: p.item, rest: p.toSales })),
    posted.issued,
    made,
    madeLots
  );
  for (const p of out)
    p.extra = out
      .filter((x) => x.index === p.index)
      .reduce((a, x) => a.add(x.toStock).add(x.toSales), zero);
  return out;
}

/** The note's value-only stock entries: its discount back on the lot. */
export async function writeNoteStock(
  doc: Invoice,
  parts: NoteBackPart[]
): Promise<void> {
  await writeMadeStock(doc, parts, (m) => m);
  for (const p of parts) {
    // Issue 287: one of 0 still takes the units' mark off (Valuer.raise).
    if ((p.toStock.isZero() && !p.even) || !p.stockUnits) continue;
    await doc.fyo.doc
      .getNewDoc(ModelNameEnum.StockLedgerEntry, {
        date: doc.date,
        item: p.item,
        location: p.location,
        batch: p.batch || null,
        serialNumber: null,
        quantity: 0,
        rate: doc.fyo.pesa(0),
        value: p.toStock,
        lots: JSON.stringify([
          {
            source: p.lot ?? `${ModelNameEnum.PurchaseReceipt}:${p.receipt}`,
            quantity: p.stockUnits,
          },
        ]),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      } as DocValueMap)
      .sync();
  }
}
