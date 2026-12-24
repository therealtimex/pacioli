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
import { placesByLine, unplaced } from './lineUnits';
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
  private next = 0;
  private readonly before: UnitEvent[] = [];
  private readonly parts = new BillParts('FIFO');

  /**
   * `isSame`: whether units of two lines are worth the same. Without `byPrice`
   * only by what a bill put on them.
   */
  constructor(
    private readonly isSame: (a: number, b: number, byPrice: boolean) => boolean
  ) {}

  /** False when it can't be told which units `e` is for. */
  add(e: UnitEvent): boolean {
    this.swaps = [];
    if (!((e.kind === 'bill' ? askedOf(e) : e.units) > 0)) return true;
    const isTold = this.tell(e);
    if (e.kind !== 'bill' && e.kind !== 'returned') this.parts.add(e);
    this.before.push(e);
    return isTold;
  }

  private tell(e: UnitEvent): boolean {
    switch (e.kind) {
      case 'in':
        this.at(e.place).push({ from: this.next, units: e.units });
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
            e.apart ? 'open' : 'first',
            e.atOwn
          ) &&
          this.passOn(e) &&
          this.settle()
        );
      case 'billedBack':
        return (
          this.sendBack(
            e.place,
            e.units,
            e.noted ? e.at ?? 'noted' : e.apart ? 'open' : 'first',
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

  /** What went back now is what debit notes before it have named. */
  private settle(): boolean {
    this.swaps = this.meet(this.sent, this.owed);
    this.owed = this.owed.filter((x) => x.units > 0);
    return true;
  }

  /** Its lines' units, as billInParts.ts places them. */
  private bill(e: UnitEvent & { kind: 'bill' }): boolean {
    const lines = e.lines?.map((l) => l.units) ?? [askedOf(e)];
    // Some are for goods that had gone back. While a debit note is open they
    // may be for the goods it named, which have their line.
    const isLess = askedOf(e) - e.units > 1e-6;
    if (isLess && this.owed.length) return false;
    const its = this.placesOf(e, lines);
    if (!its) return false;
    const first = this.ranges.length;
    const as = this.unitsIn(
      its,
      lines.map((units, i) => ({ units, line: first + i }))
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
    lines: { units: number; line: number }[]
  ): Named[] | null {
    const as: Named[] = [];
    // Units gone are told by their number, by line in the order they came in.
    const gone = new Map<string, { its: Units[]; by: [number, number][] }>();
    const add = (key: string, its: Units[], line: number, n: number) => {
      const pool = gone.get(key) ?? { its, by: [] };
      pool.by.push([line, n]);
      gone.set(key, pool);
    };
    for (const [i, { line, units: all }] of lines.entries()) {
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
          add(JSON.stringify([place, by]), its, line, n);
        }
      if (left > 0)
        add(
          '',
          this.sent.flatMap((s) => s.its),
          line,
          left
        );
    }
    for (const { its, by } of gone.values()) {
      const wanted = round(by.reduce((a, [, n]) => a + n, 0));
      const mine = take([...its], wanted, (u) => u.line === undefined).sort(
        (a, b) => a.from - b.from
      );
      if (total(mine) < wanted) return null;
      for (const [line, n] of by)
        as.push(...take(mine, n).map((u) => ({ ...u, line })));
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
    lines: number[]
  ): PlacedBill[] | null {
    if (!this.ranges.length && lines.length > 1) {
      const units = round(lines.reduce((a, n) => a + n, 0));
      const all = this.parts.add({ ...e, units });
      return all && placesByLine(this.before, all, lines);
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
    for (const { line, units, noted = units } of open) {
      const here = Math.min(units, noted);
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
  private namedAt(place: string, wanted: number): Units[] {
    const list = this.at(place).map((u) => ({ ...u }));
    const its: Units[] = [];
    const add = (most: number, such: (u: Units) => boolean) =>
      its.push(...take(list, Math.min(most, round(wanted - total(its))), such));
    for (const x of this.owed)
      if (!x.isGone) add(x.units, (u) => this.isWorth(u, x.line));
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
   * counted before any of them left; null if there are too few.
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
    let left = sent.units;
    const its: { from: number; units: number; line: number }[] = [];
    // The next to leave then; if there were too few, the last that had left.
    for (const [list, last] of [
      [s.there, false],
      [s.away, true],
    ] as const)
      for (const range of list) {
        const pieces = this.kept()
          .filter((u) => this.isWorth(u, to))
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
          its.push({ from, units: n, line: sent.line! });
        }
      }
    const units = round(sent.units - left);
    if (!(units > 0)) return null;
    this.mark(its);
    return {
      from: sent.line!,
      to,
      units,
      atOwn: s.atOwn,
      isGone,
      placed: this.placed(its),
    };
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
