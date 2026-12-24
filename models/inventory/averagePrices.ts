/**
 * Issue 358, at average cost: goods that a receipt has at several prices all
 * cost the same, whichever came in. So a goods return takes units at that
 * average off the stock, and goods received, not yet invoiced, gets the price
 * of the return's line; the difference is spread over all units kept, sold or
 * used. A debit note, or a bill for the rest, moves it the same way when it is
 * for other lines. First in, first out, noteLines.ts follows each unit.
 *
 * The VAT that a bill puts in the cost, or its discount on the goods, goes the
 * same way when one bill is for all that came in: each line has its own.
 */
import { BillParts } from './billParts';
import type { PlacedBill, UnitEvent } from './billParts';

/** Goods of one price, with the same VAT or discount from their bill. */
export interface AverageLine {
  price: number;
  /** What the bill puts on each: its VAT less its discount. */
  part?: number;
  units: number;
}

/** What goods kept are worth more, less what a document says went back. */
export interface AverageSwap {
  /** The line it is for. */
  to: number;
  /** All units kept: each has the same share. */
  units: number;
  placed: PlacedBill;
  /** What the units were counted at before, and what they are now. */
  was: number;
  now: number;
}

interface Named {
  line: number;
  units: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
/** Units of a line, where parts of units were taken off it. */
const whole = (n = 0) => Math.max(0, round(n));
const addTo = (units: Map<number, number>, line: number, n: number) =>
  units.set(line, (units.get(line) ?? 0) + n);
const sum = (units: Map<number, number>) =>
  [...units.values()].reduce((a, n) => a + n, 0);
/** How much of each unit is of which line, when all are taken alike. */
const partsOf = (units: Map<number, number>) => {
  const all = sum(units);
  return new Map([...units].map(([line, n]) => [line, n / all]));
};

export class AverageStory {
  /** What the last goods return changed. */
  swaps: AverageSwap[] = [];
  /** What the units of the last goods return cost, all together. */
  leaves = 0;
  /** What came in, by line. */
  private readonly came = new Map<number, number>();
  /**
   * What didn't go back, the same way: kept, sold or used. Together that is
   * what those goods cost.
   */
  private readonly left = new Map<number, number>();
  /** Gone back, the same way, until a debit note names them. */
  private readonly sent = new Map<number, number>();
  /**
   * The same from before this rule: at the receipt's average, whatever a note
   * says.
   */
  private sentBefore = 0;
  /**
   * The goods return that is going on: all its lines leave at one average, and
   * what they change is told once, for all of them so far.
   */
  private sending?: { of?: string; each: number; was: number; now: number };
  /** Units that debit notes named before they went back. */
  private owed: Named[] = [];
  private readonly before: UnitEvent[] = [];

  /** What a unit of each line is worth now. */
  private readonly each: number[];

  /** No two of `lines` are alike. */
  constructor(private readonly lines: AverageLine[]) {
    this.each = lines.map((l) => l.price);
  }

  /** False when it can't be told. */
  add(e: UnitEvent): boolean {
    this.swaps = [];
    if (!(e.units > 0) || e.kind === 'bill' || e.kind === 'note') return true;
    this.before.push(e);
    if (e.kind === 'in') {
      // Of one price until its bill comes: each line has its share of them.
      const its = this.lines.filter((l) => l.price === e.price);
      const all = its.reduce((a, l) => a + l.units, 0);
      for (const l of its)
        for (const to of [this.came, this.left])
          addTo(to, this.lines.indexOf(l), (e.units * l.units) / all);
    }
    if (e.kind !== 'returned') return true;
    if (e.units > this.kept()) return false;
    this.send(e.units, e.own, e.of);
    return true;
  }

  private kept(): number {
    return round(sum(this.left));
  }

  private worthOf(units: Map<number, number>): number {
    return [...units].reduce((a, [line, n]) => a + n * this.each[line], 0);
  }

  /** `units` go back, or come again: of each line the part that `of` says. */
  private take(units: number, of: Map<number, number>) {
    for (const [line, part] of of) addTo(this.left, line, -units * part);
  }

