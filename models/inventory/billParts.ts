/**
 * Issue 346: which of a receipt's units each of its bills is for, when the
 * supplier bills one delivery in parts. Units only, no money and no database:
 * who asks gives it what happened to the receipt's units of one item (and
 * batch), in the order it was posted.
 *
 * The rule (agreed with finance-architect and core-dev): a new bill brings
 * each place to where one bill for all units billed so far, posted now, would
 * have it: over the receipt's lines in their order, on the units still there;
 * for the others on moved units, then on what was issued, then on goods made,
 * the rest on what was sold (as receiptDiscountParts and shareGone do). A place
 * is the stock at a location, or an account the goods went to. A place that already has more than that keeps it and gets nothing; the
 * others get less, in proportion, so that all units of the bill are placed.
 * No place ever has more than its units, so once all are billed each has
 * exactly them, whatever came between the bills.
 *
 * Units that no bill was for may go back to the supplier with a part of a bill
 * on them (at average cost every unit has one). It is for units that stay, so
 * it goes to their places by the same rule.
 *
 * A debit note takes a bill off units again (issue 348).
 */

import type { UnitsAt } from './valuation';

/**
 * What happened to units of one receipt, in the order it was posted. `day`: the
 * document's own; without it, as if none came before another by its date.
 */
export type UnitEvent = {
  day?: string;
  /**
   * Issue 355, at average cost: units kept whose bill was for others. Issue
   * 371: or whose bill was for units that a debit note took off it and that
   * went back with this, where the note itself changed nothing on the goods.
   */
  freed?: number;
} & (
  | /** `price`: of each, as it came in. */
  { kind: 'in'; place: string; units: number; price?: number }
  /** Sold, issued or used: `to` is the account, or the goods made of them. */
  | { kind: 'out'; place: string; units: number; to: string; by?: string }
  /** To another location: `to` is a new lot there, of this move only. */
  | { kind: 'move'; place: string; units: number; to: string }
  /** A customer brings units back: `from` as in `out`. */
  | {
      kind: 'back';
      place: string;
      units: number;
      from: string;
      by?: string;
      /** The document that brings them back. */
      with?: string;
    }
  /**
   * Back to the supplier: units that no bill was for. `apart`: those without a
   * part of a bill first, not simply the lot's first. `old`: before issue 346
   * what they carried of a bill went off with them, onto goods received, not
   * yet invoiced; at average cost it stayed on the goods there.
   */
  | {
      kind: 'returned';
      place: string;
      units: number;
      apart?: boolean;
      old?: boolean;
      /** The return's name. */
      of?: string;
      /** At the units' own worth, not at the receipt's average price. */
      atOwn?: boolean;
      /** Issue 358: which units they were, and the price they went for. */
      own?: { at: UnitsAt[]; price?: string };
      /** What they left the stock at, together. */
      cost?: number;
      /** Issue 379: how many of that price had no bill, at most. */
      without?: number;
      /** Issue 379: matched as an earlier version posted it. */
      isOld?: boolean;
    }
  /**
   * Back to the supplier: units that a bill was for, with their part of it.
   * `noted`: a debit note took them off it while they were here (issue 323),
   * so they go first, each with a whole unit's part.
   */
  | {
      kind: 'billedBack';
      place: string;
      units: number;
      apart?: boolean;
      noted?: boolean;
      /** The return's name. */
      of?: string;
      /** Issue 337: which units of the lot those were. */
      at?: { units: number; behind: number; back?: string }[];
      atOwn?: boolean;
      /** Issue 355: told by the price of the return's line, and that. */
      byLine?: boolean;
      price?: string;
      /** Issue 371: of `noted` ones, the price of the return's line. */
      linePrice?: string;
      /**
       * Issue 404, on the last of a return: it has a stock entry of its own,
       * which settles with the goods gone at `from` what the stock is short of
       * after all its lines. `units`: how many units' part of a bill that is.
       * `all`: nothing is left there, so it settles what earlier ones left, too.
       */
      settled?: { units: number; from: string; all?: true };
    }
  /**
   * `of`: the bill's name. `again`: of its units, those that a debit note took
   * off after they had gone. `lines`: its lines for them, when it has several.
   * `asked`: all units it is for, where some are for goods that had gone back.
   */
  | {
      kind: 'bill';
      units: number;
      of?: string;
      again?: number;
      asked?: number;
      /** `price`: in the company's currency (issue 358). */
      lines?: { row: string; units: number; price?: number }[];
      /**
       * Issue 358: posted before it, with units for its lines in the order they
       * are written, whatever their price (`markAsPlaced` tells).
       */
      inOrder?: boolean;
      /**
       * Issue 379: some were for goods that had gone back, and it moved what a
       * waiting debit note at another price differs by.
       */
      hasMoved?: boolean;
      /** All its lines for them, also when it is one. */
      each?: { row: string; units: number; price?: number }[];
      /**
       * Issue 355: by line, which units it is for: those that came in at the
       * line's price (LineStory.byPrice). Without: as `place` has them.
       */
      on?: BillOn[];
      /**
       * Issue 355, at average cost: for some of goods at several prices. Each
       * unit without a bill has the same of it, here or gone: the next bill's
       * VAT per unit is another, so where this one goes doesn't come out later.
       */
      isEven?: boolean;
    }
  /**
   * Issue 348: a debit note for units that are gone. `posted`: of a posted
   * one, how many it took off each account, and off goods made. Units still in
   * stock keep their part until they go back (issue 323): no event.
   */
  | {
      kind: 'note';
      /** Issue 355: its lines for them, by price. */
      each?: { units: number; price: number }[];
      units: number;
      of?: string;
      posted?: { issued: Map<string, number>; made: number };
    }
);

