/**
 * Issues 287, 221: what a supplier's bill put on the cost of goods that had
 * already left the stock when it came. A bill adds its VAT to the goods of its
 * receipt, or takes its discount off them (receiptDiscount.ts): the part for
 * units still there goes on the stock, the rest on the cost of goods sold or
 * the accounts the units were issued to. A debit note does the opposite.
 *
 * The accounting books ask two things of a posted document:
 *
 * - `goneGoodsCosts`: how much of what it put on each account is the cost of
 *   goods. In the ledger it stands against what is owed to the supplier, as
 *   a service would.
 * - `goneGoodsAmounts`: for which item, from which place, and on which day its
 *   goods left. A stock book of the period in which goods both left and were
 *   billed has the whole price in what came in and in what went out.
 *
 * Which units those are is told by when things were recorded, not by their
 * dates: a bill entered after a sale, but dated before it, was posted on the
 * goods without those that were sold.
 *
 * Read-only: what each document posted stays as it is.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { goneByRule, hasOtherBill } from './billInParts';
import { PostedNotes, postedAt } from './receiptBilling';
import {
  addIssuedAmount,
  receiptDiscountParts,
  receiptDiscountPerUnit,
  receivedNotBilledAccount,
  splitPosted,
} from './receiptDiscount';
import { debitNotesLess } from './receiptDiscountCorrection';
import { keptGoods } from './keptVat';
import type { OutPart } from './keptVat';
import { withNeverBilled } from './neverBilledBack';
import { lessSwapped, storedSwaps } from './noteSwaps';
import { outOf, stockPlace } from './receiptEvents';
import { sameTarget, unitsGone } from './receiptUnits';
import type { IssuedAmount, UnitsOut } from './receiptUnits';
import { postedBefore } from './stockOrder';
import {
  decimalsOf,
  isSwap,
  parseLots,
  receiptRatesOf,
  valuationMethodOf,
  valuedEntries,
} from './valuation';
import type { ValuedEntry } from './valuation';
import { ValuationMethod } from './types';

const LAST_DAY = '9999-12-31';
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const dayOf = (d: unknown) =>
  storedCalendarDate(d as Date | string) ?? String(d ?? '').slice(0, 10);

/**
 * Account → what a posted purchase invoice or debit note put on it for goods
 * already gone, signed as a debit. Lines of its own on that account are not
 * in it.
 */
export async function goneGoodsCosts(
  doc: Invoice
): Promise<Map<string, Money>> {
  const { fyo } = doc;
  const out = new Map<string, Money>();
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return out;
  if (!doc.items?.some((l) => l.account === account)) return out;
  const { sold, issued } = await splitPosted(doc, account);
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold as string;
  if (cost && !sold.isZero()) out.set(cost, sold);
  for (const x of issued)
    out.set(
      x.account,
      (out.get(x.account) ?? x.amount.sub(x.amount)).add(x.amount)
    );
  return out;
}

export interface GoneGoodsAmount {
  referenceType: string;
  referenceName: string;
  /** The document's day. */
  date: string;
  item: string;
  /** Where the goods left the stock from, and when. */
  location: string;
  leftOn: string;
  /** What the document added to their cost; below zero when it lowered it. */
  amount: Money;
}

/** Issue 301: a document's part for the units one outflow took. */
export interface GonePart {
  referenceType: string;
  referenceName: string;
  date: string;
  item: string;
  batch: string;
  out: UnitsOut;
  /** When it was posted. */
  created: string;
  /** Its units there, and how many of the outflow's come before them. */
  units: number;
  before: number;
  amount: Money;
  /** Issue 346: put there by a goods return of this receipt. */
  sentBack?: string;
}

interface Posted {
  referenceType: string;
  referenceName: string;
  date: string;
  /** The invoice it is about: itself, a note's or a correction's. */
  invoice: string;
  /** A debit note takes units of its invoice back: it bills none. */
  note: boolean;
  receipt: string;
  parts: {
    key: string;
    item: string;
    units: number;
    amount: Money;
    /** Of `amount`: on accounts units were issued to, and on goods made. */
    issued?: IssuedAmount[];
    made?: Money;
    /** Issue 330: what each outflow gets, when the bill says it itself. */
    outs?: OutPart[];
  }[];
}

