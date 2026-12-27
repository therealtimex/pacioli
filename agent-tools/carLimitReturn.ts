/**
 * Issue 381: what the owner's answers about cars over the limit do to a VAT
 * return: how much comes off [25], and what the return says about it. Reads
 * only; without an answer there is nothing to say.
 */
import { overLimitOf } from './carLimit';
import {
  AfterNote,
  AnsweredCar,
  basisOf,
  CarLimitAnswer,
  CountedIn,
  inForce,
  laterNotes,
  sameBasis,
} from './carLimitAnswers';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { vatPeriod } from './tools/taxPeriod';
import type { CarEntries, CarEntry } from './carLimitEntries';
import { addDays } from 'regional/vnTaxDeadlines';
import { above } from './contractorTaxPaid';
import type { AssetBill, AssetLine } from './vatCarBills';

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
  /** The bill's own return was filed when the owner answered. */
  filed: boolean;
  cars: AnsweredCar[];
  /** What is off this return's [25]. */
  off25: string;
  /** The bill has changed since: it no longer counts, and is asked again. */
  askAgain: boolean;
  /** The bill was cancelled, or the owner took the answer back. */
  ended: 'billGone' | 'takenBack' | null;
  /**
   * Off the [22] that comes from the books, which hold the amount until its
   * entry has posted; below zero: added. Null: it can't be told.
   */
  off22: string | null;
  /** The entries that have moved it, up to this return's last day. */
  entries: { name: string; date: string; amount: string }[];
  /** Entries like it that Pacioli can't tell, and counts as nothing. */
  unclear: { name: string; date: string; amount: string }[];
  /** Moved by entries, and no answer says so any more. */
  tooMuch: string;
  /** Still on 1331 or 1332 for the car, now: what an entry has to move. */
  toMove: string;
  /** Debit notes for it on this return that came after the answer. */
  notes: {
    documents: AfterNote['notes'];
    /** What is left of each car, once the owner said it. */
    left: string[] | null;
    /** On this return's [25] again, or the most that it can be. */
    back: string;
    most: string;
  } | null;
  answeredBy: string;
  answeredAt: string;
}

export interface CarLimitRead {
  /** What comes off [25]. */
  off: Units;
  /** What comes off [22]. */
  off22: Units;
  /**
   * What returns that ended before a day left out and 1331 still had then,
   * paid or not: for [22] beside VAT that is unpaid.
   */
  leftOutBefore: (day: string) => Units;
  /** The answers about this return's bills. */
  bills: CarLimitOnBill[];
}

const on25 = (counts: CountedIn[]) =>
  counts
    .filter((c) => c.line === '25')
    .reduce((n, c) => n + parseUnits(c.amount)!, ZERO);

/** What is over the limit for each car, from the books; null: can't tell. */
export function oversOf(
  cars: AnsweredCar[],
  bill: AssetBill | undefined
): { line: AssetLine; over: Units }[] | null {
  const read = [];
  for (const car of cars) {
    const line = bill?.lines.find((l) => l.line === car.line);
    const price = parseUnits(car.left ?? car.price);
    if (!line || line.net <= ZERO || price === null) return null;
    const over = overLimitOf({
      answer: car.answer,
      price,
      // One of several cars on the line has its share of the VAT.
      vat: (line.vat * price) / line.net,
      rate: line.rate,
    });
    read.push({ line, over });
  }
  return read;
}

