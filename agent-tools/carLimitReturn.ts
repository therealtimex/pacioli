/**
 * Issue 381: what the owner's answers about cars over the limit do to a VAT
 * return: how much comes off [25], and what the return says about it. Reads
 * only; without an answer there is nothing to say.
 */
import {
  AnsweredCar,
  basisOf,
  CarLimitAnswer,
  CountedIn,
  sameBasis,
} from './carLimitAnswers';
import { overLimit } from './carLimit';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { vatPeriod } from './tools/taxPeriod';
import type { AssetBill } from './vatCarBills';

type Answered = CarLimitAnswer & { cars: AnsweredCar[] };

export interface CarLimitOnBill {
  bill: string;
  /** The bill's own return. */
  period: string;
  /** The bill is on this return; else on an earlier one. */
  here: boolean;
  /** Over the limit, in đồng. */
  amount: string;
  counts: CountedIn[];
  open: string | null;
  cars: AnsweredCar[];
  /** What is off this return's [25]. */
  off25: string;
  /** The bill has changed since: it no longer counts, and is asked again. */
  askAgain: boolean;
  answeredBy: string;
  answeredAt: string;
}

export interface CarLimitRead {
  /** What comes off [25]. */
  off: Units;
  /** The answers about this return's bills. */
  bills: CarLimitOnBill[];
}

const on25 = (counts: CountedIn[]) =>
  counts
    .filter((c) => c.line === '25')
    .reduce((n, c) => n + parseUnits(c.amount)!, ZERO);

/** The amount by the answer, from the books as they are; null: can't tell. */
export function overOf(
  cars: AnsweredCar[],
  bill: AssetBill | undefined
): Units | null {
  const read = [];
  for (const car of cars) {
    const line = bill?.lines.find((l) => l.line === car.line);
    const price = parseUnits(car.left ?? car.price);
    if (!line || line.net <= ZERO || price === null) return null;
    read.push({
      answer: car.answer,
      price,
      // One of several cars on the line has its share of the VAT.
      vat: (line.vat * price) / line.net,
      rate: line.rate,
    });
  }
  return overLimit(read);
}

/** What a period's purchase list has about cars. */
export interface PeriodCars {
  documents: AssetBill[];
  /** A bill's rate in đồng, when it is in another currency. */
  rateOf: (bill: string) => { rate: string; source: string } | null;
}

export interface Span {
  fromDate: string;
  toDate: string;
}

/** Whether a count for `period` is this return's, also month in quarter. */
const isIn = (period: string, p: Span) => {
  const at = vatPeriod(period);
  return at.fromDate <= p.toDate && at.toDate >= p.fromDate;
};

export async function carLimitsOn(
  p: Span,
  answers: Map<string, Answered>,
  read: (p: Span) => Promise<PeriodCars>
): Promise<CarLimitRead> {
  const out: CarLimitRead = { off: ZERO, bills: [] };
  for (const a of answers.values()) {
    const { bill } = a;
    const given = vatPeriod(a.period);
    if (given.fromDate > p.toDate) continue;
    const isOwn = (d: AssetBill) => d.document === bill && !d.isReturn;
    const here = (await read(p)).documents.some(isOwn);
    // An answer on a quarter says nothing about its earlier months.
    if (!here && given.toDate >= p.fromDate) continue;
    // Whether it still holds is a question for the return it was given on.
    const { documents, rateOf } = await read(given);
    const own = documents.find(isOwn);
    // Cancelled: the answer ends with its bill.
    if (!own) continue;
    const over = overOf(a.cars, own);
    const same =
      sameBasis(a.basis, basisOf(bill, documents, rateOf(bill))) &&
      over !== null &&
      over === parseUnits(a.amount);
    const later = a.counts.some(
      (c) => c.line === '37' && isIn(c.enteredIn ?? c.period, p)
    );
    // Elsewhere, it is asked again on the bill's own return.
    if (!here && !(same && (later || a.open !== null))) continue;
    const off = same && here ? on25(a.counts) : ZERO;
    out.off += off;
    out.bills.push({
      bill,
      period: a.period,
      here,
      amount: a.amount,
      counts: a.counts,
      open: a.open,
      cars: a.cars,
      off25: formatUnits(off),
      askAgain: !same,
      answeredBy: a.approverId,
      answeredAt: a.savedAt,
    });
  }
  out.bills.sort((a, b) => a.bill.localeCompare(b.bill));
  return out;
}

