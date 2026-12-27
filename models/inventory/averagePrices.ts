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
import { isAsDelivered, isAtPrice } from './lineUnits';
import type { PlacedBill, UnitEvent } from './billParts';

/** Goods of one price, with the same VAT or discount from their bill. */
export interface AverageLine {
  price: number;
  /** What the bill puts on each: its VAT less its discount. */
  part?: number;
  units: number;
  /** Issue 355: no bill was for them yet, where bills are for some only. */
  isOpen?: boolean;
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

type PricedUnits = { units: number; price?: number }[];

/** What a bill of some of a receipt's units is for (`OpenByPrice`). */
export interface BilledSome {
  /** Of each of its lines, how many went back to the supplier before it. */
  back: number[];
  /** Of `back`: as many that a debit note took off a bill were kept instead. */
  again: number[];
}

/**
 * Issue 355: a receipt's units by price, at average cost: with a bill or
 * without one, kept or gone back to the supplier. A goods return says at which
 * price they went; units without a bill go first.
 */
export class OpenByPrice {
  private readonly all: {
    price: number;
    told: number;
    open: number;
    billed: number;
    /** Of `billed`: a debit note took them off, and none had gone back. */
    noted: number;
    /** Of `noted`: their note changed nothing on the goods (its `units`: 0). */
    silent: number;
    /** Those of them that went back then: nothing more comes for them. */
    settled: number;
    openBack: number;
    billedBack: number;
  }[] = [];
  /** False after a goods return from before the rule: it names no price. */
  isTold = true;
  /**
   * Issue 371: a bill was for just as many as were kept, and not for those that
   * the returns leave (`closeWith`). A debit note can show that it was for
   * others after all.
   */
  isGuess = false;
  /** Issue 371: goods went back that no debit note took off a bill before. */
  private hasOwnReturn = false;
  /** Issue 371: a debit note was for others than went back from a bill. */
  private hasEarlyNote = false;
  /**
   * Issue 371: both: which goods the note was for isn't told, those that went
   * back or others that were still here.
   */
  get isEitherBack(): boolean {
    return this.hasOwnReturn && this.hasEarlyNote;
  }
  /** Of all `noted`: goods at another price went back for them. */
  private met = 0;
  /** Some were sold, used or moved. */
  private hasLeft = false;
  /**
   * Issue 371: goods were sold, used or moved before those that a debit note
   * had taken off a bill went back. First in, first out, others can go back for
   * them then.
   */
  hasLeftFirst = false;

  constructor(private readonly least: number) {}

  /**
   * How many units kept have no bill any more: a debit note does that, or goods
   * going back that a `silent` one took off their bill.
   */
  add(e: UnitEvent): number {
    const freed = this.take(e);
    if (e.kind === 'out' || e.kind === 'move') this.hasLeft = true;
    if (this.hasLeft && this.all.some((c) => c.noted > 0))
      this.hasLeftFirst = true;
    return freed;
  }

  private take(e: UnitEvent): number {
    if (e.kind === 'note') return this.note(e.each ?? [], !(e.units > 0));
    if (!(e.units > 0)) return 0;
    if (e.kind === 'in') {
      const same = this.all.find((c) => c.price === e.price);
      if (same) same.open = round(same.open + e.units);
      else
        this.all.push({
          price: e.price ?? 0,
          told: e.units,
          open: e.units,
          billed: 0,
          noted: 0,
          silent: 0,
          settled: 0,
          openBack: 0,
          billedBack: 0,
        });
    }
    if (e.kind === 'returned' || e.kind === 'billedBack') {
      const price =
        e.kind === 'returned' ? e.own?.price : e.price ?? e.linePrice;
      const its = price === undefined ? null : this.at(+price, e.units);
      if (!its) this.isTold = false;
      // More than came in at its price: those are of the others.
      let more = e.units;
      const silent = () => this.all.reduce((a, c) => a + c.silent, 0);
      const was = silent();
      if (e.kind === 'billedBack' && e.noted && its)
        this.met = round(this.met + Math.max(0, more - its.noted));
      for (const c of its ? [its, ...this.all] : [])
        more = this.send(c, more, e.kind === 'billedBack' && !!e.noted);
      if (e.kind === 'returned') return round(was - silent());
    }
    return 0;
  }