/** Units next to each other in a lot, each `billed` (0 to 1) of a unit. */
interface Run {
  units: number;
  billed: number;
  /** First in, first out: of `billed`, by the day of the bill. */
  by?: { day: string; billed: number }[];
  /** A customer brought them back: the document. */
  back?: string;
}

/** Units next to each other in a lot that a bill is for. */
export interface PlacedRun {
  units: number;
  /** Of them, what the bill is for: less where they are billed in part. */
  billed: number;
  /**
   * Units of the lot behind them. Those that customers brought back are
   * counted apart, by the document (`back`) that did: they may come in later
   * than the bill's day.
   */
  behind: number;
  back?: string;
}

/** Units one document took, and how many of them, together, are billed. */
interface Out {
  /** Which outflow it is, of all in the order they were added. */
  nr: number;
  by: string;
  units: number;
  billed: number;
}

export interface PlacedBill {
  /** Per location: how many units, and first in, first out, which. */
  stock: Map<string, { units: number; runs: PlacedRun[] }>;
  /** Per account, or goods made; and of which outflow (`by`). */
  gone: Map<string, { units: number; outs: Map<string, number> }>;
}

/** Of a bill's line: its units as they came in, and where those are. */
export interface BillOn {
  its: { from: number; units: number }[];
  placed: PlacedBill;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const isWhole = (n: number) => Math.abs(n - Math.round(n)) < 1e-6;
const total = (list: Iterable<number>) => {
  let sum = 0;
  for (const n of list) sum += n;
  return round(sum);
};

/** Units sold, or gone where nothing else is known. */
export const SOLD = 'sold';
const MADE = '["made"';
/** Units used in a production. */
export const madePlace = (movement: string) =>
  `${MADE},${JSON.stringify(movement)}]`;
const rankOf = (p: { place: string; inStock: boolean }) =>
  p.inStock ? 0 : p.place === SOLD ? 3 : p.place.startsWith(MADE) ? 2 : 1;

/** Units gone, in the order a bill goes to them. */
export const rankOfGone = (place: string) => rankOf({ place, inStock: false });

/** At average cost all goods at one location have one cost, whatever lot. */
export const locationOf = (place: string) =>
  place.startsWith('["stock"')
    ? String((JSON.parse(place) as string[])[1])
    : place;

/** Its units per place, in stock and gone. */
const unitsOf = (x: PlacedBill) => [
  ...[...x.stock.values()].map((s) => s.units),
  ...[...x.gone.values()].map((g) => g.units),
];

/** `runs` once those of `gone` have left the lot: fewer are behind them. */
export const withoutThose = (runs: UnitsAt[], gone: UnitsAt[]): UnitsAt[] =>
  runs.map((r) => ({
    ...r,
    behind: round(
      r.behind -
        total(
          gone
            .filter((g) => g.back === r.back && g.behind < r.behind)
            .map((g) => g.units)
        )
    ),
  }));

export class BillParts {
  /** Every unit costs the same: a bill is spread over the units there. */
  private readonly average: boolean;
  private stock = new Map<string, Run[]>();
  private gone = new Map<string, Out[]>();
  /** Units the receipt brought to each place, less those sent back. */
  private received = new Map<string, number>();
  /** Units that the bills so far are for. */
  billed = 0;
  /** A posted note took more off goods sold than any bill had put there. */
  unsure = false;
  /** At average cost: what each document changed at a location, by its day. */
  private changes: {
    day: string;
    location: string;
    units: number;
    billed: number;
  }[] = [];
  private day = '';
  /**
   * At average cost, by return and place: what it left that place short of, on
   * no units. A return without a stock entry of its own (issue 404) never
   * settles it, so nobody else may.
   */
  private short = new Map<string, number>();
  private back = '';
  private outs = 0;
  /** First in, first out, per location: billed, on no units there. */
  private waiting = new Map<string, { day: string; billed: number }[]>();