/** What the return says about them; the page has its own words. */
export function carLimitIssues(
  read: CarLimitRead,
  p: Span,
  v24: Units,
  /** [37] as it was stated for this answer; null: it wasn't. */
  stated37: Units | null,
  money: (v: Units) => string = formatUnits
): Record<string, unknown>[] {
  const issues: Record<string, unknown>[] = [];
  const said = (x: string) => money(parseUnits(x)!);
  const inForce = read.bills.filter((b) => !b.askAgain);
  const applied = inForce.filter((b) => parseUnits(b.off25)! > ZERO);
  if (applied.length)
    issues.push({
      code: 'CAR_LIMIT_APPLIED',
      documents: applied.map((b) => b.bill),
      amount: money(read.off),
      message: `[25] is ${money(
        read.off
      )} lower than [24], by the owner's answer about the car on ${applied
        .map((b) => `${b.bill} (${said(b.off25)})`)
        .join(
          ', '
        )}: only the VAT on the first 1.6 billion đồng of a passenger car with up to 9 seats can be deducted. Don't enter it in [37] too.`,
    });
  for (const b of inForce) {
    for (const c of b.counts.filter((x) => x.line === '37')) {
      const at = c.enteredIn ?? c.period;
      const common = {
        documents: [b.bill],
        amount: said(c.amount),
        period: at,
        entered: c.enteredIn !== null,
      };
      if (isIn(at, p))
        issues.push({
          code: 'CAR_LIMIT_IN_37',
          ...common,
          stated37: stated37 === null ? null : money(stated37),
          message: `${said(c.amount)} of VAT for the car on ${
            b.bill
          } can't be deducted, and the return for ${
            b.period
          } was filed with it. It is normally declared here, in [37]. ${
            stated37 === null
              ? `[37] isn't stated, so [40], [41] and [43] are without it. Ask the owner for the whole figure of [37] as it will be filed, and pass it on unchanged as adjustmentDown.`
              : `[37] is ${money(
                  stated37
                )} as stated: ask the owner whether that has this amount in it. Don't add it yourself.`
          } The owner should show it to the accountant before filing.`,
        });
      else if (b.here)
        issues.push({
          code: 'CAR_LIMIT_ELSEWHERE',
          ...common,
          message: `[25] holds ${said(c.amount)} for the car on ${
            b.bill
          } that can't be deducted. The owner said that this return is filed, so the amount ${
            c.enteredIn
              ? `is in the return for ${c.enteredIn}, in [37]`
              : `belongs in the return for ${c.period}, normally in [37]`
          }. This return stays as it was filed.`,
        });
    }
    if (b.open !== null)
      issues.push({
        code: 'CAR_LIMIT_UNDECIDED',
        documents: [b.bill],
        amount: said(b.open),
        period: b.period,
        message: `The return for ${b.period} holds ${said(
          b.open
        )} for the car on ${
          b.bill
        } that can't be deducted. The owner said that it is filed, so the accountant has to say how much of it belongs in that return and how much in a later one. No figure is changed for it yet, on any return. Tell the owner to ask the accountant and to record the answer; don't suggest a split.`,
      });
  }
  const again = read.bills.filter((b) => b.askAgain);
  if (again.length) {
    // It never goes back to all of the VAT silently.
    const was = again.reduce((n, b) => n + on25(b.counts), ZERO);
    const now = v24 - read.off;
    issues.push({
      code: 'CAR_LIMIT_ASK_AGAIN',
      documents: again.map((b) => b.bill),
      ...(was > ZERO
        ? { lines: [{ id: '25', before: money(now - was), now: money(now) }] }
        : {}),
      message: `The owner answered about the car on ${again
        .map((b) => b.bill)
        .join(
          ', '
        )}, but the bill, its debit notes or its rate in đồng have changed since. The answer no longer counts${
        was > ZERO
          ? `: [25] was ${money(now - was)} with it and is ${money(now)} now`
          : ''
      }. The owner has to answer again before this return is filed.`,
    });
  }
  return issues;
}
