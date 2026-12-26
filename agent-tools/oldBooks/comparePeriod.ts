/**
 * Issue 309, second step: a period of the old books beside the same days in
 * Pacioli: opening, debit, credit and closing of each account. It only says
 * what is; it corrects nothing and names no cause.
 *
 * Rounding counts only where it is shown: at the start of the books by the
 * import's own rule, and later by the changes that an import wrote down for
 * an entry that is posted. All else that differs is a difference.
 */
import { Units, ZERO, abs } from '../decimal';
import { Balance, Line, beside, isMemo } from './beside';
import { Move, Outcome, asImported } from './compareOpening';
import type { OldFile } from './file';

export const MEASURES = ['opening', 'debit', 'credit', 'closing'] as const;
export type Measure = typeof MEASURES[number];

/** An account in Pacioli, with all below it. `opening`: debit positive. */
export interface Turnover extends Omit<Balance, 'net'> {
  opening: Units;
  debit: Units;
  credit: Units;
}
/**
 * What imports changed by rounding: posted less given. `opening` is net (debit
 * positive); `debit` and `credit` are each on their own side.
 */
export interface Rounded {
  opening: Units;
  debit: Units;
  credit: Units;
}

export interface PeriodLine {
  code: string;
  name: string;
  /** Null: it agrees there, to the last digit. */
  figures: Record<Measure, Line | null>;
  /** Its balances agree; debit and credit are off by this, both. */
  bothBy: Units | null;
  /** The nearest account above it that agrees as a whole, in all four. */
  within: string | null;
}
export interface Period {
  outcome: Outcome;
  differences: PeriodLine[];
  rounded: PeriodLine[];
  /** Every opening and closing agrees, apart from rounding. */
  balancesAgree: boolean;
  /** The old books have both sides here; Pacioli has the net. */
  bothSides: {
    code: string;
    at: 'opening' | 'closing';
    debit: Units;
    credit: Units;
  }[];
  /** All is on the other side: the file's columns are swapped. */
  isReversed: boolean;
  moves: Move[];
}

const sum = (a: Units | undefined, b: Units) => (a ?? ZERO) + b;

