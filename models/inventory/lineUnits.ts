/**
 * Issue 337: first in, first out, which units each line of a bill is for, when
 * a receipt has the same goods on several lines: the first line's came in
 * first, so they left first, whether they were sold, used or sent back to the
 * supplier. A unit that a customer brought back is still its own line's.
 *
 * For a receipt's first bill. Units only, as billParts.ts, which tells how many
 * units the bill as a whole has in each place.
 */
import { BillParts } from './billParts';
import type { PlacedBill, PlacedRun, UnitEvent } from './billParts';

/** Units that came in one after another, the first of them as `from`. */
export interface Units {
  from: number;
  units: number;
  /** The document with which a customer brought them back. */
  back?: string;
}

/** Where the units of a receipt are; `sent`: back to the supplier. */
export interface UnitsNow {
  stock: Map<string, Units[]>;
  gone: Map<string, { by: string; its: Units[] }[]>;
  sent: Units[];
}

/** Of a bill's units: where they are, or that they are in no place. */
type Piece = Units & {
  stock?: string;
  behind?: number;
  gone?: [string, string];
};

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Whether two prices are one for a line of `units`: its value is rounded once,
 * as a whole, to `least`, the currency's smallest amount.
 */
export const isAtPrice = (a: number, b: number, units: number, least: number) =>
  Math.abs(a - b) * units < least;

const copyOf = (list: Units[]) => list.map((u) => ({ ...u }));

/** The first `wanted` units of `list`, taken off it. */
function takeFirst(list: Units[], wanted: number): Units[] {
  const out: Units[] = [];
  let left = wanted;
  while (left > 0 && list.length) {
    const u = list[0];
    const take = Math.min(left, u.units);
    out.push({ ...u, units: take });
    left = round(left - take);
    u.from = round(u.from + take);
    u.units = round(u.units - take);
    if (!(u.units > 0)) list.shift();
  }
  return out;
}

/** Of a lot's units, those in `runs`, each with how many are behind it. */
function inRuns(place: string, units: Units[], runs: PlacedRun[]): Piece[] {
  const out: Piece[] = [];
  const passed = new Map<string | undefined, number>();
  for (const u of [...units].reverse()) {
    const after = passed.get(u.back) ?? 0;
    const end = round(after + u.units);
    passed.set(u.back, end);
    for (const r of runs) {
      if (r.back !== u.back) continue;
      const behind = Math.max(after, r.behind);
      const n = round(Math.min(end, r.behind + r.units) - behind);
      if (!(n > 0)) continue;
      const from = round(u.from + end - behind - n);
      out.push({ from, units: n, back: u.back, stock: place, behind });
    }
  }
  return out;
}

/**
 * What each line of a receipt's first bill has in each place: `lines` are their
 * units, in order, `bill` where all of them are. Units in no place are those
 * that went back to the supplier; the last line has any that never came.
 * `isIts`: whether a unit came in at a line's price. Those are the line's first
 * (issue 358), in whatever order the supplier wrote the lines.
 */
export function placesInOrder(
  now: UnitsNow,
  bill: PlacedBill,
  lines: number[],
  isIts: (from: number, line: number) => boolean = () => false
): PlacedBill[] {
  const pieces: Piece[] = [];
  let placed = 0;
  for (const [place, { units, runs }] of bill.stock) {
    placed += units;
    pieces.push(...inRuns(place, now.stock.get(place) ?? [], runs));
  }
  for (const [place, { units, outs }] of bill.gone) {
    placed += units;
    for (const [by, n] of outs) {
      let left = n;
      for (const x of now.gone.get(place) ?? []) {
        if (x.by !== by) continue;
        const its = takeFirst(copyOf(x.its), left);
        left = round(left - its.reduce((a, u) => a + u.units, 0));
        pieces.push(...its.map((u): Piece => ({ ...u, gone: [place, by] })));
      }
    }
  }
  const asked = lines.reduce((a, n) => a + n, 0);
  pieces.push(...takeFirst(copyOf(now.sent), round(asked - placed)));
  pieces.sort((a, b) => a.from - b.from);

  const each = lines.map((left) => ({
    left,
    out: { stock: new Map(), gone: new Map() } as PlacedBill,
  }));
  const fill = (line: number, such: (p: Piece) => boolean) => {
    const { out } = each[line];
    for (const p of pieces) {
      const n = such(p) ? Math.min(each[line].left, p.units) : 0;
      if (!(n > 0)) continue;
      each[line].left = round(each[line].left - n);
      p.units = round(p.units - n);
      p.from = round(p.from + n);
      if (p.stock !== undefined) addRun(out, p.stock, p, n);
      if (p.gone) {
        const [place, by] = p.gone;
        const at = out.gone.get(place) ?? {
          units: 0,
          outs: new Map<string, number>(),
        };
        at.units = round(at.units + n);
        at.outs.set(by, round((at.outs.get(by) ?? 0) + n));
        out.gone.set(place, at);
      }
    }
  };
  for (const line of lines.keys()) fill(line, (p) => isIts(p.from, line));
  for (const line of lines.keys()) fill(line, () => true);
  return each.map((x) => x.out);
}

/**
 * Issue 337: first in, first out, of a further bill's units (`lines`) those in
 * no place: they went back to the supplier. They left first, so they are the
 * first line's.
 */
export function unplaced(before: UnitEvent[], lines: number[]): number {
  const asked = round(lines.reduce((a, n) => a + n, 0));
  const { parts } = BillParts.of('FIFO', before);
  const placed = parts.add({ kind: 'bill', units: asked });
  const all = placed
    ? [...placed.stock.values(), ...placed.gone.values()].map((x) => x.units)
    : [];
  return Math.max(0, round(asked - all.reduce((a, n) => a + n, 0)));
}

/** The first `n` units that were in `p`: what is left of it is behind them. */
function addRun(out: PlacedBill, place: string, p: Piece, n: number) {
  const at = out.stock.get(place) ?? { units: 0, runs: [] };
  const behind = round(p.behind! + p.units);
  const last = at.runs[at.runs.length - 1];
  at.units = round(at.units + n);
  if (last && last.back === p.back && last.behind === round(behind + n)) {
    last.units = round(last.units + n);
    last.billed = last.units;
    last.behind = behind;
  } else
    at.runs.push({
      units: n,
      billed: n,
      behind,
      ...(p.back ? { back: p.back } : {}),
    });
  out.stock.set(place, at);
}

/** Units of one price: all that came in, those left out by bills, and back. */
export interface AtPrice {
  came: number;
  left: number;
  back: number;
}

/**
 * Whether the bills are for what the supplier delivered, not for what was kept
 * (issue 371): of each price for all that came in or for none, and what they
 * leave out isn't what the goods returns say went back. Then the returns are
 * right, and goods on the bills that went back wait for their debit note.
 */
export const isAsDelivered = (its: AtPrice[]): boolean =>
  its.some((x) => x.left !== x.back) &&
  its.every((x) => x.left === 0 || x.left === x.came);
