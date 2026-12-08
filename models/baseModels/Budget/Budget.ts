import { t } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { toCalendarDate } from 'utils/dates';

/** A budget month, `YYYY-MM`. */
export const BUDGET_PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Pacioli (#43): a budget, by name, for one fiscal year in months. The
 * schema can't hold one line per account and month, so this does, on every
 * path (core-dev-2's review of a5880ec6): each line's period is a month
 * within fromDate..toDate, taken from the calendar dates (never a UTC
 * instant), and an account and month appear once (#93: once per cost
 * centre and project).
 */
export class Budget extends Doc {
  lines?: Doc[];

  async validate() {
    await super.validate();
    this.validateLines();
  }

  validateLines() {
    const name = this.name ?? 'The budget';
    const from = this.fromDate ? toCalendarDate(this.fromDate as Date) : null;
    const to = this.toDate ? toCalendarDate(this.toDate as Date) : null;
    if (from && to && to < from) {
      throw new ValidationError(
        t`${name}: the budget ends (${to}) before it starts (${from}).`
      );
    }

    const seen = new Set<string>();
    for (const line of this.lines ?? []) {
      const account = String(line.account ?? '');
      const period = String(line.period ?? '');
      if (!BUDGET_PERIOD.test(period)) {
        throw new ValidationError(
          t`${name}: ${account} has the period "${period}"; a period is a month, YYYY-MM.`
        );
      }

      if (
        (from && period < from.slice(0, 7)) ||
        (to && period > to.slice(0, 7))
      ) {
        throw new ValidationError(
          t`${name}: ${account} ${period} is outside the budget (${
            from ?? '?'
          } to ${to ?? '?'}).`
        );
      }

      // #93: a line may name a cost centre and a project; one line per
      // account, month, cost centre and project.
      const costCenter = String(line.costCenter ?? '');
      const project = String(line.project ?? '');
      const key = [account, period, costCenter, project].join('\u0000');
      if (seen.has(key)) {
        const dims = [costCenter, project].filter(Boolean).join(', ');
        throw new ValidationError(
          dims
            ? t`${name}: ${account} ${period} (${dims}) is budgeted twice; one line per account, month, cost centre and project.`
            : t`${name}: ${account} ${period} is budgeted twice; one line per account and month.`
        );
      }
      seen.add(key);
    }
  }
}
