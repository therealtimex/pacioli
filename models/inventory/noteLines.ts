/**
 * Issue 337: first in, first out, goods of a receipt with the same goods on
 * several lines went back to the supplier. The return can't know their line
 * and took the first units. The supplier's debit note names it: where that is
 * another line, the units that should have gone in their place take what the
 * others had, so all goods left are worth what they cost.
 *
 * Units only; money is in noteSwaps.ts. The lines of all bills count, one after
 * another, in the order the bills were posted.
 */
import { BillParts } from './billParts';
import type { PlacedBill, PlacedRun, UnitEvent } from './billParts';
import { isAtPrice, placesInOrder, unplaced } from './lineUnits';
import type { UnitsNow } from './lineUnits';
import type { UnitsAt } from './valuation';

/** Units next to each other in a receipt, the first as `from`. */
interface Units {
  from: number;
  units: number;
  /** The line that they are worth, by its number; none: not billed. */
  line?: number;
  /** The document with which a customer brought them back. */
  back?: string;
}

/** Units a debit note named whose goods have not gone back yet. */
interface Owed {
  line: number;
  units: number;
  /** Gone when it posted: it took what the bill had put on them off already. */
  isGone: boolean;
}

/** Which units a goods return takes besides those that debit notes named. */
export interface RestAt {
  never: UnitsAt[];
  billed: UnitsAt[];
}

type Named = { from: number; units: number; line: number };

/** The units of one goods return that no debit note has named yet. */
interface Sent {
  its: Units[];
  /** It went out at what these units were worth, not at an average price. */
  atOwn: boolean;
  /** Then in stock, the next to leave first; and gone, the last first. */
  there: Units[];
  away: Units[];
}

/** `units` of `from`'s goods went back, and the note names those of `to`. */
export interface LineSwap {
  from: number;
  to: number;
  units: number;
  /** Those of `from` went out at their own price; if not, at the average. */
  atOwn: boolean;
  /** The note took the bill's part off units of `to` that were gone. */
  isGone: boolean;
  /** Where the units of `to` are now. */
  placed: PlacedBill;
}

/** How many units a bill is for, also of goods that had gone back. */
const askedOf = (e: UnitEvent & { kind: 'bill' }) => e.asked ?? e.units;

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const total = (list: Units[]) => round(list.reduce((a, u) => a + u.units, 0));

/** The part of `u` that starts `skip` units into it. */
const cut = (u: Units, skip: number, units: number): Units => ({
  ...u,
  from: round(u.from + skip),
  units: round(units),
});

/** The first `wanted` units of `list` that are `such`, taken off it. */
function take(
  list: Units[],
  wanted: number,
  such: (u: Units) => boolean = () => true
): Units[] {
  const out: Units[] = [];
  for (let i = 0; i < list.length && wanted > 0; ) {
    const u = list[i];
    if (!such(u)) {
      i++;
      continue;
    }
    const n = Math.min(wanted, u.units);
    wanted = round(wanted - n);
    out.push(cut(u, 0, n));
    if (n < u.units) list[i] = cut(u, n, u.units - n);
    else list.splice(i, 1);
  }
  return out;
}

/** The same, those without a bill first. */
function takeOpen(list: Units[], wanted: number): Units[] {
  const its = take(list, wanted, (u) => u.line === undefined);
  return [...its, ...take(list, round(wanted - total(its)))];
}

/** The last `wanted` units of `list`, in their order. */
function takeLast(list: Units[], wanted: number): Units[] {
  const before = take(list, round(total(list) - wanted));
  return list.splice(0, list.length, ...before);
}

/** Takes the units of `its` off `list`, wherever they are in it. */
function takeOut(list: Units[], its: { from: number; units: number }[]) {
  const out: Units[] = [];
  for (const x of its) {
    const now = list.flatMap((u) => {
      const from = Math.max(x.from, u.from);
      const end = Math.min(x.from + x.units, u.from + u.units);
      if (!(round(end - from) > 0)) return [u];
      out.push(cut(u, from - u.from, end - from));
      return [
        cut(u, 0, from - u.from),
        cut(u, end - u.from, u.from + u.units - end),
      ].filter((r) => r.units > 0);
    });
    list.splice(0, list.length, ...now);
  }
  return out;
}

