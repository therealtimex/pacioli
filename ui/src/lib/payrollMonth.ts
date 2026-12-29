import { amt, periodText } from './format';
import type { PayrollMonth } from './view';

type T = (key: string, params?: Record<string, string>) => string;
interface Entry {
  name?: string;
  payrollMonth: PayrollMonth;
}
const linked = (...names: (string | undefined)[]) =>
  names
    .filter((name): name is string => !!name)
    .map((name) => ({ schemaName: 'JournalEntry', name }));
const named = (name: string | undefined, text: string) =>
  name ? `${name}: ${text}` : text;

/** Issue 438: the other payroll entries of the draft's month. */
export const payrollAlready = ({ name, payrollMonth }: Entry, t: T) =>
  payrollMonth.already.map((other) => ({
    text: named(
      name,
      t(
        `payrollMonth.already.${
          other.status === 'Posted' ? 'posted' : 'waits'
        }`,
        {
          month: periodText(payrollMonth.month),
          entry: other.name,
        }
      )
    ),
    documents: linked(name, other.name),
  }));

/**
 * Drafted by rules that had ended; payroll is always in đồng. Those had too
 * little for some months and too much for others.
 */
export const payrollOlder = ({ name, payrollMonth }: Entry, t: T) => {
  const { older, month } = payrollMonth;
  if (!older) return [];
  const part = (what: string, amount: string, above: string, below: string) =>
    Number(amount)
      ? [
          t(
            `payrollMonth.older.${what}.${
              amount.startsWith('-') ? below : above
            }`,
            { amount: `${amt(amount.replace('-', ''), 'VND')} VND` }
          ),
        ]
      : [];
  const parts = [
    ...part('employees', older.employeeInsurance, 'low', 'high'),
    ...part('employer', older.employerInsurance, 'low', 'high'),
    ...part('unionFee', older.tradeUnionFee, 'low', 'high'),
    ...part('tax', older.taxTooMuch, 'high', 'low'),
  ];
  return [
    {
      text: named(name, `${periodText(month)}: ${parts.join('; ')}.`),
      documents: linked(name),
    },
  ];
};