/**
 * Of the purchase invoices, debit notes and discount corrections dated from
 * `fromDate` to `toDate`, what each put on goods that left in that time too,
 * by the place and day they left. Several bills of one receipt take its gone
 * units in the order they left, and a debit note takes those of its own bill. A
 * correction stands in for its bill, which posted no split (else it is
 * refused: ALREADY_SPLIT). Units whose way can't be followed (gone before Pacioli
 * recorded lots, issue 63) are not in it.
 */
export async function goneGoodsAmounts(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<GoneGoodsAmount[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const notes = new PostedNotes(fyo);
  const all = await documentsOf(fyo, account, notes);
  const inTime = (d: string) => d >= fromDate && d <= toDate;
  const receipts = new Set(
    all.filter((d) => inTime(d.date)).map((d) => d.receipt)
  );
  if (!receipts.size) return [];
  return (await walk(fyo, all, receipts, notes))
    .filter((p) => inTime(p.date) && inTime(p.out.date))
    .map((p) => ({
      referenceType: p.referenceType,
      referenceName: p.referenceName,
      date: p.date,
      item: p.item,
      location: p.out.location,
      leftOn: p.out.date,
      amount: p.amount,
    }));
}

/** Issue 301: the same for one receipt, by outflow, whatever the dates. */
export async function gonePartsOf(
  fyo: Fyo,
  /** Several in one call: each call reads the company's stock once. */
  receipt: string | Set<string>,
  /** Issue 312: `unitsGone`. */
  returns?: Map<string, string>
): Promise<GonePart[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const receipts = typeof receipt === 'string' ? new Set([receipt]) : receipt;
  const notes = new PostedNotes(fyo);
  const all = await documentsOf(fyo, account, notes, receipts);
  return await walk(fyo, all, receipts, notes, returns);
}

/** The same for every receipt of the company. */
export async function allGoneParts(fyo: Fyo): Promise<GonePart[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const notes = new PostedNotes(fyo);
  const all = await documentsOf(fyo, account, notes);
  if (!all.length) return [];
  return await walk(fyo, all, new Set(all.map((d) => d.receipt)), notes);
}

/** The goods `receipt` brought in. */
async function itemsOf(fyo: Fyo, receipt: string): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
    fields: ['item'],
    filters: { parent: receipt },
  })) as { item: string }[];
  return [...new Set(rows.map((r) => r.item))];
}

/** What each document of these receipts put on units gone, by outflow. */
async function walk(
  fyo: Fyo,
  all: Found[],
  receipts: Set<string>,
  notes: PostedNotes,
  returns?: Map<string, string>
): Promise<GonePart[]> {
  // Nothing to walk: the stock isn't read.
  if (!all.length) return [];
  const decimals = decimalsOf(fyo);
  const read: ValuedEntry[] = await valuedEntries(fyo);
  const out: GonePart[] = [];
  for (const receipt of receipts) {
    // Per outflow, its units that bills were for so far; those of each bill,
    // and of these, those its notes were for.
    const billed: Taken = new Map();
    const byBill = new Map<string, Taken>();
    const byNotes = new Map<string, Taken>();
    const at = (all: Map<string, Taken>, k: string) => {
      if (!all.has(k)) all.set(k, new Map());
      return all.get(k)!;
    };
    const own = all.filter((x) => x.receipt === receipt);
    let rule: Awaited<ReturnType<typeof goneByRule>> | undefined;
    for (const d of own) {
      const doc = await d.load();
      if (!doc.parts.length) continue;
      const { out: gone } = await unitsGone(
        fyo,
        receipt,
        [...new Set(doc.parts.map((p) => p.item))],
        d.upTo,
        // As the document found them.
        () => Promise.resolve(read.filter((e) => postedBefore({ ...e }, d))),
        returns
      );
      // Issue 346: one bill alone is read as before.
      const its = d.bill ?? d.noteOf;
      const alone = its && !(await hasOtherBill(fyo, receipt, its));
      const byRule = alone ? undefined : d.bill ?? d.back ?? d.note;
      // Of all its goods: the next document may be for others.
      if (byRule)
        rule ??= await goneByRule(
          fyo,
          receipt,
          await itemsOf(fyo, receipt),
          notes
        );
      // Issue 330: posted as before, it is read as before.
      const kept =
        d.bill && byRule
          ? await keptGoods(
              (await fyo.doc.getDoc(
                ModelNameEnum.PurchaseInvoice,
                d.bill
              )) as Invoice,
              receipt
            )
          : null;
      for (const p of doc.parts) {
        for (const x of p.outs ?? [])
          out.push({
            referenceType: doc.referenceType,
            referenceName: doc.referenceName,
            date: d.date,
            created: d.created,
            item: p.item,
            batch: p.key.split('\u0000')[1],
            out: x.out,
            units: x.units,
            before: 0,
            amount: x.amount,
          });
        const mine = `${doc.invoice}\u0000${p.key}`;
        const bill = at(byBill, mine);
        if (p.outs) {
          for (const x of doc.note ? [] : p.outs)
            for (const m of [billed, bill]) take(m, idOf(x.out), x.units);
          continue;
        }
        const taken = doc.note ? at(byNotes, mine) : billed;
        const placed = placeAsPosted(p, gone.get(p.key) ?? [], taken, {
          of: doc.note ? bill : undefined,
          rule:
            byRule && !kept?.has(p.key)
              ? rule?.get(byRule)?.get(p.key)
              : undefined,
          smallest: 1 / 10 ** decimals,
        });
        for (const x of placed) {
          take(taken, idOf(x.out), x.units);
          if (!doc.note) take(bill, idOf(x.out), x.units);
        }
        for (const [share, amount] of placed.length
          ? amountsOf(placed, decimals)
          : [])
          if (!amount.isZero())
            out.push({
              referenceType: doc.referenceType,
              referenceName: doc.referenceName,
              date: d.date,
              created: d.created,
              item: p.item,
              batch: p.key.split('\u0000')[1],
              out: share.out,
              units: share.units,
              before: share.before,
              ...(d.back ? { sentBack: receipt } : {}),
              amount,
            });
      }
    }
  }
  return out;
}