export class LineStory {
  private stock = new Map<string, Units[]>();
  private gone = new Map<string, { by: string; its: Units[] }[]>();
  /** In the order they left. */
  private left: Units[][] = [];
  private sent: Sent[] = [];
  private owed: Owed[] = [];
  /** What the last goods return changed: it went for other units than named. */
  swaps: LineSwap[] = [];
  /** What the last goods return took: units, and the line they are worth. */
  took: { units: number; line?: number }[] = [];
  private next = 0;
  private none = 0;
  private readonly before: UnitEvent[] = [];
  /** Issue 358: at what price each came in. */
  private came: { from: number; units: number; price: number }[] = [];
  private readonly parts = new BillParts('FIFO');

  /**
   * `isSame`: whether units of two lines are worth the same. Without `byPrice`
   * only by what a bill put on them.
   */
  constructor(
    private readonly isSame: (
      a: number,
      b: number,
      byPrice: boolean
    ) => boolean,
    /** The currency's smallest amount. */
    private readonly least: number,
    /**
     * Issue 358: a unit's line is the one of its receipt, told by its price.
     * Bills don't change what it is worth. Its lines by price, as they came in.
     */
    private readonly prices?: string[]
  ) {}

  /** False when it can't be told which units `e` is for. */
  add(e: UnitEvent): boolean {
    this.swaps = [];
    if (!((e.kind === 'bill' ? askedOf(e) : e.units) > 0)) return true;
    if (this.prices) return this.tellByPrice(e);
    const isTold = this.tell(e);
    if (e.kind !== 'bill' && e.kind !== 'returned') this.parts.add(e);
    this.before.push(e);
    return isTold;
  }

  /** Issue 358: which `units` at `place` go back for this `price`. */
  pick(place: string, units: number, price?: string): UnitsAt[] | null {
    const line = this.lineAt(price);
    this.ownFirst(line);
    const its = this.namedAt(place, units, line);
    if (total(its) < units) return null;
    return this.unitsAt(place, its);
  }

  /** The line with this price; none if no line has it. */
  private lineAt(price?: string): number | undefined {
    const line = price === undefined ? -1 : this.prices!.indexOf(price);
    return line < 0 ? undefined : line;
  }

  private tellByPrice(e: UnitEvent): boolean {
    if (e.kind === 'in') {
      const line = this.ranges.length;
      const its = { from: this.next, units: e.units };
      this.at(e.place).push({ ...its, line });
      this.ranges.push([its]);
      this.next = round(this.next + e.units);
      return true;
    }
    if (e.kind !== 'returned') return e.kind === 'bill' || this.tell(e);
    if (!this.sendBack(e.place, e.units, e.own?.at ?? 'first', e.atOwn))
      return false;
    const line = this.lineAt(e.own?.price);
    const sent = this.sent[this.sent.length - 1];
    // What the supplier has credited comes first, of its own line before others.
    this.ownFirst(line);
    this.settle();
    if (line === undefined) return true;
    // For the rest it says which line's they are: those count as gone, whatever
    // went, as far as that line has any left.
    const isIts = (u: Units) => this.isWorth(u, line);
    const open = total(sent.its);
    const its = total(take(sent.its, open, isIts));
    const more = Math.min(round(open - its), total(this.kept().filter(isIts)));
    this.swaps.push(
      ...this.meet([sent], [{ line, units: more, isGone: false }])
    );
    const units = round(its + more);
    // In a place of their own: no unit of the receipt is there.
    this.none = round(this.none - units);
    if (units > 0) sent.its.unshift({ from: this.none, units, line });
    return true;
  }

  private ownFirst(line?: number) {
    if (line === undefined) return;
    const isOwn = (x: Owed) => this.isSame(x.line, line, true);
    this.owed = [
      ...this.owed.filter(isOwn),
      ...this.owed.filter((x) => !isOwn(x)),
    ];
  }

