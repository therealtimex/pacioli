/**
 * Issue 309, first step: the old books' closing balances beside the opening
 * balances in Pacioli. It only says what is; it corrects nothing.
 *
 * Net on each account: a company's advances and debts on 131 are one figure
 * here, and `bothSides` says where the old books have two. Every difference
 * is split into what the import's own rounding gives and the rest. A rest,
 * however small, is a difference: there is no limit below which it isn't.
 */
import {
  Units,
  ZERO,
  abs,
  parseUnits,
  roundHalfAwayFromZero,
} from '../decimal';
import { roundBalanced } from '../imports/rounding';
import type { TbRow } from '../imports/trialBalance';
import type { OldFile } from './file';

export type Outcome =
  | 'MATCHES'
  | 'MATCHES_APART_FROM_ROUNDING'
  | 'DOES_NOT_MATCH';

/** An account in Pacioli, with all below it. Debit positive. */
export interface Balance {
  code: string;
  name: string;
  parent: string | null;
  net: Units;
}
/** An import put `from` on `to`: all of it, or `amount` (debit positive). */
export interface Move {
  from: string;
  to: string;
  amount: Units | null;
}

export interface Line {
  code: string;
  name: string;
  /** Null: this side doesn't have the account. */
  old: Units | null;
  pacioli: Units | null;
  /** Pacioli less old, and its two parts. */
  by: Units;
  rounding: Units;
  rest: Units;
  /** The nearest account above it that agrees as a whole. */
  within: string | null;
}
export interface Opening {
  outcome: Outcome;
  /** With a rest, the largest first. */
  differences: Line[];
  /** Only what rounding explains. */
  rounded: Line[];
  /** Last year's result is on 4211 now, and 421 agrees. */
  yearResult: Units | null;
  /** The old books have both sides here; Pacioli has the net. */
  bothSides: { code: string; debit: Units; credit: Units }[];
  /** Every balance is on the other side: the file's columns are swapped. */
  isReversed: boolean;
  /** Revenue, costs and results that still have a balance. */
  notClosed: string[];
  moves: Move[];
}

const EXACT = parseUnits('0.001')!;
const LAST_YEAR = '4211';
const THIS_YEAR = '4212';
const isMemo = (code: string) => code.startsWith('0');
const netOf = (r: TbRow) => r.closeDr - r.closeCr;

