import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { toCalendarDate } from 'utils/dates';

/**
 * Pacioli (#41, core-dev-2's review of the schema): a recurring template,
 * written by agent-tools (agent-tools/recurring/recurring.ts). The schema
 * can't bound its values or make its runs unique, so the model does, for
 * every path that saves it:
 * - interval ≥ 1, count ≥ 1 when set, dayOfMonth 1–31 or −1, endDate on or
 *   after startDate, body a JSON object;
 * - one run per period (the idempotency key of drafting); a redraft updates
 *   that period's run in place, keeping what it was in its reason.
 *
 * An empty Int is stored as 0, read here as "not set".
 */
export class RecurringTemplate extends Doc {
  interval?: number | null;
  count?: number | null;
  dayOfMonth?: number | null;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  body?: string;
  runs?: Doc[];

  async validate(): Promise<void> {
    const interval = Number(this.interval ?? 1);
    if (!Number.isInteger(interval) || interval < 1)
      throw new ValidationError(
        `interval: must be a whole number ≥ 1 (${String(this.interval)})`
      );
    const count = Number(this.count ?? 0);
    if (count !== 0 && (!Number.isInteger(count) || count < 1))
      throw new ValidationError(
        `count: must be ≥ 1 when set (${String(this.count)})`
      );
    const day = Number(this.dayOfMonth ?? 0);
    if (
      day !== 0 &&
      day !== -1 &&
      !(Number.isInteger(day) && day >= 1 && day <= 31)
    )
      throw new ValidationError(
        `dayOfMonth: must be 1 to 31, or -1 (${String(this.dayOfMonth)})`
      );
    const start = toCalendarDate(this.startDate as Date | string | null);
    const end = toCalendarDate(this.endDate as Date | string | null);
    if (start && end && end < start)
      throw new ValidationError(`endDate: ${end} is before startDate ${start}`);
    let body: unknown;
    try {
      body = JSON.parse(String(this.body ?? ''));
    } catch {
      body = null;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new ValidationError('body: must be a JSON object');

    const seen = new Set<string>();
    for (const run of this.runs ?? []) {
      const period = toCalendarDate(run.period as Date | string | null);
      if (!period) continue;
      if (seen.has(period))
        throw new ValidationError(
          `runs: ${period} has two runs; a period has one (a redraft updates it)`
        );
      seen.add(period);
    }
  }
}