  constructor(method: 'FIFO' | 'MovingAverage') {
    this.average = method === 'MovingAverage';
  }

  /** What happened, one after another; what was placed, in that order. */
  static of(
    method: 'FIFO' | 'MovingAverage',
    events: UnitEvent[]
  ): { parts: BillParts; bills: PlacedBill[] } {
    const parts = new BillParts(method);
    const bills: PlacedBill[] = [];
    for (const e of events) {
      const placed = parts.add(e);
      if (placed) bills.push(placed);
    }
    return { parts, bills };
  }

  add(e: UnitEvent): PlacedBill | null {
    if (e.freed && this.average) this.free(e.freed);
    this.back =
      e.kind === 'billedBack' || e.kind === 'returned' ? e.of ?? '' : '';
    const placed = e.units > 0 ? this.addUnits(e) : null;
    if (e.kind === 'billedBack' && e.settled) this.settle(e.place, e.settled);
    return placed;
  }

  private addUnits(e: UnitEvent): PlacedBill | null {
    this.day = e.day ?? '9999-12-31';
    switch (e.kind) {
      case 'in':
        this.addReceived(e.place, e.units);
        this.put(e.place, [{ units: e.units, billed: 0 }]);
        return null;
      case 'move':
        // What one document moves is one lot there, at one cost.
        this.put(
          e.to,
          this.take(e.place, e.units).map((r) => ({ ...r, back: undefined })),
          true
        );
        return null;
      case 'returned': {
        this.addReceived(e.place, -e.units);
        if (e.own && !this.average) {
          this.takeNoted(e.place, e.units, e.own.at);
          return null;
        }
        const took = this.take(e.place, e.units, e.apart);
        const carried = total(took.map((r) => r.units * r.billed));
        // They go at the receipt's price: what is short stays with the others.
        if (carried < 0) this.putBack(e.place, carried);
        if (!(carried > 0)) return null;
        if (!e.old) return this.place(carried);
        if (this.average) this.putBack(e.place, carried);
        return null;
      }
      case 'billedBack':
        this.addReceived(e.place, -e.units);
        // Issue 355: at average cost, too, with a whole unit's part each.
        if (e.byLine && this.average) this.takeWhole(e.place, e.units);
        else if (e.noted || e.at) this.takeNoted(e.place, e.units, e.at);
        else this.take(e.place, e.units, e.apart);
        this.billed = round(Math.max(0, this.billed - e.units));
        return null;
      case 'out': {
        const took = this.take(e.place, e.units);
        this.gone.set(e.to, [
          ...(this.gone.get(e.to) ?? []),
          {
            nr: this.outs++,
            by: e.by ?? '',
            units: total(took.map((r) => r.units)),
            billed: total(took.map((r) => r.units * r.billed)),
          },
        ]);
        return null;
      }
      case 'back': {
        // At what is on the units of its own sale now (issue 312).
        const at = this.outOf(e);
        if (!at) return null;
        const units = Math.min(e.units, at.units);
        const each = at.billed / at.units;
        at.units = round(at.units - units);
        at.billed = round(at.billed - each * units);
        this.put(e.place, [{ units, billed: each, back: e.with }]);
        return null;
      }
      case 'bill':
        return e.on ? this.billOn(e.on) : this.bill(e.units, e.isEven);
      case 'note':
        return this.unbill(e.units, e.posted);
    }
  }

  /** Of the units kept, wherever they are, `units` have no bill any more. */
  private free(units: number) {
    this.unmark(units);
    this.billed = round(Math.max(0, this.billed - units));
  }

  private unmark(units: number) {
    const runs = [...this.stock.values()].flat();
    const outs = [...this.gone.values()].flat();
    const all = total([
      ...runs.map((r) => r.units * r.billed),
      ...outs.map((x) => x.billed),
    ]);
    if (!(all > 0)) return;
    const share = Math.max(0, 1 - units / all);
    for (const r of runs) r.billed = round(r.billed * share);
    for (const x of outs) x.billed = round(x.billed * share);
  }

  /** The outflow whose units a customer brings back, and how many it has. */
  outOf(e: UnitEvent & { kind: 'back' }): Out | undefined {
    return this.gone
      .get(e.from)
      ?.find((x) => x.units > 0 && (!e.by || x.by === e.by));
  }