  private tell(e: UnitEvent): boolean {
    switch (e.kind) {
      case 'in':
        this.at(e.place).push({ from: this.next, units: e.units });
        this.came.push({
          from: this.next,
          units: e.units,
          price: e.price ?? 0,
        });
        this.next = round(this.next + e.units);
        return !this.ranges.length;
      case 'move':
        this.at(e.to).push(
          ...take(this.at(e.place), e.units).map((u) => ({
            ...u,
            back: undefined,
          }))
        );
        return true;
      case 'out': {
        const its = take(this.at(e.place), e.units);
        const outs = this.gone.get(e.to) ?? [];
        this.gone.set(e.to, [...outs, { by: e.by ?? '', its }]);
        this.left.push(its);
        return true;
      }
      case 'back': {
        const from = this.gone
          .get(e.from)
          ?.find((x) => x.its.length && x.by === e.by);
        if (!from) return false;
        this.at(e.place).push(
          ...takeLast(from.its, e.units).map((u) => ({ ...u, back: e.with }))
        );
        return true;
      }
      case 'returned':
        return (
          this.sendBack(
            e.place,
            e.units,
            e.own?.at ?? (e.apart ? 'open' : 'first'),
            e.atOwn
          ) &&
          this.countSent(e.own?.price) &&
          this.passOn(e) &&
          this.settle()
        );
      case 'billedBack':
        return (
          this.sendBack(
            e.place,
            e.units,
            e.at ?? (e.noted ? 'noted' : e.apart ? 'open' : 'first'),
            e.atOwn
          ) && this.settle()
        );
      case 'bill':
        return this.bill(e);
      case 'note':
        return true;
    }
  }

  private at(place: string): Units[] {
    const list = this.stock.get(place) ?? [];
    this.stock.set(place, list);
    return list;
  }

  /** `open`: those without a bill first, as the stock ledger takes them. */
  private sendBack(
    place: string,
    units: number,
    which: 'first' | 'open' | 'noted' | UnitsAt[],
    atOwn = false
  ): boolean {
    const list = this.at(place);
    const its =
      which === 'open'
        ? take(list, units, (u) => u.line === undefined)
        : which === 'noted'
        ? takeOut(list, this.namedAt(place, units))
        : which === 'first'
        ? []
        : takeOut(
            list,
            which.flatMap((r) => this.inRun(place, r))
          );
    its.push(...take(list, round(units - total(its))));
    if (total(its) < units) return false;
    this.took = its.map(({ units, line }) => ({ units, line }));
    const others = [...this.stock].flatMap(([p, l]) => (p === place ? [] : l));
    this.sent.push({
      its,
      atOwn,
      there: [...this.at(place), ...others].map((u) => ({ ...u })),
      away: this.left
        .flat()
        .map((u) => ({ ...u }))
        .reverse(),
    });
    return true;
  }

  /** Units that went back and no debit note or closing bill has named. */
  unnamed(): number {
    return total(this.sent.flatMap((s) => s.its));
  }

  /** What went back now is what debit notes before it have named. */
  private settle(): boolean {
    this.swaps = this.meet(this.sent, this.owed);
    this.owed = this.owed.filter((x) => x.units > 0);
    return true;
  }

  /**
   * Issue 358: goods that went back at the price of another line than their own
   * count as units of that line, as far as it has any left; those that stay
   * count for them. As `tellByPrice`, before a bill puts anything on them.
   */
  private countSent(price?: string): boolean {
    const sent = this.sent[this.sent.length - 1];
    if (price !== undefined)
      this.countAs(sent, [...sent.its], {
        price: Number(price),
        units: Infinity,
      });
    return true;
  }

  /**
   * A first bill that leaves out just as many units as went back says which
   * those were, by the price of its lines (`PriceStory.closedBy`).
   */
  private leaveOut(lines: { units: number; price?: number }[]) {
    const rest = new Map<number, number>();
    for (const c of this.came)
      rest.set(c.price, round((rest.get(c.price) ?? 0) + c.units));
    for (const { units, price } of lines) {
      const own = this.came.find((c) =>
        isAtPrice(c.price, price ?? NaN, c.units, this.least)
      );
      if (!own) return;
      rest.set(own.price, round(rest.get(own.price)! - units));
    }
    const open = [...rest].map(([price, units]) => ({ price, units }));
    const out = round(open.reduce((a, x) => a + x.units, 0));
    if (open.some((x) => x.units < 0) || out !== this.unnamed()) return;
    if (this.sent.some((s) => !s.atOwn)) return;
    const others = this.sent.map((s) => {
      const its = [...s.its];
      for (const x of open)
        x.units = round(
          x.units - total(take(its, x.units, (u) => this.isAt(u, x.price)))
        );
      return its;
    });
    for (const [i, s] of this.sent.entries())
      for (const x of open) this.countAs(s, others[i], x);
  }

  /** Whether `u` came in at `price`: a list's units have one each. */
  private isAt = ({ from }: { from: number }, price: number) =>
    this.came.some(
      (c) => c.price === price && c.from <= from && from < c.from + c.units
    );