export function compareOpening({
  file,
  pacioli,
  moves = [],
  decimals,
  isYearStart,
}: {
  file: OldFile;
  pacioli: Balance[];
  moves?: Move[];
  /** Of the company's currency: what the import rounds to. */
  decimals: number;
  /** The opening day is the first one of a financial year. */
  isYearStart: boolean;
}): Opening {
  const rows = file.rows.filter((r) => !isMemo(r.code));
  const leaves = rows.filter((r) => !file.hierarchy.parents.has(r.code));
  const rowOf = new Map(rows.map((r) => [r.code, r]));

  // What the import would have posted, by its own rule.
  const given = leaves.filter((r) => netOf(r) !== ZERO);
  const nets = given.map(netOf);
  // It refuses a file whose balances don't add up to nothing: then no line
  // took a remainder, and what is missing must not pass for rounding.
  const isEven = abs(nets.reduce((n, x) => n + x, ZERO)) <= EXACT;
  const amounts = isEven
    ? roundBalanced(nets, decimals).amounts
    : nets.map((n) => roundHalfAwayFromZero(n, decimals));
  const old = new Map<string, Units>();
  const imported = new Map<string, Units>();
  const add = (to: Map<string, Units>, code: string, n: Units) =>
    to.set(code, (to.get(code) ?? ZERO) + n);
  given.forEach((r, i) => {
    add(old, r.code, netOf(r));
    add(imported, r.code, amounts[i]);
  });
  // Those of a part first: all of the rest can go somewhere else.
  const isPart = (m: Move) => (m.amount === null ? 1 : 0);
  for (const m of [...moves].sort((a, b) => isPart(a) - isPart(b)))
    for (const of of [old, imported]) {
      const n = m.amount ?? of.get(m.from) ?? ZERO;
      if (n === ZERO || m.from === m.to) continue;
      add(of, m.from, -n);
      add(of, m.to, n);
    }

  const here = new Map(pacioli.map((b) => [b.code, b]));
  const parentOf = (code: string) =>
    here.get(code)?.parent ?? file.hierarchy.parentOf.get(code) ?? null;
  /** From the nearest up, each once. */
  const above = (code: string) => {
    const out: string[] = [];
    for (let p = parentOf(code); p && !out.includes(p); p = parentOf(p))
      out.push(p);
    return out;
  };
  // An account that the old books don't divide: all that is below it here.
  const own = new Map<string, Units>();
  for (const code of old.keys()) own.set(code, here.get(code)?.net ?? ZERO);
  for (const code of old.keys()) {
    const over = above(code).find((p) => old.has(p));
    if (over) own.set(over, own.get(over)! - (here.get(code)?.net ?? ZERO));
  }
  const agrees = (code: string) => {
    const under = [...old.keys()].filter((c) =>
      [c, ...above(c)].includes(code)
    );
    const sum = under.reduce((n, c) => n + imported.get(c)!, ZERO);
    return here.has(code) && here.get(code)!.net === sum;
  };
  // Without what is below it: an account can have got sub-accounts later.
  const alone = new Map(pacioli.map((b) => [b.code, b.net]));
  for (const b of pacioli)
    if (b.parent && alone.has(b.parent))
      alone.set(b.parent, alone.get(b.parent)! - b.net);
  const only = pacioli.filter(
    (b) =>
      !isMemo(b.code) &&
      alone.get(b.code) !== ZERO &&
      ![b.code, ...above(b.code)].some((c) => old.has(c)) &&
      // Only the old books divide it: the accounts below it say so.
      !agrees(b.code)
  );

  const line = (code: string): Line => {
    const was = old.get(code) ?? ZERO;
    const now = own.get(code) ?? alone.get(code) ?? ZERO;
    const rounding = (imported.get(code) ?? ZERO) - was;
    return {
      code,
      name: here.get(code)?.name ?? rowOf.get(code)?.name ?? '',
      old: old.has(code) ? was : null,
      pacioli: here.has(code) ? now : null,
      by: now - was,
      rounding,
      rest: now - was - rounding,
      within: above(code).find(agrees) ?? null,
    };
  };
  let lines = [...old.keys(), ...only.map((b) => b.code)]
    .map(line)
    .filter((l) => l.by !== ZERO || l.rounding !== ZERO);

  let yearResult: Units | null = null;
  const [last, now] = [LAST_YEAR, THIS_YEAR].map((c) =>
    lines.find((l) => l.code === c)
  );
  if (
    isYearStart &&
    last &&
    now &&
    now.old !== null &&
    now.rest !== ZERO &&
    now.rest === -last.rest &&
    (now.pacioli ?? ZERO) === ZERO &&
    agrees('421')
  ) {
    yearResult = last.rest;
    lines = lines.filter((l) => l !== last && l !== now);
  }

  const differences = lines
    .filter((l) => l.rest !== ZERO)
    .sort((a, b) =>
      abs(a.rest) === abs(b.rest)
        ? a.code < b.code
          ? -1
          : 1
        : abs(a.rest) > abs(b.rest)
        ? -1
        : 1
    );
  const rounded = lines.filter((l) => l.rest === ZERO);
  return {
    outcome:
      differences.length || file.problems.length
        ? 'DOES_NOT_MATCH'
        : rounded.length
        ? 'MATCHES_APART_FROM_ROUNDING'
        : 'MATCHES',
    differences,
    rounded,
    yearResult,
    bothSides: rows
      .filter((r) => r.closeDr !== ZERO && r.closeCr !== ZERO)
      .map((r) => ({ code: r.code, debit: r.closeDr, credit: r.closeCr })),
    isReversed:
      old.size > 0 &&
      !only.length &&
      [...old].every(([c, n]) => own.get(c) === -n && n !== ZERO),
    notClosed: leaves
      .filter((r) => /^[5-9]/.test(r.code) && netOf(r) !== ZERO)
      .map((r) => r.code),
    moves,
  };
}