/** Units per outflow (`idOf`). */
type Taken = Map<string, number>;
const idOf = (x: UnitsOut) => `${x.row}\u0000${x.lot}`;
const byOf = (x: UnitsOut) =>
  outOf(x.referenceName, stockPlace(x.location, x.lot));
const take = (m: Taken, id: string, n: number) =>
  m.set(id, round((m.get(id) ?? 0) + n));

interface Placed {
  out: UnitsOut;
  units: number;
  before: number;
  /** Which account's amount it is a part of, and that amount. */
  group: number;
  whole: Money;
}

/**
 * Issue 346: the units gone that a posted part is for, as it posted: each
 * account's amount on units that went to that account, so that a customer's
 * return, or the year move, takes it off where it is. Within one account, the
 * units that left first and that no earlier bill was for; a note takes those
 * of its bill. When none is left (before issue 346 a second bill could put its
 * part on units that the first was for), on the same units again. A bill that
 * posted by the rule of issue 346 is read by it.
 */
function placeAsPosted(
  p: Posted['parts'][number],
  gone: UnitsOut[],
  taken: Taken,
  by: {
    of?: Taken;
    /** Issue 346: units per outflow by the rule, for a bill beside another. */
    rule?: Map<string, number>;
    smallest: number;
  }
): Placed[] {
  const whole = Math.abs(p.amount.float);
  if (!whole) return [];
  // `units` comes from amounts: off by less than one of the smallest unit.
  const slack = (p.units * by.smallest) / whole + 1e-4;
  const near = (n: number) =>
    Math.abs(n - Math.round(n)) < slack ? Math.round(n) : round(n);
  const unitsOf = (m: Money) => near((p.units * Math.abs(m.float)) / whole);
  const issuedTo = (x: IssuedAmount) => (o: UnitsOut) =>
    typeof o.went !== 'string' && sameTarget(o.went, x);
  const made = (o: UnitsOut) => o.went === 'made';
  const sold = (o: UnitsOut) => o.went === 'sold';

  const groups: {
    amount: Money;
    units: number;
    /** Where it went, the likeliest first. */
    to: ((o: UnitsOut) => boolean)[];
  }[] = [];
  let rest = p.amount;
  let left = p.units;
  const add = (amount: Money, to: ((o: UnitsOut) => boolean)[]) => {
    if (amount.isZero()) return;
    rest = rest.sub(amount);
    const units = rest.isZero() ? left : Math.min(left, unitsOf(amount));
    left = round(left - units);
    groups.push({ amount, units, to });
  };
  // Goods made may have been issued, or sold, since.
  for (const x of p.issued ?? []) add(x.amount, [issuedTo(x), made]);
  if (p.made) add(p.made, [made]);
  add(rest, [made, sold]);

  const out: Placed[] = [];
  const here: Taken = new Map();
  groups.forEach((g, group) => {
    let need = g.units;
    const put = (o: UnitsOut, most: number, before: number) => {
      const units = Math.min(need, round(most));
      if (!(units > 1e-4)) return;
      need = round(need - units);
      take(here, idOf(o), units);
      out.push({ out: o, units, before, group, whole: g.amount });
    };
    const used = (o: UnitsOut) =>
      round((taken.get(idOf(o)) ?? 0) + (here.get(idOf(o)) ?? 0));
    const free = (o: UnitsOut) => {
      const n = used(o);
      put(o, o.units - n, Math.min(n, o.units));
    };
    const ruled = gone
      .filter((o) => g.to.some((is) => is(o)))
      .map((o) => ({ o, n: by.rule?.get(byOf(o)) ?? 0 }))
      .filter((x) => x.n > 0);
    const n = ruled.reduce((a, x) => a + x.n, 0);
    if (ruled.length && Math.abs(n - g.units) <= slack * ruled.length + 1e-3) {
      need = round(n);
      for (const x of ruled) put(x.o, x.n, Math.min(used(x.o), x.o.units));
      return;
    }
    for (const is of g.to) {
      if (by.of)
        for (const o of gone.filter(is))
          put(o, Math.min(o.units, by.of.get(idOf(o)) ?? 0) - used(o), used(o));
      gone.filter(is).forEach(free);
    }
    const again = gone.filter((o) => g.to.some((is) => is(o)));
    if (!again.length) gone.forEach(free);
    for (const o of again.length ? again : gone) put(o, o.units, 0);
  });
  // In the order they left.
  const order = (x: Placed) => gone.indexOf(x.out);
  return out.sort((a, b) => order(a) - order(b));
}