export function comparePeriod({
  file,
  pacioli,
  moves = [],
  rounding,
  isStart,
  decimals,
}: {
  file: OldFile;
  pacioli: Turnover[];
  moves?: Move[];
  rounding: Map<string, Rounded>;
  /** The books open on the first day, with nothing before it. */
  isStart: boolean;
  /** Of the company's currency: what the import rounds to. */
  decimals: number;
}): Period {
  const rows = file.rows.filter((r) => !isMemo(r.code));
  const leaves = rows.filter((r) => !file.hierarchy.parents.has(r.code));
  const here = new Map(pacioli.map((b) => [b.code, b]));

  // The opening, as the import put it; later its written changes count.
  const opening = asImported(
    new Map(leaves.map((r) => [r.code, r.openDr - r.openCr])),
    moves,
    decimals
  );
  const old: Record<Measure, Map<string, Units>> = {
    opening: opening.old,
    debit: new Map(leaves.map((r) => [r.code, r.periodDr])),
    credit: new Map(leaves.map((r) => [r.code, r.periodCr])),
    closing: new Map(),
  };
  // A code that an import changed altogether, unless Pacioli used it since.
  for (const { from, to, amount } of moves)
    if (amount === null && from !== to && !hasTurnover(here.get(from)))
      for (const m of ['debit', 'credit'] as const) {
        const n = old[m].get(from);
        if (!n) continue;
        old[m].set(from, ZERO);
        old[m].set(to, sum(old[m].get(to), n));
      }
  const codes = new Set(
    (['opening', 'debit', 'credit'] as const).flatMap((m) => [...old[m].keys()])
  );
  const imported: typeof old = {
    opening: opening.imported,
    debit: new Map(),
    credit: new Map(),
    closing: new Map(),
  };
  // By how much a row of the file doesn't add up: `file.problems` tells it.
  const gaps = new Map(
    leaves.map((r) => [
      r.code,
      r.closeDr - r.closeCr - (r.openDr - r.openCr + r.periodDr - r.periodCr),
    ])
  );
  // An account that the old books don't have counts on the one above it.
  const parentOf = (code: string) =>
    here.get(code)?.parent ?? file.hierarchy.parentOf.get(code) ?? null;
  const inOld = (code: string) => {
    const seen = new Set<string>();
    for (let c: string | null = code; c && !seen.has(c); c = parentOf(c)) {
      if (codes.has(c)) return c;
      seen.add(c);
    }
    return code;
  };
  const written = new Map<string, Rounded>();
  for (const [code, r] of rounding) {
    const was = written.get(inOld(code));
    written.set(inOld(code), {
      opening: sum(was?.opening, r.opening),
      debit: sum(was?.debit, r.debit),
      credit: sum(was?.credit, r.credit),
    });
  }
  for (const code of codes) {
    for (const m of ['opening', 'debit', 'credit'] as const) {
      const was = old[m].get(code) ?? ZERO;
      old[m].set(code, was);
      // Its own rule holds for the opening entry; later its written changes.
      if (m !== 'opening' || !isStart)
        imported[m].set(code, was + (written.get(code)?.[m] ?? ZERO));
    }
    for (const of of [old, imported])
      of.closing.set(
        code,
        (of.opening.get(code) ?? ZERO) +
          of.debit.get(code)! -
          of.credit.get(code)! +
          (gaps.get(code) ?? ZERO)
      );
  }

  const net: Record<Measure, (t: Turnover) => Units> = {
    opening: (t) => t.opening,
    debit: (t) => t.debit,
    credit: (t) => t.credit,
    closing: (t) => t.opening + t.debit - t.credit,
  };
  const sides = Object.fromEntries(
    MEASURES.map((m) => [
      m,
      beside({
        file,
        old: old[m],
        imported: imported[m],
        pacioli: pacioli.map((t) => ({ ...t, net: net[m](t) })),
      }),
    ])
  ) as Record<Measure, ReturnType<typeof beside>>;

  const all = [...new Set(MEASURES.flatMap((m) => sides[m].codes))];
  const lines = all
    .map((code): PeriodLine => {
      const figures = Object.fromEntries(
        MEASURES.map((m) => {
          const l = sides[m].codes.includes(code) ? sides[m].line(code) : null;
          return [m, l && (l.by !== ZERO || l.rounding !== ZERO) ? l : null];
        })
      ) as PeriodLine['figures'];
      const rest = (m: Measure) => figures[m]?.rest ?? ZERO;
      const isOnlyTurnover =
        rest('opening') === ZERO && rest('closing') === ZERO;
      return {
        code,
        name: sides.closing.line(code).name,
        figures,
        bothBy: isOnlyTurnover && rest('debit') ? rest('debit') : null,
        within:
          sides.closing
            .above(code)
            .find((up) => MEASURES.every((m) => sides[m].agrees(up))) ?? null,
      };
    })
    .filter((l) => MEASURES.some((m) => l.figures[m]));

  const most = (l: PeriodLine) =>
    MEASURES.map((m) => abs(l.figures[m]?.rest ?? ZERO)).reduce((a, b) =>
      a > b ? a : b
    );
  const differences = lines
    .filter((l) => most(l) !== ZERO)
    .sort((a, b) =>
      most(a) === most(b)
        ? a.code < b.code
          ? -1
          : 1
        : most(a) > most(b)
        ? -1
        : 1
    );
  const rounded = lines.filter((l) => most(l) === ZERO);
  const isSwapped = (code: string) =>
    sides.debit.own.get(code) === old.credit.get(code) &&
    sides.credit.own.get(code) === old.debit.get(code) &&
    sides.closing.own.get(code) === -old.closing.get(code)!;
  return {
    outcome:
      differences.length || file.problems.length
        ? 'DOES_NOT_MATCH'
        : rounded.length
        ? 'MATCHES_APART_FROM_ROUNDING'
        : 'MATCHES',
    differences,
    rounded,
    balancesAgree:
      !file.problems.length &&
      differences.every(
        (l) => !l.figures.opening?.rest && !l.figures.closing?.rest
      ),
    bothSides: rows.flatMap((r) => [
      ...(r.openDr && r.openCr
        ? [
            {
              code: r.code,
              at: 'opening' as const,
              debit: r.openDr,
              credit: r.openCr,
            },
          ]
        : []),
      ...(r.closeDr && r.closeCr
        ? [
            {
              code: r.code,
              at: 'closing' as const,
              debit: r.closeDr,
              credit: r.closeCr,
            },
          ]
        : []),
    ]),
    isReversed:
      differences.length > 0 &&
      !MEASURES.some((m) => sides[m].only.length) &&
      [...codes].every(isSwapped),
    moves,
  };
}

const hasTurnover = (t?: Turnover) => Boolean(t && (t.debit || t.credit));