  /** `its`, of `s`, and as many units kept that are at `x.price` change places. */
  private countAs(
    s: Sent,
    its: Units[],
    x: { price: number; units: number }
  ): void {
    const isIts = (u: { from: number }) => this.isAt(u, x.price);
    const open = Math.min(x.units, total(its.filter((u) => !isIts(u))));
    const kept = this.nextKept(s, open, isIts);
    for (const k of kept) {
      const others = take(its, k.units, (u) => !isIts(u));
      let from = k.from;
      for (const u of others) {
        this.trade(u.from, from, u.units);
        from = round(from + u.units);
        x.units = round(x.units - u.units);
      }
    }
  }

  /** Units `a` and on count as those from `b` on, and those as these. */
  private trade(a: number, b: number, units: number) {
    const lists = [
      ...this.lists(),
      ...this.sent.flatMap((s) => [s.there, s.away]),
    ];
    for (const list of lists) {
      const now = list.flatMap((u) => {
        const end = round(u.from + u.units);
        const ends = [a, a + units, b, b + units]
          .map(round)
          .filter((n) => n > u.from && n < end)
          .sort((x, y) => x - y);
        return [u.from, ...ends].flatMap((from, i) => {
          const n = round((ends[i] ?? end) - from);
          const isIn = (at: number) => at <= from && from < round(at + units);
          const as = isIn(a) ? from - a + b : isIn(b) ? from - b + a : from;
          return n > 0 ? [{ ...u, from: round(as), units: n }] : [];
        });
      });
      list.splice(0, list.length, ...now);
    }
  }

  /** What each line of a first bill has where `all` its units are. */
  first(
    all: PlacedBill,
    lines: { units: number; price?: number }[],
    inOrder = false
  ): PlacedBill[] {
    this.leaveOut(lines);
    const now: UnitsNow = {
      stock: this.stock,
      gone: this.gone,
      sent: this.sent.flatMap((s) => s.its),
    };
    return placesInOrder(
      now,
      all,
      lines.map((l) => l.units),
      (from, line) => !inOrder && this.isNear(from, lines[line].price)
    );
  }

  /**
   * Whether the unit came in at a bill line's `price`. Of two lines with one
   * price, which are rounded apart (`receiptEvents`), one is enough.
   */
  private isNear(from: number, price?: number): boolean {
    const own = this.came.find(
      (c) => c.from <= from && from < c.from + c.units
    );
    return this.came.some(
      (c) =>
        c.price === own?.price &&
        isAtPrice(c.price, price ?? NaN, c.units, this.least)
    );
  }

  /** Its lines' units, as billInParts.ts places them. */
  private bill(e: UnitEvent & { kind: 'bill' }): boolean {
    const each: { units: number; price?: number }[] = e.lines ?? [
      { units: askedOf(e) },
    ];
    const lines = each.map((l) => l.units);
    // Some are for goods that had gone back. While a debit note is open they
    // may be for the goods it named, which have their line.
    const isLess = askedOf(e) - e.units > 1e-6;
    if (isLess && this.owed.length) return false;
    const its = this.placesOf(e, each);
    if (!its) return false;
    const first = this.ranges.length;
    const as = this.unitsIn(
      its,
      each.map(({ units, price }, i) => ({
        units,
        line: first + i,
        price: first || e.inOrder ? undefined : price,
      }))
    );
    if (!as) return false;
    this.mark(as);
    this.ranges.push(
      ...lines.map((_, i) => as.filter((x) => x.line === first + i))
    );
    return true;
  }

