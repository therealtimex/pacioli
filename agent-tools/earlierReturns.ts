/**
 * Pacioli (issue 277, part 1b): what the return of a year takes off for the
 * losses of the five years before ([C3a], appendix 03-2/TNDN), from what the
 * owner says those years' returns showed.
 *
 * - Decree 320/2025 Art. 7(2): all of a loss that the profit allows, without
 *   a gap, for five years from the year after it. So the amount is worked
 *   out, never chosen. No order is written; oldest first is practice.
 * - The loss is [C1] − [C2] below zero; what a year could take is
 *   [C1] − [C2] above zero.
 * - Nothing is taken off, and every reason is named, when a year or an answer
 *   is missing, when other rules apply, or when an earlier return took off
 *   less or more than it could: that return is its accountant's to correct.
 *
 * finance-architect's reading and cases: team paper 277. Arithmetic only: no
 * reading of the books, nothing stored. The return's page works out its
 * preview with it too, so it imports nothing but the decimals.
 */
import { parseUnits, Units, ZERO } from './decimal';

/** A loss can be taken off in the five years after it. */
export const LOSS_YEARS = 5;

/** The losses from before the oldest of the five years, together. */
export const OLDER = 'older';

export const EARLIER_QUESTIONS = [
  'realEstate',
  'incentive',
  'abroad',
  'reorganised',
  'otherPeriod',
  'exemptIncome',
] as const;
export type EarlierQuestion = typeof EARLIER_QUESTIONS[number];
export type EarlierAnswer = 'yes' | 'no' | 'unknown';

export type EarlierFiled = 'filed' | 'none' | 'suspended' | 'unknown';

export interface EarlierReturn {
  year: number;
  /**
   * `none`: no return, as the company didn't exist yet. `suspended`: none was
   * due, as business was suspended for the whole year (Decree 252/2026 Art.
   * 7(1)(c.1)): neither profit nor loss, and the five years run on.
   */
  filed: EarlierFiled;
  /** [C1], taxable income: below zero in a year with a loss. */
  c1?: Units;
  /** [C2], exempt income. */
  c2?: Units;
  /** The whole year was exempt from the tax. */
  isExempt?: boolean;
  /** What this return took off, by year of the loss, or `older`. */
  took?: Record<string, Units>;
}

export interface EarlierEntry {
  returns: EarlierReturn[];
  answers: Partial<Record<EarlierQuestion, EarlierAnswer>>;
}

/** An entry as it is sent and stored: amounts as text, in đồng. */
export interface EarlierReturnsInput {
  returns: {
    year: string;
    filed: EarlierFiled;
    c1?: string | null;
    c2?: string | null;
    isExempt?: boolean | null;
    took?: { of: string; amount: string }[] | null;
  }[];
  answers: { question: string; answer: EarlierAnswer }[];
}

/** Why nothing is taken off. */
export type EarlierStop =
  | { why: 'missing'; year: number }
  | { why: 'existedBefore'; year: number }
  | { why: 'question'; question: EarlierQuestion; answer: 'yes' | 'unknown' }
  | { why: 'exemptAfterLoss' | 'exemptWithLoss'; year: number }
  | { why: 'tookLess' | 'tookMore'; year: number; amount: Units };

/** A line of appendix 03-2, part I, by its columns. */
export interface LossLine {
  year: number;
  /** (3) */
  loss: Units;
  /** (4) */
  before: Units;
  /** (5) */
  now: Units;
  /** (6): nothing in the loss's last year. */
  left: Units;
  lastYear: number;
  /** What is left in its last year, and can't be used any more. */
  ends: Units;
}

export interface EarlierResult {
  /** [C3a]: 0 with a stop. */
  taken: Units;
  /** The lines of 03-2; none with a stop. */
  lines: LossLine[];
  stops: EarlierStop[];
}

const min = (a: Units, b: Units) => (a < b ? a : b);
const max = (a: Units, b: Units) => (a > b ? a : b);
const sum = (all: Units[]) => all.reduce((n, x) => n + x, ZERO);

/** The five years before the return's, the oldest first. */
export const earlierYears = (year: number): number[] =>
  Array.from({ length: LOSS_YEARS }, (_, i) => year - LOSS_YEARS + i);

/** [C1] − [C2]. */
export const resultOf = (r: EarlierReturn): Units =>
  (r.c1 ?? ZERO) - (r.c2 ?? ZERO);