/** Each one's part of its account's amount; the last takes the rest. */
function amountsOf(placed: Placed[], decimals: number): [Placed, Money][] {
  return placed.map((x, i) => {
    const same = placed.filter((y) => y.group === x.group);
    const units = same.reduce((a, y) => a + y.units, 0);
    const part = (y: Placed) =>
      roundHalfAwayFromZero(
        x.whole.mul(String(y.units)).div(String(units)),
        decimals
      );
    const isLast = placed.lastIndexOf(same[same.length - 1]) === i;
    return [
      x,
      isLast
        ? same.slice(0, -1).reduce((a, y) => a.sub(part(y)), x.whole)
        : part(x),
    ];
  });
}

interface Found {
  [key: string]: unknown;
  date: string;
  /** When it was posted. */
  created: string;
  /** A bill or note looks at all that was posted; a correction to its day. */
  upTo: string;
  receipt: string;
  /** Its name, for a bill: not a note, nor a correction. */
  bill?: string;
  /** Issue 346: the name of a goods return. */
  back?: string;
  /** Issue 348: the name of a debit note, and its bill's. */
  note?: string;
  noteOf?: string;
  load: () => Promise<Posted>;
}

/**
 * Issue 346: returns to the supplier whose goods carried a part of a bill that
 * is for goods sold or used (neverBilledBack.ts).
 */
