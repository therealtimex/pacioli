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

/** All that is named for a line, in đồng. */
export const sumFor = (line: NamedLine, named: NamedFor[]): Units =>
  named
    .filter((x) => x.line === line)
    .flatMap((x) => x.amounts)
    .reduce((n, x) => n + (parseUnits(x.amount) ?? ZERO), ZERO);

/**
 * The VAT return page with these amounts filled in, and nothing saved: only
 * the period and the two lines, never a reason or another figure.
 */
export const statePage = (period: string, named: NamedFor[]): string =>
  `/#/vat-return?${[
    `period=${period}`,
    ...named
      .filter((x) => x.amounts.length)
      .map((x) => `line${x.line}=${formatUnits(sumFor(x.line, named), 0)}`),
  ].join('&')}`;

/** The figure is exactly what is named, and nothing is left to decide. */
export const isAsNamed = (
  line: NamedLine,
  figure: string,
  named: NamedFor[]
): boolean => {
  const its = named.find((x) => x.line === line);
  return !!its && !its.undecided && parseUnits(figure) === sumFor(line, named);
};

/** A line as the return's answer has it, once the owner stated it. */
export interface StatedChoice {
  value: string | null;
  /** `argument`: this call gave another one; `none`: it can't be checked. */
  /** `beforeFiled`: the return is recorded since, and only that counts. */
  from: 'saved' | 'argument' | 'none' | 'beforeFiled';
  savedOn?: string | null;
  namedNow?: NamedFor[];
  /** What is named otherwise than when it was stated; null: nothing. */
  since?: SinceStated | null;
  /** With `argument`: what the owner stated. */
  saved?: { unchecked?: boolean } | null;
}
export const dayOf = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    ...{ day: 'numeric', month: 'long', year: 'numeric' },
    timeZone: 'UTC',
  });

/** Beside the calendar's amount: what of it the owner stated (issue 455). */
export function statedAsks(line: NamedLine, its?: StatedChoice): string[] {
  // The calendar gives a car's part itself where nothing stated counts.
  if (its?.from === 'none' || its?.saved?.unchecked)
    return [
      `What the owner stated for [${line}] can’t be checked with today’s approver key, so it isn’t in this amount. State it again on the return’s page.`,
    ];
  if (its?.from !== 'saved' || its.value === null) return [];
  const { value, savedOn, namedNow = [] } = its;
  const named = sumFor(line, namedNow);
  const isOther = parseUnits(value) !== named;
  return [
    `With ${value} in [${line}], as stated by the owner${
      savedOn ? ` on ${dayOf(savedOn)}` : ''
    }.${
      !isOther
        ? ''
        : named > ZERO
        ? ` Pacioli names ${formatUnits(named)}.`
        : ' Pacioli names nothing for it.'
    }`,
    // Only what isn't decided: the amounts are said above.
    ...namedAsks(
      namedNow
        .filter((x) => x.line === line)
        .map((x) => ({ ...x, amounts: [] }))
    ),
  ];
}

/**
 * What the owner stated for a line leaves something to answer: it can't be
 * checked, a question has no amount, what is named changed since, or it is only
 * a part of what is named. 0 is an answer: they leave it out.
 */
export function isStatedOpen(line: NamedLine, its?: StatedChoice): boolean {
  if (its?.from === 'none' || its?.saved?.unchecked) return true;
  if (its?.from !== 'saved' || its.value === null) return false;
  const named = (its.namedNow ?? []).filter((x) => x.line === line);
  const value = parseUnits(its.value) ?? ZERO;
  return (
    !!its.since ||
    named.some((x) => x.undecided) ||
    (value > ZERO && value < sumFor(line, named))
  );
}

/**
 * How much more the owner stated than is named, once that has changed; null
 * while something named is left out of it.
 */
export function statedAbove(line: NamedLine, its?: StatedChoice): Units | null {
  if (its?.from !== 'saved' || its.value === null || !its.since) return null;
  const more =
    (parseUnits(its.value) ?? ZERO) - sumFor(line, its.namedNow ?? []);
  return more < ZERO ? null : more;
}

/** What is named otherwise than when the owner stated the line, by period. */
export interface SinceStated {
  /** Named for the period then, and more now. */
  more?: { period: string; amount: string }[];
  less?: { period: string; amount: string }[];
  /** Nothing was named for the period then, or nothing is now. */
  new?: { period: string; amount: string }[];
  gone?: { period: string; amount: string }[];
}
/**
 * Never by how much the figure is off: the owner can have stated another one
 * with a reason, and that stays decided until what is named changes.
 */
export function sinceStated(
  line: NamedLine,
  value: string,
  then: NamedFor[],
  now: NamedFor[]
): SinceStated | null {
  // Not what was named then, but just what is named now: they knew it already.
  if (!isAsNamed(line, value, then) && isAsNamed(line, value, now)) return null;
  const by = (of: NamedFor[]) =>
    new Map(
      of
        .filter((x) => x.line === line)
        .flatMap((x) => x.amounts)
        .map((x) => [x.period, parseUnits(x.amount) ?? ZERO])
    );
  const [was, is] = [by(then), by(now)];
  const out: Required<SinceStated> = { more: [], less: [], new: [], gone: [] };
  for (const period of [...new Set([...was.keys(), ...is.keys()])].sort()) {
    const [a, b] = [was.get(period) ?? ZERO, is.get(period) ?? ZERO];
    if (a === b) continue;
    const kind = !a ? 'new' : !b ? 'gone' : b > a ? 'more' : 'less';
    out[kind].push({ period, amount: formatUnits(b > a ? b - a : a - b) });
  }
  const some = Object.entries(out).filter(([, x]) => x.length);
  return some.length ? (Object.fromEntries(some) as SinceStated) : null;
}
