/**
 * Issue 309: an old trial balance in whole đồng, from books that aren't. The
 * old software rounded each total by itself, so it can be off from the sum of
 * the vouchers, and the same files exported again are off again.
 *
 * It counts only where the old journal shows it: its exact total for the
 * account, rounded to a whole amount, is the trial balance's figure. Any other
 * rest stays without a cause, however small.
 */
import {
  Units,
  ZERO,
  abs,
  parseUnits,
  roundHalfAwayFromZero,
} from '../decimal';
import { isMemo } from './beside';
import type { Causes, Sides } from './causes';
import {
  Measure,
  Period,
  PeriodLine,
  bothByOf,
  outcomeOf,
} from './comparePeriod';
import type { OldFile } from './file';

/** The journal's total less the file's figure, when that is rounding. */
const roundedBy = (exact: Units, figure: Units): Units =>
  exact !== figure && roundHalfAwayFromZero(exact, 0) === figure
    ? exact - figure
    : ZERO;

export interface OldRounding {
  period: Period;
  /** What the journal has more than the file, by account, where it is rounding. */
  byAccount: Map<string, Sides>;
}

export function withOldRounding(
  period: Period,
  causes: Pick<Causes, 'accounts'>,
  file: OldFile
): OldRounding {
  const byAccount = new Map<string, Sides>();
  if (!file.isWhole) return { period, byAccount };

  // One figure of the file behind the account. Two of them, as where an import
  // changed a code to one that was in use, are each rounded by themselves.
  const leaves = file.rows.filter(
    (r) => !isMemo(r.code) && !file.hierarchy.parents.has(r.code)
  );
  const counted = new Map<string, number>();
  for (const { code } of leaves) {
    const at = period.codeOf(code);
    counted.set(at, (counted.get(at) ?? 0) + 1);
  }
  const rests = new Map(causes.accounts.map((a) => [a.code, a.rest]));
  const shown = new Map<string, Partial<Record<Measure, Units>>>();
  for (const r of leaves) {
    const { code } = r;
    if (period.codeOf(code) !== code || counted.get(code) !== 1) continue;
    const rest = rests.get(code) ?? { debit: ZERO, credit: ZERO };
    const debit = roundedBy(r.periodDr + rest.debit, r.periodDr);
    const credit = roundedBy(r.periodCr + rest.credit, r.periodCr);
    const closing = roundedBy(
      r.openDr - r.openCr + r.periodDr + rest.debit - r.periodCr - rest.credit,
      r.closeDr - r.closeCr
    );
    if (debit || credit) byAccount.set(code, { debit, credit });
    shown.set(code, { debit, credit, closing });
  }

  const lines = [...period.differences, ...period.rounded].map(
    (l): PeriodLine => {
      const its = shown.get(l.code);
      if (!its) return l;
      const figures = { ...l.figures };
      for (const m of ['debit', 'credit', 'closing'] as const) {
        const [f, by] = [figures[m], its[m]];
        if (f && f.rest !== ZERO && by)
          figures[m] = { ...f, oldRounding: by, rest: f.rest - by };
      }
      return { ...l, figures, bothBy: bothByOf({ figures }) };
    }
  );
  return { period: { ...period, ...outcomeOf(lines, file) }, byAccount };
}

/**
 * What is left can be the old software's rounding of earlier days: less than 1
 * for each account, and in the balances only. The file has such an opening
 * balance whole, so these days can't show it; from the start of the year can.
 */
export function canBeOfEarlierDays(
  { outcome, differences }: Pick<Period, 'outcome' | 'differences'>,
  file: Pick<OldFile, 'isWhole'>
): boolean {
  const one = parseUnits('1')!;
  const rest = (l: PeriodLine, m: Measure) => l.figures[m]?.rest ?? ZERO;
  return (
    file.isWhole &&
    outcome === 'DOES_NOT_MATCH' &&
    differences.every(
      (l) =>
        rest(l, 'debit') === ZERO &&
        rest(l, 'credit') === ZERO &&
        abs(rest(l, 'opening')) < one &&
        abs(rest(l, 'closing')) < one
    )
  );
}
