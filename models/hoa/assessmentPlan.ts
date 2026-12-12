/**
 * Pacioli #104 P3b (agent-dev; plan-104.md §P3b; words
 * team/agent-dev/words-104-p3b.md with Product/UX's S2, the lead's go
 * 12-11): what drafting the due assessments does, as a pure plan over the
 * schedule's runs and the units on each period's date. No fyo: the tool
 * (agent-tools/hoa/assessments.ts) reads the units (models/hoa/units.ts,
 * core-dev's P3a: activeUnitsOn) and writes the drafts and the runs.
 *
 * - **A run** is one row per (period, unit): drafted, with its invoice, or
 *   skipped, with its code. A skip of the whole period has no unit.
 * - **A skip isn't a run** (Product/UX's S2): the next drafting retries a
 *   skipped unit, or a skipped period, once its cause is fixed. A period
 *   with runs and no skip is done: a unit added later isn't billed for it.
 * - **Runs are read in the order they were recorded.** A unit's last run
 *   is its state; a whole-period skip counts only while it is the period's
 *   last run, so a retry that drafts the units after it settles it.
 * - **A period with no runs** bills every active unit on its date.
 * - **The split is over every active unit on the date**, also when only
 *   some are retried, so a retried unit is billed what it would have been.
 * - **Skips:** NO_ACTIVE_UNITS and the split's SHARE_MISSING and
 *   SHARES_DONT_ADD_UP skip the whole period; UNIT_NO_OWNER skips the unit
 *   and the others go ahead (core-dev's contract).
 */
import type { Money } from 'pesa';
import { SplitBasis, SplitError, splitAssessment } from './split';
import type { ActiveUnit } from './units';

export type { ActiveUnit };

export interface AssessmentRunRow {
  period: string;
  /** null: the whole period. */
  unit: string | null;
  outcome: 'drafted' | 'skipped';
  code: string | null;
}

export type PeriodWork =
  | { period: string; kind: 'new' }
  | { period: string; kind: 'retryPeriod' }
  | { period: string; kind: 'retryUnits'; units: string[] };

export const SKIP_CODES = [
  'NO_ACTIVE_UNITS',
  'SHARE_MISSING',
  'SHARES_DONT_ADD_UP',
  'UNIT_NO_OWNER',
] as const;
export type SkipCode = typeof SKIP_CODES[number];

export interface PlannedDraft {
  unit: string;
  owner: string;
  amount: Money;
  minor: bigint;
}

export interface PlannedSkip {
  /** null: the whole period. */
  unit: string | null;
  code: SkipCode;
  message: string;
}

export interface PeriodPlan {
  period: string;
  kind: PeriodWork['kind'];
  drafts: PlannedDraft[];
  skips: PlannedSkip[];
}

/** The last run of each unit in a period ('' for the whole period). */
function lastByUnit(runs: readonly AssessmentRunRow[], period: string) {
  const m = new Map<string, AssessmentRunRow>();
  for (const r of runs) if (r.period === period) m.set(r.unit ?? '', r);
  return m;
}

/** The units drafted in a period. */
export function draftedUnits(
  runs: readonly AssessmentRunRow[],
  period: string
): Set<string> {
  const out = new Set<string>();
  for (const [unit, r] of lastByUnit(runs, period))
    if (unit && r.outcome === 'drafted') out.add(unit);
  return out;
}

/**
 * The work in each scheduled period (oldest first), from its runs: new,
 * a whole period to retry, some units to retry, or nothing (left out).
 */
export function periodWork(
  periods: readonly string[],
  runs: readonly AssessmentRunRow[]
): PeriodWork[] {
  const out: PeriodWork[] = [];
  for (const period of periods) {
    const last = lastByUnit(runs, period);
    if (last.size === 0) {
      out.push({ period, kind: 'new' });
      continue;
    }
    const rows = runs.filter((r) => r.period === period);
    const latest = rows[rows.length - 1];
    if (latest.unit === null && latest.outcome === 'skipped') {
      out.push({ period, kind: 'retryPeriod' });
      continue;
    }
    const units = [...last]
      .filter(([unit, r]) => unit && r.outcome === 'skipped')
      .map(([unit]) => unit)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (units.length) out.push({ period, kind: 'retryUnits', units });
  }
  return out;
}

export const noOwnerMessage = (unit: string, date: string) =>
  `${unit} has no unit owner on ${date}, so no assessment was drafted for it. Record its unit owner; the next drafting of due assessments bills it.`;

export const noUnitsMessage = (date: string) =>
  `There are no active units on ${date}, so nothing was drafted. Enable or add the units; the next drafting of due assessments bills the period.`;

/**
 * One period's drafts and skips. `active` is every active unit on the
 * period's date; `drafted` the units already drafted in it.
 */
export function planPeriod(
  work: PeriodWork,
  active: readonly ActiveUnit[],
  drafted: ReadonlySet<string>,
  basis: SplitBasis,
  money: { decimals: number; pesa: (v: string) => Money }
): PeriodPlan {
  const { period } = work;
  const plan: PeriodPlan = { period, kind: work.kind, drafts: [], skips: [] };
  const whole = (code: SkipCode, message: string) => {
    plan.skips.push({ unit: null, code, message });
    return plan;
  };
  if (active.length === 0)
    return whole('NO_ACTIVE_UNITS', noUnitsMessage(period));

  let lines;
  try {
    lines = splitAssessment(active, basis, { ...money, date: period });
  } catch (e) {
    if (e instanceof SplitError) return whole(e.code, e.message);
    throw e;
  }
  const byName = new Map(active.map((u) => [u.name, u]));
  const wanted = work.kind === 'retryUnits' ? new Set(work.units) : null;
  for (const line of lines) {
    if (drafted.has(line.unit)) continue;
    if (wanted && !wanted.has(line.unit)) continue;
    const owner = byName.get(line.unit)?.owner ?? null;
    if (!owner) {
      plan.skips.push({
        unit: line.unit,
        code: 'UNIT_NO_OWNER',
        message: noOwnerMessage(line.unit, period),
      });
      continue;
    }
    plan.drafts.push({
      unit: line.unit,
      owner,
      amount: line.amount,
      minor: line.minor,
    });
  }
  return plan;
}
