/**
 * The tax calendar and the VAT paid at customs (Vietnam, issue 403). Pacioli's
 * VAT return leaves that VAT out, and nothing in the books says whether the
 * accountant added it to the return that was filed. So the calendar shows the
 * return's own figure and names the others, and an exact payment decides.
 *
 * A month has up to three figures, each a tax to pay, below zero a credit:
 *
 * - **shown:** what Pacioli's return for it says.
 * - **added:** the same with every such VAT that is in no return up to then.
 * - **without:** the same without such VAT of earlier months that its [22]
 *   takes from the books.
 *
 * The months are decided one by one before anything is allocated (common.ts,
 * §4.4 stays as it is): the first payment after a month that is exactly one of
 * its figures settles it at that figure. Each payment decides one month, the
 * oldest that it fits; one that fits none decides nothing. What was paid with
 * the VAT added also settles the months right before it that had nothing to
 * pay with it: they have no payment of their own.
 *
 * Pure: amounts in, figures out.
 */
import { Units, WHOLE, ZERO } from '../../decimal';
import { above, least } from '../../contractorTaxPaid';

export type FiledAs = 'added' | 'shown' | 'without';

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
}

export interface Month extends MonthIn {
  added: Units;
  without: Units;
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

  constructor(private payments: Paid[]) {}

  /** On 1331 and in no figure so far; and what can still be added next. */
  state(upTo = this.months.length): { left: Units; next: Units } {
    let left = ZERO;
    let next = ZERO;
    for (const m of this.months.slice(0, upTo)) {
      left += m.booked + m.lowered;
      if (m.shown === null) {
        next = ZERO;
        continue;
      }
      // The tax it saved. Taken back, it can turn a credit into a tax.
      const used = (figure: Units) =>
        (figure > ZERO ? m.without : above(m.without)) - above(figure);
      const has = next + m.lowered + m.deductible;
      left -= used(m.figure as Units);
      next = m.filed && !m.by ? left - m.unpaid : has - used(m.added);
    }
    return { left, next };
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
    const { next } = this.state();
    const shown = m.shown ?? ZERO;
    const without = shown + m.in22;
    const added = without - next - m.lowered - m.deductible;
    const month: Month = {
      ...m,
      without,
      added,
      missing: shown - added,
      figure: m.shown,
      filed: null,
      by: null,
    };
    this.months.push(month);
    if (m.shown !== null) this.decide(month);
    return month;
  }

  private decide(m: Month) {
    const figures: [FiledAs, Units][] = [
      ['added', m.added],
      ['shown', m.shown as Units],
      ['without', m.without],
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
      if (x.shown === null || x.filed || x.added > ZERO) return;
      // Less than nothing goes on where more was taken back than was left.
      if (this.state(i + 1).next === ZERO) return;
      x.filed = 'added';
      x.by = { month: m.key, amount };
      if (x.shown > ZERO) x.figure = ZERO;
    }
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
  money: (x: Units) => string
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
  else if (m.filed === 'added' && m.added !== shown)
    out.push(
      `${money(m.added)} ${of} was paid. That is what was due with the ${money(
        m.missing
      )} of ${vat}, which Pacioli's return leaves out.`
    );
  else if (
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
    // What customs hasn't been paid for can be deducted nowhere yet.
    const early = least(m.in22, m.unpaidBefore);
    if (m.missing > ZERO)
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
    else if (m.missing + early < ZERO)
      out.push(
        `${money(
          -m.missing - early
        )} of ${vat} was taken back, and Pacioli's return leaves that out. If it was on a return filed before, ${say(
          m.added
        )}.`
      );
    if (early > ZERO && m.without > ZERO)
      out.push(
        `[22] of Pacioli's return has ${money(
          early
        )} of VAT on imports (33312) that customs isn't paid for by the books. It can't be deducted yet: without it, ${say(
          least(m.without, shown + early)
        )}.`
      );
    if (m.without > ZERO && m.in22 > early)
      out.push(
        `${say(shown)} if the ${money(
          m.in22 - early
        )} of ${vat} in earlier months is in [43] of the return that was filed before this one, or is added to this one. If it is in neither, ${say(
          m.without
        )}.`.replace(/^n/, 'N')
      );
  }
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