/** The amount by the answer, from the books as they are; null: can't tell. */
export function overOf(
  cars: AnsweredCar[],
  bill: AssetBill | undefined
): Units | null {
  const overs = oversOf(cars, bill);
  return overs && overs.reduce((n, x) => n + x.over, ZERO);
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

const least = (a: Units, b: Units) => (a < b ? a : b);
/** The return a part counts in, as far as it is known. */
export const returnOf = (c: CountedIn) => c.enteredIn ?? c.period;
const endedBefore = (period: string, p: Span) =>
  vatPeriod(period).toDate < p.fromDate;
const total = (entries: CarEntry[]) =>
  entries.reduce((n, e) => n + e.dong, ZERO);

/** Whether an answer still fits its bill; null: the bill is gone. */
export async function answerHolds(
  a: Answered,
  read: (p: Span) => Promise<PeriodCars>
): Promise<{ holds: boolean; own: AssetBill; after: AfterNote[] } | null> {
  const { documents, rateOf } = await read(vatPeriod(a.period));
  const own = documents.find((d) => d.document === a.bill && !d.isReturn);
  if (!own) return null;
  const over = overOf(a.cars, own);
  const holds =
    sameBasis(a.basis, basisOf(a.bill, documents, rateOf(a.bill))) &&
    over !== null &&
    over === parseUnits(a.amount);
  return { own, holds, after: holds ? await notesAnswered(a, read) : [] };
}

/** The debit notes after the answer that still are as they were. */
async function notesAnswered(
  a: Answered,
  read: (p: Span) => Promise<PeriodCars>
): Promise<AfterNote[]> {
  const out: AfterNote[] = [];
  for (const x of a.after) {
    const { documents } = await read(vatPeriod(x.period));
    const now = laterNotes(a.bill, a.basis, documents);
    // The ones after it stand on it.
    if (JSON.stringify(now) !== JSON.stringify(x.notes)) break;
    out.push(x);
  }
  return out;
}

export async function carLimitsOn(
  p: Span,
  history: CarLimitAnswer[],
  read: (p: Span) => Promise<PeriodCars>,
  books: {
    entries: Map<string, CarEntries>;
    /**
     * Still unpaid of a period's [40] on a day; null: it can't be told. None
     * where [22] doesn't come from the books.
     */
    unpaid: ((period: string, day: string) => Promise<Units | null>) | null;
  }
): Promise<CarLimitRead> {
  /** By the first day on which it is so. */
  const leftOut: { from: string; amount: Units }[] = [];
  const out: CarLimitRead = {
    off: ZERO,
    off22: ZERO,
    leftOutBefore: (day) =>
      leftOut.filter((x) => x.from <= day).reduce((n, x) => n + x.amount, ZERO),
    bills: [],
  };
  const eve = addDays(p.fromDate, -1);
  const open = new Map<string, Units | null>();
  /** What the books' [22] has too much of one bill's amount. */
  const carried = async (
    counts: CountedIn[],
    after: AfterNote[],
    entries: CarEntry[]
  ) => {
    if (!books.unpaid) return ZERO;
    // The entry is for all of it, also for a part that counts later.
    let off = -total(entries.filter((e) => e.date <= eve));
    let known = true;
    for (const c of counts.filter((x) => endedBefore(returnOf(x), p))) {
      const at = returnOf(c);
      if (!open.has(at)) open.set(at, await books.unpaid(at, eve));
      const unpaid = open.get(at)!;
      if (unpaid === null) {
        known = false;
        continue;
      }
      const amount = parseUnits(c.amount)!;
      const part = least(amount, unpaid);
      open.set(at, unpaid - part);
      off += amount - part;
    }
    for (const x of after)
      if (endedBefore(x.period, p)) off -= parseUnits(x.back)!;
    return known ? off : null;
  };
  /** What the debit notes on this return do, besides their own VAT. */
  const notesOn = async (a: CarLimitAnswer, after: AfterNote[]) => {
    const documents = laterNotes(a.bill, a.basis, (await read(p)).documents);
    if (!documents.length) return null;
    const mine = after.filter((x) => isIn(x.period, p));
    const before = after.filter((x) => endedBefore(x.period, p));
    const over = parseUnits((before[before.length - 1] ?? a).amount)!;
    if (over === ZERO) return null;
    const said = JSON.stringify(
      mine.flatMap((x) => x.notes).sort((x, y) => (x.note < y.note ? -1 : 1))
    );
    const answered = said === JSON.stringify(documents);
    const vat = documents.reduce((n, d) => n + parseUnits(d.vat)!, ZERO);
    return {
      documents,
      left: answered ? mine[mine.length - 1].left : null,
      back: formatUnits(
        answered ? mine.reduce((n, x) => n + parseUnits(x.back)!, ZERO) : ZERO
      ),
      most: formatUnits(least(vat, over)),
    };
  };
  const answers = inForce(history);
  const last = new Map(history.map((a) => [a.bill, a]));
  for (const a of last.values()) {
    const { bill } = a;
    const given = vatPeriod(a.period);
    if (given.fromDate > p.toDate) continue;
    const answer = answers.get(bill);
    const isOwn = (d: AssetBill) => d.document === bill && !d.isReturn;
    const here = !!answer && (await read(p)).documents.some(isOwn);
    // An answer on a quarter says nothing about its earlier months.
    if (answer && !here && given.toDate >= p.fromDate) continue;
    // Whether it still holds is a question for the return it was given on.
    const now = answer ? await answerHolds(answer, read) : null;
    const ended = now ? null : answer ? 'billGone' : 'takenBack';
    const same = !!now?.holds;
    const of = books.entries.get(bill);
    const upTo = (es: CarEntry[] = []) => es.filter((e) => e.date <= p.toDate);
    const entries = upTo(of?.taken);
    const unclear = upTo(of?.unclear);
    const moved = total(of?.taken ?? []);
    const counts = same ? a.counts : [];
    const off22 = await carried(counts, now?.after ?? [], entries);
    if (off22 !== null)
      leftOut.push(
        ...counts.map((c) => ({
          from: addDays(vatPeriod(returnOf(c)).toDate, 1),
          amount: parseUnits(c.amount)!,
        })),
        ...(now?.after ?? []).map((x) => ({
          from: addDays(vatPeriod(x.period).toDate, 1),
          amount: -parseUnits(x.back)!,
        })),
        ...entries.map((e) => ({ from: addDays(e.date, 1), amount: -e.dong }))
      );
    const inReturn = same ? await notesOn(a, now.after) : null;
    const later = counts.some(
      (c) =>
        c.line === '37' &&
        // Until the owner says that it is in one, every later return asks.
        (isIn(returnOf(c), p) ||
          (c.enteredIn === null && endedBefore(c.period, p)))
    );
    // Elsewhere, it is asked again on the bill's own return.
    const said =
      here ||
      off22 !== ZERO ||
      unclear.length > 0 ||
      later ||
      !!inReturn ||
      (same && a.open !== null) ||
      (!same && total(entries) !== ZERO);
    if (!said) continue;
    out.off22 += off22 ?? ZERO;
    const off = same && here ? on25(a.counts) : ZERO;
    out.off += off - parseUnits(inReturn?.back ?? '0')!;
    /** Over the limit after the notes up to then. */
    const over = (upTo?: Span) =>
      parseUnits(
        (now?.after ?? [])
          .filter((x) => !upTo || vatPeriod(x.period).fromDate <= upTo.toDate)
          .pop()?.amount ?? a.amount
      )!;
    const shown = ({ name, date, dong }: CarEntry) => ({
      name,
      date,
      amount: formatUnits(dong),
    });
    out.bills.push({
      bill,
      period: a.period,
      here,
      amount: a.amount,
      counts: a.counts,
      open: a.open,
      filed: a.filed,
      cars: a.cars ?? [],
      off25: formatUnits(off),
      askAgain: !!now && !same,
      ended,
      off22: off22 === null ? null : formatUnits(off22),
      entries: entries.map(shown),
      unclear: unclear.map(shown),
      // Until the owner answers again, nobody knows what is too much.
      tooMuch:
        ended || same
          ? formatUnits(above(total(entries) - (ended ? ZERO : over(p))))
          : formatUnits(ZERO),
      toMove:
        same && a.open === null && !of?.unclear.length
          ? formatUnits(above(over() - moved))
          : formatUnits(ZERO),
      notes: inReturn,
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
  /** [22] was stated, or isn't from the books. */
  stated22: boolean,
  money: (v: Units) => string = formatUnits
): Record<string, unknown>[] {
  const issues: Record<string, unknown>[] = [];
  const sumOf = (xs: string[]) => xs.reduce((n, x) => n + parseUnits(x)!, ZERO);
  const said = (x: string) => money(parseUnits(x)!);
  const holding = read.bills.filter((b) => !b.askAgain && !b.ended);
  const applied = holding.filter((b) => parseUnits(b.off25)! > ZERO);
  // Filed with the VAT, and its credit didn't cover it.
  const late = applied.filter((b) => b.counts.some((c) => c.late));
  if (applied.length)
    issues.push({
      code: 'CAR_LIMIT_APPLIED',
      documents: applied.map((b) => b.bill),
      amount: money(sumOf(applied.map((b) => b.off25))),
      ...(late.length ? { filed: true } : {}),
      message: `[25] is ${money(
        sumOf(applied.map((b) => b.off25))
      )} lower than [24], by the owner's answer about the car on ${applied
        .map((b) => `${b.bill} (${said(b.off25)})`)
        .join(
          ', '
        )}: only the VAT on the first 1.6 billion đồng of a passenger car with up to 9 seats can be deducted. Don't enter it in [37] too.${
        late.length
          ? ` The owner said that this return was filed with that VAT (${late
              .map((b) => b.bill)
              .join(
                ', '
              )}), so it needs a supplementary return: they ask their accountant, as more tax, or a smaller refund, comes out of it. Don't suggest one yourself.`
          : ''
      }`,
    });
  for (const b of holding) {
    for (const c of b.counts.filter((x) => x.line === '37')) {
      const at = returnOf(c);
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
                )} as stated: ask the owner whether that has this amount in it. If it hasn't, ask for the whole figure as it will be filed, and pass that on. Don't add it yourself.`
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
    for (const c of b.counts)
      if (c.line === '37' && c.enteredIn === null && endedBefore(c.period, p))
        issues.push({
          code: 'CAR_LIMIT_37_BEFORE',
          documents: [b.bill],
          amount: said(c.amount),
          period: c.period,
          message: `${said(c.amount)} of VAT for the car on ${
            b.bill
          } can't be deducted and belonged in [37] of the return for ${
            c.period
          }. ${
            stated22
              ? `If it wasn't in it, it has to be in [37] here, as [22] doesn't come from the books.`
              : `[22] here is already without it, so it isn't entered in [37] here.`
          } Ask the owner in which return's [37] it was filed; they record that on the VAT return page.`,
        });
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
  for (const b of holding) {
    if (!b.notes) continue;
    const names = b.notes.documents.map((d) => d.note);
    const common = { documents: [...names, b.bill], notes: b.notes.documents };
    if (b.notes.left === null)
      issues.push({
        code: 'CAR_LIMIT_NOTE_ASK',
        ...common,
        amount: said(b.notes.most),
        message: `${names.join(', ')} lowers ${
          b.bill
        }, which has a car whose VAT wasn't all deducted. The debit note's own VAT is off [25], and that can be up to ${said(
          b.notes.most
        )} too much. The owner says on the VAT return page what is left of the car's price; ask for that before this return is filed.`,
      });
    else if (parseUnits(b.notes.back)! > ZERO)
      issues.push({
        code: 'CAR_LIMIT_NOTE',
        ...common,
        amount: said(b.notes.back),
        message: `[25] has ${said(
          b.notes.back
        )} more than [24] for ${names.join(
          ', '
        )}: that part of the VAT for the car on ${
          b.bill
        } wasn't deducted before, so the debit note doesn't take it off. If this return is filed already, ask the accountant about a supplementary one.`,
      });
  }
  const namesOf = (b: CarLimitOnBill) =>
    b.entries.map((e) => e.name).join(', ');
  for (const b of read.bills) {
    const off = b.off22 === null ? null : parseUnits(b.off22)!;
    if (off === null)
      issues.push({
        code: 'CAR_LIMIT_22_UNKNOWN',
        documents: [b.bill],
        amount: said(b.amount),
        message: `[22] is as the books have it. ${said(
          b.amount
        )} of VAT for the car on ${
          b.bill
        } can't be deducted, and Pacioli can't tell whether the books' credit is too high by it: that goes by what is paid of the return for ${
          b.period
        }, and by how often the company files, as saved on the VAT return page. Ask the owner for [43] of the return for the period just before this one, as first filed, and pass it as carriedForwardIn. Never take it from get_vat_return for an earlier period.`,
      });
    else if (off !== ZERO)
      issues.push({
        code: 'CAR_LIMIT_IN_22',
        documents: [b.bill],
        ...(b.entries.length ? { entries: b.entries.map((e) => e.name) } : {}),
        amount: money(off < ZERO ? -off : off),
        ...(off < ZERO ? { higher: true } : {}),
        message:
          off > ZERO
            ? `[22] is ${money(off)} lower than the books: VAT for the car on ${
                b.bill
              } that can't be deducted was still on 1331 or 1332 the day before this period. That is so until its entry posts.`
            : `[22] is ${money(-off)} higher than the books: ${namesOf(
                b
              )} took the VAT for the car on ${b.bill} off 1331 or 1332, ${
                b.ended === 'billGone'
                  ? 'and that bill is cancelled'
                  : b.ended
                  ? 'and the owner has taken the answer about it back'
                  : b.askAgain
                  ? 'and the answer about it no longer counts'
                  : `and the return it counts in is later, or its tax wasn't paid by then`
              }.`,
      });
    if (b.unclear.length)
      issues.push({
        code: 'CAR_LIMIT_ENTRY_UNCLEAR',
        documents: [b.bill],
        entries: b.unclear.map((e) => e.name),
        amount: said(b.amount),
        message: `${b.unclear
          .map((e) => `${e.name} (${said(e.amount)})`)
          .join(', ')} ${b.unclear.length === 1 ? 'is' : 'are'} linked to ${
          b.bill
        } and could be the entry for its car, which takes ${said(
          b.amount
        )} off 1331 or 1332. Pacioli can't tell, so [22] counts ${
          b.unclear.length === 1 ? 'it' : 'them'
        } as something else. Ask the owner or the accountant; one entry with exactly that amount, a link to ${
          b.bill
        } and no other accounts than those of VAT, fixed assets and costs is recognised.`,
      });
    const extra = parseUnits(b.tooMuch)!;
    if (extra > ZERO)
      issues.push({
        code: 'CAR_LIMIT_ENTRY_TOO_MUCH',
        documents: [b.bill],
        entries: b.entries.map((e) => e.name),
        amount: money(extra),
        message: `${namesOf(b)} took ${money(
          extra
        )} more off 1331 or 1332 for ${b.bill} than can't be deducted${
          b.ended === 'billGone'
            ? ': the bill is cancelled'
            : b.ended
            ? ': the owner has taken the answer about its car back'
            : ' by the answer now'
        }. Ask the owner whether to cancel the entry, or, when its month is closed, to post one the other way for that amount, linked to ${
          b.bill
        }: the accountant says which. Draft it only when the owner asks for it.`,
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
