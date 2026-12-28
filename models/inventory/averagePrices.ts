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
 *
 * Issue 426: the books have one average for each storage place. So goods leave
 * at that of their own, and only the goods that came into it share the
 * difference.
 */
import { BillParts, locationOf } from './billParts';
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
  /** Issue 426: of the same change as the one before, at another place. */
  isMore?: true;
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

/**
 * Issue 426: units that share one cost, of each line: those at a place, and
 * those that went from there since goods last came into it from elsewhere.
 * Those that went before that are one of their own.
 */
interface Pool {
  units: Map<number, number>;
  /** What the books have there more than the lines are worth. */
  over: number;
  /**
   * What rounding can have made of `over` since it was last without goods:
   * half the smallest amount for each of its rows.
   */
  rounded: number;
}

/** What a goods return is about, in several places. */
interface Leaving {
  /** Each pool's average and worth before it. */
  start: Map<Pool, { each: number; worth: number }>;
  /** What left each of them. */
  left: Map<Pool, number>;
  /** What `fit` put on others for its lines so far. */
  put: Map<Pool, number>;
  from?: Pool;
}

/** Issue 426: what a posted document put on goods, as its rows say. */
export interface PostedAt {
  /** By location, on the goods in stock. */
  at: Map<string, number>;
  /** With what it put on goods that are gone. */
  all: number;
}

