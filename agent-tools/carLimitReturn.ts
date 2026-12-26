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
import type { AssetBill } from './vatCarBills';

type Answered = CarLimitAnswer & { cars: AnsweredCar[] };

export interface CarLimitOnBill {
  bill: string;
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

export function carLimitsOn(
  /** The return's, with the bills of its own period. */
  documents: AssetBill[],
  answers: Map<string, Answered>,
  rateOf: (bill: string) => { rate: string; source: string } | null
): CarLimitRead {
  const out: CarLimitRead = { off: ZERO, bills: [] };
  for (const own of documents) {
    const a = own.isReturn ? undefined : answers.get(own.document);
    if (!a) continue;
    const { bill } = a;
    const over = overOf(a.cars, own);
    const same =
      sameBasis(a.basis, basisOf(bill, documents, rateOf(bill))) &&
      over !== null &&
      over === parseUnits(a.amount);
    const off = same ? on25(a.counts) : ZERO;
    out.off += off;
    out.bills.push({
      bill,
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
  v24: Units,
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
    for (const c of b.counts.filter((x) => x.line === '37'))
      issues.push({
        code: 'CAR_LIMIT_ELSEWHERE',
        documents: [b.bill],
        amount: said(c.amount),
        period: c.period,
        message: `[25] holds ${said(c.amount)} for the car on ${
          b.bill
        } that can't be deducted. The owner said that this return is filed; only its credit was too high, so the amount belongs in the return for ${
          c.period
        }, normally in [37]. This return stays as it was filed.`,
      });
    if (b.open !== null)
      issues.push({
        code: 'CAR_LIMIT_UNDECIDED',
        documents: [b.bill],
        amount: said(b.open),
        message: `[25] holds ${said(b.open)} for the car on ${
          b.bill
        } that can't be deducted. The owner said that this return is filed, so the accountant has to say how much of it belongs in this return and how much in a later one. No figure is changed for it yet. Tell the owner to ask the accountant and to record the answer; don't suggest a split.`,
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