  bill(lines: PricedUnits): BilledSome {
    if (!this.isTold || this.all.length < 2)
      return { back: lines.map(() => 0), again: lines.map(() => 0) };
    this.closeWith(lines);
    const again: number[] = [];
    const back = lines.map(({ units, price }) => {
      const c = this.at(price, units);
      if (!c) {
        again.push(0);
        return 0;
      }
      const here = Math.min(units, c.open);
      const gone = Math.min(round(units - here), c.openBack);
      const kept = Math.min(gone, c.noted);
      again.push(kept);
      c.noted = round(c.noted - kept);
      c.silent = Math.min(c.silent, c.noted);
      c.open = round(c.open - here);
      c.billed = round(c.billed + here);
      c.openBack = round(c.openBack - gone);
      c.billedBack = round(c.billedBack + gone);
      return gone;
    });
    return { back, again };
  }

  /**
   * Issue 371: whether a debit note for `lines` is only for goods that had gone
   * back and that a bill was for: it changes nothing on the goods then.
   */
  isAllBack(lines: PricedUnits): boolean {
    if (!this.isTold || !lines.length) return false;
    const left = new Map(this.all.map((c) => [c, c.billedBack]));
    return lines.every(({ units, price }) => {
      const c = this.at(price, units);
      if (!c || left.get(c)! < units) return false;
      left.set(c, round(left.get(c)! - units));
      return true;
    });
  }

  private at(price: number | undefined, units: number) {
    return this.all.find((c) =>
      [c.told, units].some((n) =>
        isAtPrice(c.price, price ?? NaN, n, this.least)
      )
    );
  }

  /** `isTold`: their note took them off the goods, so not the `silent` ones. */
  private send(
    c: OpenByPrice['all'][number],
    asked: number,
    isTold: boolean
  ): number {
    // Those that a debit note took off a bill first: their note is in.
    const noted = Math.min(c.noted, asked);
    c.silent = Math.min(
      c.silent,
      round(isTold ? c.noted - noted : Math.max(0, c.silent - noted))
    );
    c.noted = round(c.noted - noted);
    c.settled = round(c.settled + noted);
    c.billed = round(c.billed - noted);
    const units = round(asked - noted);
    if (units > 0) this.hasOwnReturn = true;
    const open = Math.min(c.open, units);
    const billed = Math.min(c.billed, round(units - open));
    c.open = round(c.open - open);
    c.openBack = round(c.openBack + open);
    c.billed = round(c.billed - billed);
    c.billedBack = round(c.billedBack + billed);
    return round(units - open - billed);
  }

  private note(lines: PricedUnits, isSilent: boolean): number {
    let freed = 0;
    for (const { units, price } of lines) {
      const c = this.at(price, units);
      if (!c) continue;
      const billed = Math.min(units, c.billedBack);
      if (billed < units) this.hasEarlyNote = true;
      c.billedBack = round(c.billedBack - billed);
      // Counted as without a bill: so one that is kept has none now.
      const open = Math.min(round(units - billed), c.openBack, c.billed);
      c.openBack = round(c.openBack - open);
      c.billed = round(c.billed - open);
      c.open = round(c.open + open);
      const kept = Math.min(round(units - billed - open), c.billed - c.noted);
      c.noted = round(c.noted + kept);
      if (isSilent) c.silent = round(c.silent + kept);
      freed = round(freed + open);
    }
    return freed;
  }

