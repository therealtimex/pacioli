/**
 * Pacioli (issue 434): which supplier's bills that were typed by themselves may
 * belong to which goods receipts without a bill. Nothing links them, so this is
 * a guess, for Month end's list only, and its words ask.
 *
 * Only where the units of each item are exactly the same: those at the same
 * price first, then the oldest. Or a bill, the only one left, that has just what
 * all the goods receipts left have together.
 *
 * Month by month, each with the units as they were at its end, and what is
 * paired then stays so. A later goods receipt at the bill's price would take the
 * bill otherwise, and a line that was named, or has an entry by now, would move
 * to other goods. Only where pairs at another price can exchange their bills so
 * that each has its own price, they do: these were right, and came crossed. Not
 * one that an entry names by then: the entry was made for that pair, and what it
 * left is on the other one.
 */
export interface PairPaper {
  name: string;
  party: string;
  /** YYYY-MM-DD. */
  day: string;
  /** By item. */
  units: Map<string, number>;
  /** What was left at the end of each month (YYYY-MM) with returns, by month. */
  later?: [month: string, units: Map<string, number>][];
  /** The month of the first journal entry that names it. */
  named?: string;
}
export interface PairPrices {
  /** A number for its goods at their prices, as at the end of that month. */
  of: (name: string, month: string) => number;
  /** Whether a goods receipt's and a bill's are the same. */
  isSame: (receipt: number, bill: number) => boolean;
}

const LEAST = 1e-6;
const keyOf = (units: Map<string, number>) =>
  [...units]
    .filter(([, n]) => Math.abs(n) > LEAST)
    .map(([item, n]) => `${item}\u0000${Math.round(n * 1e6) / 1e6}`)
    .sort()
    .join('\u0001');
const byDay = (a: PairPaper, b: PairPaper) =>
  a.day.localeCompare(b.day) ||
  a.name.localeCompare(b.name, 'en', { numeric: true });
const monthOf = (day: string) => day.slice(0, 7);
const group = <T>(all: T[], by: (x: T) => string) => {
  const its = new Map<string, T[]>();
  for (const x of all) {
    const key = by(x);
    const own = its.get(key);
    if (own) own.push(x);
    else its.set(key, [x]);
  }
  return its;
};

/** A paper with its units, and their key, month by month. */
class Paper {
  readonly month: string;
  private readonly states: {
    month: string;
    units: Map<string, number>;
    key: string;
  }[];
  constructor(readonly of: PairPaper) {
    this.month = monthOf(of.day);
    this.states = [[this.month, of.units] as const, ...(of.later ?? [])].map(
      ([month, units]) => ({ month, units, key: keyOf(units) })
    );
  }
  at(month: string) {
    let state = this.states[0];
    for (const s of this.states) if (s.month <= month) state = s;
    return state;
  }
  /** Has this month changed it? */
  isNew(month: string) {
    return this.states.some((s) => s.month === month);
  }
  isNamed(month: string) {
    return !!this.of.named && this.of.named <= month;
  }
  get months() {
    return this.states.map((s) => s.month);
  }
}

/** By goods receipt, its bill. */
export function pairsOf(
  receipts: PairPaper[],
  bills: PairPaper[],
  prices: PairPrices
): Map<string, string> {
  const out = new Map<string, string>();
  const byParty = (all: PairPaper[]) =>
    group(
      [...all].sort(byDay).map((p) => new Paper(p)),
      (p) => p.of.party
    );
  const came = byParty(receipts);
  for (const [party, billed] of byParty(bills))
    for (const [receipt, bill] of ofParty(
      came.get(party) ?? [],
      billed,
      prices
    ))
      out.set(receipt, bill);
  return out;
}

interface Pair {
  receipt: Paper;
  bill: Paper;
}