  /**
   * Issue 426, at average cost: the `there` units in stock at `location`, by
   * lot, and all of the outflows that `isIts` tells. Changes nothing here.
   */
  allAt(
    location: string | null,
    there: number,
    isIts: (nr: number) => boolean
  ): PlacedBill {
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    // Goods that went back are off their receipt's lot, also where only moved
    // ones were left.
    const lots = total(
      [...this.stock].map(([place, runs]) =>
        locationOf(place) === location ? total(runs.map((r) => r.units)) : 0
      )
    );
    for (const [place, runs] of this.stock) {
      const its = total(runs.map((r) => r.units));
      const units = lots > 0 ? round((its * there) / lots) : 0;
      if (units > 0 && locationOf(place) === location)
        out.stock.set(place, {
          units,
          runs: [{ units, billed: units, behind: 0 }],
        });
    }
    const places = [...this.gone.keys()].sort(
      (a, b) => rankOfGone(a) - rankOfGone(b)
    );
    for (const place of places) {
      const outs = new Map<string, number>();
      for (const { nr, by, units } of this.gone.get(place)!)
        if (units > 0 && isIts(nr))
          outs.set(by, round((outs.get(by) ?? 0) + units));
      const units = total(outs.values());
      if (units > 0) out.gone.set(place, { units, outs });
    }
    return out;
  }

  /** Units in a lot at a place. */
  unitsAt(place: string): number {
    return total((this.stock.get(place) ?? []).map((r) => r.units));
  }

  /** Units in stock and gone, and how many of them a bill is for. */
  places(): {
    place: string;
    inStock: boolean;
    units: number;
    billed: number;
  }[] {
    const waiting = new Map(this.waiting);
    const waits = (place: string) => {
      const all = waiting.get(locationOf(place)) ?? [];
      waiting.delete(locationOf(place));
      return total(all.map((x) => x.billed));
    };
    return [
      ...[...this.stock].map(([place, runs]) => {
        const units = total(runs.map((r) => r.units));
        const billed = total(runs.map((r) => r.units * r.billed));
        return {
          place,
          inStock: true,
          units,
          billed: round(billed + waits(place)),
        };
      }),
      ...[...this.gone].map(([place, outs]) => ({
        place,
        inStock: false,
        units: total(outs.map((x) => x.units)),
        billed: total(outs.map((x) => x.billed)),
      })),
    ];
  }

  private addReceived(place: string, units: number) {
    this.received.set(
      place,
      round(Math.max(0, (this.received.get(place) ?? 0) + units))
    );
  }

  private put(place: string, runs: Run[], oneLot = this.average) {
    const last = runs[runs.length - 1];
    if (last) last.billed += this.takeWaiting(place) / last.units;
    const all = [...(this.stock.get(place) ?? []), ...runs];
    this.stock.set(place, all);
    this.change(
      place,
      total(runs.map((r) => r.units)),
      total(runs.map((r) => r.units * r.billed))
    );
    if (!oneLot) return;
    const units = total(all.map((r) => r.units));
    const billed = total(all.map((r) => r.units * r.billed));
    this.stock.set(place, units ? [{ units, billed: billed / units }] : []);
    if (this.average) this.level(place);
  }

  private at(place: string): Run[] {
    return [...this.stock]
      .filter(([p]) => locationOf(p) === locationOf(place))
      .flatMap(([, runs]) => runs);
  }

  /** Average cost: the goods at its location have the same part each. */
  private level(place: string) {
    const all = this.at(place);
    const units = total(all.map((r) => r.units));
    const billed = total(all.map((r) => r.units * r.billed));
    for (const r of all) r.billed = units ? billed / units : 0;
  }

  private change(place: string, units: number, billed: number) {
    if (!this.average) return;
    const location = locationOf(place);
    this.changes.push({ day: this.day, location, units, billed });
  }

  /**
   * At average cost a document leaves at the cost of its own day: without the
   * part of a bill that is dated after it, though that was entered before.
   */
  private partOnDay(place: string): number | null {
    const here = this.changes.filter((c) => c.location === locationOf(place));
    if (!here.some((c) => c.day > this.day)) return null;
    const then = here.filter((c) => c.day <= this.day);
    const units = total(then.map((c) => c.units));
    return units > 0 ? total(then.map((c) => c.billed)) / units : null;
  }

  /** At average cost: a part of a bill that stays on the goods there. */
  private putBack(place: string, billed: number) {
    const rest = this.at(place);
    const left = total(rest.map((r) => r.units));
    for (const r of rest) r.billed += billed / left;
    if (left) this.change(place, 0, billed);
    else this.addShort(place, -billed);
  }

  private addShort(place: string, billed: number) {
    const key = JSON.stringify([this.back, place]);
    this.short.set(key, round((this.short.get(key) ?? 0) + billed));
  }

