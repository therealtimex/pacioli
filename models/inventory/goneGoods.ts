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
import { noteBackParts, postedAt } from './receiptBilling';
import {
  receiptDiscountParts,
  receivedNotBilledAccount,
  splitPosted,
} from './receiptDiscount';
import { debitNotesLess } from './receiptDiscountCorrection';
import type { OutPart } from './keptVat';
import { unitsGone } from './receiptUnits';
import type { UnitsOut } from './receiptUnits';
import { postedBefore } from './stockOrder';
import { decimalsOf, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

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
  const all = await documentsOf(fyo, account);
  const inTime = (d: string) => d >= fromDate && d <= toDate;
  const receipts = new Set(
    all.filter((d) => inTime(d.date)).map((d) => d.receipt)
  );
  if (!receipts.size) return [];
  return (await walk(fyo, all, receipts))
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
  const all = await documentsOf(fyo, account, receipts);
  return await walk(fyo, all, receipts, returns);
}

/** The same for every receipt of the company. */
export async function allGoneParts(fyo: Fyo): Promise<GonePart[]> {
  const account = receivedNotBilledAccount(fyo);
  if (!account || !isVietnamCompany(fyo)) return [];
  const all = await documentsOf(fyo, account);
  if (!all.length) return [];
  return await walk(fyo, all, new Set(all.map((d) => d.receipt)));
}

/** What each document of these receipts put on units gone, by outflow. */
async function walk(
  fyo: Fyo,
  all: Found[],
  receipts: Set<string>,
  returns?: Map<string, string>
): Promise<GonePart[]> {
  // Nothing to walk: the stock isn't read.
  if (!all.length) return [];
  const decimals = decimalsOf(fyo);
  const read: ValuedEntry[] = await valuedEntries(fyo);
  const out: GonePart[] = [];
  for (const receipt of receipts) {
    // Units of the receipt that its earlier bills were for, where each bill's
    // own begin, and how many of those its earlier notes were for.
    const billed = new Map<string, number>();
    const begins = new Map<string, number>();
    const noted = new Map<string, number>();
    for (const d of all.filter((x) => x.receipt === receipt)) {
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
        const own = `${doc.invoice}\u0000${p.key}`;
        const before = (doc.note ? noted.get(own) : billed.get(p.key)) ?? 0;
        if (doc.note) noted.set(own, round(before + p.units));
        else billed.set(p.key, round(before + p.units));
        if (!doc.note && !begins.has(own)) begins.set(own, before);
        if (p.outs) continue;
        let skip = doc.note ? round(before + (begins.get(own) ?? 0)) : before;
        // `units` comes from amounts: a hair off is all of them.
        const isRest = (n: number) => n > 1e-4;
        let rest = p.units;
        let given = fyo.pesa(0);
        for (const x of gone.get(p.key) ?? []) {
          const passed = Math.min(skip, x.units);
          skip = round(skip - passed);
          const take = Math.min(rest, round(x.units - passed));
          if (!(take > 0) || !isRest(rest)) continue;
          rest = round(rest - take);
          const amount = isRest(rest)
            ? roundHalfAwayFromZero(
                p.amount.mul(String(take)).div(String(p.units)),
                decimals
              )
            : p.amount.sub(given);
          given = given.add(amount);
          if (amount.isZero()) continue;
          out.push({
            referenceType: doc.referenceType,
            referenceName: doc.referenceName,
            date: d.date,
            created: d.created,
            item: p.item,
            batch: p.key.split('\u0000')[1],
            out: x,
            units: take,
            before: passed,
            amount,
          });
        }
      }
    }
  }
  return out;
}

interface Found {
  [key: string]: unknown;
  date: string;
  /** When it was posted. */
  created: string;
  /** A bill or note looks at all that was posted; a correction to its day. */
  upTo: string;
  receipt: string;
  load: () => Promise<Posted>;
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
        ...(p.outs ? { outs: p.outs } : {}),
      }));

  const out: Found[] = mine
    .filter((i) => candidates.has(i.name))
    .map((i) => ({
      date: i.day,
      created: first.get(i.name) ?? '',
      upTo: LAST_DAY,
      receipt: receiptOfInvoice(i.name)!,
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
        if (!head.note)
          return { ...head, parts: billParts(await receiptDiscountParts(doc)) };
        const back = await noteBackParts(doc);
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
            })),
        };
      },
    }));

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
