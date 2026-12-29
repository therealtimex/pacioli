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
const vnd = (amount: string) => `${amt(amount, 'VND')} VND`;
const named = (name: string | undefined, text: string) =>
  name ? `${name}: ${text}` : text;

/** Issue 438: the other payroll entries of the draft's month. */
export const payrollAlready = ({ name, payrollMonth }: Entry, t: T) =>
  payrollMonth.already.map((other) => {
    const status = other.status === 'Posted' ? 'posted' : 'waits';
    const who =
      other.people === null ? 'unknown' : other.people ? 'same' : 'others';
    const is = t(`payrollMonth.already.${status}`, {
      month: periodText(payrollMonth.month),
      entry: other.name,
    });
    return {
      text: named(name, `${is} ${t(`payrollMonth.already.${who}`)}`),
      documents: linked(name, other.name),
    };
  });

/** Paid in the same month to the same people: too little income tax. */
export const payrollTogether = ({ name, payrollMonth }: Entry, t: T) => {
  const { together } = payrollMonth;
  if (!together) return [];
  const names = together.entries.map((e) => e.name);
  const entry = names.join(', ');
  const month = periodText(together.month);
  const next = together.isOneRunPossible ? 'nextOne' : 'nextLess';
  return [
    {
      text: named(
        name,
        [
          t('payrollMonth.together.line', {
            count: String(together.people),
            entry,
            month,
          }),
          ...(together.missing === null
            ? []
            : [
                t('payrollMonth.together.missing', {
                  amount: vnd(together.missing),
                }),
              ]),
          t(`payrollMonth.together.${next}`, { month, entry }),
        ].join(' ')
      ),
      documents: linked(name, ...names),
    },
  ];
};

/** Perhaps paid in one month: a question, with no amount. */
export const payrollDayMissing = ({ name, payrollMonth }: Entry, t: T) =>
  (payrollMonth.dayMissing ?? []).map(({ month, entries, without }) => ({
    text: named(
      name,
      t('payrollMonth.dayMissing.line', {
        entry: entries.join(', '),
        without: without.join(', '),
        month: periodText(month),
      })
    ),
    documents: linked(...new Set([name, ...entries, ...without])),
  }));

/** What the agent gave as paid earlier: totals, then what Pacioli has else. */
export const payrollTold = ({ name, payrollMonth }: Entry, t: T) => {
  const { told } = payrollMonth;
  if (!told) return [];
  const say = (key: string, params?: Record<string, string>) =>
    t(`payrollMonth.told.${key}`, params);
  const count = (people: number) => ({ count: String(people) });
  const { differs, unknown, otherPerson } = told;
  const first = [
    say('line', { month: periodText(told.month), ...count(told.people) }),
    told.paid === null || told.taxWithheld === null
      ? say('single')
      : say('totals', { paid: vnd(told.paid), tax: vnd(told.taxWithheld) }),
  ];
  // Product/UX, issue 445: each finding, with its count and step, on a line.
  const lines = [first];
  if (differs) {
    const { told: gave, inPacioli: has } = differs;
    const isShown =
      gave.paid && gave.taxWithheld && has.paid && has.taxWithheld;
    lines.push([
      say('differs', count(gave.people)),
      // Compared too, but not shown: the insurance.
      ...(isShown &&
      gave.paid === has.paid &&
      gave.taxWithheld === has.taxWithheld
        ? [say('insurance')]
        : isShown
        ? [
            say('compare', {
              paid: vnd(gave.paid!),
              tax: vnd(gave.taxWithheld!),
              ownPaid: vnd(has.paid!),
              ownTax: vnd(has.taxWithheld!),
            }),
          ]
        : []),
      say('compareNext'),
    ]);
  }
  if (unknown) lines.push([say('unknown', count(unknown))]);
  if (otherPerson) lines.push([say('person', count(otherPerson))]);
  if (lines.length === 1) first.push(say('same'));
  return lines.map((words) => ({
    text: named(name, words.join(' ')),
    documents: linked(name),
  }));
};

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