  /**
   * Issue 404: with none left there, all that is short was taken off the goods
   * gone, whatever else the entry is for. Of what is short on goods that stay,
   * no more than it has. This receipt's goods at `from` can have less than
   * that: the cost of goods sold stands for several accounts, and for other
   * receipts' goods. The rest is off the others gone, or the next bill had
   * nowhere to go.
   */
  private settle(
    place: string,
    its: { units: number; from: string; all?: true }
  ) {
    if (!this.average) return;
    const there = total(this.at(place).map((r) => r.units * r.billed));
    const here = Math.max(0, Math.min(its.units, -there));
    let left = here;
    for (const [key, units] of [...this.short]) {
      const [back, at] = JSON.parse(key) as [string, string];
      const isIts = its.all
        ? locationOf(at) === locationOf(place)
        : back === this.back && at === place;
      if (!isIts) continue;
      left += units;
      this.short.delete(key);
    }
    const own = this.gone.get(its.from) ?? [];
    for (const outs of [own, [...this.gone.values()].flat()]) {
      const all = total(outs.map((x) => x.billed));
      const off = Math.min(left, all);
      if (!(off > 0)) continue;
      left -= off;
      for (const x of outs) x.billed = round(x.billed * (1 - off / all));
      if (here > 0) this.putBack(place, off);
    }
  }

  /** The first units to leave a place. */
  private take(place: string, units: number, apart = false): Run[] {
    if (!this.average) return this.takeByDay(place, units, apart);
    const part = this.partOnDay(place);
    const out = this.takeFirst(place, units);
    if (part !== null) {
      const mine = total(out.map((r) => r.units));
      const less = total(out.map((r) => r.units * r.billed)) - part * mine;
      for (const r of out) r.billed = part;
      // The others keep what these don't take.
      const rest = this.at(place);
      const left = total(rest.map((r) => r.units));
      for (const r of rest) r.billed += less / left;
    }
    this.change(
      place,
      -total(out.map((r) => r.units)),
      -total(out.map((r) => r.units * r.billed))
    );
    return out;
  }

  /**
   * First in, first out, a document dated before a bill that is entered
   * already leaves without that bill's part. It waits at the location, as the
   * stock's value does (Valuer.settle, Valuer.cost): the next goods to come
   * in take it, or the last to leave.
   */
  private takeByDay(place: string, units: number, apart: boolean): Run[] {
    const out = this.takeFirst(place, units, apart);
    const waits = [...(this.waiting.get(locationOf(place)) ?? [])];
    for (const r of out) {
      const later = (r.by ?? []).filter((x) => x.day > this.day);
      if (!later.length) continue;
      for (const x of later)
        waits.push({ day: x.day, billed: x.billed * r.units });
      r.billed = round(r.billed - total(later.map((x) => x.billed)));
      r.by = r.by!.filter((x) => !later.includes(x));
    }
    this.waiting.set(locationOf(place), waits);
    const last = out[out.length - 1];
    if (last && !total(this.at(place).map((r) => r.units)))
      last.billed += this.takeWaiting(place) / last.units;
    return out;
  }

  /** What waits at its location, of bills not dated after this document. */
  private takeWaiting(place: string): number {
    const all = this.waiting.get(locationOf(place)) ?? [];
    const mine = all.filter((x) => x.day <= this.day);
    this.waiting.set(
      locationOf(place),
      all.filter((x) => !mine.includes(x))
    );
    return total(mine.map((x) => x.billed));
  }

  /**
   * Units that go with a whole unit's part of a bill, those that have one
   * first. Where they have less, the goods left there are short of it, as the
   * stock's value is: they went back at what the note credited.
   */
  private takeNoted(
    place: string,
    units: number,
    named?: { units: number; behind: number; back?: string }[]
  ) {
    if (named && !this.average) {
      const runs = this.stock.get(place) ?? [];
      const passed = new Map<string | undefined, number>();
      const kept = [...runs].reverse().flatMap((r) => {
        const end = passed.get(r.back) ?? 0;
        const next = round(end + r.units);
        passed.set(r.back, next);
        const off = total(
          named
            .filter((x) => x.back === r.back)
            .map((x) =>
              Math.max(
                0,
                Math.min(next, x.behind + x.units) - Math.max(end, x.behind)
              )
            )
        );
        return off < r.units ? [{ ...r, units: round(r.units - off) }] : [];
      });
      this.stock.set(place, kept.reverse());
      return;
    }
    if (!this.average) {
      const runs = this.stock.get(place) ?? [];
      const rest = runs.filter((r) => !(r.billed > 0));
      this.stock.set(
        place,
        runs.filter((r) => r.billed > 0)
      );
      const took = this.takeFirst(place, units);
      const left = round(units - total(took.map((r) => r.units)));
      const kept = this.stock.get(place)!;
      // In the lot's order again.
      this.stock.set(
        place,
        runs.filter((r) => rest.includes(r) || kept.includes(r))
      );
      if (left > 0) took.push(...this.takeFirst(place, left));
      const short = round(
        total(took.map((r) => r.units)) -
          total(took.map((r) => r.units * r.billed))
      );
      const there = this.at(place);
      const n = total(there.map((r) => r.units));
      if (short > 0 && n) for (const r of there) r.billed -= short / n;
      else if (short > 0)
        this.waiting.set(locationOf(place), [
          ...(this.waiting.get(locationOf(place)) ?? []),
          { day: this.day, billed: -short },
        ]);
      return;
    }
    const took = this.takeFirst(place, units);
    const mine = total(took.map((r) => r.units));
    const rest = this.at(place);
    const left = total(rest.map((r) => r.units));
    const more = mine - total(took.map((r) => r.units * r.billed));
    const billed = left ? more : 0;
    if (!left) this.addShort(place, more);
    for (const r of rest) r.billed -= billed / left;
    this.change(
      place,
      -mine,
      -total(took.map((r) => r.units * r.billed)) - billed
    );
  }