/**
 * What the return of `year`, with `profit` before earlier losses, takes off.
 */
export function earlierLossesTaken(
  year: number,
  profit: Units,
  entry: EarlierEntry
): EarlierResult {
  const stops: EarlierStop[] = [];
  const losses = new Map<number, { loss: Units; before: Units }>();
  /** What the earlier returns left of each loss, a gap counted as used. */
  const left = new Map<number, Units>();
  let isMissing = false;
  let hasReturn = false;

  for (const y of earlierYears(year)) {
    const r = entry.returns.find((x) => x.year === y);
    if (
      !r ||
      r.filed === 'unknown' ||
      (r.filed === 'filed' && r.c1 === undefined)
    ) {
      stops.push({ why: 'missing', year: y });
      isMissing = true;
      continue;
    }
    if (r.filed === 'none') {
      if (hasReturn) stops.push({ why: 'existedBefore', year: y });
      continue;
    }
    hasReturn = true;
    if (r.filed === 'suspended') continue;
    const net = resultOf(r);
    const profitThen = max(net, ZERO);
    const took = Object.entries(r.took ?? {}).filter(([, v]) => v !== ZERO);

    // More than the year's profit, or than was left of a loss.
    const total = sum(took.map(([, v]) => v));
    let overLoss = ZERO;
    for (const [of, v] of took) {
      if (of === OLDER) continue;
      const loss = losses.get(Number(of));
      const had = left.get(Number(of)) ?? ZERO;
      overLoss += max(v - had, ZERO);
      if (loss) {
        loss.before += v;
        left.set(Number(of), max(had - v, ZERO));
      }
    }
    const over = max(total - profitThen, overLoss);
    if (over > ZERO) stops.push({ why: 'tookMore', year: y, amount: over });

    const open = sum([...left.values()]);
    if (r.isExempt) {
      // Whether an exempt year uses up a loss, or its own can be carried,
      // isn't settled; so it is never called a gap either.
      if (open > ZERO) stops.push({ why: 'exemptAfterLoss', year: y });
      if (net < ZERO) stops.push({ why: 'exemptWithLoss', year: y });
    } else if (!isMissing) {
      // Not after a missing year: it may have used the loss.
      const less = min(max(profitThen - total, ZERO), open);
      if (less > ZERO) {
        stops.push({ why: 'tookLess', year: y, amount: less });
        // Once corrected it is used: the next year isn't asked for it too.
        let rest = less;
        for (const [k, v] of left) {
          const part = min(rest, v);
          left.set(k, v - part);
          rest -= part;
        }
      }
    }
    if (net < ZERO) {
      losses.set(y, { loss: -net, before: ZERO });
      left.set(y, -net);
    }
  }

  for (const question of EARLIER_QUESTIONS) {
    const answer = entry.answers[question] ?? 'unknown';
    if (answer !== 'no') stops.push({ why: 'question', question, answer });
  }
  if (stops.length) return { taken: ZERO, lines: [], stops };

  let rest = max(profit, ZERO);
  const lines = [...losses].map(([y, { loss, before }]) => {
    const open = loss - before;
    const now = min(rest, open);
    rest -= now;
    const lastYear = y + LOSS_YEARS;
    const isLast = lastYear === year;
    return {
      year: y,
      loss,
      before,
      now,
      left: isLast ? ZERO : open - now,
      lastYear,
      ends: isLast ? open - now : ZERO,
    };
  });
  return { taken: sum(lines.map((l) => l.now)), lines, stops: [] };
}

/** The entry for the arithmetic. */
export function earlierEntryOf(input: EarlierReturnsInput): EarlierEntry {
  return {
    returns: input.returns.map(
      (r): EarlierReturn => ({
        year: Number(r.year),
        filed: r.filed,
        ...(r.filed === 'filed'
          ? {
              c1: parseUnits(r.c1 ?? '') ?? undefined,
              c2: parseUnits(r.c2 ?? '') ?? ZERO,
              isExempt: !!r.isExempt,
              took: Object.fromEntries(
                (r.took ?? []).map((x) => [x.of, parseUnits(x.amount) ?? ZERO])
              ),
            }
          : {}),
      })
    ),
    answers: Object.fromEntries(
      input.answers.map((a) => [a.question, a.answer])
    ),
  };
}
