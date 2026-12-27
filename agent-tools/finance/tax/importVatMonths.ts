/**
 * The tax calendar and the VAT paid at customs (Vietnam, issue 403). Pacioli's
 * VAT return leaves that VAT out, and nothing in the books says whether the
 * accountant added it to the return that was filed. So the calendar shows the
 * highest figure that is possible and names the lower ones with what they
 * depend on, and an exact payment decides.
 *
 * A month has up to four figures, each a tax to pay, below zero a credit:
 *
 * - **shown:** what Pacioli's return for it says.
 * - **added:** the same with every such VAT that is in no return up to then.
 * - **without:** the same without such VAT of earlier months that its [22]
 *   takes from the books.
 * - **careful:** as `added`, where VAT that was taken back is one that customs
 *   had been paid for: the entry doesn't say which import it was.
 *
 * The months are decided one by one before anything is allocated (common.ts,
 * §4.4 stays as it is): the first payment after a month that is exactly one of
 * its figures settles it at that figure. Each payment decides one month, the
 * oldest that it fits; one that fits none decides nothing. What was paid with
 * the VAT added also settles the months right before it that had nothing to
 * pay with it: they have no payment of their own.
 *
 * A month whose filed return the owner recorded is that return: no figure is
 * guessed and no payment read.
 *
 * Pure: amounts in, figures out.
 */
import { Units, WHOLE, ZERO } from '../../decimal';
import { above, least } from '../../contractorTaxPaid';

/** `record`: the owner recorded the filed return, so nothing is guessed. */
export type FiledAs = 'added' | 'shown' | 'without' | 'record';

export interface MonthIn {
  key: string;
  to: string;
  /** The return's figure; null: it can't be worked out. */
  shown: Units | null;
  /** Such VAT in its [22] from the books. */
  in22: Units;
  /** More was taken back than booked, and its [22] is lower by this. */
  lowered: Units;
  /** Put on 1331 in the month, and what can be deducted from it on. */
  booked: Units;
  deductible: Units;
  /** On 1331 and not paid to customs at the month's end. */
  unpaid: Units;
  /** Of that, what was booked before the month: [22] can have it too soon. */
  unpaidBefore: Units;
  /** Of `booked`, what was taken back, above zero: only for `goesBy`. */
  back?: Units;
  /** `deductible` and `unpaid` by the careful reading (vat/importVat.ts). */
  careful: { deductible: Units; unpaid: Units };
}

/** A period whose filed return the owner recorded (vat/filedReturns.ts). */
export interface FiledIn extends Omit<MonthIn, 'shown' | 'in22' | 'lowered'> {
  /** What it came to: [40], or below zero [43]. */
  amount: Units;
  /** Of this VAT, what was on that return. */
  claimed: Units;
}

export interface Month extends MonthIn {
  claimed?: Units;
  added: Units;
  without: Units;
  addedCareful: Units;
  /** The VAT that `added` has and `shown` lacks. */
  missing: Units;
  figure: Units | null;
  filed: FiledAs | null;
  /** Settled by a later month's payment. */
  by: { month: string; amount: Units } | null;
}

export interface Paid {
  date: string;
  amount: Units;
  /** How far from a figure it can be and still be exact. */
  within: Units;
}

export class ImportVatMonths {
  readonly months: Month[] = [];
  private used = new Set<Paid>();

  constructor(
    private payments: Paid[],
    /**
     * What a month counts as that no payment decides: for the tax that is due
     * the highest figure, for what can still be deducted the return's own.
     * Each time what is found can't make too little tax.
     */
    private open: 'highest' | 'shown'
  ) {}

  /**
   * On 1331 and in no figure so far; and what can still be added next, by
   * both readings.
   */
  state(upTo = this.months.length): {
    left: Units;
    next: Units;
    nextCareful: Units;
  } {
    let left = ZERO;
    let next = ZERO;
    let nextCareful = ZERO;
    for (const m of this.months.slice(0, upTo)) {
      left += m.booked + m.lowered;
      if (m.claimed !== undefined) {
        left -= m.claimed;
        next = left - m.unpaid;
        nextCareful = left - m.careful.unpaid;
        continue;
      }
      if (m.shown === null) {
        next = ZERO;
        nextCareful = ZERO;
        continue;
      }
      // The tax it saved. Taken back, it can turn a credit into a tax.
      const used = (figure: Units) =>
        (figure > ZERO ? m.without : above(m.without)) - above(figure);
      const has = next + m.lowered + m.deductible;
      const hasCareful = nextCareful + m.lowered + m.careful.deductible;
      left -= used(m.figure as Units);
      const decided = m.filed && !m.by;
      next = decided ? left - m.unpaid : has - used(m.added);
      nextCareful = decided
        ? left - m.careful.unpaid
        : hasCareful - used(m.addedCareful);
    }
    return { left, next, nextCareful };
  }

  /** Of the VAT in no figure, what a month's [22] from the books has. */
  in22(unpaidTax: Units, credit: Units): Units {
    const { left } = this.state();
    return above(least(above(left), above(credit)) - unpaidTax);
  }