function ofParty(
  receipts: Paper[],
  bills: Paper[],
  prices: PairPrices
): [string, string][] {
  const isSamePrice = (r: Paper, b: Paper, month: string) =>
    prices.isSame(prices.of(r.of.name, month), prices.of(b.of.name, month));
  /** One bill for one goods receipt; then those for several. */
  let pairs: Pair[] = [];
  const whole: [string, string][] = [];
  const isOpen = new Set([...receipts, ...bills]);
  const months = new Set([...receipts, ...bills].flatMap((p) => p.months));
  for (const month of [...months].sort()) {
    const isIn = (p: Paper) =>
      isOpen.has(p) && p.month <= month && !!p.at(month).key;
    const waiting = group(receipts.filter(isIn), (r) => r.at(month).key);
    const fresh: Pair[] = [];
    for (const isSame of [true, false])
      for (const bill of bills.filter(isIn)) {
        const its = waiting.get(bill.at(month).key) ?? [];
        const i = its.findIndex((r) => !isSame || isSamePrice(r, bill, month));
        if (i < 0) continue;
        const [receipt] = its.splice(i, 1);
        fresh.push({ receipt, bill });
        isOpen.delete(receipt);
        isOpen.delete(bill);
      }
    pairs = [...pairs, ...fresh];
    exchange(pairs, month, prices);
    const [bill, ...others] = bills.filter(isIn);
    const rest = receipts.filter(isIn);
    if (!bill || others.length || rest.length < 2) continue;
    const sum = new Map<string, number>();
    for (const r of rest)
      for (const [item, n] of r.at(month).units)
        sum.set(item, (sum.get(item) ?? 0) + n);
    if (keyOf(sum) !== bill.at(month).key) continue;
    for (const p of [bill, ...rest]) isOpen.delete(p);
    for (const r of rest) whole.push([r.of.name, bill.of.name]);
  }
  return [
    ...pairs.map((p): [string, string] => [p.receipt.of.name, p.bill.of.name]),
    ...whole,
  ];
}

/**
 * Pairs at another price, of the same units, whose bills can go round in a ring
 * so that each goods receipt has one at its own price. An open chain stays.
 */
function exchange(pairs: Pair[], month: string, prices: PairPrices) {
  const alike = pairs.filter((p) => {
    const { key } = p.receipt.at(month);
    return !!key && key === p.bill.at(month).key;
  });
  for (const its of group(alike, (p) => p.receipt.at(month).key).values()) {
    // A ring without one that this month made or changed was found before.
    const isFresh = (p: Pair) => p.receipt.isNew(month) || p.bill.isNew(month);
    if (its.length < 2 || !its.some(isFresh)) continue;
    let off = its
      .filter((p) => !p.receipt.isNamed(month) && !p.bill.isNamed(month))
      .map((pair) => ({
        pair,
        came: prices.of(pair.receipt.of.name, month),
        billed: prices.of(pair.bill.of.name, month),
      }))
      .filter((x) => !prices.isSame(x.came, x.billed));
    let nextOf = byPrice(off, prices);
    for (const start of off.filter((x) => isFresh(x.pair))) {
      if (!off.includes(start)) continue;
      const ring = ringOf(start, nextOf);
      if (!ring) continue;
      const own = ring.map((x) => x.pair.bill);
      ring.forEach((x, i) => (x.pair.bill = own[(i + 1) % own.length]));
      off = off.filter((x) => !ring.includes(x));
      nextOf = byPrice(off, prices);
    }
  }
}

interface Off {
  pair: Pair;
  /** What its goods receipt's and its bill's goods and prices are. */
  came: number;
  billed: number;
}

/** By a goods receipt's prices, the pairs whose bill has the same. */
function byPrice(off: Off[], prices: PairPrices): Map<number, Off[]> {
  const bills = [...new Set(off.map((x) => x.billed))];
  return new Map(
    [...new Set(off.map((x) => x.came))].map((came) => {
      const fits = new Set(bills.filter((b) => prices.isSame(came, b)));
      return [came, fits.size ? off.filter((x) => fits.has(x.billed)) : []];
    })
  );
}

/** Each one's goods receipt has the price of the next one's bill. */
function ringOf(start: Off, nextOf: Map<number, Off[]>): Off[] | null {
  const before = new Map<Off, Off | null>([[start, null]]);
  const queue = [start];
  // The same prices lead to the same pairs: looked at once.
  const seen = new Set<number>();
  for (const x of queue) {
    if (seen.has(x.came)) continue;
    seen.add(x.came);
    for (const next of nextOf.get(x.came) ?? []) {
      if (next === start) {
        const ring: Off[] = [];
        for (let y: Off | null = x; y; y = before.get(y) ?? null)
          ring.unshift(y);
        return ring;
      }
      if (before.has(next)) continue;
      before.set(next, x);
      queue.push(next);
    }
  }
  return null;
}
