/** #128: VND payroll inputs, foreign-currency drafts and PIT reconciliation. */
import type { Fyo } from 'fyo';
import {
  booksCurrency,
  vndFiguresFor,
  refKey,
  VND_RATE_PATTERN,
  VndRateRow,
} from 'models/regionalModels/vn/vndFigures';
import { getCurrencyMinorUnit } from 'utils/currency';
import { parseUnits, Units, WHOLE, ZERO, abs } from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { ledgerDateToISO } from '../money';
import type { PayrollRun } from './vnPayroll';

export const unitDecimals = (fyo: Fyo) =>
  getCurrencyMinorUnit(booksCurrency(fyo))?.decimals ?? 2;

/** Exact division and half-away rounding at the books currency's minor unit. */
export function vndToBooks(
  amount: Units,
  rate: string,
  decimals: number
): Units {
  const r = parseUnits(rate);
  if (!VND_RATE_PATTERN.test(rate) || r === null || r <= ZERO)
    throw fieldError(
      'vndRate',
      'Give the VND for one unit of the books currency, as a positive decimal string.'
    );
  const step = WHOLE / 10n ** BigInt(decimals);
  const numerator = abs(amount) * WHOLE;
  const denominator = r * step;
  const rounded =
    numerator / denominator +
    ((numerator % denominator) * 2n >= denominator ? 1n : 0n);
  return (amount < ZERO ? -1n : 1n) * rounded * step;
}

export type PitSourceRun = {
  index: number;
  run: PayrollRun;
  journalEntry?: string;
};
export type PitRateSource = {
  referenceType: string;
  referenceName: string;
  rate: string;
  source: string | null;
  basis: string;
  history: VndRateRow[];
  draft?: boolean;
};

function entryError(
  field: string,
  document: string,
  period: string,
  message: string
) {
  return new AgentToolError('VALIDATION_ERROR', message, {
    reason: 'PIT_PAYROLL_ENTRY_INVALID',
    field,
    document,
    period,
  });
}

/** Every run is linked explicitly: two runs in one month may have different rates. */
export async function pitRunsInBooks(
  fyo: Fyo,
  runs: PitSourceRun[],
  periodOf: (fyo: Fyo, name: string) => Promise<string | null>,
  pitAccount: string
): Promise<{
  byMonth: Map<string, Units>;
  declaredTotal: Units;
  rateSources: PitRateSource[];
}> {
  const nonzero = runs.filter(
    (r) => (parseUnits(r.run.totals.pit) ?? ZERO) !== ZERO
  );
  const unlinked = nonzero.filter((r) => !r.journalEntry?.trim());
  if (unlinked.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `To check ${booksCurrency(
        fyo
      )} books, name the payroll journalEntry for each run with tax withheld: ${unlinked
        .map((r) => `runs[${r.index}] (${r.run.period})`)
        .join(
          ', '
        )}. The payroll figures remain in VND; each entry supplies its own rate.`,
      {
        reason: 'PIT_PAYROLL_ENTRY_REQUIRED',
        field: 'runs',
        runs: unlinked.map((r) => ({ index: r.index, period: r.run.period })),
      }
    );
  const seen = new Set<string>();
  const drafts = new Set<string>();
  for (const r of nonzero) {
    const name = r.journalEntry!.trim();
    const field = `runs[${r.index}].journalEntry`;
    if (seen.has(name))
      throw entryError(
        field,
        name,
        r.run.period,
        `${name} is given for more than one run; give each payroll entry once.`
      );
    seen.add(name);
    const rows = (await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'date', 'cancelled', 'submitted'],
      filters: { name },
    })) as {
      name: string;
      date: unknown;
      cancelled: boolean;
      submitted: boolean;
    }[];
    const head = rows[0];
    if (!head)
      throw entryError(
        field,
        name,
        r.run.period,
        `No payroll journal entry named ${name}.`
      );
    if (!head.submitted) drafts.add(name);
    if (head.cancelled)
      throw entryError(
        field,
        name,
        r.run.period,
        `${name} is cancelled; give the live payroll entry.`
      );
    const period =
      (await periodOf(fyo, name)) ?? ledgerDateToISO(head.date)?.slice(0, 7);
    if (period !== r.run.period)
      throw entryError(
        field,
        name,
        r.run.period,
        `${name} belongs to ${period ?? 'an unknown month'}, not payroll ${
          r.run.period
        }.`
      );
  }
  const refs = nonzero.map((r) => ({
    referenceType: 'JournalEntry',
    referenceName: r.journalEntry!.trim(),
  }));
  const figures = await vndFiguresFor(fyo, refs);
  if (figures.missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `These ${
        figures.missing.length
      } payroll entries have no VND rate: ${figures.missing
        .map((d) => d.referenceName)
        .join(
          ', '
        )}. Record each rate and its source with set_vnd_rates, then open the return again.`,
      {
        reason: 'VND_RATE_MISSING',
        documents: figures.missing,
        count: figures.missing.length,
      }
    );
  const byMonth = new Map<string, Units>();
  const rateSources: PitRateSource[] = [];
  for (const r of runs) {
    const tax = parseUnits(r.run.totals.pit) ?? ZERO;
    let converted = ZERO;
    if (tax !== ZERO) {
      const ref = {
        referenceType: 'JournalEntry',
        referenceName: r.journalEntry!.trim(),
      };
      const d = figures.documents.get(refKey(ref));
      if (!d)
        throw new Error(`Missing checked VND source ${ref.referenceName}`);
      converted = vndToBooks(tax, d.rate, unitDecimals(fyo));
      // The rate must belong to the entry that actually records this run's
      // withholding, rather than an unrelated voucher in the same month.
      const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: ['debit', 'credit'],
        filters: { parent: ref.referenceName, account: pitAccount },
      })) as { debit: unknown; credit: unknown }[];
      const withheld = lines.reduce(
        (sum, line) =>
          sum +
          (parseUnits(String(line.credit ?? 0)) ?? ZERO) -
          (parseUnits(String(line.debit ?? 0)) ?? ZERO),
        ZERO
      );
      if (converted !== ZERO && withheld <= ZERO)
        throw entryError(
          `runs[${r.index}].journalEntry`,
          ref.referenceName,
          r.run.period,
          `${ref.referenceName} has no tax withheld on ${pitAccount}; give this run's payroll entry.`
        );

      rateSources.push({
        ...ref,
        rate: d.rate,
        source: d.source,
        basis: d.basis,
        history: d.history,
        ...(drafts.has(ref.referenceName) ? { draft: true } : {}),
      });
    }
    // Issue 446: the month in which it is paid.
    const month = r.run.payrollDate.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? ZERO) + converted);
  }
  return {
    byMonth,
    declaredTotal: [...byMonth.values()].reduce((a, b) => a + b, ZERO),
    rateSources,
  };
}

export function changedPitRateMessage(sources: PitRateSource[]): string | null {
  const changed = sources.filter((d) => d.history.length > 1);
  if (!changed.length) return null;
  return changed
    .map(
      (d) =>
        `${d.referenceName}: the VND rate was ${d.history[0].rate} (${
          d.history[0].source
        }); it is now ${d.rate} (${d.source ?? d.basis}).`
    )
    .join(' ');
}