  /**
   * Issue 355: at average cost the same, by the price of their line: what they
   * have less is off all the units kept, sold or used, as `AverageStory` posts.
   */
  private takeWhole(place: string, units: number) {
    const took = this.takeFirst(place, units);
    const mine = total(took.map((r) => r.units * r.billed));
    this.change(place, -total(took.map((r) => r.units)), -mine);
    this.unmark(round(units - mine));
  }

  private takeFirst(place: string, units: number, apart = false): Run[] {
    const out: Run[] = [];
    const runs = this.stock.get(place) ?? [];
    let left = units;
    const takeFrom = (r: Run) => {
      const take = Math.min(left, r.units);
      if (!(take > 0)) return;
      left = round(left - take);
      out.push({ ...r, units: take });
      r.units = round(r.units - take);
    };
    // As Valuer.toSendBack has them.
    if (apart) runs.filter((r) => !(r.billed > 0)).forEach(takeFrom);
    runs.forEach(takeFrom);
    this.stock.set(
      place,
      runs.filter((r) => r.units > 0)
    );
    return out;
  }

  /** Issue 355: a bill for just those units. */
  private billOn(lines: BillOn[]): PlacedBill {
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    for (const { placed } of lines) {
      for (const [place, { units, runs }] of placed.stock) {
        const at = out.stock.get(place) ?? { units: 0, runs: [] };
        at.units = round(at.units + units);
        at.runs.push(...runs.map((r) => ({ ...r })));
        out.stock.set(place, at);
        this.markRuns(place, runs);
      }
      for (const [place, { units, outs }] of placed.gone) {
        const at = out.gone.get(place) ?? {
          units: 0,
          outs: new Map<string, number>(),
        };
        at.units = round(at.units + units);
        for (const [by, n] of outs) {
          at.outs.set(by, round((at.outs.get(by) ?? 0) + n));
          const x = this.gone.get(place)?.find((g) => g.by === by);
          if (x) x.billed = round(x.billed + n);
        }
        out.gone.set(place, at);
      }
    }
    this.billed = round(this.billed + total(unitsOf(out)));
    return out;
  }

  /** The units of `named` have a bill now. */
  private markRuns(place: string, named: PlacedRun[]) {
    const passed = new Map<string | undefined, number>();
    const now = [...(this.stock.get(place) ?? [])].reverse().flatMap((r) => {
      const end = passed.get(r.back) ?? 0;
      passed.set(r.back, round(end + r.units));
      const its = named
        .filter((x) => x.back === r.back)
        .map((x) => ({
          from: Math.max(end, x.behind),
          to: Math.min(round(end + r.units), round(x.behind + x.units)),
        }))
        .filter((x) => round(x.to - x.from) > 0)
        .sort((a, b) => a.from - b.from);
      if (!its.length) return [r];
      if (r.billed) {
        // Billed in part already: its units aren't told apart.
        const more = total(its.map((x) => x.to - x.from)) / r.units;
        const by = [...(r.by ?? []), { day: this.day, billed: more }];
        return [{ ...r, billed: r.billed + more, by }];
      }
      const pieces: Run[] = [];
      const add = (units: number, isIts: boolean) => {
        if (!(round(units) > 0)) return;
        const its = { billed: 1, by: [{ day: this.day, billed: 1 }] };
        pieces.push({ ...r, units: round(units), ...(isIts ? its : {}) });
      };
      let at = end;
      for (const { from, to } of its) {
        add(from - at, false);
        add(to - from, true);
        at = to;
      }
      add(end + r.units - at, false);
      return pieces;
    });
    this.stock.set(place, now.reverse());
  }

