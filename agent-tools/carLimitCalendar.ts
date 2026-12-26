/**
 * Issue 381: a car's VAT over the limit in the tax calendar, which carries its
 * own credit from period to period. All of what was due and paid is in that
 * credit already, so here the amount comes off in full, paid or not; the
 * return, which knows the books only, takes off what isn't still unpaid.
 *
 * The amount counts in the period the owner's answer gives it, also where the
 * return waits for [37] to be stated: else the calendar would ask for too
 * little for good.
 */
import { ModelNameEnum } from 'models/types';
import {
  AfterNote,
  AnsweredCar,
  CarLimitAnswer,
  carLimitHistory,
  CountedIn,
  inForce,
} from './carLimitAnswers';
import {
  CarEntries,
  carEntryNames,
  carLimitEntries,
  VatAccounts,
} from './carLimitEntries';
import { answerHolds, PeriodCars, returnOf } from './carLimitReturn';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { AgentToolError } from './errors';
import { ledgerDateToISO } from './money';
import type { ToolContext } from './types';
import { vatPeriod } from './tools/taxPeriod';
import { getVatReturnTool } from './tools/vatReturn';

interface Part {
  bill: string;
  line: CountedIn['line'];
  amount: Units;
  from: string;
  to: string;
  entered: boolean;
}

export interface CarsInCalendar {
  any: boolean;
  /** Entries on 1331 and 33311 that the ledger's reading leaves out. */
  names: Set<string>;
  /** What the books' credit before a day has too much; below zero: too little. */
  off: (before: string) => Units;
  /** What counts in a period, by the form's line. */
  counted: (line: CountedIn['line'], from: string, to: string) => Units;
  /** In the amounts shown, and not in the books. */
  notInBooks: Units;
  /** Beside a period's amount, why it is higher than its return. */
  why: (from: string, to: string) => string;
  issues: { code: string; message: string; [key: string]: unknown }[];
}

export async function carsInCalendar(
  ctx: ToolContext,
  accounts: VatAccounts,
  asOf: string,
  foreignBooks: boolean
): Promise<CarsInCalendar> {
  const { fyo } = ctx;
  const history = await carLimitHistory(fyo);
  const entries: Map<string, CarEntries> = await carLimitEntries(
    fyo,
    accounts,
    history,
    foreignBooks
  );
  const parts: Part[] = [];
  const issues: CarsInCalendar['issues'] = [];
  const answers = [...inForce(history).values()];
  const dates = new Map(
    answers.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
            fields: ['name', 'date'],
            filters: { name: ['in', answers.map((a) => a.bill)] },
          })) as { name: string; date: unknown }[]
        ).map((r) => [r.name, ledgerDateToISO(r.date) ?? ''])
      : []
  );
  const returns = new Map<string, Promise<PeriodCars | null>>();
  for (const a of answers) {
    if (!((dates.get(a.bill) ?? '9999') <= asOf)) continue;
    const now = await holds(ctx, a, returns);
    // Cancelled: only an entry for it can be left, and the return names that.
    if (!now) continue;
    const held = now.holds;
    if (!held || a.open !== null) {
      const amount = held ? a.open! : a.amount;
      issues.push({
        code: 'CAR_LIMIT_NOT_COUNTED',
        documents: [a.bill],
        amount,
        period: a.period,
        message: `${amount} of VAT for the car on ${
          a.bill
        } can't be deducted, and no amount here is higher for it yet: ${
          held
            ? 'the accountant has to say in which return it belongs'
            : 'the bill has changed since the owner answered about it, or its return can’t be read'
        }. get_vat_return for ${a.period} says what to ask.`,
      });
    }
    if (!held) continue;
    for (const c of a.counts) {
      const { fromDate, toDate } = vatPeriod(returnOf(c));
      if (fromDate <= asOf)
        parts.push({
          bill: a.bill,
          line: c.line,
          amount: parseUnits(c.amount)!,
          from: fromDate,
          to: toDate,
          entered: c.enteredIn !== null,
        });
    }
    for (const x of now.after) {
      const { fromDate, toDate } = vatPeriod(x.period);
      if (fromDate <= asOf)
        parts.push({
          bill: a.bill,
          line: '25',
          amount: -parseUnits(x.back)!,
          from: fromDate,
          to: toDate,
          entered: false,
        });
    }
  }
  const sum = (of: { amount: Units }[]) =>
    of.reduce((n, x) => n + x.amount, ZERO);
  const taken = [...entries.values()].flatMap((e) => e.taken);
  const inside = (line: CountedIn['line'], from: string, to: string) =>
    parts.filter((x) => x.line === line && x.to >= from && x.to <= to);
  return {
    any: !!parts.length || !!taken.length,
    names: carEntryNames(entries),
    off: (before) =>
      sum(parts.filter((x) => x.to < before)) -
      sum(taken.filter((e) => e.date < before)),
    counted: (line, from, to) => sum(inside(line, from, to)),
    notInBooks: sum(parts) - sum(taken.filter((e) => e.date <= asOf)),
    why: (from, to) =>
      inside('37', from, to)
        .map(
          (x) =>
            `; with ${formatUnits(x.amount)} in [37] for the car on ${
              x.bill
            }, VAT that can't be deducted: ${
              x.entered
                ? 'the owner said that it is in this return'
                : 'it is normally declared in this return, and get_vat_return has it only when [37] is stated'
            }`
        )
        .join(''),
    issues,
  };
}

const NOTHING: PeriodCars = { documents: [], rateOf: () => null };

/** Whether it still fits its bill, as its own return reads it. */
async function holds(
  ctx: ToolContext,
  a: CarLimitAnswer & { cars: AnsweredCar[] },
  returns: Map<string, Promise<PeriodCars | null>>
): Promise<{ holds: boolean; after: AfterNote[] } | null> {
  const read = async (period: string) => {
    let cars: PeriodCars | null = null;
    try {
      await getVatReturnTool.run(ctx, { period } as never, (seen) => {
        cars = seen;
      });
    } catch (e) {
      // Refused, such as for a missing rate: its period says so itself.
      if (!(e instanceof AgentToolError)) throw e;
    }
    return cars;
  };
  const at = (period: string) => {
    const known = returns.get(period) ?? read(period);
    returns.set(period, known);
    return known;
  };
  if (!(await at(a.period))) return { holds: false, after: [] };
  // Another period is one of a debit note.
  const now = await answerHolds(a, async ({ toDate }) => {
    const period = [a.period, ...a.after.map((x) => x.period)].find(
      (x) => vatPeriod(x).toDate === toDate
    )!;
    return (await at(period)) ?? NOTHING;
  });
  return now;
}
