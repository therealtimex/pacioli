/**
 * Issue 301: a supplier's bill of one financial year,
 * entered after some of its goods had left in a later one. What it put on the
 * cost of those goods is in its own year, and belongs to theirs. Two entries
 * move it: the first, on the document's day, takes it off the cost and leaves
 * the goods at what they were worth that day; the second, on the first day
 * any of them left in the later year, does the opposite there. Each has a
 * value-only stock entry on the same units (valuation.ts YearMark), so stock
 * and ledger agree on every day.
 *
 * Since issue 324 a debit note goes by what is entered too, not by its day: one
 * entered after goods left in a later year is moved the same way.
 *
 * `yearMovePlan` works the pair out. Read-only: the bill stays as posted.
 */
import type { Fyo } from 'fyo';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { organizationTypeOn } from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { allGoneParts, gonePartsOf } from './goneGoods';
import type { GonePart } from './goneGoods';
import type { IssuedTo } from './receiptUnits';
import { receiptLotsLeft, sourceOf, valuedEntries } from './valuation';
import type { ValuedEntry } from './valuation';

/** One group of units: in one lot and place, taken by one outflow. */
export interface YearMovePart {
  item: string;
  batch: string;
  location: string;
  lot: string;
  units: number;
  /** Units of that lot that leave there after the first entry, before them. */
  after: number;
  /** The outflow that took them, and its day. */
  outflow: string;
  leftOn: string;
  /** What the document put on their cost: below zero when it lowered it. */
  amount: Money;
  /** Where that is: the cost of goods sold, or what they were issued to. */
  to: IssuedTo;
}

/** The goods that left in one later year: one second entry. */
export interface YearMoveYear {
  /** The first day of that financial year. */
  yearStart: string;
  /** The second entry's day: the first day any of them left in it. */
  date: string;
  parts: YearMovePart[];
  amount: Money;
}

export interface YearMovePlan {
  document: string;
  /** Its day, and the first entry's. */
  date: string;
  years: YearMoveYear[];
  amount: Money;
  /**
   * Not moved by the entries, only named: goods used to make others, and
   * those that weren't in that lot and place at the end of the document's day.
   */
  left: {
    item: string;
    outflow: string;
    leftOn: string;
    why: 'made' | 'moved';
    amount: Money;
  }[];
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Units of the part's lot and place that leave after `day` and before them. */
function unitsBefore(
  entries: ValuedEntry[],
  part: GonePart,
  day: string
): number {
  let passed = part.before;
  for (const e of entries) {
    if (e.name === part.out.row) break;
    if (e.quantity >= 0 || e.date <= day) continue;
    if (
      e.item !== part.item ||
      e.batch !== part.batch ||
      e.location !== part.out.location
    )
      continue;
    // A return to the supplier names its receipt's lot instead.
    if (e.lot) {
      if (sourceOf(ModelNameEnum.PurchaseReceipt, e.lot) === part.out.lot)
        passed -= e.quantity;
      continue;
    }
    for (const l of e.lots ?? [])
      if (l.source === part.out.lot) passed += l.quantity;
  }
  return round(passed);
}

/**
 * What a posted purchase invoice or debit note made from `receipt` has in the
 * cost of its own year for goods that left in a later one, or null: nothing.
 */
export async function yearMovePlan(
  fyo: Fyo,
  receipt: string,
  document: string
): Promise<YearMovePlan | null> {
  return await planOf(
    fyo,
    document,
    (
      await gonePartsOf(fyo, receipt)
    ).filter((p) => p.referenceName === document)
  );
}

/** The plans of every bill and debit note that has one. */
export async function yearMovePlans(fyo: Fyo): Promise<YearMovePlan[]> {
  const of = new Map<string, GonePart[]>();
  for (const p of await allGoneParts(fyo))
    if (p.referenceType === ModelNameEnum.PurchaseInvoice)
      of.set(p.referenceName, [...(of.get(p.referenceName) ?? []), p]);
  const out: YearMovePlan[] = [];
  for (const [document, mine] of of) {
    if (mine.every((p) => p.out.date <= p.date)) continue;
    const plan = await planOf(fyo, document, mine);
    if (plan) out.push(plan);
  }
  return out.sort((a, b) =>
    a.date === b.date
      ? a.document < b.document
        ? -1
        : 1
      : a.date < b.date
      ? -1
      : 1
  );
}

async function planOf(
  fyo: Fyo,
  document: string,
  mine: GonePart[]
): Promise<YearMovePlan | null> {
  if (!mine.length) return null;
  const { date } = mine[0];
  const starts = new Map<string, string>();
  const yearOf = async (day: string) => {
    let at = starts.get(day);
    if (!at) {
      at = await fiscalYearStartOn(fyo, day);
      // A household is taxed by the calendar year, whatever its books' year.
      const january = `${day.slice(0, 4)}-01-01`;
      if (at < january && (await organizationTypeOn(fyo, day)) === 'household')
        at = january;
    }
    starts.set(day, at);
    return at;
  };
  const own = await yearOf(date);
  const later: GonePart[] = [];
  for (const p of mine) if ((await yearOf(p.out.date)) > own) later.push(p);
  if (!later.length) return null;

  const items = [...new Set(later.map((p) => p.item))];
  const entries = await valuedEntries(fyo, '9999-12-31', items);
  const cost = String(fyo.singles.InventorySettings?.costOfGoodsSold ?? '');
  const there = new Map<string, number>();
  for (const lot of new Set(later.map((p) => p.out.lot)))
    for (const x of await receiptLotsLeft(fyo, items, lot, date))
      there.set(JSON.stringify([x.item, x.location, x.batch, lot]), x.left);

  const zero = fyo.pesa(0);
  const plan: YearMovePlan = {
    document,
    date,
    years: [],
    amount: zero,
    left: [],
  };
  for (const p of later) {
    const { went } = p.out;
    const name = (why: 'made' | 'moved') =>
      plan.left.push({
        item: p.item,
        outflow: p.out.referenceName,
        leftOn: p.out.date,
        why,
        amount: p.amount,
      });
    if (went === 'made') {
      name('made');
      continue;
    }
    const after = unitsBefore(entries, p, date);
    const here =
      there.get(JSON.stringify([p.item, p.out.location, p.batch, p.out.lot])) ??
      0;
    if (round(after + p.units) > here) {
      name('moved');
      continue;
    }
    const yearStart = await yearOf(p.out.date);
    let year = plan.years.find((y) => y.yearStart === yearStart);
    if (!year) {
      year = { yearStart, date: p.out.date, parts: [], amount: zero };
      plan.years.push(year);
    }
    if (p.out.date < year.date) year.date = p.out.date;
    year.parts.push({
      item: p.item,
      batch: p.batch,
      location: p.out.location,
      lot: p.out.lot,
      units: p.units,
      after,
      outflow: p.out.referenceName,
      leftOn: p.out.date,
      amount: p.amount,
      to:
        went === 'sold'
          ? { account: cost, costCenter: null, project: null }
          : went,
    });
    year.amount = year.amount.add(p.amount);
    plan.amount = plan.amount.add(p.amount);
  }
  plan.years.sort((a, b) => (a.yearStart < b.yearStart ? -1 : 1));
  return plan;
}
