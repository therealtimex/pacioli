/**
 * Issue 390: which VAT an entry took off 33311: the company's own, or what was
 * withheld for foreign contractors. The own VAT is always paid by an entry
 * that names nobody (Dr 33311, Cr 112), and a contractor's can be. The tax
 * payment slip says which it was, the books don't, so it is decided by what
 * was due (core-dev and finance-architect, 2026-12-25):
 *
 * - an entry that names no contractor: first the own VAT due of the periods
 *   that had ended, then the contractors' VAT still open. The rest waits: it
 *   pays what is withheld next, as the tax can be paid before the voucher;
 * - one that names a contractor: the other way round. What is more than their
 *   open VAT first gives back what entries without a name had been taken for:
 *   the name says it, that was a guess. But no more than the own VAT of that
 *   entry's period and those before it can take: beyond, their tax was paid
 *   twice, and that is no credit for [22] (core-dev, 2026-12-25).
 *
 * Each amount counts once. What is wrongly taken as own VAT is never more than
 * the own VAT still unpaid, and [22] from the books is lower by that already:
 * so it never gets above [43] of the last return by this. That needs what was
 * due from the same books' figures, by period, not as a balance: a later
 * credit doesn't pay an earlier period's VAT.
 */
import { Units, ZERO } from './decimal';

export interface TaxMove {
  date: string;
  /**
   * `own`: output less input VAT, due when above zero. `withheld`: for a
   * contractor. `named` and `unnamed`: taken off 33311, whatever the entry
   * credits, by one that names a contractor or none. `settled`: own VAT set
   * off by input VAT that no return deducts. The return asks for it all the
   * same, so it pays nothing: see `paidTwice`.
   */
  kind: 'own' | 'withheld' | 'settled' | 'named' | 'unnamed';
  amount: Units;
  /** The entry. */
  name?: string;
}

export interface TaxPart {
  name: string;
  date: string;
  amount: Units;
}

export interface TaxParts {
  /** Of entries that name nobody: what counts as the contractors' VAT. */
  theirs: TaxPart[];
  /** Of entries that name a contractor: what counts as the own VAT due. */
  own: TaxPart[];
  /**
   * Own VAT due by a day that was `settled` and paid as well, as the return
   * asked for it (issue 390). 33311 has it as a debit, but it is no credit to
   * carry forward: [22] from the books goes without it.
   */
  paidTwice: (day: string) => Units;
}

export const least = (...of: Units[]) => of.reduce((a, b) => (b < a ? b : a));
export const above = (v: Units) => (v > ZERO ? v : ZERO);

/** Which part of an entry counts otherwise than its name says, by date. */
export function taxParts(
  moves: TaxMove[],
  /** The first day of the filing period that `date` is in. */
  periodStart: (date: string) => string
): TaxParts {
  const order = { own: 0, settled: 0, withheld: 1, named: 2, unnamed: 3 };
  const sorted = [...moves].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      order[a.kind] - order[b.kind] ||
      (a.name ?? '').localeCompare(b.name ?? '')
  );
  // The own VAT by period: a credit is carried forward, never a payment.
  const periods = new Map<string, Units>();
  for (const m of sorted)
    if (m.kind === 'own') {
      const start = periodStart(m.date);
      periods.set(start, (periods.get(start) ?? ZERO) + m.amount);
    }
  let credit = ZERO;
  let sum = ZERO;
  /** The own VAT due from the start, up to and with each period; latest first. */
  const dues = [...periods]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, amount]) => {
      sum += above(amount - credit);
      credit = above(credit - amount);
      return { start, due: sum };
    })
    .reverse();
  /** Of every period that ended before `date`. */
  const dueBy = (date: string) => {
    const now = periodStart(date);
    return dues.find((p) => p.start < now)?.due ?? ZERO;
  };
  /** With the whole period that `date` is in. */
  const dueWith = (date: string) =>
    dues.find((p) => p.start <= date)?.due ?? ZERO;

  /** Below zero: paid for a contractor before it was withheld. */
  let open = ZERO;
  let ownPaid = ZERO;
  const unnamed: (TaxPart & { own: Units })[] = [];
  const own: TaxPart[] = [];
  for (const { kind, date, amount, name = '' } of sorted) {
    if (kind === 'own' || kind === 'settled') continue;
    if (kind === 'withheld') open += amount;
    if (kind === 'named') {
      let more = above(amount - above(open));
      for (let i = unnamed.length - 1; i >= 0 && more > ZERO; i--) {
        const back = least(
          more,
          unnamed[i].amount,
          above(dueWith(unnamed[i].date) - ownPaid)
        );
        unnamed[i].amount -= back;
        unnamed[i].own += back;
        ownPaid += back;
        open += back;
        more -= back;
      }
      const part = least(more, above(dueBy(date) - ownPaid));
      if (part > ZERO) own.push({ name, date, amount: part });
      ownPaid += part;
      open -= amount - part;
    }
    if (kind === 'unnamed') {
      ownPaid += amount;
      unnamed.push({ name, date, amount: ZERO, own: amount });
    }
    // What the own VAT due can't take, from the latest entry back.
    let rest = least(above(ownPaid - dueBy(date)), above(open));
    for (let i = unnamed.length - 1; i >= 0 && rest > ZERO; i--) {
      const part = least(rest, unnamed[i].own);
      unnamed[i].amount += part;
      unnamed[i].own -= part;
      ownPaid -= part;
      open -= part;
      rest -= part;
    }
  }
  const before = (rows: { date: string; amount: Units }[], day: string) =>
    rows.reduce((n, r) => (r.date < day ? n + r.amount : n), ZERO);
  return {
    paidTwice: (day) => {
      const setOff = before(
        moves.filter((m) => m.kind === 'settled'),
        day
      );
      const paid =
        before(own, day) +
        before(
          unnamed.map((p) => ({ date: p.date, amount: p.own })),
          day
        );
      return least(setOff, above(paid + setOff - dueBy(day)));
    },
    theirs: unnamed
      .filter((p) => p.amount > ZERO)
      .map(({ name, date, amount }) => ({ name, date, amount })),
    own,
  };
}