async function goodsReturns(
  fyo: Fyo,
  account: string,
  receipts?: Set<string>
): Promise<Found[]> {
  const type = ModelNameEnum.PurchaseReceipt;
  const all = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'date', 'returnAgainst'],
      filters: { submitted: true, cancelled: false, returnAgainst: ['!=', ''] },
    })) as { name: string; date: string; returnAgainst: string | null }[]
  ).filter(
    (r) => r.returnAgainst && (!receipts || receipts.has(r.returnAgainst))
  );
  const marked = await withNeverBilled(
    fyo,
    all.map((r) => r.name)
  );
  const mine = all.filter((r) => marked.has(r.name));
  if (!mine.length) return [];
  const settings = fyo.singles.InventorySettings;
  const stock = [account, settings?.stockInHand];
  const posted = new Map<string, { created: string; rows: IssuedAmount[] }>();
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'referenceName',
      'account',
      'debit',
      'credit',
      'costCenter',
      'project',
      'created',
    ],
    filters: {
      referenceType: type,
      referenceName: ['in', mine.map((r) => r.name)],
      reverted: false,
    },
  })) as Record<string, string | null>[]) {
    if (stock.includes(r.account!)) continue;
    const at = posted.get(r.referenceName!) ?? { created: '', rows: [] };
    at.created = r.created!;
    at.rows.push({
      account: r.account!,
      costCenter: r.costCenter,
      project: r.project,
      amount: fyo
        .pesa(String(r.debit ?? 0))
        .sub(fyo.pesa(String(r.credit ?? 0))),
    });
    posted.set(r.referenceName!, at);
  }
  return mine
    .filter((r) => posted.has(r.name))
    .map((r) => {
      const { created, rows } = posted.get(r.name)!;
      const date = dayOf(r.date);
      const receipt = r.returnAgainst!;
      return {
        date,
        created,
        upTo: LAST_DAY,
        receipt,
        back: r.name,
        load: async () => ({
          referenceType: type,
          referenceName: r.name,
          date,
          receipt,
          invoice: r.name,
          note: false,
          parts: await returnParts(
            fyo,
            r.name,
            receipt,
            created,
            // Issue 337: those are read by themselves (`swapsOnSales`).
            lessSwapped(
              rows,
              await storedSwaps(await fyo.doc.getDoc(type, r.name))
            )
          ),
        }),
      };
    });
}

/** What each of its goods has of `rows`, what it posted on goods gone. */
async function returnParts(
  fyo: Fyo,
  name: string,
  receipt: string,
  created: string,
  rows: IssuedAmount[]
): Promise<Posted['parts']> {
  const zero = fyo.pesa(0);
  const cost = fyo.singles.InventorySettings?.costOfGoodsSold;
  const perUnit = await receiptDiscountPerUnit(fyo, receipt, LAST_DAY, created);
  const rates = await receiptRatesOf(fyo, receipt);
  // Its goods left at more than they clear 3389 with: that is on goods gone.
  const over = new Map<string, Money>();
  for (const e of (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: ['item', 'batch', 'quantity', 'value', 'lots'],
    filters: {
      referenceType: ModelNameEnum.PurchaseReceipt,
      referenceName: name,
    },
  })) as Record<string, string | null>[]) {
    if (isSwap(parseLots(e.lots))) continue;
    const key = `${e.item!}\u0000${e.batch ?? ''}`;
    const never = (parseLots(e.lots) ?? []).reduce(
      (a, l) => a + (l.never ?? 0),
      0
    );
    const units = -Number(e.quantity);
    const rate = rates.get(key)?.rate ?? zero;
    const off = perUnit.get(key) ?? zero;
    over.set(
      key,
      (over.get(key) ?? zero)
        .sub(fyo.pesa(String(e.value ?? 0)))
        .sub(rate.mul(String(units)))
        .add(off.mul(String(units > 0 ? round(units - never) : 0)))
    );
  }
  const total = rows.reduce((a, x) => a.add(x.amount), zero);
  const parts = [...over].filter(
    ([key, amount]) => perUnit.has(key) && amount.abs().gte(1)
  );
  let rest = total;
  return parts.map(([key, its], i) => {
    const amount =
      i === parts.length - 1
        ? rest
        : roundHalfAwayFromZero(its, decimalsOf(fyo));
    rest = rest.sub(amount);
    const each = perUnit.get(key)!;
    return {
      key,
      item: key.split('\u0000')[0],
      units: each.isZero() ? 0 : round(Math.abs(amount.float / each.float)),
      amount,
      issued: rows
        .filter((x) => x.account !== cost)
        .map((x) => ({
          ...x,
          amount:
            parts.length === 1
              ? x.amount
              : roundHalfAwayFromZero(
                  x.amount.mul(amount.div(total)),
                  decimalsOf(fyo)
                ),
        })),
    };
  });
}

interface InvoiceRead {
  name: string;
  date: string;
  account: string;
  backReference: string | null;
  returnAgainst: string | null;
  vatPostedTo: string | null;
  discountPostedTo: string | null;
}

