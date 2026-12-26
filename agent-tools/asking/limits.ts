/** Issue 310: the limits as the owner gives them, and what only refuses more. */
import { FieldIssue, validationError } from '../errors';
import type { AskLimitValues } from './viewTypes';

/** More than these aren't questions about single transactions any more. */
export const MOST_A_DAY = 50;
export const MOST_A_PERSON = 5;
const DAYS_OFF_AT_MOST = 200;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v;
};
const count = (v: unknown, most: number): v is number =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= most;
const each = <T>(v: T[]) => [...new Set(v)].sort();

export function limitsOf(value: unknown): AskLimitValues {
  const v = (value ?? {}) as Partial<Record<keyof AskLimitValues, unknown>>;
  const issues: FieldIssue[] = [];
  const need = (ok: boolean, field: keyof AskLimitValues, message: string) => {
    if (!ok) issues.push({ field: `limits.${field}`, message });
  };
  need(count(v.perDay, MOST_A_DAY), 'perDay', `1 to ${MOST_A_DAY}`);
  need(
    count(v.perPerson, MOST_A_PERSON) &&
      Number(v.perPerson) <= Number(v.perDay),
    'perPerson',
    `1 to ${MOST_A_PERSON}, and no more than a day in all`
  );
  const times = [v.from, v.to].every(
    (t) => typeof t === 'string' && TIME.test(t)
  );
  need(times, 'from', 'from and to are times such as 09:00');
  need(!times || String(v.from) < String(v.to), 'to', 'later than from');
  const weekdays = Array.isArray(v.weekdays) ? v.weekdays : [];
  need(
    weekdays.length > 0 && weekdays.every((d) => count(d, 7)),
    'weekdays',
    'at least one, 1 for Monday to 7 for Sunday'
  );
  const daysOff = Array.isArray(v.daysOff) ? v.daysOff : [];
  need(
    Array.isArray(v.daysOff) &&
      daysOff.length <= DAYS_OFF_AT_MOST &&
      daysOff.every(isDay),
    'daysOff',
    `days such as 2027-01-01, at most ${DAYS_OFF_AT_MOST}`
  );
  if (issues.length) throw validationError(issues);
  return {
    perDay: v.perDay as number,
    perPerson: v.perPerson as number,
    from: v.from as string,
    to: v.to as string,
    weekdays: each(weekdays as number[]),
    daysOff: each(daysOff as string[]),
  };
}

/** Whether `to` allows nothing that `now` doesn't. */
export const tightens = (now: AskLimitValues, to: AskLimitValues): boolean =>
  to.perDay <= now.perDay &&
  to.perPerson <= now.perPerson &&
  to.from >= now.from &&
  to.to <= now.to &&
  to.weekdays.every((d) => now.weekdays.includes(d)) &&
  now.daysOff.every((d) => to.daysOff.includes(d));