  private bill(asked: number, isEven = false): PlacedBill {
    const before = this.billed;
    const placed = this.place(asked, isEven && this.average);
    this.billed = round(before + total(unitsOf(placed)));
    return placed;
  }

  /**
   * Issue 348: a debit note takes its units off those gone that a bill is for:
   * issued ones first, then those in goods made, then sold ones, and of each
   * the ones that left first. No more than have a part of a bill.
   */
  private unbill(
    asked: number,
    posted?: { issued: Map<string, number>; made: number }
  ): PlacedBill {
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    let left = asked;
    const places = [...this.gone.keys()].sort(
      (a, b) =>
        rankOf({ place: a, inStock: false }) -
        rankOf({ place: b, inStock: false })
    );
    const take = (place: string, most: number): number => {
      let mine = Math.min(most, left);
      const at = out.gone.get(place) ?? {
        units: 0,
        outs: new Map<string, number>(),
      };
      for (const x of this.gone.get(place) ?? []) {
        const units = round(Math.min(mine, x.billed));
        if (!(units > 0)) continue;
        x.billed = round(x.billed - units);
        mine = round(mine - units);
        left = round(left - units);
        at.units = round(at.units + units);
        at.outs.set(x.by, round((at.outs.get(x.by) ?? 0) + units));
        out.gone.set(place, at);
      }
      return mine;
    };
    if (posted) {
      for (const [place, units] of posted.issued) take(place, units);
      let made = posted.made;
      for (const p of places.filter((x) => x.startsWith(MADE)))
        made = take(p, made);
      // Its amount on goods sold: goods made may have been sold, too.
      const sold = [...posted.issued.values()].reduce(
        (n, k) => round(n - k),
        round(asked - posted.made)
      );
      const there = [...this.gone]
        .filter(([p]) => p === SOLD || p.startsWith(MADE))
        .reduce((n, [, outs]) => n + total(outs.map((x) => x.billed)), 0);
      if (sold > there + 1e-3) this.unsure = true;
      for (const p of [...places].reverse())
        if (!posted.issued.has(p)) take(p, left);
    }
    // What it took where nothing is left, as notes did before issue 348.
    for (const p of places) take(p, left);
    this.billed = round(Math.max(0, this.billed - total(unitsOf(out))));
    return out;
  }

  private place(asked: number, isEven = false): PlacedBill {
    const places = this.places()
      .filter((p) => p.units > 0)
      .sort((a, b) => rankOf(a) - rankOf(b));
    const room = total(places.map((p) => p.units - p.billed));
    const units = Math.min(asked, room);
    // One bill for all of them now.
    const one = isEven
      ? places.map((p) => p.units)
      : this.oneBill(
          places,
          round(total(this.places().map((p) => p.billed)) + units)
        );
    const missing = places.map((p, i) => {
      if (!this.average || !p.inStock) return Math.max(0, one[i] - p.billed);
      // What the location lacks, by the units of each lot there.
      const here = places.filter(
        (x) => x.inStock && locationOf(x.place) === locationOf(p.place)
      );
      const sum = (n: (x: typeof p) => number) => total(here.map(n));
      const lacks = sum((x) => one[places.indexOf(x)]) - sum((x) => x.billed);
      return (Math.max(0, lacks) * p.units) / sum((x) => x.units);
    });
    const most = total(missing);
    const share = missing.map((m) => (most ? (m * units) / most : 0));
    if (!this.average) this.wholeUnits(places, share, units);
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    places.forEach((p, i) => {
      const part = round(share[i]);
      if (!(part > 0)) return;
      if (p.inStock)
        out.stock.set(p.place, {
          units: part,
          runs: this.placeOnStock(p.place, part),
        });
      else {
        out.gone.set(p.place, {
          units: part,
          outs: this.placeOnGone(p.place, part),
        });
      }
    });
    return out;
  }

  /**
   * Issue 379: the units that a debit note after their sale can have given
   * another part than they had: all that are gone (sold, used, or made into
   * others), or, when customers brought all of them back, those in stock. Changes nothing here.
   */
  whereNoted(): PlacedBill {
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    for (const [place, list] of this.gone) {
      const outs = new Map<string, number>();
      for (const { by, units } of list)
        if (units > 0) outs.set(by, round((outs.get(by) ?? 0) + units));
      const units = round(total(outs.values()));
      if (units > 0) out.gone.set(place, { units, outs });
    }
    if (out.gone.size) return out;
    for (const [place, runs] of this.stock) {
      const placed: PlacedRun[] = [];
      const behind = new Map<string | undefined, number>();
      for (const { units, back } of [...runs].reverse()) {
        if (!(units > 0)) continue;
        const after = behind.get(back) ?? 0;
        behind.set(back, round(after + units));
        const at = { behind: after, ...(back ? { back } : {}) };
        placed.unshift({ units, billed: units, ...at });
      }
      const units = round(total(placed.map((r) => r.units)));
      if (units > 0) out.stock.set(place, { units, runs: placed });
    }
    return out;
  }

