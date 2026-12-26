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
import {
  LAST_YEAR,
  Move,
  Outcome,
  THIS_YEAR,
  asImported,
} from './compareOpening';
import { MoveGroup, moveGroups } from './moveGroups';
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
  /** Accounts that are in its figures: see `Period.together`. */
  comparedWith: string[];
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
  /** What an import put on another code, and the figures agree that way. */
  moves: Move[];
  /** Codes that an import joined, and that agree neither way by themselves. */
  together: Together[];
  /** One book has last year's result on 4211 from the start, one moves it. */
  yearResult: Units | null;
  /** The old books closed to 911 in these days; Pacioli didn't. */
  isClosedOnlyInOld: boolean;
  /** Moved by an import, and again by an entry that both books have. */
  movedTwice: Move[];
  /**
   * The compared account on which a code counts; for one that Pacioli doesn't
   * have, the account above it that it has.
   */
  codeOf: (code: string) => string;
  /** The old books' movements, by such an account. */
  turnover: { debit: Map<string, Units>; credit: Map<string, Units> };
}
export interface Together extends MoveGroup {
  /** The old books made these moves themselves in the period: left out. */
  inOld: { from: string; to: string; amount: Units }[];
  /** At the end it is on `to` here and still on `from` in the old books. */
  atEnd: { from: string; to: string; amount: Units }[];
}

const sum = (a: Units | undefined, b: Units) => (a ?? ZERO) + b;

