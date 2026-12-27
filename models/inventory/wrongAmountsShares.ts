/**
 * Issue 366: which of the accountant's entries on 3389 count for a line of
 * wrong amounts (wrongAmountsCorrected.ts), and with how much.
 *
 * One entry can put several receipts right. When it names each of them and is
 * exactly as much as they need together, each has its share, as if there were
 * an entry for each. Is it exactly what one of them needs, it is for that one,
 * and the others still need theirs. What takes such an entry back, or is the
 * same again, is shared in the same way. In every other case it stays whole.
 */
import type { Fyo } from 'fyo';
import { receivedNotBilledAccount } from './receiptDiscount';
import { decimalsOf } from './valuation';
import type { WrongAmounts } from './wrongAmounts';
import { namesDocument } from './wrongAmountsCorrected';
import type { Entry } from './wrongAmountsCorrected';

type Net = Map<string, number>;
/** By entry, then by receipt: what of it is for that one. */
export type Shares = Map<string, Map<string, Net>>;

const papersOf = (line: WrongAmounts, receipt: string) => [
  receipt,
  ...line.papersOf
    .filter((p) => p.receipt === receipt)
    .flatMap((p) => p.documents),
];
const has = (e: Entry, documents: string[]) =>
  documents.some((d) => namesDocument(e.text, d));
/** Whether the entry has a number of the line's, whichever. */
const namesLine = (e: Entry, line: WrongAmounts) =>
  has(e, [
    ...line.receipts,
    ...line.documents,
    ...line.cancelled,
    ...line.returns,
  ]);

/** The shares of each entry that is for several receipts of `lines`. */
export function sharesOf(
  fyo: Fyo,
  lines: WrongAmounts[],
  entries: Entry[]
): Shares {
  const out: Shares = new Map();
  const account = receivedNotBilledAccount(fyo);
  if (!account) return out;
  const isZero = (n: number) => Math.abs(n) < 10 ** -decimalsOf(fyo) / 2;
  const open = lines.flatMap((line) =>
    line.cant
      ? []
      : line.open.map((o) => ({
          line,
          receipt: o.receipt,
          amount: o.amount.float,
        }))
  );
  const named = entries.map((e) => ({
    e,
    net: e.net.get(account) ?? 0,
    its: open.filter((o) => has(e, papersOf(o.line, o.receipt))),
  }));
  const sumOf = (its: typeof open) => its.reduce((n, o) => n + o.amount, 0);
  /** Receipts with an entry that puts them right, alone or with others. */
  const hasOne = new Set(
    named.flatMap(({ its, net }) =>
      !isZero(net) && isZero(net + sumOf(its)) ? its.map((o) => o.receipt) : []
    )
  );
  /** `amount` of `x` on 3389, and as large a part of its other accounts. */
  const partOf = (x: Entry, amount: number): Net => {
    const all = x.net.get(account)!;
    return new Map([...x.net].map(([a, n]) => [a, (n * amount) / all]));
  };
  const shared: Entry[] = [];
  for (const { e, net, its } of named) {
    // Those of one line are weighed together already.
    if (new Set(its.map((o) => o.line)).size < 2 || isZero(net)) continue;
    const sum = sumOf(its);
    // What they need together comes first, then what one of them needs. That
    // can be as large as the sum too, when they are off in opposite directions.
    const each = its
      .filter((o) => isZero(o.amount + net))
      .map((o) => o.receipt)
      .sort();
    if (!isZero(net + sum) && each.length) {
      const receipt = each.find((x) => !hasOne.has(x)) ?? each[0];
      hasOne.add(receipt);
      out.set(e.name, new Map([[receipt, e.net]]));
      shared.push(e);
      continue;
    }
    // On the wrong side it is still for them.
    if (!isZero(Math.abs(net) - Math.abs(sum))) continue;
    const sign = isZero(net + sum) ? -1 : 1;
    const others = [...e.net].filter(([a, n]) => a !== account && !isZero(n));
    const byReceipt = new Map<string, Net>();
    if (others.length === 1)
      for (const o of its)
        byReceipt.set(
          o.receipt,
          new Map([
            [account, sign * o.amount],
            [others[0][0], -sign * o.amount],
          ])
        );
    else if (!putsRight(its, others)) continue;
    out.set(e.name, byReceipt);
    shared.push(e);

    /** Several cost accounts: each receipt's own amounts, if they fit. */
    function putsRight(of: typeof its, amounts: [string, number][]): boolean {
      if (sign > 0) return false;
      const left = new Map(amounts);
      for (const { line, receipt, amount } of of) {
        if (line.isUnchecked || line.receipts.length > 1) return false;
        const own: Net = new Map([[account!, -amount]]);
        for (const c of line.cost) {
          own.set(c.account, (own.get(c.account) ?? 0) - c.amount.float);
          left.set(c.account, (left.get(c.account) ?? 0) + c.amount.float);
        }
        if (!isZero([...own.values()].reduce((a, n) => a + n, 0))) return false;
        byReceipt.set(receipt, own);
      }
      return [...left.values()].every(isZero);
    }
  }
  // Without a receipt's number, or with the entry's: its opposite, or the same.
  /** Those of `e`, shared as it is. `isExact`: on each account, not only 3389. */
  const follow = (e: Entry, isExact: boolean): Entry[] =>
    entries.filter((x) => {
      const isNamed = x.numbers.includes(e.name);
      if (out.has(x.name) || (x.documents.length && !isNamed)) return false;
      const accounts = isExact ? [...x.net.keys(), ...e.net.keys()] : [account];
      const sign = [1, -1].find((s) =>
        accounts.every((a) =>
          isZero((x.net.get(a) ?? 0) - s * (e.net.get(a) ?? 0))
        )
      );
      if (!sign) return false;
      // As for one receipt: against other costs it can only be in twice.
      if (!isExact && !isNamed && sign < 0) return false;
      const its = [...out.get(e.name)!].map(([receipt, net]): [string, Net] => [
        receipt,
        isExact
          ? new Map([...net].map(([a, n]) => [a, sign * n]))
          : partOf(x, sign * (net.get(account) ?? 0)),
      ]);
      out.set(x.name, new Map(its));
      return true;
    });
  // These also go over what is added on the way.
  for (const e of shared) shared.push(...follow(e, true));
  for (const e of shared) shared.push(...follow(e, true), ...follow(e, false));
  return out;
}

/** `entries` as they count for one line. */
export function entriesFor(
  line: WrongAmounts,
  entries: Entry[],
  shares: Shares
): Entry[] {
  if (!shares.size) return entries;
  return entries.flatMap((e) => {
    const its = shares.get(e.name);
    if (!its) return [e];
    const own = line.receipts.filter((r) => its.has(r));
    // For others, though it can have this one's number as well.
    if (!own.length) return namesLine(e, line) ? [] : [e];
    const net: Net = new Map();
    for (const r of own)
      for (const [a, n] of its.get(r)!) net.set(a, (net.get(a) ?? 0) + n);
    const costs = new Set([...net.keys()].filter((a) => e.costs.has(a)));
    if (!e.documents.length) return [{ ...e, net, costs }];
    const entry = e.numbers.filter((n) => shares.has(n));
    return [
      { ...e, net, costs, documents: own, text: [...own, ...entry].join(', ') },
    ];
  });
}
