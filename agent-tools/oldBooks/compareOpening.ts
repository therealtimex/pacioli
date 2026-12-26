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
import { Balance, Line, beside, isMemo } from './beside';
import type { OldFile } from './file';

export type { Balance, Line } from './beside';

export type Outcome =
  | 'MATCHES'
  | 'MATCHES_APART_FROM_ROUNDING'
  | 'DOES_NOT_MATCH';

/** An import put `from` on `to`: all of it, or `amount` (debit positive). */
export interface Move {
  from: string;
  to: string;
  amount: Units | null;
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
export const LAST_YEAR = '4211';
export const THIS_YEAR = '4212';
const netOf = (r: TbRow) => r.closeDr - r.closeCr;

/** Balances as the import posts them, by its own rule, and where it put them. */
export function asImported(
  balances: Map<string, Units>,
  moves: Move[],
  decimals: number
) {
  const given = [...balances].filter(([, n]) => n !== ZERO);
  const nets = given.map(([, n]) => n);
  // It refuses a file whose balances don't add up to nothing: then no line
  // took a remainder, and what is missing must not pass for rounding.
  const isEven = abs(nets.reduce((n, x) => n + x, ZERO)) <= EXACT;
  const amounts = isEven
    ? roundBalanced(nets, decimals).amounts
    : nets.map((n) => roundHalfAwayFromZero(n, decimals));
  const old = new Map(given);
  const imported = new Map(given.map(([code], i) => [code, amounts[i]]));
  // Those of a part first: all of the rest can go somewhere else.
  const isPart = (m: Move) => (m.amount === null ? 1 : 0);
  for (const m of [...moves].sort((a, b) => isPart(a) - isPart(b)))
    for (const of of [old, imported]) {
      const n = m.amount ?? of.get(m.from) ?? ZERO;
      if (n === ZERO || m.from === m.to) continue;
      of.set(m.from, (of.get(m.from) ?? ZERO) - n);
      of.set(m.to, (of.get(m.to) ?? ZERO) + n);
    }
  return { old, imported };
}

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

  const { old, imported } = asImported(
    new Map(leaves.map((r) => [r.code, netOf(r)])),
    moves,
    decimals
  );

  const { own, only, agrees, line, codes } = beside({
    file,
    old,
    imported,
    pacioli,
  });
  let lines = codes
    .map(line)
    // The same amount in both is no difference, whatever the import rounded.
    .filter((l) => l.by !== ZERO);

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