  /** Taken back beyond that: how much lower it makes such a [22]. */
  lowers(credit: Units): Units {
    const beyond = above(-this.state().left);
    return least(beyond, above(credit + beyond));
  }

  add(m: MonthIn): Month {
    const { next, nextCareful } = this.state();
    const shown = m.shown ?? ZERO;
    const without = shown + m.in22;
    const added = without - next - m.lowered - m.deductible;
    const addedCareful =
      without - nextCareful - m.lowered - m.careful.deductible;
    const high = [without, added, addedCareful].reduce(
      (a, b) => (b > a ? b : a),
      shown
    );
    const month: Month = {
      ...m,
      without,
      added,
      addedCareful,
      missing: shown - added,
      // Rather too much than too little, until a payment decides. A credit is
      // the return's own: nothing is to pay by any figure.
      figure:
        m.shown === null
          ? null
          : high > ZERO && this.open === 'highest'
          ? high
          : shown,
      filed: null,
      by: null,
    };
    this.months.push(month);
    if (m.shown !== null) this.decide(month);
    return month;
  }

  /**
   * A period whose filed return is recorded: it owes that, and `claimed` of
   * this VAT was on it. Its payment decides nothing, here or for a later one.
   * Gives how much more of the VAT is in no figure than by `own`, the return
   * as Pacioli has it.
   */
  addFiled(
    m: FiledIn,
    own: Pick<MonthIn, 'shown' | 'in22' | 'lowered'> = {
      shown: m.amount,
      in22: ZERO,
      lowered: ZERO,
    }
  ): Units {
    const { amount } = m;
    const shown = own.shown ?? ZERO;
    this.months.push({
      ...m,
      ...own,
      claimed: undefined,
      without: shown + own.in22,
      added: shown,
      addedCareful: shown,
      missing: ZERO,
      figure: own.shown,
      filed: null,
      by: null,
    });
    const before = this.inNoFigure();
    this.months.pop();
    const month: Month = {
      ...m,
      shown: amount,
      in22: ZERO,
      lowered: ZERO,
      without: amount,
      added: amount,
      addedCareful: amount,
      missing: ZERO,
      figure: amount,
      filed: 'record',
      by: null,
    };
    this.months.push(month);
    const its = this.payments.find(
      (p) =>
        p.date > m.to &&
        !this.used.has(p) &&
        amount > ZERO &&
        amount - p.amount <= p.within &&
        p.amount - amount <= p.within
    );
    if (its) this.used.add(its);
    return this.inNoFigure() - before;
  }

  private decide(m: Month) {
    const figures: [FiledAs, Units][] = [
      ['added', m.added],
      ['shown', m.shown as Units],
      ['without', m.without],
      ['added', m.addedCareful],
    ];
    // A return is filed, and its tax paid, only after the month has ended.
    for (const p of this.payments) {
      if (p.date <= m.to || this.used.has(p)) continue;
      const fits = figures.find(
        ([, x]) =>
          x > ZERO && x - p.amount <= p.within && p.amount - x <= p.within
      );
      if (!fits) continue;
      this.used.add(p);
      [m.filed, m.figure] = fits;
      if (m.filed === 'added') this.settleBefore(m, p.amount);
      return;
    }
  }

  /** The months right before, whose VAT at customs went on into this one. */
  private settleBefore(m: Month, amount: Units) {
    for (let i = this.months.indexOf(m) - 1; i >= 0; i--) {
      const x = this.months[i];
      if (x.shown === null || x.filed) return;
      // It can have been a tax of its own.
      if (x.added > ZERO || x.addedCareful > ZERO) return;
      // Less than nothing goes on where more was taken back than was left.
      if (this.state(i + 1).next === ZERO) return;
      x.filed = 'added';
      x.by = { month: m.key, amount };
      x.figure = x.shown > ZERO ? ZERO : x.shown;
    }
  }

  /**
   * The months before one that are open at the higher of two amounts, where it
   * goes by them: what one of them has too much can be missing here.
   */
  goesBy(m: Month): Month[] {
    if (m.filed || (m.figure ?? ZERO) <= ZERO) return [];
    const to = this.months.indexOf(m);
    const upTo = this.months.slice(0, to + 1);
    if (m.in22 <= ZERO && !upTo.some((x) => (x.back ?? ZERO) > ZERO)) return [];
    return upTo
      .slice(0, to)
      .filter(
        (x) =>
          !x.filed &&
          x.figure !== null &&
          x.figure > ZERO &&
          (x.figure > x.added || x.figure > (x.shown as Units))
      );
  }

  /** On 1331, and neither in a figure nor in the last month's credit. */
  inNoFigure(): Units {
    const last = this.months[this.months.length - 1];
    if (!last) return ZERO;
    const credit =
      last.figure === null ? ZERO : above(-last.figure) - above(-last.without);
    return this.state().left - credit;
  }
}

/** 1 đồng, for rounding. */
export const DONG = WHOLE;