  /**
   * The bill for all that came in puts the VAT less the discount of its lines
   * on them. `put`: what the goods kept have of it, if not an equal share.
   */
  bill(put?: number): AverageSwap[] {
    this.swaps = [];
    const part = (units: Map<number, number>) =>
      [...units].reduce((a, [l, n]) => a + n * (this.lines[l].part ?? 0), 0);
    const share = (part(this.came) / sum(this.came)) * this.kept();
    this.lines.forEach((l, i) => (this.each[i] = l.price + (l.part ?? 0)));
    this.swap(0, part(this.left), put ?? share);
    return this.swaps;
  }

  /** What `units` went back as: of lines that notes named, then of its own. */
  private send(units: number, own?: { price?: string }, of?: string) {
    if (!of || this.sending?.of !== of)
      this.sending = {
        of,
        each: this.worthOf(this.left) / this.kept(),
        was: 0,
        now: 0,
      };
    this.leaves = this.sending.each * units;
    if (!own) {
      this.take(units, partsOf(this.came));
      this.sentBefore = round(this.sentBefore + units);
      return;
    }
    const isIts = (line: number) =>
      String(this.lines[line].price) === own.price;
    let open = units;
    let now = 0;
    /** Of the lines in `from`, of each its part. */
    const takeOf = (from: Map<number, number>, most: number) => {
      const n = Math.min(open, most, whole(sum(from)));
      if (!(n > 0)) return null;
      const of = partsOf(from);
      this.take(n, of);
      open = round(open - n);
      now += n * this.worthOf(of);
      return { n, of };
    };
    for (const first of [true, false])
      for (const x of this.owed)
        if (isIts(x.line) === first) {
          const from = new Map([[x.line, this.left.get(x.line) ?? 0]]);
          x.units = round(x.units - (takeOf(from, x.units)?.n ?? 0));
        }
    this.owed = this.owed.filter((x) => x.units > 0);
    // Of its price; and of no line with that price that has any left: a part
    // of all the others.
    for (const only of [true, false]) {
      const from = [...this.left].filter(([l]) => !only || isIts(l));
      const taken = takeOf(new Map(from), open);
      for (const [l, part] of taken?.of ?? [])
        addTo(this.sent, l, taken!.n * part);
    }
    this.sending.was += this.leaves;
    this.sending.now += now;
    this.swap(0, this.sending.was, this.sending.now);
  }

  /** The last units left the stock at `cost`, which was rounded. */
  leftAt(cost: number) {
    if (!this.sending) return;
    this.sending.was += cost - this.leaves;
    this.leaves = cost;
    for (const s of this.swaps) s.was = this.sending.was;
  }

  /** Units that went back and no debit note or closing bill has named. */
  unnamed(): number {
    return round(this.sentBefore + sum(this.sent));
  }

  /** As `LineStory.note`: what a debit note, or a closing bill, changes. */
  note(named: Named[], isPosted = true): AverageSwap[] {
    this.swaps = [];
    const open = named.map((x) => ({ ...x }));
    for (const x of open) {
      const old = Math.min(x.units, this.sentBefore);
      this.sentBefore = round(this.sentBefore - old);
      x.units = round(x.units - old);
    }
    // Those of its line, for every line first. Then others count as its own.
    for (const x of open) {
      const its = Math.min(x.units, whole(this.sent.get(x.line)));
      addTo(this.sent, x.line, -its);
      x.units = round(x.units - its);
    }
    for (const x of open) {
      const units = Math.min(x.units, whole(sum(this.sent)));
      if (!(units > 0)) continue;
      x.units = round(x.units - units);
      const of = partsOf(this.sent);
      for (const [line, part] of of) addTo(this.sent, line, -units * part);
      // As far as its line has units that didn't go back.
      const other = Math.min(units, whole(this.left.get(x.line)));
      if (!(other > 0) || !isPosted) continue;
      this.take(-other, of);
      this.take(other, new Map([[x.line, 1]]));
      this.swap(x.line, other * this.worthOf(of), other * this.each[x.line]);
    }
    this.owed.push(...open.filter((x) => x.units > 0));
    return this.swaps;
  }

  private swap(to: number, was: number, now: number) {
    const units = this.kept();
    if (!units) return;
    const { parts } = BillParts.of(
      'MovingAverage',
      this.before.map((e) => ({ ...e, day: undefined }))
    );
    const placed = parts.add({ kind: 'bill', units });
    if (placed) this.swaps.push({ to, units, placed, was, now });
  }
}
