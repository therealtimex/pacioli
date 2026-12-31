/**
 * Pacioli (issue 460): stock movements on goods received, not yet invoiced,
 * beside the bills at another price that Month end names. The goods' part of a
 * difference is put right by a material issue and a material receipt against
 * that account, and those can't say which goods receipt they are for. So they
 * go by the items, and only where as many units came in as went out (goods found
 * at a count are something else). Then this is sure:
 *
 * - they bring it to 0, item by item, or in all where a journal entry or VAT
 *   has no item: put right;
 * - one goods receipt whose journal entry left exactly what they took off, and
 *   no other that could be meant: that one is put right;
 * - only one goods receipt has these goods, and they took off a part: the rest
 *   is left.
 *
 * Anything else is unsure: it stays named, without an amount.
 */

/** What Month end would name. Amounts are above 0 on the credit side. */
export interface Named {
  /** The first goods receipt's day. */
  date: string;
  /** What is left after the journal entries that name it. */
  amount: number;
  /** Of the price alone, by item. */
  byItem: Map<string, number>;
  /** Whether a journal entry names it. */
  hasEntry: boolean;
}

export interface Moved {
  name: string;
  date: string;
  /** What it brought onto the account, by item; null: not only onto this one. */
  byItem: Map<string, number> | null;
  items: string[];
  /** By item, in less out. */
  units: Map<string, number>;
  amount: number;
  /** What its amounts can be off, as a price is rounded for each unit. */
  off: number;
}

export type Verdict =
  | { is: 'left'; amount: number; moves: string[] }
  | { is: 'right' }
  | { is: 'unsure'; moves: string[] };

const LEAST = 1e-6;
/** Above this many, which of them are put right isn't looked for. */
const MOST = 12;

const sumOf = (all: Iterable<number>) => [...all].reduce((a, x) => a + x, 0);
function byItemOf(all: Map<string, number>[]) {
  const out = new Map<string, number>();
  for (const its of all)
    for (const [item, x] of its) out.set(item, (out.get(item) ?? 0) + x);
  return out;
}

/**
 * One verdict for each of `named`. `smallest`: the currency's smallest amount.
 * `others`: items of goods receipts that aren't named, with something open.
 */
export function besideMoves(
  named: Named[],
  moves: Moved[],
  others: Set<string>,
  smallest: number
): Verdict[] {
  const out: Verdict[] = named.map((x) => ({
    is: 'left',
    amount: x.amount,
    moves: [],
  }));
  const touches = (x: Named, m: Moved) =>
    m.date >= x.date && m.items.some((item) => x.byItem.has(item));
  const seen = new Set<number>();
  for (let first = 0; first < named.length; first++) {
    if (seen.has(first)) continue;
    // All that hang together by an item that moved.
    const own = [first];
    const its = new Set<Moved>();
    seen.add(first);
    for (const i of own)
      for (const m of moves) {
        if (its.has(m) || !touches(named[i], m)) continue;
        its.add(m);
        named.forEach((x, j) => {
          if (seen.has(j) || !touches(x, m)) return;
          seen.add(j);
          own.push(j);
        });
      }
    if (!its.size) continue;
    const verdict = verdictOf(
      own.map((i) => named[i]),
      [...its],
      others,
      smallest
    );
    own.forEach((i, k) => {
      const v = verdict[k];
      if (v) out[i] = v;
    });
  }
  return out;
}

/** Null: the movements change nothing of what is said. */
function verdictOf(
  its: Named[],
  moves: Moved[],
  others: Set<string>,
  smallest: number
): (Verdict | null)[] {
  const names = moves.map((m) => m.name).sort();
  const unsure = its.map((): Verdict => ({ is: 'unsure', moves: names }));
  const off =
    sumOf(moves.map((m) => m.off)) +
    sumOf(its.map((x) => x.byItem.size)) * smallest +
    LEAST;
  const isNone = (x: number) => Math.abs(x) <= off;
  const items = new Set(its.flatMap((x) => [...x.byItem.keys()]));
  const isOnlyThese = moves.every(
    (m) => m.byItem && m.items.every((item) => items.has(item))
  );
  const units = byItemOf(moves.map((m) => m.units));
  const isExchange = [...units.values()].every((n) => Math.abs(n) <= LEAST);
  if (!isOnlyThese || !isExchange) return unsure;

  const moved = sumOf(moves.map((m) => m.amount));
  const movedByItem = byItemOf(moves.map((m) => m.byItem!));
  if ([...movedByItem.values()].every(isNone)) return its.map(() => null);

  const isOnlyPrice = its.every(
    (x) =>
      !x.hasEntry &&
      Math.abs(x.amount - sumOf(x.byItem.values())) <=
        x.byItem.size * smallest + LEAST
  );
  const left = sumOf(its.map((x) => x.amount)) + moved;
  const right = its.map((): Verdict => ({ is: 'right' }));
  if (isOnlyPrice) {
    const all = byItemOf([movedByItem, ...its.map((x) => x.byItem)]);
    if ([...all.values()].every(isNone)) return right;
    // At 0 in all, but each item is wrong.
    if (isNone(left)) return unsure;
  } else if (isNone(left)) return right;

  if (its.length > 1) {
    const found = its.length <= MOST ? putRight(its, moved, isNone) : [];
    if (found.length !== 1 || !found[0].every((i) => its[i].hasEntry))
      return unsure;
    return its.map((_, i) => (found[0].includes(i) ? { is: 'right' } : null));
  }
  const [one] = its;
  const isPart =
    one.amount * moved < 0 && Math.abs(moved) < Math.abs(one.amount);
  if (!isPart || moves.some((m) => m.items.some((item) => others.has(item))))
    return unsure;
  return [{ is: 'left', amount: left, moves: names }];
}

/** Every choice of them that `moved` brings to 0. */
function putRight(
  its: Named[],
  moved: number,
  isNone: (x: number) => boolean
): number[][] {
  const out: number[][] = [];
  for (let k = 1; k < 1 << its.length; k++) {
    const some = its.map((_, i) => i).filter((i) => k & (1 << i));
    if (isNone(sumOf(some.map((i) => its[i].amount)) + moved)) out.push(some);
  }
  return out;
}