  /**
   * Of each of `lines`, the units in its places; those in none went back to the
   * supplier. Null when they can't be told.
   */
  private unitsIn(
    places: PlacedBill[],
    lines: { units: number; line: number; price?: number }[]
  ): Named[] | null {
    const as: Named[] = [];
    // Units gone are told by their number: by line, those that came in at its
    // price first (issue 358), then in the order they came in.
    type Its = { line: number; price?: number; units: number };
    const gone = new Map<string, { its: Units[]; by: Its[] }>();
    const add = (key: string, its: Units[], by: Its) => {
      const pool = gone.get(key) ?? { its, by: [] };
      pool.by.push(by);
      gone.set(key, pool);
    };
    for (const [i, { line, price, units: all }] of lines.entries()) {
      let left = all;
      for (const [place, at] of places[i].stock)
        for (const r of at.runs) {
          if (r.billed < r.units) return null;
          left = round(left - r.units);
          as.push(...this.inRun(place, r).map((u) => ({ ...u, line })));
        }
      for (const [place, at] of places[i].gone)
        for (const [by, n] of at.outs) {
          left = round(left - n);
          const its = (this.gone.get(place) ?? [])
            .filter((x) => x.by === by)
            .flatMap((x) => x.its);
          add(JSON.stringify([place, by]), its, { line, price, units: n });
        }
      if (left > 0)
        add(
          '',
          this.sent.flatMap((s) => s.its),
          { line, price, units: left }
        );
    }
    for (const { its, by } of gone.values()) {
      const wanted = round(by.reduce((a, x) => a + x.units, 0));
      const mine = take([...its], wanted, (u) => u.line === undefined).sort(
        (a, b) => a.from - b.from
      );
      if (total(mine) < wanted) return null;
      const fill = (x: Its, such: (u: Units) => boolean) => {
        const own = take(mine, x.units, such);
        x.units = round(x.units - total(own));
        as.push(...own.map((u) => ({ ...u, line: x.line })));
      };
      for (const x of by) fill(x, (u) => this.isNear(u.from, x.price));
      for (const x of by) fill(x, () => true);
    }
    return as;
  }

  /**
   * No bill was for units of a goods return, but what the return took has a
   * line: its part went to units that stay (neverBilledBack.ts).
   */
  private passOn(e: UnitEvent & { kind: 'returned' }): boolean {
    const placed = this.parts.add(e);
    const { its } = this.sent[this.sent.length - 1];
    const [first, ...more] = its.filter((u) => u.line !== undefined);
    if (!first) return true;
    // Of two lines, each of the others has a share of both.
    const line = first.line!;
    if (more.some((u) => !this.isSame(u.line!, line, true))) return false;
    const units = total([first, ...more]);
    for (const u of its) u.line = undefined;
    const as = placed && this.unitsIn([placed], [{ units, line }]);
    if (!as) return false;
    this.mark(as);
    return true;
  }

  private placesOf(
    e: UnitEvent & { kind: 'bill' },
    each: { units: number; price?: number }[]
  ): PlacedBill[] | null {
    const lines = each.map((l) => l.units);
    if (!this.ranges.length && e.lines) {
      const units = round(lines.reduce((a, n) => a + n, 0));
      const all = this.parts.add({ ...e, units });
      return all && this.first(all, each, e.inOrder);
    }
    let without = lines.length > 1 ? unplaced(this.before, lines) : 0;
    return lines.map((n) => {
      const none = Math.min(n, without);
      without = round(without - none);
      const units = round(n - none);
      return (
        this.parts.add({ ...e, units }) ?? { stock: new Map(), gone: new Map() }
      );
    });
  }

  /** Where the units of a line are, by place. */
  runsOf(line: number): Map<string, PlacedRun[]> {
    const { stock } = this.placed(this.ranges[line]);
    return new Map([...stock].map(([place, { runs }]) => [place, runs]));
  }

  /** The units of a lot that are in `run`. */
  private inRun(place: string, run: UnitsAt): Units[] {
    const out: Units[] = [];
    let passed = 0;
    for (const u of [...this.at(place)].reverse()) {
      if (u.back !== run.back) continue;
      const from = Math.max(passed, run.behind);
      passed = round(passed + u.units);
      const n = round(Math.min(passed, run.behind + run.units) - from);
      if (n > 0) out.unshift(cut(u, passed - from - n, n));
    }
    return out;
  }

  /** The units of each line of the bills so far, as they came in. */
  readonly ranges: { from: number; units: number }[][] = [];

  private lists(): Units[][] {
    return [
      ...this.stock.values(),
      ...[...this.gone.values()].flat().map((x) => x.its),
      ...this.sent.map((s) => s.its),
    ];
  }