/** The units of all, by line. */
const allOf = (pools: Pool[]) => {
  if (pools.length === 1) return pools[0].units;
  const all = new Map<number, number>();
  for (const p of pools) for (const [l, n] of p.units) addTo(all, l, n);
  return all;
};
/** A part of the units, with what they have more or less than their lines. */
const moveUnits = (from: Pool, to: Pool, part: number) => {
  for (const [l, n] of [...from.units]) {
    addTo(from.units, l, -n * part);
    addTo(to.units, l, n * part);
  }
  const over = from.over * part;
  from.over -= over;
  to.over += over;
  to.rounded += from.rounded * part;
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
   * what those goods cost. By place (issue 426).
   */
  private readonly pools: Pool[] = [];
  /** That of each location now. */
  private readonly here = new Map<string, Pool>();
  /** Of them, how many units are in stock there. */
  private readonly stockAt = new Map<string, number>();
  /** Of each outflow, in their order. */
  private readonly goneFrom: (Pool | undefined)[] = [];
  /** Where those of `sent` left, by line. */
  private readonly sentFrom = new Map<number, Map<Pool, number>>();
  /** What the last document changes in each. */
  private changes = new Map<Pool, number>();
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
  private sending?: {
    of?: string;
    each: number;
    was: number;
    now: number;
    at?: Leaving;
  };
  /** Units that debit notes named before they went back. */
  private owed: Named[] = [];
  private readonly before: UnitEvent[] = [];

  /** What a unit of each line is worth now. */
  private readonly each: number[];

  /** No two of `lines` are alike. */
  constructor(
    private readonly lines: AverageLine[],
    /** The smallest amount of the books' currency. */
    private readonly least: number
  ) {
    this.each = lines.map((l) => l.price);
  }

  /** Issue 426: the goods were in more than one place. */
  get isByPlace(): boolean {
    return this.pools.length > 1;
  }

  /** Some of them are elsewhere, or sold: they can have what a place keeps. */
  get takesRest(): boolean {
    return this.isByPlace && this.kept() > 0;
  }

  /** Of all places together. */
  private get left(): Map<number, number> {
    return allOf(this.pools);
  }

  private stock(): BillParts {
    const events = this.before.map((e) => ({ ...e, day: undefined }));
    return BillParts.of('MovingAverage', events).parts;
  }

  /** The pool of a location, for goods that come in. */
  private arriving(location: string): Pool {
    const now = this.here.get(location);
    const add = (pool: Pool) => {
      this.pools.push(pool);
      this.here.set(location, pool);
      return pool;
    };
    if (!now) return add({ units: new Map(), over: 0, rounded: 0 });
    const all = sum(now.units);
    if (!(whole(all) > 0)) now.rounded = 0;
    if (!this.goneFrom.includes(now)) return now;
    const stays = Math.min(all, this.stockAt.get(location) ?? 0);
    if (!(whole(all - stays) > 0)) return now;
    // Those sold before have no part in what comes now.
    const next = add({ units: new Map(), over: 0, rounded: 0 });
    if (stays > 0) moveUnits(now, next, stays / all);
    return next;
  }

  /** One more value there that was rounded, of `part` of its units. */
  private hasRow(p: Pool | undefined, part = 1) {
    if (p) p.rounded += (0.5 * this.least) / part;
  }

  /** Issue 426: where the units are, before `e` is one of them. */
  private follow(e: UnitEvent) {
    const location = 'place' in e ? locationOf(e.place) : '';
    const count = (at: string, n: number) =>
      this.stockAt.set(at, whole((this.stockAt.get(at) ?? 0) + n));
    if (e.kind === 'out') this.goneFrom.push(this.here.get(location));
    if (e.kind === 'out' || e.kind === 'returned') {
      count(location, -e.units);
      this.hasRow(this.here.get(location));
    }
    if (e.kind === 'move') {
      const from = this.here.get(location);
      const all = from ? sum(from.units) : 0;
      if (!from || !(all > 0) || locationOf(e.to) === location) return;
      const to = this.arriving(locationOf(e.to));
      moveUnits(from, to, Math.min(1, e.units / all));
      this.hasRow(from);
      this.hasRow(to);
      count(location, -e.units);
      count(locationOf(e.to), e.units);
    }
    if (e.kind === 'back') {
      const out = this.stock().outOf(e);
      const from = out && this.goneFrom[out.nr];
      if (!from) return;
      const all = sum(from.units);
      const units = Math.min(e.units, out.units);
      // Goods sold before others came in take their cost along, too.
      if (from !== this.here.get(location) && all > 0)
        moveUnits(from, this.arriving(location), Math.min(1, units / all));
      this.hasRow(this.here.get(location));
      count(location, units);
    }
  }

  /** False when it can't be told. */
  add(e: UnitEvent): boolean {
    this.swaps = [];
    const of = 'of' in e ? e.of : undefined;
    if (e.kind !== 'returned' || !of || of !== this.sending?.of)
      this.isOwnWay = false;
    if (!(e.units > 0) || e.kind === 'bill' || e.kind === 'note') return true;
    this.follow(e);
    this.before.push(e);
    if (e.kind === 'in') {
      // Of one price until its bill comes: each line has its share of them.
      const its = this.lines.filter((l) => l.price === e.price);
      const all = its.reduce((a, l) => a + l.units, 0);
      const location = locationOf(e.place);
      const pool = this.arriving(location);
      const there = this.stockAt.get(location) ?? 0;
      this.stockAt.set(location, there + e.units);
      this.hasRow(pool);
      for (const l of its)
        for (const to of [this.came, pool.units])
          addTo(to, this.lines.indexOf(l), (e.units * l.units) / all);
    }
    if (e.kind !== 'returned') return true;
    if (e.units > this.kept()) return false;
    // With bills for some of them the lines tell those that have none.
    const isOpen = (l: number) =>
      this.lines[l].isOpen && String(this.lines[l].price) === e.own?.price;
    const open = sum(new Map([...this.left].filter(([l]) => isOpen(l))));
    return this.send(e, e.without ?? whole(open));
  }

  /**
   * Issue 355: a bill for some of the units, each line for those of its price
   * that have none. Of a line, those still here come before those that went
   * back. False where a line has more units than are open.
   */
  billSome(
    its: { price: number; part: number; units: number }[],
    /** A posted one: its rows say where that is (`postedAt`). */
    isPosted = false
  ): boolean {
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
      let rest = Math.min(units, whole(this.left.get(open)));
      this.billOpen(open, to, rest, isPosted);
      rest = round(units - rest);
      const n = Math.min(rest, whole(this.sent.get(open)));
      for (const [pool, its] of this.takeSent(open, n))
        this.addSent(to, its, pool);
      rest = round(rest - n);
      if (rest > 0) return false;
    }
    return true;
  }

  /** Of `units` in the pools at line `open`, now of line `to`. */
  private billOpen(open: number, to: number, units: number, isPosted: boolean) {
    const all = this.left.get(open) ?? 0;
    const kept = this.kept();
    for (const p of this.pools) {
      const n = this.isByPlace
        ? all > 0
          ? (units * (p.units.get(open) ?? 0)) / all
          : 0
        : units;
      addTo(p.units, open, -n);
      addTo(p.units, to, n);
      const more = this.each[to] - this.each[open];
      if (isPosted) this.changes.set(p, this.changeOf(p) + more * n);
      // Its bill is on every unit alike, wherever that is.
      else if (this.isByPlace && kept > 0)
        p.over += more * ((units * sum(p.units)) / kept - n);
    }
  }

  private addSent(line: number, n: number, pool?: Pool) {
    addTo(this.sent, line, n);
    if (!pool) return;
    const at = this.sentFrom.get(line) ?? new Map<Pool, number>();
    this.sentFrom.set(line, at.set(pool, (at.get(pool) ?? 0) + n));
  }

  /** `n` of a line that went back are told of now; where they had left. */
  private takeSent(line: number, n: number): Map<Pool, number> {
    const at = this.sentFrom.get(line) ?? new Map<Pool, number>();
    const all = [...at.values()].reduce((a, x) => a + x, 0);
    addTo(this.sent, line, -n);
    const out = new Map<Pool, number>();
    for (const [pool, x] of at) {
      const its = all > 0 ? (n * x) / all : 0;
      out.set(pool, its);
      at.set(pool, x - its);
    }
    return out;
  }

  private worth(p: Pool): number {
    return this.worthOf(p.units) + p.over;
  }

  /** What each pool's worth is now. */
  private worths(): Map<Pool, number> {
    return new Map(this.pools.map((p) => [p, this.worth(p)]));
  }

  /**
   * `units` of the lines in `of` go: those that `from` has, then those of the
   * others, which get as many of its goods for them.
   */
  private exchange(
    from: Pool | undefined,
    wanted: Map<number, number>
  ): Map<Pool, number> {
    /** Units that no goods of `from` came for: they left there themselves. */
    const out = new Map<Pool, number>();
    const others = this.pools.filter((p) => p !== from);
    const rests = new Map(wanted);
    if (from)
      for (const [line, units] of wanted) {
        const own = Math.min(units, whole(from.units.get(line)));
        addTo(from.units, line, -own);
        rests.set(line, round(units - own));
      }
    for (const [line, units] of rests) {
      const has = (p: Pool) => whole(p.units.get(line));
      const same = from ? this.sameThere(from, others, line, units) : 0;
      const rest = round(units - same);
      const all = others.reduce((a, p) => a + has(p), 0);
      if (!(rest > 0)) continue;
      if (others.filter((p) => has(p) > 0).length > 1) this.isUnsure = true;
      if (!(all > 0)) {
        // As with one place: a line can be told less than it had.
        addTo((from ?? others[0]).units, line, -rest);
        continue;
      }
      for (const p of others) {
        const n = (rest * has(p)) / all;
        if (!(n > 0)) continue;
        addTo(p.units, line, -n);
        const there = from ? whole(sum(from.units)) : 0;
        const given = Math.min(n, there);
        if (from && given > 0) moveUnits(from, p, given / there);
        if (n - given > 1e-9) out.set(p, (out.get(p) ?? 0) + n - given);
      }
    }
    return out;
  }

  /**
   * Of `units` of `line` that `from` hasn't: how many it has at the same price,
   * of a line with another bill or none. They are the same goods, so these go,
   * and the others have as many of that line instead. What each place is worth
   * stays.
   */
  private sameThere(
    from: Pool,
    others: Pool[],
    line: number,
    units: number
  ): number {
    let gone = 0;
    for (const [l, has] of [...from.units]) {
      const all = whole(allOf(others).get(line));
      const n = Math.min(round(units - gone), whole(has), all);
      const isSame =
        l !== line && this.lines[l].price === this.lines[line].price;
      if (!isSame || !(n > 0)) continue;
      const more = this.each[line] - this.each[l];
      for (const p of others) {
        const k = (n * (p.units.get(line) ?? 0)) / all;
        addTo(p.units, line, -k);
        addTo(p.units, l, k);
        p.over += k * more;
      }
      addTo(from.units, l, -n);
      from.over -= n * more;
      gone = round(gone + n);
    }
    return gone;
  }

  /**
   * What the document changes in each pool, `changes`, as swaps. No goods, no
   * value: what a place without units would keep is for the others; and none
   * goes below zero, `from` has what doesn't fit. Where all of them together
   * have too little, each keeps its own change: posting refuses it.
   */
  private place(
    to: number,
    from?: Pool,
    left?: Map<Pool, number>
  ): Map<Pool, number> {
    /** Of the places that it is about, with its own row in each. */
    const rounded = this.pools
      .filter((p) => whole(sum(p.units)) > 0 || p.over || this.changeOf(p))
      .reduce((a, p) => a + p.rounded + 0.5 * this.least, 1e-6);
    const put = new Map<Pool, number>();
    const add = (p: Pool, n: number) => put.set(p, (put.get(p) ?? 0) + n);
    const live = this.pools.filter((p) => whole(sum(p.units)) > 0);
    let rest = 0;
    for (const p of this.pools)
      if (!live.includes(p)) {
        rest += this.changes.get(p) ?? 0;
        add(p, -p.over);
      }
    const after = (p: Pool) => this.worth(p) + (put.get(p) ?? 0);
    const all = live.reduce((a, p) => a + this.worth(p), rest);
    if (live.length && all > -rounded) {
      for (const p of live) {
        const less = -this.worth(p);
        if (!(less > 1e-6)) continue;
        add(p, less);
        rest -= less;
      }
      const inStock = live.filter((p) => [...this.here.values()].includes(p));
      const takers = inStock.length ? inStock : live;
      const units = takers.reduce((a, p) => a + sum(p.units), 0);
      if (rest > 0)
        for (const p of takers) add(p, (rest * sum(p.units)) / units);
      for (const p of rest < 0
        ? [...(from && live.includes(from) ? [from] : []), ...live]
        : []) {
        const n = Math.min(-rest, Math.max(0, after(p)));
        add(p, -n);
        rest += n;
      }
    } else if (live.length)
      add(from && live.includes(from) ? from : live[0], rest);
    // All of them gone: more than was rounded is left or missing. No place can
    // have it, so the goods leave at their price, as before v0.4.78.
    if (from && !live.length && Math.abs(rest) > rounded) {
      this.leaves -= rest;
      this.sending!.was -= rest;
      left?.set(from, (left.get(from) ?? 0) - rest);
    }
    for (const [p, n] of put) {
      p.over += n;
      this.changes.set(p, this.changeOf(p) + n);
    }
    this.isOwnWay ||= this.isOther(live, left);
    const parts = this.stock();
    const first = this.swaps.length;
    for (const p of live) {
      const change = this.changeOf(p);
      if (Math.abs(change) < 1e-6) continue;
      this.swaps.push({
        to,
        units: round(sum(p.units)),
        placed: this.placed(p, parts),
        was: change,
        now: 0,
        ...(this.swaps.length > first ? { isMore: true as const } : {}),
      });
    }
    return put;
  }

  /**
   * Issue 426: a document changed the places in another way than one average
   * for all of them would, as before v0.4.78.
   */
  isOwnWay = false;
  /**
   * Goods of the last return were of a line that several other places have:
   * no paper says which of them they came from.
   */
  isUnsure = false;

  private isOther(live: Pool[], left?: Map<Pool, number>): boolean {
    const all = live.reduce((a, p) => a + sum(p.units), 0);
    const moved = live.reduce((a, p) => a + this.changeOf(p), 0);
    const sending = left && this.sending;
    const { each, at } = sending || { each: 0, at: undefined };
    return (
      live.some(
        (p) => Math.abs(this.changeOf(p) - (moved * sum(p.units)) / all) > 1e-3
      ) ||
      [...(left ?? [])].some(([p]) => {
        const its = at?.start.get(p)?.each ?? each;
        return Math.abs(its - each) > 1e-6;
      })
    );
  }

  /** What the goods of the receipt at a location are worth, all in stock. */
  worthAt(location: string): number {
    const p = this.here.get(location);
    const all = p ? sum(p.units) : 0;
    if (!p || !(whole(all) > 0)) return 0;
    return (this.worth(p) * (this.stockAt.get(location) ?? 0)) / all;
  }

  private placed(p: Pool, parts: BillParts): PlacedBill {
    const [location = null] =
      [...this.here].find(([, pool]) => pool === p) ?? [];
    const there = location === null ? 0 : this.stockAt.get(location) ?? 0;
    return parts.allAt(location, there, (nr) => this.goneFrom[nr] === p);
  }

  /**
   * Issue 426: the last document is a posted one, and this is what it put
   * where. An earlier version had one average for all places. What rounding
   * can make of it isn't corrected, and counts in the pool's `rounded`.
   */
  postedAt({ at, all }: PostedAt) {
    if (!this.isByPlace) return;
    const { least } = this;
    const told = new Map<Pool, number>();
    let rest = all;
    let units = 0;
    for (const p of this.pools) {
      const its = whole(sum(p.units));
      const [location] = [...this.here].find(([, x]) => x === p) ?? [];
      const there =
        location === undefined ? 0 : this.stockAt.get(location) ?? 0;
      if (!its) continue;
      if (!(there > 0)) {
        units += its;
        continue;
      }
      const n = ((at.get(location!) ?? 0) * its) / there;
      told.set(p, n);
      rest -= n;
      const off = n - this.changeOf(p);
      this.hasRow(p, Math.min(1, there / its));
      if (Math.abs(off) > 1.5 * least * Math.max(1, its / there))
        this.correct(p, off);
      else p.rounded += Math.abs(off);
    }
    for (const p of this.pools) {
      const its = whole(sum(p.units));
      if (!its || told.has(p)) continue;
      const off = (rest * its) / units - this.changeOf(p);
      this.hasRow(p);
      if (Math.abs(off) > 1.5 * least * this.pools.length) this.correct(p, off);
      else p.rounded += Math.abs(off);
    }
  }

  /** Told once, however often it is read. */
  private correct(p: Pool, off: number) {
    p.over += off;
    this.changes.set(p, this.changeOf(p) + off);
  }

  /** A posted bill or note comes next. */
  begin() {
    this.changes = new Map();
    this.isOwnWay = false;
    this.isUnsure = false;
  }

  /** What the last document changes in all of them. */
  get changed(): number {
    return [...this.changes.values()].reduce((a, n) => a + n, 0);
  }

  /** What the last document changes in a pool, all told. */
  private changeOf(p: Pool): number {
    return this.changes.get(p) ?? 0;
  }

  private kept(): number {
    return round(sum(this.left));
  }

  private worthOf(units: Map<number, number>): number {
    return [...units].reduce((a, [line, n]) => a + n * this.each[line], 0);
  }

  /**
   * `units` go back, or come again: of each line the part that `of` says. With
   * one place only.
   */
  private take(units: number, of: Map<number, number>) {
    for (const [line, part] of of)
      addTo(this.pools[0].units, line, -units * part);
  }

  /**
   * The bill for all that came in puts the VAT less the discount of its lines
   * on them. `put`: what the goods kept have of it, if not an equal share.
   */
  bill(put?: number, base?: PostedAt): AverageSwap[] {
    this.swaps = [];
    const part = (units: Map<number, number>) =>
      [...units].reduce((a, [l, n]) => a + n * (this.lines[l].part ?? 0), 0);
    const share = (part(this.came) / sum(this.came)) * this.kept();
    this.lines.forEach((l, i) => (this.each[i] = l.price + (l.part ?? 0)));
    if (!this.isByPlace) {
      this.swap(0, part(this.left), put ?? share);
      return this.swaps;
    }
    this.changes = new Map(this.pools.map((p) => [p, part(p.units)]));
    if (!base) return this.swaps;
    // `base` is what the bill itself puts where; each place has its own lines'.
    // Two of its lines at one price: which place has which, only `base` says.
    const isTold =
      new Set(this.lines.map((l) => l.price)).size === this.lines.length;
    const each = (part(this.left) - base.all) / this.kept();
    const parts = this.stock();
    let rest = part(this.left);
    let gone = base.all;
    const add = (units: number, placed: PlacedBill, was: number) => {
      if (Math.abs(was) < 1e-6 || !(whole(units) > 0)) return;
      const isMore = this.swaps.length > 0;
      const more = isMore ? { isMore: true as const } : {};
      this.swaps.push({ to: 0, units, placed, was, now: 0, ...more });
    };
    for (const [location, p] of this.here) {
      const all = whole(sum(p.units));
      const there = Math.min(all, this.stockAt.get(location) ?? 0);
      const has = base.at.get(location) ?? 0;
      const own = all > 0 ? (part(p.units) * there) / all : 0;
      const its = isTold ? own : has + each * there;
      rest -= its;
      gone -= has;
      add(
        there,
        parts.allAt(location, there, () => false),
        its - has
      );
    }
    const sold = parts.allAt(null, 0, () => true);
    const units = [...sold.gone.values()].reduce((a, g) => a + g.units, 0);
    add(round(units), sold, rest - gone);
    const isFar = (s: AverageSwap) => Math.abs(s.was) > 0.5 * this.least + 1e-6;
    this.isOwnWay = this.swaps.some(isFar);
    return this.isOwnWay ? this.swaps : (this.swaps = []);
  }

  /** What `units` went back as: of lines that notes named, then of its own. */
  private send(e: UnitEvent & { kind: 'returned' }, without: number): boolean {
    const { units, own, of } = e;
    if (!of || this.sending?.of !== of) {
      this.isUnsure = false;
      this.sending = {
        of,
        each: this.worthOf(this.left) / this.kept(),
        was: 0,
        now: 0,
        ...(this.isByPlace ? { at: this.leaving() } : {}),
      };
    }
    const at = this.sending.at;
    const from = at && this.here.get(locationOf(e.place));
    if (at) {
      at.from = from;
      // This line's own come with it, below.
      for (const [p, n] of at.put) p.over -= n;
      at.put = new Map();
    }
    this.leaves = this.sending.each * units;
    if (!own) {
      const came = partsOf(this.came);
      if (at) {
        const wanted = new Map([...came].map(([l, part]) => [l, units * part]));
        this.leaveAt(at, from, units, this.exchange(from, wanted));
        // It says nothing of a difference: that stayed where it was.
        for (const [p, n] of this.changes) p.over -= n;
        this.changes = new Map();
      } else this.take(units, came);
      this.sentBefore = round(this.sentBefore + units);
      return true;
    }
    const isIts = (line: number) =>
      String(this.lines[line].price) === own.price;
    let open = units;
    let now = 0;
    this.never = 0;
    /** In several places: how many of each line. */
    const wanted = new Map<number, number>();
    /** Units of each line that aren't `wanted` yet, `first` those there. */
    const leftOf = (such: (l: number) => boolean, only?: Pool) =>
      new Map(
        [...(only?.units ?? this.left)]
          .filter(([l]) => such(l))
          .map(([l, n]) => [l, at ? whole(n - (wanted.get(l) ?? 0)) : n])
      );
    /** Of the lines in `from`, of each its part. */
    const takeOf = (from: Map<number, number>, most: number) => {
      const n = Math.min(open, most, whole(sum(from)));
      if (!(n > 0)) return null;
      const of = partsOf(from);
      if (at) for (const [l, part] of of) addTo(wanted, l, n * part);
      else this.take(n, of);
      open = round(open - n);
      now += n * this.worthOf(of);
      for (const [l, part] of of)
        if (this.lines[l].isOpen) this.never = round(this.never + n * part);
      return { n, of };
    };
    for (const first of [true, false])
      for (const x of this.owed)
        if (isIts(x.line) === first) {
          const from = leftOf((l) => l === x.line);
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
      // Those of its own place first.
      for (const only of from && !e.isOld ? [from, undefined] : [undefined]) {
        const taken = takeOf(leftOf(such, only), open);
        for (const [l, part] of taken?.of ?? [])
          this.addSent(l, taken!.n * part, from ?? this.pools[0]);
        const none = Math.min(never, taken?.n ?? 0);
        for (const [l, part] of none > 0 ? taken!.of : [])
          addTo(this.without, l, none * part);
        never = round(never - none);
      }
    }
    if (at) {
      this.leaveAt(at, from, units, this.exchange(from, wanted));
    }
    this.sending.was += this.leaves;
    this.sending.now += now;
    if (!at) this.swap(0, this.sending.was, this.sending.now);
    else this.placeSent();
    return true;
  }

  private leaving(): Leaving {
    const start = new Map(
      this.pools.map((p) => {
        const units = sum(p.units);
        const worth = this.worth(p);
        // Below zero only in files from before v0.4.78: they cost nothing, and
        // `place` makes it even.
        const each = whole(units) > 0 ? Math.max(0, worth / units) : 0;
        return [p, { worth, each }];
      })
    );
    return { start, left: new Map(), put: new Map() };
  }

  /** What a line leaves at: `there` left other places than its own. */
  private leaveAt(
    at: Leaving,
    from: Pool | undefined,
    units: number,
    there: Map<Pool, number>
  ) {
    const own = new Map(there);
    const away = [...there.values()].reduce((a, n) => a + n, 0);
    if (from) own.set(from, Math.max(0, units - away));
    this.leaves = 0;
    for (const [p, n] of own) {
      const cost = n * (at.start.get(p)?.each ?? 0);
      this.leaves += cost;
      at.left.set(p, (at.left.get(p) ?? 0) + cost);
    }
    this.sentChanges();
  }

  private sentChanges() {
    const { at } = this.sending!;
    this.changes = new Map(
      this.pools.map((p) => [
        p,
        this.worth(p) - (at!.start.get(p)?.worth ?? 0) + (at!.left.get(p) ?? 0),
      ])
    );
  }

  /** The swaps of a goods return, for all its lines so far. */
  private placeSent() {
    const { at } = this.sending!;
    this.swaps = [];
    at!.put = this.place(0, at!.from, at!.left);
  }

  /** The last units left the stock at `cost`, which was rounded. */
  leftAt(cost: number) {
    if (!this.sending) return;
    const more = cost - this.leaves;
    this.sending.was += more;
    this.leaves = cost;
    const { at } = this.sending;
    if (!at) for (const s of this.swaps) s.was = this.sending.was;
    if (!at || Math.abs(more) < 1e-9) return;
    const from = at.from ?? [...at.left.keys()][0];
    if (from) at.left.set(from, (at.left.get(from) ?? 0) + more);
    for (const [p, n] of at.put) p.over -= n;
    at.put = new Map();
    this.sentChanges();
    this.placeSent();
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
    const all = new Map(this.changes);
    const open = named.map((x) => ({ ...x }));
    // Those of its line, for every line first. Then those from before the rule,
    // which say no price; then others count as its own.
    for (const x of open) {
      const its = Math.min(x.units, whole(this.sent.get(x.line)));
      this.takeSent(x.line, its);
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
        const origin = new Map<Pool, Map<number, number>>();
        for (const [line, part] of of)
          for (const [p, n] of this.takeSent(line, units * part))
            addTo(
              origin.get(p) ?? origin.set(p, new Map()).get(p)!,
              line,
              n / units
            );
        // As far as its line has units that didn't go back.
        const other = Math.min(units, whole(this.left.get(x.line)));
        if (!(other > 0) || !isPosted) continue;
        if (this.isByPlace) {
          this.nameOther(x.line, other, origin);
          for (const [p, n] of this.changes) all.set(p, (all.get(p) ?? 0) + n);
          continue;
        }
        this.take(-other, of);
        this.take(other, new Map([[x.line, 1]]));
        this.swap(x.line, other * this.worthOf(of), other * this.each[x.line]);
      }
    this.changes = all;
    for (const [l, n] of this.without)
      this.without.set(l, Math.min(n, whole(this.sent.get(l))));
    this.owed.push(...open.filter((x) => x.units > 0));
    return this.swaps;
  }

  /**
   * Issue 426: `units` that went back were of `line`, and not those that their
   * return said. `origin`: of each place, those that didn't go after all.
   */
  private nameOther(
    line: number,
    units: number,
    origin: Map<Pool, Map<number, number>>
  ) {
    const before = this.worths();
    for (const [p, its] of origin)
      for (const [l, n] of its) addTo(p.units, l, units * n);
    for (const [p, its] of origin) {
      const n = units * sum(its);
      if (n > 0) this.exchange(p, new Map([[line, n]]));
    }
    this.changes = new Map(
      this.pools.map((p) => [p, this.worth(p) - (before.get(p) ?? 0)])
    );
    this.place(line);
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