  /**
   * Where one bill for `units` goes: over the receipt's lines in their order,
   * each for what it received, on the units still there. The others are looked
   * for in the places after them; what finds none, wherever there is room.
   */
  private oneBill(
    places: { place: string; units: number }[],
    units: number
  ): number[] {
    const out = places.map(() => 0);
    let rest = units;
    let away = 0;
    for (const [place, received] of this.received) {
      const line = Math.min(rest, received);
      rest = round(rest - line);
      const i = places.findIndex((p) => p.place === place);
      if (i >= 0) out[i] = Math.min(line, places[i].units);
      away = round(away + line - (i >= 0 ? out[i] : 0));
    }
    away = round(away + rest);
    for (const own of [false, true])
      places.forEach((p, i) => {
        if (this.received.has(p.place) !== own) return;
        const more = Math.min(away, round(p.units - out[i]));
        out[i] = round(out[i] + more);
        away = round(away - more);
      });
    return out;
  }

  /**
   * First in, first out, a unit in stock has a bill or not: of whole units,
   * the stock gets whole ones, and the rest goes where there is room.
   */
  private wholeUnits(
    places: { inStock: boolean; units: number; billed: number }[],
    share: number[],
    units: number
  ) {
    if (!isWhole(units) || !places.every((p) => isWhole(p.units))) return;
    let rest = 0;
    places.forEach((p, i) => {
      if (!p.inStock || isWhole(share[i])) return;
      const whole = Math.floor(share[i] + 1e-6);
      rest += share[i] - whole;
      share[i] = whole;
    });
    // Where a part of the bill goes anyway, the accounts first; then anywhere
    // else. Only as far as there is room.
    const had = share.map((n) => n > 0);
    for (const [mine, inStock] of [
      [true, false],
      [true, true],
      [false, true],
      [false, false],
    ])
      places.forEach((p, i) => {
        if (had[i] !== mine || p.inStock !== inStock || !(rest > 1e-9)) return;
        const more = Math.max(0, Math.min(rest, p.units - p.billed - share[i]));
        share[i] += more;
        rest -= more;
      });
  }

  /** On the units that left first, as goneGoods.ts tells them. */
  private placeOnGone(place: string, units: number): Map<string, number> {
    const outs = new Map<string, number>();
    let left = units;
    for (const x of this.gone.get(place) ?? []) {
      const take = Math.min(left, round(x.units - x.billed));
      if (!(take > 0)) continue;
      x.billed = round(x.billed + take);
      left = round(left - take);
      outs.set(x.by, round((outs.get(x.by) ?? 0) + take));
    }
    return outs;
  }

  /** On the units there that no bill is for, the lot's last ones. */
  private placeOnStock(place: string, units: number): PlacedRun[] {
    const runs = this.stock.get(place) ?? [];
    if (this.average) {
      const [all] = runs;
      all.billed += units / all.units;
      this.change(place, 0, units);
      return [{ units: all.units, billed: units, behind: 0 }];
    }
    const placed: PlacedRun[] = [];
    let left = units;
    const behind = new Map<string | undefined, number>();
    for (let i = runs.length - 1; i >= 0 && left > 0; i--) {
      const r = runs[i];
      const free = Math.max(0, round(r.units * (1 - r.billed)));
      const after = behind.get(r.back) ?? 0;
      const at = { behind: after, ...(r.back ? { back: r.back } : {}) };
      behind.set(r.back, round(after + r.units));
      const take = Math.min(left, free);
      if (take > 0) {
        left = round(left - take);
        if (r.billed > 0 || take === r.units) {
          // Units that a customer brought back may be billed in part.
          placed.unshift({ units: r.units, billed: take, ...at });
          r.billed += take / r.units;
          r.by = [...(r.by ?? []), { day: this.day, billed: take / r.units }];
        } else if (r.billed < 0) {
          // Short of what noted goods took back with them (takeNoted): the
          // part is for more units than are there, so it isn't split.
          placed.unshift({ units: take, billed: take, ...at });
          r.billed += take / r.units;
          r.by = [...(r.by ?? []), { day: this.day, billed: take / r.units }];
        } else {
          placed.unshift({
            units: take,
            billed: take,
            ...at,
          });
          runs.splice(
            i,
            1,
            { ...r, units: round(r.units - take) },
            { ...r, units: take, billed: 1, by: [{ day: this.day, billed: 1 }] }
          );
        }
      }
    }
    return placed;
  }
}
