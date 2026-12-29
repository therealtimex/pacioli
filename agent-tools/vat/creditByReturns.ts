/**
 * Issue 427: [22] where an old period has VAT below 33311 and the return right
 * before isn't recorded. By the form it is [43] of that return as filed. So it
 * can be worked out from an earlier record on, but only while no correction is
 * still to come: that stands in [37] or [38] of a return that Pacioli doesn't
 * know, and changes its [43].
 *
 * So each old period has to be recorded, from the first one with such VAT to
 * the last. For each record, its first filed [43] is set beside the one of
 * today's books with [22] as filed before it. What it had too much belongs into
 * [37] of a later return, what it had too little into [38]. Only where the
 * records have exactly these amounts there, nothing is to come.
 */
import { Units, ZERO, parseUnits } from '../decimal';
import { addDays } from '../money';
import { above } from '../contractorTaxPaid';
import { periodAt } from './filedLater';
import { FiledReturn, lineOr0 } from './filedReturns';

export interface Period {
  key: string;
  from: string;
  to: string;
}
/** [22], and the last record that it goes by. */
export interface CreditByReturns {
  credit: Units;
  since: string;
}
/** Which return to record, and how many more old ones aren't. */
export interface ReturnToRecord {
  ask: string;
  more: number;
  /** It is one of the old ones, not the one right before. */
  old?: true;
}

export interface Reads {
  /** [36] by today's books alone; null: it can't be worked out. */
  own36: (period: string) => Promise<Units | null>;
  /** [22] from the books, for the first period of all. */
  booksInto: (period: string) => Promise<Units | null>;
  /**
   * [43] as Pacioli makes that return with this [22]. Null: it can't, or an
   * entry has a refund, which an earlier return may have asked for.
   */
  made: (period: string, credit: Units) => Promise<Units | null>;
  /** No 01/GTGT then: nothing that could be recorded. */
  isWithoutReturn: (period: Period) => Promise<boolean>;
}

export async function creditByReturns(
  /** The first days of the old periods with such VAT, before this one. */
  old: string[],
  /** The first day of the period that is asked for. */
  before: string,
  records: FiledReturn[],
  periodStart: (day: string) => string,
  reads: Reads,
  /** The form's first day: of one before it only [43] is recorded. */
  formFrom: string
): Promise<CreditByReturns | ReturnToRecord> {
  const periods: Period[] = [];
  for (let from = old[0]; from < before; ) {
    const { key, end } = periodAt(from, periodStart);
    periods.push({ key, from, to: end });
    from = addDays(end, 1);
  }
  const recordOf = (p: Period) => records.find((x) => x.period === p.key);
  const lastOne = periods[periods.length - 1];
  const right: ReturnToRecord = { ask: lastOne.key, more: 0 };
  // So it can't be compared.
  if (old[0] < formFrom) return right;

  const until = [
    old[old.length - 1],
    ...periods.filter(recordOf).map((p) => p.from),
  ].reduce((a, b) => (a > b ? a : b));
  const missing = periods.filter((p) => p.from <= until && !recordOf(p));
  if (missing.length) {
    for (const p of missing) if (await reads.isWithoutReturn(p)) return right;
    return { ask: missing[0].key, more: missing.length - 1, old: true };
  }

  const run = periods.flatMap((p) => recordOf(p) ?? []);
  /** The record that ends right before the first of these. */
  const eve = () => records.find((x) => x.to === addDays(run[0].from, -1));
  let first = eve();
  while (first && first.from >= formFrom) {
    run.unshift(first);
    first = eve();
  }
  let credit = first
    ? lineOr0(first.first, '43')
    : await reads.booksInto(run[0].period);
  /** Still to be declared: in [37], and in [38]. */
  const open = { down: ZERO, up: ZERO };
  for (const { period, first: row } of run) {
    const own = await reads.own36(period);
    if (own === null || credit === null) return right;
    const [down, up] = [lineOr0(row, '37'), lineOr0(row, '38')];
    open.down -= above(down - units(row.snapshot?.car37));
    open.up -= up;
    // In a return before the mistake it is for something else.
    if (isLess(open.down) || isLess(open.up)) return right;
    const taken = units(row.snapshot?.given.takenOver);
    const net = own - credit + down - up - taken;
    const filed = lineOr0(row, '43');
    const tooMuch = filed - (above(-net) - lineOr0(row, '42'));
    // A return is in whole đồng, and the books can have up to one more.
    if (!isNothing(tooMuch)) {
      open.down += above(tooMuch);
      open.up += above(-tooMuch);
    }
    credit = filed;
  }
  if (credit === null || !isNothing(open.down) || !isNothing(open.up))
    return right;

  const last = run[run.length - 1];
  for (const p of periods.filter((x) => x.from > last.to)) {
    credit = await reads.made(p.key, credit);
    if (credit === null) return right;
  }
  return { credit, since: last.period };
}

const units = (x: unknown): Units => parseUnits(String(x ?? 0)) ?? ZERO;
const DONG = units(1);
const isLess = (x: Units) => x < -DONG;
const isNothing = (x: Units) => x <= DONG && x >= -DONG;