  /** Those units are worth `line` from now on, wherever they are. */
  private mark(as: { from: number; units: number; line: number }[]) {
    for (const list of this.lists()) {
      const now = list.flatMap((u) => {
        const its = as
          .map((x) => {
            const from = Math.max(x.from, u.from);
            const to = Math.min(x.from + x.units, u.from + u.units);
            return { from: round(from), units: round(to - from), line: x.line };
          })
          .filter((x) => x.units > 0)
          .sort((a, b) => a.from - b.from);
        const out: Units[] = [];
        let at = u.from;
        for (const x of its) {
          if (x.from > at)
            out.push({ ...u, from: at, units: round(x.from - at) });
          out.push({ ...u, ...x });
          at = round(x.from + x.units);
        }
        const rest = round(u.from + u.units - at);
        if (rest > 0) out.push({ ...u, from: at, units: rest });
        return out;
      });
      list.splice(0, list.length, ...now);
    }
  }

  private isWorth = ({ line }: { line?: number }, as: number, byPrice = true) =>
    line !== undefined && this.isSame(line, as, byPrice);

  /** Units that didn't go back: in stock, sold, used or made into others. */
  private kept(): Units[] {
    return [
      ...this.stock.values(),
      ...[...this.gone.values()].flat().map((x) => x.its),
    ].flat();
  }

  /**
   * A debit note for `named` units of the bill's lines. Those that went back
   * before it are its own lines' first; for the others it says what changes.
   * `isPosted` false: a note from before this rule left them as they were.
   * The rest is for goods that haven't gone back; `noted` of them were here.
   */
  note(
    named: { line: number; units: number; noted?: number }[],
    isPosted = true
  ): LineSwap[] {
    const open = named.map((x) => ({ ...x, isGone: false }));
    const out = this.meet(this.sent, open, isPosted);
    // A note counts those here for its first lines. Where these had gone back
    // before it, they are the others'.
    let more = open.reduce(
      (a, { units, noted = units }) => a + Math.max(0, noted - units),
      0
    );
    for (const { line, units, noted = units } of open) {
      const here = round(Math.min(units, noted + more));
      more = round(more - Math.max(0, here - noted));
      this.owed.push({ line, units: here, isGone: false });
      this.owed.push({ line, units: round(units - here), isGone: true });
    }
    this.owed = this.owed.filter((x) => x.units > 0);
    return out;
  }

  /**
   * Goods that went back and units that debit notes named: those of the same
   * worth first, then the others. Both are less what met. Goods that went out
   * at an average price have no line's: for those only what a bill put on them
   * counts.
   */
  private meet(sent: Sent[], open: Owed[], isPosted = true): LineSwap[] {
    for (const s of sent)
      for (const x of open) {
        const its = take(s.its, x.units, (u) =>
          this.isWorth(u, x.line, s.atOwn)
        );
        x.units = round(x.units - total(its));
      }
    const out: LineSwap[] = [];
    for (const s of sent)
      for (const x of open)
        for (const u of take(s.its, x.units, (y) => y.line !== undefined)) {
          x.units = round(x.units - u.units);
          if (!isPosted) continue;
          const swap = this.swap(s, u, x);
          if (swap) out.push(swap);
        }
    return out;
  }

  /**
   * The units of a place that go back for those debit notes named while they
   * were in stock: of its line where there are, else the next to leave.
   */
  private namedAt(place: string, wanted: number, line?: number): Units[] {
    const list = this.at(place).map((u) => ({ ...u }));
    const its: Units[] = [];
    const add = (most: number, such: (u: Units) => boolean) =>
      its.push(...take(list, Math.min(most, round(wanted - total(its))), such));
    for (const x of this.owed)
      if (!x.isGone) add(x.units, (u) => this.isWorth(u, x.line));
    if (line !== undefined) add(wanted, (u) => this.isWorth(u, line));
    add(wanted, (u) => u.line !== undefined);
    return its;
  }

  /** The same, as the stock ledger names them; null if there are too few. */
  notedAt(place: string, wanted: number): UnitsAt[] | null {
    const its = this.namedAt(place, wanted);
    return total(its) < wanted ? null : this.unitsAt(place, its);
  }

  /**
   * Which go back there after those `at` names, as `sendBack` takes them, all
   * counted before any of them left; null if there are too few. `never` is all
   * that no bill was for here, as far as the row has units, so `billed` finds
   * none of those: taking them first is only the lot's own order.
   */
  restAt(
    place: string,
    at: UnitsAt[],
    never: number,
    billed: number
  ): RestAt | null {
    const list = this.at(place).map((u) => ({ ...u }));
    takeOut(
      list,
      at.flatMap((r) => this.inRun(place, r))
    );
    const its = [never, billed].map((n) => takeOpen(list, n));
    if (round(total(its.flat())) < round(never + billed)) return null;
    const [a, b] = its.map((x) => this.unitsAt(place, x));
    return { never: a, billed: b };
  }

