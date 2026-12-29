/**
 * Issue 455: what a notice names for [37] or [38] is in none of the return's
 * figures until it is stated. So the return says it beside those lines, and
 * the tax calendar beside its amount. Each sentence that names one carries it
 * (`on`): nothing is worked out a second time here.
 */
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';

export type NamedLine = '37' | '38';
/** Said by a sentence: an amount for a line; without one it isn't decided. */
export interface NamedOn {
  line: NamedLine;
  /** The return it comes from; not where none is known. */
  period?: string;
  amount?: string;
}

/** The input that states the whole line. */
export const STATES: Record<NamedLine, string> = {
  37: 'adjustmentDown',
  38: 'adjustmentUp',
};
export interface NamedFor {
  line: NamedLine;
  /** By period, in đồng; never one line's less the other's. */
  amounts: { period: string; amount: string }[];
  /** Something for the line has no amount yet: a question, or a paper. */
  undecided?: true;
  stateAs: string;
}

/** The parts of the return's issues that are read. */
interface NamingIssue {
  code?: unknown;
  say?: unknown;
  [more: string]: unknown;
}

/** An answer on a car has no sentences of this kind: read from its issue. */
const carOn = ({ code, amount, period, stated37 }: NamingIssue): NamedOn[] =>
  code === 'CAR_LIMIT_IN_37' && stated37 === null
    ? [{ line: '37', period: String(period), amount: String(amount) }]
    : [];

/** What the notices name for each line, in the order of the form. */
export function namedLines(issues: NamingIssue[]): NamedFor[] {
  const all = issues.flatMap((i) => [
    ...((i.say ?? []) as { on?: NamedOn }[]).flatMap(({ on }) => on ?? []),
    ...carOn(i),
  ]);
  return (['37', '38'] as const).flatMap((line): NamedFor[] => {
    const its = all.filter((x) => x.line === line);
    if (!its.length) return [];
    const by = new Map<string, Units>();
    for (const { period = '', amount } of its)
      if (amount !== undefined)
        by.set(period, (by.get(period) ?? ZERO) + (parseUnits(amount) ?? ZERO));
    return [
      {
        line,
        amounts: [...by]
          .filter(([, x]) => x > ZERO)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([period, x]) => ({
            period,
            amount: formatUnits(x),
          })),
        ...(its.some((x) => x.amount === undefined)
          ? { undecided: true as const }
          : {}),
        stateAs: STATES[line],
      },
    ];
  });
}

/** Beside the calendar's amount for a period. */
export const namedAsks = (named: NamedFor[]): string[] =>
  named.flatMap(({ line, amounts, undecided }) => [
    ...(amounts.length
      ? [
          `This is without ${formatUnits(
            amounts.reduce((n, x) => n + (parseUnits(x.amount) ?? ZERO), ZERO)
          )} named for [${line}] of the return. Show it to your accountant before you file and pay.`,
        ]
      : []),
    ...(undecided
      ? [
          `Something for [${line}] of the return isn’t decided yet: see the notices on the return’s page.`,
        ]
      : []),
  ]);

/**
 * Beside a later period while an earlier one is open too: that return gets
 * what is named, and this one's [22] in the books can have it already.
 */
export const namedBefore = (named: NamedFor[], first: string): string[] =>
  named.length
    ? [
        `First file the return for ${first} and record it as it was filed: what is named for ${named
          .map((x) => `[${x.line}]`)
          .join(
            ' and '
          )} there goes on that return, not on this one too. Is it filed already, without that? Record it and look here again. This amount can change then.`,
      ]
    : [];
/** What an open return has beside what the open ones before it have already. */
export const notNamedIn = (one: NamedFor[], before: NamedFor[]): NamedFor[] =>
  one.flatMap((x) => {
    const its = before.filter((y) => y.line === x.line);
    const { undecided, ...rest } = x;
    const amounts = x.amounts.filter(
      (a) => !its.some((y) => y.amounts.some((b) => b.period === a.period))
    );
    const more = undecided && !its.some((y) => y.undecided);
    return amounts.length || more
      ? [{ ...rest, amounts, ...(more ? { undecided } : {}) }]
      : [];
  });