const restOf = (l: PeriodLine, m: Measure) => l.figures[m]?.rest ?? ZERO;
/** Debit and credit are off by the same, and the balances agree. */
export const bothByOf = (l: Pick<PeriodLine, 'figures'>): Units | null => {
  const rest = (m: Measure) => l.figures[m]?.rest ?? ZERO;
  return rest('opening') === ZERO && rest('closing') === ZERO && rest('debit')
    ? rest('debit')
    : null;
};
/** The lines that differ, the largest first, and those that rounding explains. */
export function outcomeOf(
  lines: PeriodLine[],
  file: OldFile
): Pick<Period, 'outcome' | 'differences' | 'rounded' | 'balancesAgree'> {
  const most = (l: PeriodLine) =>
    MEASURES.map((m) => abs(restOf(l, m))).reduce((a, b) => (a > b ? a : b));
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
      differences.every((l) => !restOf(l, 'opening') && !restOf(l, 'closing')),
  };
}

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

  const groups = moveGroups(moves);
  const base = {
    file,
    leaves,
    here,
    pacioli,
    groups,
    rounding,
    isStart,
    decimals,
  };
  // An import's change of codes was right on its day. Later the old books may
  // have made it too, or the amount may be gone: so each group first as the
  // file has it. Only while the old books have something on an old code that
  // Pacioli hasn't: as the import moved it, and otherwise together.
  const asFiled = figuresOf(base, []);
  const isRight = (f: Figures, g: MoveGroup) =>
    g.codes.every((c) =>
      MEASURES.every((m) => {
        const { by, rest } = f.sides[m].line(c);
        return by === ZERO || rest === ZERO;
      })
    );
  const isStillOld = (m: Move) =>
    stillToMove(m, asFiled) !== ZERO ||
    (m.amount === null &&
      !isUsed(here.get(m.from)) &&
      Boolean(asFiled.old.debit.get(m.from) || asFiled.old.credit.get(m.from)));
  const twice = groups.flatMap((g) =>
    g.moves.filter((m) => isMovedTwice(m, asFiled, here))
  );
  const changed = groups.filter(
    (g) =>
      !isRight(asFiled, g) &&
      g.moves.some(isStillOld) &&
      !g.moves.some((m) => twice.includes(m))
  );
  const figures = figuresOf(
    base,
    changed.flatMap((g) => g.moves)
  );
  const { sides, old, codes, inOld } = figures;
  const joined = changed
    .filter((g) => !isRight(figures, g))
    .map(
      (g): Together => ({
        ...g,
        inOld: movedInOld(g, asFiled),
        atEnd: apartAtEnd(g, asFiled),
      })
    )
    // A whole code that Pacioli never used: its figures are on the new one.
    .filter(
      (g) =>
        g.inOld.length ||
        g.moves.some((m) => m.amount !== null || isUsed(here.get(m.from)))
    );
  const inJoined = new Set(joined.flatMap((g) => g.codes));

  const divided = new Set(pacioli.map((b) => b.parent));
  // An account that only the old books have can only be entered on the one
  // above it here: 64221 there is 6422, unless Pacioli divides that otherwise.
  const usable = (code: string) => {
    if (here.has(code)) return code;
    const up = sides.closing.above(code).find((c) => here.has(c));
    return up === undefined || divided.has(up) ? code : inOld(up);
  };
  const codeOf = (code: string) => {
    const at = inOld(code);
    return joined.find((g) => g.codes.includes(at))?.codes[0] ?? usable(at);
  };
  const byCode = (of: Map<string, Units>) => {
    const out = new Map<string, Units>();
    for (const [code, n] of of)
      out.set(codeOf(code), sum(out.get(codeOf(code)), n));
    return out;
  };

  const lineOf = (
    code: string,
    comparedWith: string[],
    of: (m: Measure) => Line | null
  ): PeriodLine => {
    const its = Object.fromEntries(
      MEASURES.map((m) => {
        const l = of(m);
        // The same amount in both is no difference, whatever an import rounded.
        return [m, l && l.by !== ZERO ? l : null];
      })
    ) as PeriodLine['figures'];
    const above = [code, ...comparedWith].map((c) => sides.closing.above(c));
    return {
      code,
      name: sides.closing.line(code).name,
      comparedWith,
      figures: its,
      bothBy: bothByOf({ figures: its }),
      within:
        above[0].find(
          (up) =>
            above.every((of) => of.includes(up)) &&
            MEASURES.every((m) => sides[m].agrees(up))
        ) ?? null,
    };
  };
  const all = [...new Set(MEASURES.flatMap((m) => sides[m].codes))];
  let lines = [
    ...all
      .filter((code) => !inJoined.has(code))
      .map((code) =>
        lineOf(code, [], (m) =>
          sides[m].codes.includes(code) ? sides[m].line(code) : null
        )
      ),
    ...joined.map((g) => {
      const [code, ...others] = g.codes;
      return lineOf(code, others, (m) => sumOf(g, m, asFiled));
    }),
  ].filter((l) => MEASURES.some((m) => l.figures[m]));

  const yearResult = lastYearsResult(lines);
  if (yearResult !== null)
    lines = lines.filter((l) => ![LAST_YEAR, THIS_YEAR].includes(l.code));

  const split = outcomeOf(lines, file);
  const isSwapped = (code: string) =>
    sides.debit.own.get(code) === old.credit.get(code) &&
    sides.credit.own.get(code) === old.debit.get(code) &&
    sides.closing.own.get(code) === -old.closing.get(code)!;
  return {
    ...split,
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
      split.differences.length > 0 &&
      !MEASURES.some((m) => sides[m].only.length) &&
      [...codes].every(isSwapped),
    moves: changed
      .filter((g) => !inJoined.has(g.codes[0]))
      .flatMap((g) => g.moves),
    together: joined,
    yearResult,
    movedTwice: twice
      .filter(isWholeOrResult)
      .map((m) => ({ ...m, amount: stillToMove(m, asFiled) })),
    codeOf,
    turnover: { debit: byCode(old.debit), credit: byCode(old.credit) },
    isClosedOnlyInOld:
      leaves.some(
        (r) => r.code.startsWith(RESULT) && Boolean(r.periodDr || r.periodCr)
      ) && !pacioli.some((t) => t.code.startsWith(RESULT) && hasTurnover(t)),
  };
}

const RESULT = '911';

const hasTurnover = (t?: Turnover) => Boolean(t && (t.debit || t.credit));
const isUsed = (t?: Turnover) => Boolean(t && (t.opening || hasTurnover(t)));