/** What the calendar says beside a month, for the agent. */
export function importVatAsk(
  m: Month,
  still: Units,
  money: (x: Units) => string,
  goesBy: Month[] = []
): string[] {
  const of = 'đồng';
  const vat = 'VAT paid at customs (33312)';
  const say = (x: Units) =>
    x > ZERO ? `${money(x)} ${of} is to pay` : 'nothing is to pay';
  const out: string[] = [];
  const shown = m.shown as Units;
  if (m.by && shown > ZERO)
    out.push(
      `Settled with ${m.by.month}: with the ${money(
        m.missing
      )} of ${vat} added to the return for ${
        m.key
      }, nothing was to pay, and the ${money(m.by.amount)} paid for ${
        m.by.month
      } is what is right then. If ${m.key} was filed without it, ${money(
        shown
      )} of that payment is for ${m.key}: the Human tells the accountant.`
    );
  else if (m.by) {
    const less = shown - m.added;
    if (less !== ZERO)
      out.push(
        `Settled with ${m.by.month}: the ${money(
          less > ZERO ? less : -less
        )} of ${vat} ${
          less > ZERO ? 'added to' : 'taken back is off'
        } the return for ${m.key} makes its credit ${money(-m.added)} ${of}.`
      );
  } else if (m.filed === 'added' && m.figure !== shown) {
    const less = shown - (m.figure as Units);
    out.push(
      less > ZERO
        ? `${money(
            m.figure as Units
          )} ${of} was paid. That is what was due with the ${money(
            less
          )} of ${vat}, which Pacioli's return leaves out.`
        : `${money(
            m.figure as Units
          )} ${of} was paid. That is what was due without the ${money(
            -less
          )} of ${vat} that was taken back, which Pacioli's return doesn't have.`
    );
  } else if (
    m.filed &&
    !m.by &&
    still > ZERO &&
    (m.deductible || m.in22 || m.missing)
  )
    out.push(
      `${money(m.figure as Units)} ${of} was paid, so ${money(
        still
      )} of ${vat} seems not to be deducted yet. The Human asks the accountant: it can usually still be declared.`
    );
  else if (!m.filed) {
    const high = m.figure as Units;
    // What customs hasn't been paid for can be deducted nowhere yet.
    const early = least(m.in22, m.unpaidBefore);
    const withoutBack = m.without > shown ? m.without : shown;
    const later = m.in22 - early;
    if (high > ZERO && high > withoutBack)
      out.push(
        `This counts that the ${vat} taken back was on a return filed before. If it was on none, ${say(
          withoutBack
        )}${
          later > ZERO
            ? `, or ${money(shown + early)} ${of} if the ${money(
                later
              )} of earlier months in [22] of Pacioli's return can be deducted there`
            : ''
        }.`
      );
    if (m.added > withoutBack && m.added < high)
      out.push(
        `If customs wasn't paid yet for the VAT that was taken back, ${say(
          m.added
        )}.`
      );
    if (early > ZERO && high > ZERO)
      out.push(
        `[22] of Pacioli's return has ${money(
          early
        )} of VAT on imports (33312) that customs isn't paid for by the books. It can't be deducted yet, so the amount here is without it. By Pacioli's return ${say(
          shown
        )}.`
      );
    if (later > ZERO && high > ZERO && high === m.without)
      out.push(
        `This counts that the ${money(
          later
        )} of ${vat} in earlier months is on no return yet. If it is in [43] of the return that was filed before this one, or is added to this one, ${say(
          shown + early
        )}.`
      );
    if (m.added < shown)
      out.push(
        shown > ZERO || m.added > ZERO
          ? `${say(shown)} by Pacioli's return, which leaves out ${money(
              m.missing
            )} of ${vat}. If the accountant adds that VAT to the return and all of it can be deducted, ${say(
              m.added
            )}.`.replace(/^n/, 'N')
          : `Pacioli's return leaves out ${money(
              m.missing
            )} of ${vat}. If the accountant adds it to the return and all of it can be deducted, the credit is ${money(
              -m.added
            )} ${of}.`
      );
  }
  if (!m.filed && m.figure !== null && m.figure <= ZERO && m.added > shown)
    out.push(
      `The credit of Pacioli's return still has ${vat} that was taken back. If that was on a return filed before, the credit is ${money(
        -m.added
      )} ${of}.`
    );
  if (goesBy.length)
    out.push(
      `Still open here at the higher amount: ${goesBy
        .map((x) => `${x.key} with ${money(x.figure as Units)} ${of}`)
        .join(', ')}. The amount for ${
        m.key
      } goes by that. If less was to pay on a return filed for an earlier month, as much more can be to pay for ${
        m.key
      }: pay the oldest month first, by [40] of the return filed for it, and read the calendar again.`
    );
  const open = m.unpaid - m.unpaidBefore;
  if (open > ZERO)
    out.push(
      `Customs isn't paid by the books for ${money(
        open
      )} of VAT on imports (33312) booked in ${
        m.key
      }: it can be deducted from the month in which it is paid.`
    );
  return out;
}