  private unitsAt(place: string, its: Units[]): UnitsAt[] {
    return (this.placed(its).stock.get(place)?.runs ?? []).map((r) => ({
      behind: r.behind,
      units: r.units,
      ...(r.back ? { back: r.back } : {}),
    }));
  }

  /** `sent` went back, but should have been units of `to`. */
  private swap(
    s: Sent,
    sent: Units,
    { line: to, isGone }: Owed
  ): LineSwap | null {
    const its = this.nextKept(s, sent.units, (u) => this.isWorth(u, to));
    const units = round(its.reduce((a, u) => a + u.units, 0));
    if (!(units > 0)) return null;
    this.mark(its.map((u) => ({ ...u, line: sent.line! })));
    return {
      from: sent.line!,
      to,
      units,
      atOwn: s.atOwn,
      isGone,
      placed: this.placed(its),
    };
  }

  /** The first `wanted` units that are `such`, of those kept when `s` left. */
  private nextKept(
    s: Sent,
    wanted: number,
    such: (u: Units) => boolean
  ): { from: number; units: number }[] {
    let left = wanted;
    const its: { from: number; units: number }[] = [];
    // The next to leave then; if there were too few, the last that had left.
    for (const [list, last] of [
      [s.there, false],
      [s.away, true],
    ] as const)
      for (const range of list) {
        const pieces = this.kept()
          .filter(such)
          .map((u) => {
            const from = Math.max(u.from, range.from);
            const end = Math.min(u.from + u.units, range.from + range.units);
            return { from: round(from), units: round(end - from) };
          })
          .filter((u) => u.units > 0)
          .sort((a, b) => a.from - b.from);
        for (const p of last ? pieces.reverse() : pieces) {
          const n = Math.min(left, p.units);
          if (!(n > 0)) break;
          left = round(left - n);
          const from = last ? round(p.from + p.units - n) : p.from;
          its.push({ from, units: n });
        }
      }
    return its;
  }

  /** Where those units are now. */
  private placed(its: { from: number; units: number }[]): PlacedBill {
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    const of = (u: Units) =>
      its
        .map((x) => {
          const from = Math.max(x.from, u.from);
          const to = Math.min(x.from + x.units, u.from + u.units);
          return {
            after: round(u.from + u.units - to),
            units: round(to - from),
          };
        })
        .filter((x) => x.units > 0);
    for (const [place, list] of this.stock) {
      const runs: PlacedRun[] = [];
      const passed = new Map<string | undefined, number>();
      for (const u of [...list].reverse()) {
        const behind = passed.get(u.back) ?? 0;
        for (const x of of(u))
          runs.unshift({
            units: x.units,
            billed: x.units,
            behind: round(behind + x.after),
            ...(u.back ? { back: u.back } : {}),
          });
        passed.set(u.back, round(behind + u.units));
      }
      const units = round(runs.reduce((a, r) => a + r.units, 0));
      if (units > 0) out.stock.set(place, { units, runs });
    }
    for (const [place, all] of this.gone)
      for (const { by, its: list } of all) {
        const n = round(list.flatMap(of).reduce((a, x) => a + x.units, 0));
        if (!(n > 0)) continue;
        const at = out.gone.get(place) ?? {
          units: 0,
          outs: new Map<string, number>(),
        };
        at.units = round(at.units + n);
        at.outs.set(by, round((at.outs.get(by) ?? 0) + n));
        out.gone.set(place, at);
      }
    return out;
  }
}

/**
 * What each line of a receipt's first bill has in each place, after `events`;
 * `bill`: where all of them are. Null when it isn't the first bill, or the
 * events don't tell the units. `least`: the currency's smallest amount.
 * `inOrder`: as the event of a bill has it.
 */
export function placesByLine(
  events: UnitEvent[],
  bill: PlacedBill,
  lines: { units: number; price?: number }[],
  least: number,
  inOrder = false
): PlacedBill[] | null {
  const story = new LineStory(() => true, least);
  for (const e of events.filter((x) => x.units > 0)) {
    if (e.kind === 'bill' || e.kind === 'note' || e.kind === 'billedBack')
      return null;
    if (!story.add(e)) return null;
  }
  return story.first(bill, lines, inOrder);
}