  /**
   * As `LineStory.closeWith`: what this bill and those before it leave out is
   * what went back, whatever the returns said; not when it is as delivered.
   */
  private closeWith(lines: PricedUnits) {
    const rest = new Map(this.all.map((c) => [c, round(c.open + c.openBack)]));
    for (const { units, price } of lines) {
      const c = this.at(price, units);
      if (!c || rest.get(c)! < units) return;
      rest.set(c, round(rest.get(c)! - units));
    }
    const sum = (list: Iterable<number>) =>
      round([...list].reduce((a, n) => a + n, 0));
    const left = sum(rest.values());
    const open = sum(this.all.map((c) => c.openBack));
    if (!left || left !== open) return;
    // Issue 379: a waiting debit note is for goods that had gone back and that
    // this bill is for, before it leaves out others.
    const isMore = lines.some(({ units, price }) => {
      const c = this.at(price, units);
      return !!c && c.openBack > 0 && units > c.open;
    });
    if (isMore && sum(this.all.map((c) => c.noted)) > this.met) return;
    const its = this.all.map((c) => ({
      came: round(c.open + c.openBack + c.billed + c.billedBack + c.settled),
      // Credited: a bill for them again doesn't bill others.
      left: round(rest.get(c)! + c.noted + c.settled),
      back: c.openBack,
    }));
    if (isAsDelivered(its)) return;
    for (const c of this.all) {
      const n = rest.get(c)!;
      if (n !== c.openBack) this.isGuess = true;
      c.open = round(c.open + c.openBack - n);
      c.openBack = n;
    }
  }
}

/** Issue 355: `OpenByPrice.bill` after `events`. */
export function billedSome(
  events: UnitEvent[],
  lines: PricedUnits,
  least: number
): BilledSome {
  return storyOf(events, least).bill(lines);
}

/** Issue 371: `OpenByPrice.isAllBack` after `events`. */
export function isAllBack(
  events: UnitEvent[],
  lines: PricedUnits,
  least: number
): boolean {
  return storyOf(events, least).isAllBack(lines);
}

/** Issue 371: what `events` don't tell a further bill beside a debit note. */
export function whatIsntTold(events: UnitEvent[], least: number) {
  const { isGuess, isEitherBack, hasLeftFirst } = storyOf(events, least);
  return { isGuess, isEitherBack, hasLeftFirst };
}

function storyOf(events: UnitEvent[], least: number): OpenByPrice {
  const story = new OpenByPrice(least);
  for (const e of events)
    if (e.kind === 'bill') story.bill(e.each ?? []);
    else story.add(e);
  return story;
}

/** Units of a line, where parts of units were taken off it. */
const whole = (n = 0) => Math.max(0, round(n));
const addTo = (units: Map<number, number>, line: number, n: number) =>
  units.set(line, (units.get(line) ?? 0) + n);
/** Each of the two is rounded once, as a whole. */
export const isPart = (
  a: { part?: number; units: number },
  b: { part?: number; units: number }
) => Math.abs((a.part ?? 0) - (b.part ?? 0)) < 1 / a.units + 1 / b.units;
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
  /** Issue 355: how many of those no bill was for. */
  never = 0;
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
  /** Issue 379: of `sent`, those that no bill was for, by their price. */
  private readonly without = new Map<number, number>();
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
    // With bills for some of them the lines tell those that have none.
    const isOpen = (l: number) =>
      this.lines[l].isOpen && String(this.lines[l].price) === e.own?.price;
    const open = sum(new Map([...this.left].filter(([l]) => isOpen(l))));
    this.send(e.units, e.own, e.of, e.without ?? whole(open));
    return true;
  }

  /**
   * Issue 355: a bill for some of the units, each line for those of its price
   * that have none. Of a line, those still here come before those that went
   * back. False where a line has more units than are open.
   */
  billSome(its: { price: number; part: number; units: number }[]): boolean {
    for (const { price, part, units } of its) {
      const open = this.lines.findIndex((l) => l.isOpen && l.price === price);
      if (open < 0) return false;
      let to = this.lines.findIndex(
        (l) => !l.isOpen && l.price === price && isPart(l, { part, units })
      );
      if (to < 0) {
        to = this.lines.push({ price, part, units: 0 }) - 1;
        this.each.push(price + part);
      }
      this.lines[to].units = round(this.lines[to].units + units);
      let rest = units;
      for (const from of [this.left, this.sent]) {
        const n = Math.min(rest, whole(from.get(open)));
        addTo(from, open, -n);
        addTo(from, to, n);
        rest = round(rest - n);
      }
      if (rest > 0) return false;
    }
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
  private send(
    units: number,
    own?: { price?: string },
    of?: string,
    without = 0
  ) {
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
    this.never = 0;
    /** Of the lines in `from`, of each its part. */
    const takeOf = (from: Map<number, number>, most: number) => {
      const n = Math.min(open, most, whole(sum(from)));
      if (!(n > 0)) return null;
      const of = partsOf(from);
      this.take(n, of);
      open = round(open - n);
      now += n * this.worthOf(of);
      for (const [l, part] of of)
        if (this.lines[l].isOpen) this.never = round(this.never + n * part);
      return { n, of };
    };
    for (const first of [true, false])
      for (const x of this.owed)
        if (isIts(x.line) === first) {
          const from = new Map([[x.line, this.left.get(x.line) ?? 0]]);
          // Issue 379: those that no bill was for aren't another line's.
          const most = first ? x.units : Math.min(x.units, open - without);
          x.units = round(x.units - (takeOf(from, most)?.n ?? 0));
        }
    let never = Math.min(without, open);
    this.owed = this.owed.filter((x) => x.units > 0);
    // Of its price; and of no line with that price that has any left: a part
    // of all the others.
    for (const such of [
      (l: number) => isIts(l) && !!this.lines[l].isOpen,
      isIts,
      () => true,
    ]) {
      const from = [...this.left].filter(([l]) => such(l));
      const taken = takeOf(new Map(from), open);
      for (const [l, part] of taken?.of ?? [])
        addTo(this.sent, l, taken!.n * part);
      const none = Math.min(never, taken?.n ?? 0);
      for (const [l, part] of none > 0 ? taken!.of : [])
        addTo(this.without, l, none * part);
      never = round(never - none);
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

  /** What the last goods return moves: all its lines so far. */
  get moves(): number {
    return this.sending ? this.sending.was - this.sending.now : 0;
  }

  /** Units that went back and no debit note or closing bill has named. */
  unnamed(): number {
    return round(this.sentBefore + sum(this.sent));
  }

  /**
   * As `LineStory.note`: what a debit note, or a closing bill, changes. A note
   * isn't for units at another price that no bill was for, unless `isAll`.
   */
  note(named: Named[], isPosted = true, isAll = false): AverageSwap[] {
    this.swaps = [];
    const open = named.map((x) => ({ ...x }));
    // Those of its line, for every line first. Then those from before the rule,
    // which say no price; then others count as its own.
    for (const x of open) {
      const its = Math.min(x.units, whole(this.sent.get(x.line)));
      addTo(this.sent, x.line, -its);
      // Those that a bill was for first.
      const no = this.without.get(x.line) ?? 0;
      const over = Math.max(0, no - (this.sent.get(x.line) ?? 0));
      addTo(this.without, x.line, -over);
      x.units = round(x.units - its);
    }
    for (const x of open) {
      const old = Math.min(x.units, this.sentBefore);
      this.sentBefore = round(this.sentBefore - old);
      x.units = round(x.units - old);
    }
    // Issue 355: of its own price before others; but once all that didn't go back
    // have a bill, others that a bill was for before its own without one.
    const isAnyOpen = [...this.left].some(
      ([l, n]) => this.lines[l].isOpen && whole(n) > 0
    );
    const isOwn = (l: AverageLine, price: number) => l.price === price;
    const isBilled = (l: AverageLine) => isAll || !l.isOpen;
    for (const such of isAnyOpen ? [isOwn, isBilled] : [isBilled, isOwn])
      for (const x of open) {
        const { price } = this.lines[x.line];
        const from = new Map(
          [...this.sent]
            .filter(([l]) => such(this.lines[l], price))
            .map(([l, n]): [number, number] => [
              l,
              isAll || such === isOwn ? n : n - (this.without.get(l) ?? 0),
            ])
            .filter(([, n]) => whole(n) > 0)
        );
        const units = Math.min(x.units, whole(sum(from)));
        if (!(units > 0)) continue;
        x.units = round(x.units - units);
        const of = partsOf(from);
        for (const [line, part] of of) addTo(this.sent, line, -units * part);
        // As far as its line has units that didn't go back.
        const other = Math.min(units, whole(this.left.get(x.line)));
        if (!(other > 0) || !isPosted) continue;
        this.take(-other, of);
        this.take(other, new Map([[x.line, 1]]));
        this.swap(x.line, other * this.worthOf(of), other * this.each[x.line]);
      }
    for (const [l, n] of this.without)
      this.without.set(l, Math.min(n, whole(this.sent.get(l))));
    this.owed.push(...open.filter((x) => x.units > 0));
    return this.swaps;
  }

  /** Issue 379: as `LineStory.isHeld`. */
  isHeld(): boolean {
    return (
      this.owed.length > 0 &&
      [...this.without.values()].some((n) => whole(n) > 0)
    );
  }

  /** Issue 379: as `LineStory.billedSince`. */
  billedSince(line: number, units: number): AverageSwap[] {
    const its = Math.min(units, this.without.get(line) ?? 0);
    addTo(this.without, line, -its);
    return its > 0 ? this.meetOwed() : [];
  }

  /** Issue 379: as `LineStory.waiting`. */
  waiting(): number {
    return round(this.owed.reduce((a, x) => a + x.units, 0));
  }

  /** What waits meets goods that had gone back and that have a bill now. */
  meetOwed(): AverageSwap[] {
    const { owed } = this;
    this.owed = [];
    return this.note(owed);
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
