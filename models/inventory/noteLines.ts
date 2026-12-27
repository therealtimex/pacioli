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
import { BillParts, rankOfGone } from './billParts';
import type { BillOn, PlacedBill, PlacedRun, UnitEvent } from './billParts';
import { isAsDelivered, isAtPrice, placesInOrder, unplaced } from './lineUnits';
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
  /** Issue 379: they went back with no bill for them, by their price. */
  isNever?: true;
  /** Issue 379: goods of a debit note that took others for its own. */
  isMet?: true;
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
  /** Issue 355: at the price that it said. */
  atPrice?: boolean;
  /** Then in stock, the next to leave first; and gone, the last first. */
  there: Units[];
  away: Units[];
}

/** Instead of a line in `LineSwap`: units that no bill was for. */
export const NEVER = -1;

/** `units` of `from`'s goods went back, and the note names those of `to`. */
export interface LineSwap {
  from: number;
  to: number;
  /** Issue 355: what units of `NEVER` came in at. */
  fromPrice?: number;
  toPrice?: number;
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

/** The same of a list from its end: the last units of each. */
function takeEnds(
  list: Units[],
  wanted: number,
  such: (u: Units) => boolean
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
    out.push(cut(u, u.units - n, n));
    if (n < u.units) list[i] = cut(u, 0, u.units - n);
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

  /** Issue 355: bills' lines are the same where their goods' prices are. */
  static byItsPrices(least: number): LineStory {
    const own: LineStory = new LineStory(
      (a, b) => own.lineAtPrice(a) === own.lineAtPrice(b),
      least
    );
    return own;
  }

  /** `note`, for a story of `byItsPrices`: its lines by their price. */
  noteAt(lines: { units: number; price: number }[]) {
    const named = lines.flatMap(({ units, price }) => {
      const line = this.ranges.findIndex(
        ([its]) => its && this.isNear(its.from, price)
      );
      return line < 0 ? [] : [{ line, units }];
    });
    if (named.length === lines.length) this.note(named);
  }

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

  /**
   * Issue 358: which `units` at `place` go back for this `price`; no bill was
   * for `without` of those at that price.
   */
  pick(
    place: string,
    units: number,
    price?: string,
    without = 0
  ): UnitsAt[] | null {
    const line = this.lineAt(price);
    this.ownFirst(line);
    const its = this.namedAt(place, units, line, undefined, without);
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
    if (line === undefined) return this.settle();
    const isIts = (u: Units) => this.isWorth(u, line);
    // Issue 379: its line says which they are, not the units that left. First
    // those that a debit note for that line waits for, then as many as no bill
    // was for. Only the rest can be for a note at another price.
    const own = this.owed.filter((x) => this.isSame(x.line, line, true));
    const most = e.isOld
      ? 0
      : Math.min(round(own.reduce((a, x) => a + x.units, 0)), total(sent.its));
    const without = e.isOld ? 0 : e.without ?? 0;
    const held = take(sent.its, round(most + without), isIts);
    held.push(...take(sent.its, round(most + without - total(held))));
    this.settle();
    sent.its.push(...held);
    // For the rest it says which line's they are: those count as gone, whatever
    // went, as far as that line has any left.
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
    if (!(total(held) > 0)) return true;
    this.meetSame([sent], own);
    this.owed = this.owed.filter((x) => x.units > 0);
    const never = take(sent.its, without, isIts);
    sent.its.push(...never.map((u) => ({ ...u, isNever: true as const })));
    return true;
  }

  /**
   * Issue 379: a bill is for `units` of a line that had gone back without one.
   * Now a debit note at another price can have been for them.
   */
  billedSince(line: number, units: number): LineSwap[] {
    for (const s of this.sent) {
      const its = take(
        s.its,
        units,
        (u) => !!u.isNever && this.isWorth(u, line)
      );
      units = round(units - total(its));
      s.its.unshift(...its.map(({ isNever: _, ...u }) => u));
    }
    return this.meetOwed();
  }

  /**
   * Issue 379: a debit note waits beside goods at another price that no bill
   * was for. An older version would have matched them.
   */
  isHeld(): boolean {
    return (
      this.owed.length > 0 &&
      this.sent.some((s) =>
        s.its.some((u) => u.isNever || (s.atPrice && u.line === undefined))
      )
    );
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
          (this.isPriced(e.own?.price)
            ? this.countSent(e, Number(e.own!.price), false)
            : this.passOn(e)) &&
          this.settle()
        );
      case 'billedBack':
        return (
          this.sendBack(
            e.place,
            e.units,
            e.at ?? (e.noted ? 'noted' : e.apart ? 'open' : 'first'),
            e.atOwn
          ) &&
          (!this.isPriced(e.price) ||
            this.countSent(e, Number(e.price), true)) &&
          this.settle()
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
    this.meetSame(this.sent, this.owed);
    this.swaps = [
      ...this.counted,
      ...this.meetOthers(this.sent, this.owed),
      ...this.meetNever(this.sent, this.owed),
    ];
    this.counted = [];
    this.owed = this.owed.filter((x) => x.units > 0);
    const sent = this.sent[this.sent.length - 1];
    if (sent?.atPrice) this.leaveMet(sent);
    return true;
  }

  /** Issue 379: what debit notes took for their own, by its price. */
  private readonly met: { price: number; units: number }[] = [];

  /**
   * As many go back at that price after such a debit note: they are its goods,
   * so the next debit note isn't for them.
   */
  private leaveMet({ its }: Sent) {
    for (const m of this.met) {
      const isIts = (u: Units) =>
        u.line === undefined && !u.isMet && this.isAt(u, m.price);
      const gone = take(its, m.units, isIts);
      m.units = round(m.units - total(gone));
      its.push(...gone.map((u) => ({ ...u, isMet: true as const })));
    }
  }

  /** Issue 355: the last goods return's units that count as others. */
  private counted: LineSwap[] = [];

  /** Whether it says which units they are: the goods came in at several. */
  private isPriced(price?: string): boolean {
    if (price === undefined) return false;
    return new Set(this.came.map((c) => c.price)).size > 1;
  }

  /**
   * Issue 358: goods that went back at the price of another line than their own
   * count as units of that line, as far as it has any left; those that stay
   * count for them. Issue 355: also when a bill was for the one and not for the
   * other. `isBilled`: they count as units that a bill was for.
   */
  private countSent(
    e: UnitEvent & { kind: 'returned' | 'billedBack' },
    price: number,
    isBilled: boolean
  ): boolean {
    if (e.kind === 'returned') this.parts.add(e);
    const sent = this.sent[this.sent.length - 1];
    sent.atPrice = true;
    const such = (u: Units) =>
      this.isNear(u.from, price) && (u.line !== undefined) === isBilled;
    this.counted.push(
      ...this.countAs(sent, [...sent.its], such, Infinity).swaps
    );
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
    this.sentAs(open, () => true);
  }

  /** The units that went back are `open` ones that no bill was for. */
  private sentAs(
    open: { price: number; units: number }[],
    isIts: (u: Units) => boolean
  ): LineSwap[] {
    const such =
      ({ price }: { price: number }) =>
      (u: Units) =>
        this.isAt(u, price) && u.line === undefined;
    const others = this.sent.map((s) => {
      const its = s.its.filter(isIts);
      for (const x of open)
        x.units = round(x.units - total(take(its, x.units, such(x))));
      return its;
    });
    const out: LineSwap[] = [];
    for (const [i, s] of this.sent.entries())
      for (const x of open) {
        const { swaps, units } = this.countAs(s, others[i], such(x), x.units);
        x.units = round(x.units - units);
        out.push(...swaps);
      }
    return out;
  }

  /** Whether `u` came in at `price`: a list's units have one each. */
  private isAt = ({ from }: { from: number }, price: number) =>
    this.came.some(
      (c) => c.price === price && c.from <= from && from < c.from + c.units
    );

  /**
   * Those of `its`, of `s`, that aren't `such`, change places with as many units
   * kept that are, `most` of them.
   */
  private countAs(
    s: Sent,
    its: Units[],
    such: (u: Units) => boolean,
    most: number
  ): { swaps: LineSwap[]; units: number } {
    const swaps: LineSwap[] = [];
    const open = Math.min(most, total(its.filter((u) => !such(u))));
    const kept = this.nextKept(s, open, such);
    for (const k of kept) {
      const others = take(its, k.units, (u) => !such(u));
      let from = k.from;
      for (const u of others) {
        const to = { from, units: u.units, line: k.line };
        swaps.push({
          ...this.lineOf(u, 'from'),
          ...this.lineOf(to, 'to'),
          units: u.units,
          atOwn: s.atOwn,
          isGone: false,
          placed: this.placed([to]),
        });
        this.trade(u, to);
        from = round(from + u.units);
      }
    }
    return { swaps, units: round(kept.reduce((a, k) => a + k.units, 0)) };
  }

  /** What `LineSwap` says of a unit. */
  private lineOf<S extends 'from' | 'to'>(u: Units, side: S) {
    const price = this.came.find(
      (c) => c.from <= u.from && u.from < c.from + c.units
    )?.price;
    return {
      [side]: u.line ?? NEVER,
      ...(u.line === undefined ? { [`${side}Price`]: price } : {}),
    } as Record<S, number>;
  }

  /** Units `a` and on count as those from `b` on, and those as these. */
  private trade(one: Units, other: Units) {
    const { from: a, units } = one;
    const b = other.from;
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
    // What a bill put on them stays with the units.
    this.mark([one, other]);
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

  /**
   * Issue 355: a bill for some of the units only, where they came in at
   * several prices. Each line is for those of its own price that have no bill:
   * the last ones in stock first, as `BillParts` places a bill, then those
   * gone, then those that went back to the supplier. Null where a line has
   * another price, or more units than have that one; and for a first bill for
   * all units, or for all that didn't go back, which `first` has.
   * `posted`: by line and place, the units that a posted bill's rows say.
   */
  byPrice(
    lines: { units: number; price?: number }[],
    posted: Map<number, Map<string, UnitsAt[]>> = new Map()
  ): BillOn[] | null {
    if (new Set(this.came.map((c) => c.price)).size < 2) return null;
    // What has no bill isn't told by price then: the rest go that version's way.
    if (this.isOffPrice) return null;
    this.closeWith(lines);
    const isOpen = (u: Units) => u.line === undefined;
    const received = [...this.stock.keys()];
    const inStock = [...this.stock.values()].map((l) => [...l].reverse());
    const away = [...this.gone]
      .sort(([a], [b]) => rankOfGone(a) - rankOfGone(b))
      .flatMap(([, outs]) => outs.map((x) => x.its));
    const lists = [...inStock, ...away, this.sent.flatMap((s) => s.its)].map(
      (list) => list.filter(isOpen).map((u) => ({ ...u }))
    );
    const open = total(lists.flat());
    const asked = round(lines.reduce((a, l) => a + l.units, 0));
    // A first bill for just those that didn't go back says which did, unless it
    // is for what was delivered.
    const here = round(open - total(lists[lists.length - 1]));
    if (!this.ranges.length && asked >= open) return null;
    if (!this.ranges.length && asked === here && !this.isDelivered(lines))
      return null;
    const own = lines.map((_, n) =>
      [...(posted.get(n) ?? [])].flatMap(([place, runs]) =>
        takeOut(
          lists[received.indexOf(place)] ?? [],
          runs.flatMap((r) => this.inRun(place, r))
        )
      )
    );
    const out: BillOn[] = [];
    for (const [n, { units, price }] of lines.entries()) {
      const such = (u: Units) => this.isNear(u.from, price);
      const its = own[n];
      if (!its.every(such)) return null;
      for (const [i, list] of lists.entries()) {
        // Its rows name all that are in stock.
        if (posted.has(n) && i < received.length) continue;
        const wanted = round(units - total(its));
        its.push(
          ...(i < received.length
            ? takeEnds(list, wanted, such)
            : take(list, wanted, such))
        );
      }
      if (total(its) < units) return null;
      const named = its.map(({ from, units }) => ({ from, units }));
      out.push({ its: named, placed: this.placed(named) });
    }
    return out;
  }

  /**
   * Issue 355: with this bill each unit that came in is billed or went back. So
   * what the bills leave out is what went back, whatever the returns said; not
   * when they are for what was delivered (`isAsDelivered`). Not
   * of units that had a bill then: those wait for their debit note. Nor where
   * an earlier version's bill is on others than its own: what has no bill then
   * doesn't say it.
   */
  closeWith(lines: { units: number; price?: number }[]): LineSwap[] {
    if (!this.ranges.length || !this.isPriced('')) return [];
    if (this.isOffPrice) return [];
    if (this.sent.some((s) => !s.atOwn) || this.owed.length) return [];
    const open = [...new Set(this.came.map((c) => c.price))].map((price) => ({
      price,
      units: total(
        this.lists()
          .flat()
          .filter((u) => u.line === undefined && this.isAt(u, price))
      ),
    }));
    for (const { units, price } of lines) {
      const own = this.came.find((c) =>
        isAtPrice(c.price, price ?? NaN, c.units, this.least)
      );
      const its = open.find((x) => x.price === own?.price);
      if (!its || its.units < units) return [];
      its.units = round(its.units - units);
    }
    const rest = round(open.reduce((a, x) => a + x.units, 0));
    const never = (u: Units) => u.line === undefined;
    const all = this.sent.flatMap((s) => s.its);
    const isIt = rest && rest === total(all.filter(never));
    return isIt && !this.isDelivered(lines) ? this.sentAs(open, never) : [];
  }

  /** `isAsDelivered` for these lines of a bill and the bills before it. */
  private isDelivered(lines: { units: number; price?: number }[]): boolean {
    if (this.sent.some((s) => !s.atPrice || !s.atOwn)) return false;
    const sent = this.sent.flatMap((s) => s.its);
    const isOpen = (u: Units) => u.line === undefined;
    const its = [...new Set(this.came.map((c) => c.price))].map((price) => {
      const all = this.came.filter((c) => c.price === price);
      const at = (list: Units[]) =>
        total(list.filter((u) => isOpen(u) && this.isAt(u, price)));
      return {
        price,
        came: round(all.reduce((a, c) => a + c.units, 0)),
        left: at(this.lists().flat()),
        back: at(sent),
      };
    });
    for (const { units, price } of lines) {
      const own = this.came.find((c) =>
        isAtPrice(c.price, price ?? NaN, c.units, this.least)
      );
      const x = its.find((i) => i.price === own?.price);
      if (!x) return false;
      x.left = round(x.left - units);
    }
    return isAsDelivered(its);
  }

  /**
   * A bill of an earlier version is on units that came in at another of the
   * receipt's prices than its line has.
   */
  private isOffPrice = false;

  /** Its lines' units, as billInParts.ts places them. */
  private bill(e: UnitEvent & { kind: 'bill' }): boolean {
    const each: { units: number; price?: number }[] = e.lines ?? [
      { units: askedOf(e) },
    ];
    // Some are for goods that had gone back. While a debit note is open they
    // may be for the goods it named, which have their line.
    const isLess = askedOf(e) - e.units > 1e-6;
    const isMet = this.owed.length > 0 && !!e.hasMoved;
    if (isLess && this.owed.length && !isMet) return false;
    return this.place(e, each);
  }

  /** Issue 379: what waits meets goods that had gone back and are billed now. */
  private meetOwed(): LineSwap[] {
    const out = this.meetOthers(this.sent, this.owed);
    this.owed = this.owed.filter((x) => x.units > 0);
    return out;
  }

  /** Issue 379: units of debit notes whose goods haven't gone back. */
  waiting(): number {
    return round(this.owed.reduce((a, x) => a + x.units, 0));
  }

  /**
   * Issue 379: the last bill, posted, moved what the waiting notes differ by.
   * After its units are checked: the notes change which are whose.
   */
  meetBilled(each: { units: number; price: number }[]) {
    const first = round(this.ranges.length - each.length);
    this.billGone(
      each.map((l, i) => {
        const isIts = (u: Units) => u.line === first + i;
        const all = this.lists().flat();
        return { ...l, units: round(l.units - total(all.filter(isIts))) };
      }),
      first
    );
  }

  /**
   * Issue 379: a bill, its lines `first` and on, for `units` that went back
   * without one. A debit note at another price can have been for them.
   */
  private billGone(
    lines: { units: number; price?: number }[],
    first: number
  ): LineSwap[] {
    for (const [i, { units, price }] of lines.entries()) {
      let left = units;
      for (const s of this.sent) {
        const its = take(
          s.its,
          left,
          (u) => u.line === undefined && this.isNear(u.from, price)
        );
        left = round(left - total(its));
        s.its.push(...its.map((u) => ({ ...u, line: first + i })));
      }
    }
    return this.meetOwed();
  }

  /** The same for a bill that is being posted: `first` is its first line. */
  billedSoon(
    lines: { units: number; price: number }[],
    first: number
  ): LineSwap[] {
    if (!this.owed.length || !this.isPriced('')) return [];
    const isOpen = (u: Units) => u.line === undefined;
    const here = this.kept()
      .filter(isOpen)
      .map((u) => ({ ...u }));
    const its = lines.map(({ units, price }) => {
      const own = take(here, units, (u) => this.isNear(u.from, price));
      return { price, units: round(units - total(own)) };
    });
    return its.some((l) => l.units > 0) ? this.billGone(its, first) : [];
  }

  private place(
    e: UnitEvent & { kind: 'bill' },
    each: { units: number; price?: number }[]
  ): boolean {
    const lines = each.map((l) => l.units);
    if (e.on) {
      // Issue 355: it says which.
      this.closeWith(each);
      this.parts.add(e);
      const first = this.ranges.length;
      this.mark(
        e.on.flatMap((x, i) => x.its.map((u) => ({ ...u, line: first + i })))
      );
      this.ranges.push(...e.on.map((x) => x.its.map((u) => ({ ...u }))));
      return true;
    }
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
    const at = e.each ?? each;
    this.isOffPrice ||= as.some((u) => {
      const price = at[u.line - first]?.price;
      const isIts = this.came.some((c) => this.isNear(c.from, price));
      return isIts && !this.isNear(u.from, price);
    });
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
  private mark(as: { from: number; units: number; line?: number }[]) {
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
    isPosted = true,
    /** A bill that closes the receipt: those that no bill was for, too. */
    isAll = false
  ): LineSwap[] {
    const open = named.map((x) => ({ ...x, isGone: false }));
    this.meetSame(this.sent, open);
    const isFirst = this.isAnyOpen();
    const out = isFirst ? this.neverNamed(open) : [];
    out.push(...this.meetOthers(this.sent, open, isPosted, isAll));
    if (!isFirst) out.push(...this.neverNamed(open));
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

  /** Issue 355: whether goods went back at their price that no bill was for. */
  hasNever(): boolean {
    return this.sent.some(
      (s) => s.atPrice && s.its.some((u) => u.line === undefined)
    );
  }

  /**
   * Issue 355: whether goods that didn't go back have no bill yet. If not, the
   * bills have told which goods went back without one; a note is rather for
   * others that did.
   */
  private isAnyOpen(): boolean {
    return this.kept().some((u) => u.line === undefined);
  }

  /**
   * Issue 355: goods that no bill was for, it seemed: a note names them. Of its
   * units, those neither here nor gone back with a bill were gone when it
   * posted: it took what the bill had put on them off already.
   */
  private neverNamed(
    open: { line: number; units: number; noted?: number }[]
  ): LineSwap[] {
    const billed = this.sent
      .flatMap((s) => s.its)
      .filter((u) => u.line !== undefined);
    let back = total(billed);
    let gone = open.reduce(
      (a, { units, noted = units }) => a + units - noted,
      -back
    );
    const its = [...open].reverse().map((x) => {
      const units = round(Math.max(0, Math.min(x.units, gone)));
      gone = round(gone - units);
      const { line } = x;
      return [
        { line, units: round(x.units - units), isGone: false },
        { line, units, isGone: true },
      ];
    });
    const out = this.meetNever(this.sent, its.reverse().flat());
    for (const [i, x] of open.entries()) {
      const [kept, away] = its[i];
      const now = round(kept.units + away.units);
      const here = round(x.units - now);
      const { noted = x.units } = x;
      const wasBack = Math.min(here, back);
      back = round(back - wasBack);
      x.noted = round(Math.max(0, noted - (here - wasBack)));
      x.units = now;
    }
    return out;
  }

  /**
   * Goods that went back and units that debit notes named: those of the same
   * worth first, then the others. Both are less what met.
   */
  private meet(sent: Sent[], open: Owed[]): LineSwap[] {
    this.meetSame(sent, open);
    return this.meetOthers(sent, open);
  }

  /**
   * Goods that went out at an average price have no line's: for those only what
   * a bill put on them counts.
   */
  private meetSame(sent: Sent[], open: Owed[]) {
    // Those that say their price come first: the older ones fit any.
    for (const s of [
      ...sent.filter((x) => x.atOwn),
      ...sent.filter((x) => !x.atOwn),
    ])
      for (const x of open) {
        const its = take(s.its, x.units, (u) =>
          this.isWorth(u, x.line, s.atOwn)
        );
        x.units = round(x.units - total(its));
      }
  }

  private meetOthers(
    sent: Sent[],
    open: Owed[],
    isPosted = true,
    isAll = false
  ): LineSwap[] {
    const out: LineSwap[] = [];
    const isTold = (u: Units) => u.line !== undefined && (isAll || !u.isNever);
    for (const s of sent)
      for (const x of open)
        for (const u of take(s.its, x.units, isTold)) {
          x.units = round(x.units - u.units);
          if (!isPosted) continue;
          const swap = this.swap(s, u, x);
          if (swap) out.push(swap);
        }
    return out;
  }

  /**
   * Of its own price only: a note at another is for goods that a bill was for,
   * here or to go back. A bill that closes the receipt says it (`closeWith`).
   */
  private meetNever(sent: Sent[], open: Owed[]): LineSwap[] {
    const out: LineSwap[] = [];
    for (const s of sent.filter((x) => x.atPrice))
      for (const x of open) {
        const at = this.lineAtPrice(x.line);
        const its = s.its.filter(
          (u) =>
            u.line === undefined &&
            !u.isMet &&
            at !== undefined &&
            this.isAt(u, at)
        );
        const such = (u: Units) => !u.isMet && this.isWorth(u, x.line);
        const { swaps, units } = this.countAs(s, its, such, x.units);
        // They count as units of its line now, and that it has named.
        take(s.its, units, such);
        x.units = round(x.units - units);
        if (units > 0) this.met.push({ price: at!, units });
        for (const w of swaps) out.push({ ...w, to: x.line, isGone: x.isGone });
      }
    return out;
  }

  /** At which price the units of a bill's line came in. */
  private lineAtPrice(line: number): number | undefined {
    const [its] = this.ranges[line] ?? [];
    return (
      its &&
      this.came.find((c) => c.from <= its.from && its.from < c.from + c.units)
    )?.price;
  }

  /**
   * The units of a place that go back for those debit notes named while they
   * were in stock: of its line where there are, else the next to leave.
   */
  private namedAt(
    place: string,
    wanted: number,
    line?: number,
    price?: number,
    /** Issue 379: so many aren't those of a debit note at another price. */
    without = 0
  ): Units[] {
    const list = this.at(place).map((u) => ({ ...u }));
    const its: Units[] = [];
    const add = (most: number, such: (u: Units) => boolean) =>
      its.push(...take(list, Math.min(most, round(wanted - total(its))), such));
    // Issue 379: those of its own price first.
    const isOwn = (x: Owed) =>
      price !== undefined &&
      isAtPrice(this.lineAtPrice(x.line) ?? NaN, price, wanted, this.least);
    const owed = [
      ...this.owed.filter(isOwn),
      ...this.owed.filter((x) => !isOwn(x)),
    ];
    for (const x of owed)
      if (!x.isGone) {
        const isIts = line === undefined || this.isSame(x.line, line, true);
        const most = isIts ? wanted : round(wanted - total(its) - without);
        add(Math.min(x.units, most), (u) => this.isWorth(u, x.line));
      }
    if (line !== undefined) add(wanted, (u) => this.isWorth(u, line));
    if (price !== undefined) add(wanted, (u) => this.isNear(u.from, price));
    add(wanted, (u) => u.line !== undefined);
    return its;
  }

  /**
   * Issue 379: of `units` that go back at `price`, how many can be those of
   * waiting debit notes. The notes for that price come first, then units that
   * no bill was for; only the rest can be for notes at another price.
   */
  notedOf(price: number, units: number): number {
    if (!this.isPriced('')) return units;
    const isIts = (u: Units) => this.isNear(u.from, price);
    const own = total(
      this.owed
        .filter((x) =>
          isAtPrice(this.lineAtPrice(x.line) ?? NaN, price, units, this.least)
        )
        .map((x) => ({ from: 0, units: x.units }))
    );
    const without = total(
      this.kept().filter((u) => u.line === undefined && isIts(u))
    );
    const first = Math.min(units, own);
    return round(first + Math.max(0, units - first - without));
  }

  /**
   * Issue 379: of `noted` units that debit notes named and the ledger has not
   * seen go back, those that no note waits for any more: it took goods that had
   * left before it for its own, at its own price without a bill, or billed since.
   */
  metOf(noted: number): number {
    return Math.max(0, round(noted - this.waiting()));
  }

  /**
   * The same, as the stock ledger names them; null if there are too few.
   * `price`: of the goods return's line, where it tells (issue 355).
   */
  notedAt(place: string, wanted: number, price?: number): UnitsAt[] | null {
    const its = this.namedAt(place, wanted, undefined, price);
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

  /**
   * Issue 355: which units at `place` go back for the price of their own line,
   * after those `at` names: as many as were never billed first, wherever those
   * are now. Where they aren't here, others go, and count as them (`countSent`).
   * Null where none has that price.
   */
  atPrice(
    place: string,
    at: UnitsAt[],
    price: number,
    units: number
  ): RestAt | null {
    if (!this.isPriced('')) return null;
    // Debit notes named all of them.
    if (!(units > 0)) return { never: [], billed: [] };
    const list = this.at(place).map((u) => ({ ...u }));
    const noted = takeOut(
      list,
      at.flatMap((r) => this.inRun(place, r))
    );
    const isIts = (u: Units) => this.isNear(u.from, price);
    const isOpen = (u: Units) => u.line === undefined;
    const all = this.kept().map((u) => ({ ...u }));
    takeOut(all, noted);
    const its = all.filter(isIts);
    const n = Math.min(units, total(its.filter(isOpen)));
    const more = Math.min(
      round(units - n),
      total(its.filter((u) => !isOpen(u)))
    );
    if (!(n + more > 0)) return null;
    const never = take(list, n, (u) => isIts(u) && isOpen(u));
    const billed = take(list, more, (u) => isIts(u) && !isOpen(u));
    for (const [own, wanted] of [
      [never, n],
      [billed, more],
    ] as const)
      for (const such of [isIts, () => true])
        own.push(...take(list, round(wanted - total(own)), such));
    // More than came in at its price: they go as what they are.
    const others = round(units - n - more);
    never.push(...take(list, others, isOpen));
    billed.push(...take(list, round(others - total(never) + n), () => true));
    if (round(total(never) + total(billed)) < units) return null;
    return {
      never: this.unitsAt(place, never),
      billed: this.unitsAt(place, billed),
    };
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
  ): Units[] {
    let left = wanted;
    const its: Units[] = [];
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
            return {
              from: round(from),
              units: round(end - from),
              line: u.line,
            };
          })
          .filter((u) => u.units > 0)
          .sort((a, b) => a.from - b.from);
        for (const p of last ? pieces.reverse() : pieces) {
          const n = Math.min(left, p.units);
          if (!(n > 0)) break;
          left = round(left - n);
          const from = last ? round(p.from + p.units - n) : p.from;
          its.push({ from, units: n, line: p.line });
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

/** Issue 355: LineStory.byPrice after `events`; null when they don't tell. */
export function unitsByPrice(
  events: UnitEvent[],
  lines: { units: number; price?: number }[],
  least: number
): BillOn[] | null {
  const story = LineStory.byItsPrices(least);
  for (const e of events) {
    if (!story.add(e)) return null;
    if (e.kind === 'note' && e.each) story.noteAt(e.each);
  }
  return story.byPrice(lines);
}
