/**
 * VAT on imports in the VAT return's [22] (issue 403): which of it is in no
 * return so far. The return goes through the periods before it with the tax
 * calendar's own rule (finance/tax/importVatMonths.ts), so the two say the
 * same of a month that is paid. One that isn't counts as its return says: the
 * notice names no more to deduct than is left then. No figure goes by it.
 */
import { dayBefore } from 'models/vatMethod';
import { above, least } from '../contractorTaxPaid';
import { Units, ZERO } from '../decimal';
import { DONG, ImportVatMonths } from '../finance/tax/importVatMonths';
import type { ImportVat, ImportVatPart } from './importVat';

export interface EarlierReturn {
  /** [40], or below zero [41]. */
  amount: Units;
  /** Its [22] from the books, below zero where they had tax to pay. */
  net22: Units;
}

export interface BeforeReturn {
  /** In [22] from the books. */
  in22: Units;
  /** In no figure, without what customs isn't paid for yet. */
  left: Units;
  /**
   * A period without a return, whose own could have used up some of what is
   * left: then the amounts can't be told.
   */
  unknown: string | null;
  /** The filed returns have more of it than the books. */
  over: Units;
}

/** A period before, with what the owner recorded of its filed return. */
export interface PeriodBefore {
  key: string;
  from: string;
  to: string;
  filed?: { amount: Units; claimed: Units } | null;
  /** Its [22] is [43] of a filed return: nothing is in it but what was filed. */
  after?: boolean;
}

const sum = (xs: ImportVatPart[]) => xs.reduce((n, x) => n + x.amount, ZERO);
const within = (parts: ImportVatPart[], from: string, to: string) =>
  parts.filter((x) => x.date >= from && x.date <= to);

/**
 * What entries of a period take off 1331 against 33312: in full, as what the
 * period books itself isn't in [22]. But an entry booked and undone in the
 * period was never there: one of the same amount, with none like it before and
 * nothing in the opening. Where that can't be told, it counts.
 */
export function takenBackIn(
  booked: ImportVatPart[],
  from: string,
  to: string,
  /** The opening has input VAT, which can be of imports. */
  opening: boolean
): Units {
  const here = within(booked, from, to);
  const put = here.filter((x) => x.amount > ZERO);
  let all = ZERO;
  for (const x of here.filter((y) => y.amount < ZERO)) {
    const like = (y: ImportVatPart) => y.amount === -x.amount;
    const k = put.findIndex((y) => like(y) && y.date <= x.date);
    if (k >= 0 && !opening && !booked.some((y) => y.date < from && like(y)))
      put.splice(k, 1);
    else all -= x.amount;
  }
  return all;
}

/**
 * What VAT taken back does to a [22] of `credit`: it goes down by all of it,
 * also by what an earlier return had, which its payment can show. That part
 * is more than what was in no return (`lowered` in importVatMonths.ts). Of
 * what was in none (`left`), [22] can have less (`imported`): tax still unpaid
 * takes it up in the books.
 */
export function creditAfter(
  back: Units,
  { imported, left }: { imported: Units; left: Units },
  credit: Units
) {
  const off = least(back, above(credit));
  return {
    off,
    imported: imported - least(off, imported),
    lowered: above(off - above(left)),
  };
}

export async function importVatBefore(
  vat: ImportVat,
  by: {
    /** The filing periods before the return's, the first one first. */
    periods: PeriodBefore[];
    /** Null: that return can't be worked out. */
    read: (key: string) => Promise<EarlierReturn | null>;
    /** The return's own first day and [22], as in `EarlierReturn`. */
    from: string;
    net22: Units;
    /** The company's own VAT taken off 33311 up to today. */
    payments: { date: string; amount: Units }[];
    corrections: { date: string; amount: Units }[];
    opening: boolean;
  }
): Promise<BeforeReturn> {
  const months = new ImportVatMonths(
    by.payments
      .map((x) => ({ ...x, within: DONG }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    'shown'
  );
  /** Due since `paidFrom`; null: starts again from the books. */
  let due: Units | null = null;
  let paidFrom = '';
  let unknown: string | null = null;
  const into = (day: string, net22: Units) => {
    if (due === null) {
      due = above(-net22);
      paidFrom = day;
    }
    const paid = [...by.payments, ...by.corrections]
      .filter((x) => x.date >= paidFrom && x.date < day)
      .reduce((n, x) => n + x.amount, ZERO);
    // Tax still unpaid doesn't lower a credit, nor does more than was due.
    const credit = net22 - paid + due;
    return {
      imported: months.in22(above(due - paid), above(credit)),
      left: months.state().left,
      lowered: months.lowers(credit),
    };
  };
  const owed = () =>
    months.months.reduce((n, m) => n + above(m.figure ?? ZERO), ZERO);
  for (const p of by.periods) {
    const r = p.filed ? null : await by.read(p.key);
    const month = {
      key: p.key,
      to: p.to,
      booked: sum(within(vat.booked, p.from, p.to)),
      deductible: sum(within(vat.deductible, p.from, p.to)),
      unpaid: sum(vat.unpaidOn(p.to)),
      unpaidBefore: sum(vat.unpaidOn(p.to).filter((x) => x.date < p.from)),
      careful: {
        deductible: sum(within(vat.careful.deductible, p.from, p.to)),
        unpaid: sum(vat.careful.unpaidOn(p.to)),
      },
    };
    if (p.filed) {
      due = null;
      months.addFiled({ ...month, ...p.filed });
      if (months.state().left <= ZERO) unknown = null;
      continue;
    }
    if (!r) {
      due = null;
      months.add({ ...month, shown: null, in22: ZERO, lowered: ZERO });
      // With nothing left at the most, there was nothing to use up.
      if (months.state().left > ZERO) unknown = p.key;
      continue;
    }
    const inBooks = into(p.from, r.net22);
    const has = p.after
      ? { ...inBooks, imported: ZERO, lowered: ZERO }
      : inBooks;
    const after = creditAfter(
      takenBackIn(vat.booked, p.from, p.to, by.opening),
      has,
      r.net22
    );
    const before = owed();
    months.add({
      ...month,
      shown: r.amount,
      in22: after.imported,
      lowered: has.lowered + after.lowered,
    });
    due = (due ?? ZERO) + owed() - before;
    if (months.state().left <= ZERO) unknown = null;
  }
  const { imported } = into(by.from, by.net22);
  // What customs isn't paid for yet can be deducted nowhere.
  const open = sum(
    vat.unpaidOn(dayBefore(by.from)).filter((x) => x.date < by.from)
  );
  const left = months.state().left - open;
  return {
    in22: imported,
    left: above(left),
    unknown,
    over: by.periods.some((p) => p.filed) ? above(-left) : ZERO,
  };
}

/**
 * On books in another currency there is no [22] from them to go by: what could
 * be deducted in the filed periods, in đồng, less what their returns had.
 */
export function filedImportsLeft<F extends { from: string; to: string }>(
  vat: ImportVat,
  filed: F[],
  before: string,
  claimed: (one: F) => Units,
  inDong: (part: ImportVatPart) => Units
): BeforeReturn {
  const left = filed
    .filter((x) => x.to < before)
    .reduce(
      (n, x) =>
        n +
        within(vat.deductible, x.from, x.to).reduce(
          (m, part) => m + inDong(part),
          ZERO
        ) -
        claimed(x),
      ZERO
    );
  return { in22: ZERO, left: above(left), unknown: null, over: above(-left) };
}