/** The documents that posted to goods gone, in the order they were posted. */
async function documentsOf(
  fyo: Fyo,
  account: string,
  notesRead: PostedNotes,
  /** Only those of these receipts; default all. */
  receipts?: Set<string>
): Promise<Found[]> {
  const settings = fyo.singles.InventorySettings;
  const cost = String(settings?.costOfGoodsSold ?? '');
  const live = { submitted: true, cancelled: false };
  const invoices = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: [
        'name',
        'date',
        'account',
        'backReference',
        'returnAgainst',
        'vatPostedTo',
        'discountPostedTo',
      ],
      filters: live,
    })) as unknown as InvoiceRead[]
  ).map((r) => ({ ...r, day: dayOf(r.date) }));
  const byName = new Map(invoices.map((i) => [i.name, i]));
  const receiptOfInvoice = (name: string) => {
    const i = byName.get(name);
    return (
      (i?.returnAgainst
        ? byName.get(i.returnAgainst)?.backReference
        : i?.backReference) ?? null
    );
  };
  const mine = invoices.filter((i) => {
    const of = receiptOfInvoice(i.name);
    return of && (!receipts || receipts.has(of));
  });

  // Only those with a ledger row that can be for goods gone.
  const taxed = new Set(
    mine.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
            fields: ['account'],
            filters: { parentSchemaName: ModelNameEnum.PurchaseInvoice },
          })) as { account: string }[]
        ).map((r) => r.account)
      : []
  );
  const first = new Map<string, string>();
  const candidates = new Set<string>();
  if (mine.length)
    for (const r of (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['referenceName', 'account', 'created'],
        filters: {
          referenceType: ModelNameEnum.PurchaseInvoice,
          reverted: false,
          ...(receipts
            ? { referenceName: ['in', mine.map((i) => i.name)] }
            : {}),
        },
      }
    )) as Record<string, string>[]) {
      const i = byName.get(r.referenceName);
      if (!i) continue;
      const at = first.get(i.name);
      if (!at || r.created < at) first.set(i.name, r.created);
      // Issue 302: a note's bill says whether its discount follows the goods.
      const follows =
        i.vatPostedTo === 'Cost' ||
        (i.returnAgainst ? byName.get(i.returnAgainst) : i)
          ?.discountPostedTo === 'Goods';
      const other =
        follows &&
        !taxed.has(r.account) &&
        ![account, settings?.stockInHand, i.account].includes(r.account);
      if (r.account === cost || other) candidates.add(i.name);
    }
  // Issue 330: one that follows a cancelled bill may have amounts on goods
  // gone that make nothing together, or VAT of the other on an account.
  if (mine.length)
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['backReference'],
      filters: { cancelled: true, vatPostedTo: 'Cost' },
    })) as { backReference: string | null }[])
      for (const i of mine)
        if (!i.returnAgainst && i.backReference === r.backReference)
          candidates.add(i.name);

  const keyOf = (item: string, batch: string) => `${item}\u0000${batch}`;
  const wentTo = (
    p: { issued?: IssuedAmount[]; made?: { amount: Money }[] },
    signed: (m: Money) => Money
  ) => ({
    issued: p.issued?.map((x) => ({ ...x, amount: signed(x.amount) })),
    made: p.made?.reduce((a, x) => a.add(signed(x.amount)), fyo.pesa(0)),
  });
  const billParts = (
    parts: Awaited<ReturnType<typeof receiptDiscountParts>>
  ): Posted['parts'] =>
    parts
      .filter((p) => p.outs?.length || !p.sold.isZero())
      .map((p) => ({
        key: keyOf(p.item, p.batch),
        item: p.item,
        units: p.outs
          ? round(p.units - p.left)
          : round((p.units * p.sold.float) / p.discount.float),
        amount: p.sold.neg(),
        ...wentTo(p, (m) => m.neg()),
        ...(p.outs ? { outs: p.outs } : {}),
      }));

  const average = valuationMethodOf(fyo) === ValuationMethod.MovingAverage;
  /**
   * Issue 337: at average cost several lines of a bill for the same goods are
   * for the same units, those without VAT too: one part for all of them. Not
   * where a bill from before that put each line on units of its own.
   */
  const mixedLines = (
    bill: Invoice,
    parts: Awaited<ReturnType<typeof receiptDiscountParts>>
  ): Posted['parts'] => {
    const units = new Map<string, number[]>();
    for (const l of bill.items ?? []) {
      if (l.account !== account) continue;
      const key = keyOf(String(l.item ?? ''), (l.batch as string) || '');
      const n = Math.abs(Number(l.quantity ?? 0));
      units.set(key, [...(units.get(key) ?? []), n]);
    }
    const out: Posted['parts'] = [];
    for (const [key, lines] of units) {
      const its = parts.filter((p) => keyOf(p.item, p.batch) === key);
      if (lines.length < 2 || !its.length || its.some((p) => p.outs)) continue;
      if (!its.some((p) => p.named) && its.some((p) => p.left)) continue;
      const sum = (of: (p: typeof its[number]) => Money) =>
        its.reduce((a, p) => a.add(of(p)), fyo.pesa(0));
      const [sold, all] = [sum((p) => p.sold), sum((p) => p.discount)];
      if (sold.isZero() || all.isZero()) continue;
      const issued: IssuedAmount[] = [];
      for (const x of its.flatMap((p) => p.issued ?? []))
        addIssuedAmount(issued, { ...x });
      out.push({
        key,
        item: its[0].item,
        units: round(
          (lines.reduce((a, n) => a + n, 0) * sold.float) / all.float
        ),
        amount: sold.neg(),
        ...wentTo({ issued, made: its.flatMap((p) => p.made ?? []) }, (m) =>
          m.neg()
        ),
      });
    }
    return out;
  };

  const out: Found[] = mine
    .filter((i) => candidates.has(i.name))
    .map((i) => ({
      date: i.day,
      created: first.get(i.name) ?? '',
      upTo: LAST_DAY,
      receipt: receiptOfInvoice(i.name)!,
      ...(i.returnAgainst
        ? { note: i.name, noteOf: i.returnAgainst }
        : { bill: i.name }),
      load: async () => {
        const doc = (await fyo.doc.getDoc(
          ModelNameEnum.PurchaseInvoice,
          i.name
        )) as Invoice;
        const head = {
          referenceType: ModelNameEnum.PurchaseInvoice as string,
          referenceName: i.name,
          date: i.day,
          receipt: receiptOfInvoice(i.name)!,
          invoice: i.returnAgainst || i.name,
          note: Boolean(i.returnAgainst),
        };
        if (!head.note) {
          const parts = await notesRead.bill(doc);
          const mixed = average ? mixedLines(doc, parts) : [];
          const keys = new Set(mixed.map((p) => p.key));
          const others = parts.filter((p) => !keys.has(keyOf(p.item, p.batch)));
          return { ...head, parts: [...mixed, ...billParts(others)] };
        }
        const back = await notesRead.parts(doc);
        return {
          ...head,
          parts: back
            .filter((p) => !p.toSales.isZero())
            .map((p) => ({
              key: keyOf(
                p.item,
                p.batch || (doc.items?.[p.index]?.batch as string) || ''
              ),
              item: p.item,
              units: round(
                p.rated -
                  back
                    .filter((x) => x.index === p.index)
                    .reduce((a, x) => a + x.stockUnits, 0)
              ),
              amount: p.toSales,
              ...wentTo(p, (m) => m),
            })),
        };
      },
    }));

  out.push(...(await goodsReturns(fyo, account, receipts)));

  // Issue 221: entries that correct an invoice posted before it.
  const corrections = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'discountCorrectionOf'],
    filters: { ...live, discountCorrectionOf: ['!=', ''] },
  })) as Record<string, string | null>[];
  const times = await postedAt(
    fyo,
    corrections.map((j) => j.name!)
  );
  for (const j of corrections) {
    const invoice = j.discountCorrectionOf;
    const receipt = invoice && receiptOfInvoice(invoice);
    if (!receipt || (receipts && !receipts.has(receipt))) continue;
    const head = {
      referenceType: ModelNameEnum.JournalEntry as string,
      referenceName: j.name!,
      date: dayOf(j.date),
      receipt,
      invoice,
      note: false,
    };
    out.push({
      date: head.date,
      created: times.get(j.name!) ?? '',
      upTo: head.date,
      receipt,
      load: async () => {
        const doc = (await fyo.doc.getDoc(
          ModelNameEnum.PurchaseInvoice,
          invoice
        )) as Invoice;
        const parts = await receiptDiscountParts(doc, {
          storedIn: { schemaName: head.referenceType, name: j.name! },
          less: await debitNotesLess(fyo, invoice),
        });
        return { ...head, parts: billParts(parts) };
      },
    });
  }
  return out.sort((a, b) => (postedBefore(a, b) ? -1 : 1));
}