interface Figures {
  old: Record<Measure, Map<string, Units>>;
  codes: Set<string>;
  sides: Record<Measure, ReturnType<typeof beside>>;
  /** The old books' account on which a code counts. */
  inOld: (code: string) => string;
}

/** Both books, account by account, with `moves` made in the old ones too. */
function figuresOf(
  {
    file,
    leaves,
    here,
    pacioli,
    groups,
    rounding,
    isStart,
    decimals,
  }: {
    file: OldFile;
    leaves: OldFile['rows'];
    here: Map<string, Turnover>;
    pacioli: Turnover[];
    groups: MoveGroup[];
    rounding: Map<string, Rounded>;
    isStart: boolean;
    decimals: number;
  },
  moves: Move[]
): Figures {
  // The opening, as the import put it; later its written changes count.
  const opening = asImported(
    new Map(leaves.map((r) => [r.code, r.openDr - r.openCr])),
    moves,
    decimals
  );
  const old: Figures['old'] = {
    opening: opening.old,
    debit: new Map(leaves.map((r) => [r.code, r.periodDr])),
    credit: new Map(leaves.map((r) => [r.code, r.periodCr])),
    closing: new Map(),
  };
  // A code that an import changed altogether, unless Pacioli used it since.
  const changed = new Map<string, string>();
  for (const { from, to, amount } of moves)
    if (amount === null && !hasTurnover(here.get(from))) {
      changed.set(from, to);
      for (const m of ['debit', 'credit'] as const) {
        const n = old[m].get(from);
        if (!n) continue;
        old[m].set(from, ZERO);
        old[m].set(to, sum(old[m].get(to), n));
      }
    }
  const codes = new Set([
    ...(['opening', 'debit', 'credit'] as const).flatMap((m) => [
      ...old[m].keys(),
    ]),
    ...groups.flatMap((g) => g.codes),
  ]);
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
      if (codes.has(c)) return changed.get(c) ?? c;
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
  return { old, codes, sides, inOld };
}

/**
 * What the old books still have on the old code at the start of the period and
 * Pacioli doesn't, up to what the import moved (finance-architect). Without it
 * a missing entry between the two codes would pass for the import's change.
 */
function stillToMove({ from, amount: part }: Move, f: Figures): Units {
  const amount = part ?? f.old.opening.get(from) ?? ZERO;
  return commonOf(amount, -f.sides.opening.line(from).rest);
}
/**
 * The import had moved it, the old books moved it in these days, and the same
 * entry stands in Pacioli: there it is moved twice (finance-architect).
 * Between accounts in daily use both sides are common, so there the old code
 * must have lost it too.
 */
function isMovedTwice(
  move: Move,
  f: Figures,
  here: Map<string, Turnover>
): boolean {
  const amount = stillToMove(move, f);
  if (amount === ZERO) return false;
  const [leaves, comes] =
    amount < ZERO
      ? (['debit', 'credit'] as const)
      : (['credit', 'debit'] as const);
  const { from, to } = move;
  const n = abs(amount);
  return (
    (f.old[leaves].get(from) ?? ZERO) >= n &&
    (f.old[comes].get(to) ?? ZERO) >= n &&
    (here.get(from)?.[leaves] ?? ZERO) >= n &&
    (here.get(to)?.[comes] ?? ZERO) >= n &&
    (isWholeOrResult(move) ||
      commonOf(amount, f.old.closing.get(from) ?? ZERO) !== amount)
  );
}
/** Not in daily use: an entry between them is that change and no other. */
const isWholeOrResult = ({ from, to, amount }: Move) =>
  amount === null || (from === THIS_YEAR && to === LAST_YEAR);

/** The smaller of two amounts on the same side; on different ones nothing. */
const commonOf = (a: Units, b: Units): Units =>
  a === ZERO || b === ZERO || a < ZERO !== b < ZERO
    ? ZERO
    : abs(a) < abs(b)
    ? a
    : b;

