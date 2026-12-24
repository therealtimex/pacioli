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
interface Units {
  from: number;
  units: number;
  /** The document with which a customer brought them back. */
  back?: string;
}

/** Of a bill's units: where they are, or that they are in no place. */
type Piece = Units & {
  stock?: string;
  behind?: number;
  gone?: [string, string];
};

const round = (n: number) => Math.round(n * 1e6) / 1e6;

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

/** The last `wanted` units of `list`, taken off it, in their order. */
function takeLast(list: Units[], wanted: number): Units[] {
  const out: Units[] = [];
  let left = wanted;
  while (left > 0 && list.length) {
    const u = list[list.length - 1];
    const take = Math.min(left, u.units);
    left = round(left - take);
    u.units = round(u.units - take);
    out.unshift({ ...u, from: round(u.from + u.units), units: take });
    if (!(u.units > 0)) list.pop();
  }
  return out;
}

/** Where the units of a receipt are after `events`. */
function follow(events: UnitEvent[]) {
  const stock = new Map<string, Units[]>();
  const gone = new Map<string, { by: string; its: Units[] }[]>();
  const sent: Units[] = [];
  const at = (place: string) => {
    const list = stock.get(place) ?? [];
    stock.set(place, list);
    return list;
  };
  let next = 0;
  for (const e of events.filter((x) => x.units > 0))
    switch (e.kind) {
      case 'in':
        at(e.place).push({ from: next, units: e.units });
        next = round(next + e.units);
        break;
      case 'move':
        at(e.to).push(
          ...takeFirst(at(e.place), e.units).map(({ from, units }) => ({
            from,
            units,
          }))
        );
        break;
      case 'returned':
        sent.push(...takeFirst(at(e.place), e.units));
        break;
      case 'out':
        gone.set(e.to, [
          ...(gone.get(e.to) ?? []),
          { by: e.by ?? '', its: takeFirst(at(e.place), e.units) },
        ]);
        break;
      case 'back': {
        const from = gone
          .get(e.from)
          ?.find((x) => x.its.length && x.by === e.by);
        // Of which sale isn't told: nor whose units these are.
        if (!from) return null;
        at(e.place).push(
          ...takeLast(from.its, e.units).map((u) => ({ ...u, back: e.with }))
        );
        break;
      }
      default:
        return null;
    }
  return { stock, gone, sent };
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
 * that went back to the supplier; the last line has any that never came. Null
 * when it isn't the first bill, or the events don't tell the units.
 */
export function placesByLine(
  events: UnitEvent[],
  bill: PlacedBill,
  lines: number[]
): PlacedBill[] | null {
  const now = follow(events);
  if (!now) return null;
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
        const its = takeFirst(x.its, left);
        left = round(left - its.reduce((a, u) => a + u.units, 0));
        pieces.push(...its.map((u): Piece => ({ ...u, gone: [place, by] })));
      }
    }
  }
  const asked = lines.reduce((a, n) => a + n, 0);
  pieces.push(...takeFirst(now.sent, round(asked - placed)));
  pieces.sort((a, b) => a.from - b.from);

  return lines.map((units) => {
    const out: PlacedBill = { stock: new Map(), gone: new Map() };
    let left = units;
    while (left > 0 && pieces.length) {
      const p = pieces[0];
      const n = Math.min(left, p.units);
      left = round(left - n);
      p.units = round(p.units - n);
      p.from = round(p.from + n);
      if (!(p.units > 0)) pieces.shift();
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
    return out;
  });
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