/** What stands on two codes at the end: together, a match doesn't show it. */
function apartAtEnd(g: MoveGroup, { sides }: Figures): Together['atEnd'] {
  const left = new Map(
    g.codes.map((c) => [c, sides.closing.line(c).rest] as const)
  );
  return g.moves.flatMap(({ from, to }) => {
    const amount = commonOf(left.get(to)!, -left.get(from)!);
    if (amount === ZERO) return [];
    left.set(to, left.get(to)! - amount);
    left.set(from, left.get(from)! + amount);
    return [{ from, to, amount }];
  });
}

/** The figures of a group as one account, without what only moved inside it. */
function sumOf(g: Together, m: Measure, { sides }: Figures): Line {
  const its = g.codes.map((c) => sides[m].line(c));
  const add = (of: (l: Line) => Units) => its.reduce((n, l) => n + of(l), ZERO);
  const inside =
    m === 'debit' || m === 'credit'
      ? g.inOld.reduce((n, x) => n + abs(x.amount), ZERO)
      : ZERO;
  return {
    ...its[0],
    old: add((l) => l.old ?? ZERO) - inside,
    pacioli: add((l) => l.pacioli ?? ZERO),
    by: add((l) => l.by) + inside,
    rounding: add((l) => l.rounding),
    rest: add((l) => l.rest) + inside,
  };
}

/**
 * An import's moves that the old books entered in these days themselves: they
 * had the amount on the old code, have it on the right side of both codes, and
 * without it debit and credit are nearer to Pacioli's.
 */
function movedInOld(g: MoveGroup, figures: Figures): Together['inOld'] {
  const { old, sides } = figures;
  const rest = (m: 'debit' | 'credit') =>
    g.codes.reduce((n, c) => n + sides[m].line(c).rest, ZERO);
  let [debit, credit] = [rest('debit'), rest('credit')];
  const out: Together['inOld'] = [];
  for (const move of g.moves) {
    const { from, to } = move;
    const amount = stillToMove(move, figures);
    const n = abs(amount);
    if (n === ZERO) continue;
    // A credit balance leaves by a debit, and comes to the other as a credit.
    const [leaves, comes] =
      amount < ZERO
        ? (['debit', 'credit'] as const)
        : (['credit', 'debit'] as const);
    const hasBoth =
      (old[leaves].get(from) ?? ZERO) >= n && (old[comes].get(to) ?? ZERO) >= n;
    const isNearer =
      abs(debit + n) + abs(credit + n) < abs(debit) + abs(credit);
    if (!hasBoth || !isNearer) continue;
    debit += n;
    credit += n;
    out.push({ from, to, amount });
  }
  return out;
}

/**
 * At the turn of the year one of the books has last year's result on 4211 in
 * its opening, and the other moves it there by an entry of the period. The
 * closings agree, and one amount is all that differs.
 */
function lastYearsResult(lines: PeriodLine[]): Units | null {
  const [last, now] = [LAST_YEAR, THIS_YEAR].map((c) =>
    lines.find((l) => l.code === c)
  );
  if (!last || !now || last.comparedWith.length || now.comparedWith.length)
    return null;
  const rest = restOf;
  const by = rest(last, 'opening');
  if (
    by === ZERO ||
    rest(now, 'opening') !== -by ||
    rest(last, 'closing') !== ZERO ||
    rest(now, 'closing') !== ZERO
  )
    return null;
  // Pacioli's entry has the amount in its turnover, or the old books' has.
  const [inLast, inNow] =
    by > ZERO ? (['credit', 'debit'] as const) : (['debit', 'credit'] as const);
  if (
    rest(last, inLast) === abs(by) &&
    rest(now, inNow) === abs(by) &&
    rest(last, inNow) === ZERO &&
    rest(now, inLast) === ZERO
  )
    return -by;
  if (
    rest(last, inNow) === -abs(by) &&
    rest(now, inLast) === -abs(by) &&
    rest(last, inLast) === ZERO &&
    rest(now, inNow) === ZERO
  )
    return by;
  return null;
}
