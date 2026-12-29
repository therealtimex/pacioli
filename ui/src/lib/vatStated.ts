/**
 * Issue 455: [37] and [38] of a VAT return as the owner states them on its
 * page, each the whole line. What is named comes from the server; nothing is
 * taken over by itself.
 */
import { ApiError } from './apiError';
import type { VatFiledPage } from './vatFiled';
import { besideFiled, dongOf, typedDong } from './vatFiled';
import type { VatNamedFor, VatReturn } from './vatReturn';

export const STATED_LINES = ['37', '38'] as const;
export type StatedLine = typeof STATED_LINES[number];

type Amounts = { period: string; amount: string }[];
export interface StatedKept {
  value: string | null;
  savedOn?: string | null;
  by?: string;
  reason?: string;
  namedThen?: VatNamedFor[];
  namedNow?: VatNamedFor[];
  /** What is named otherwise than then, by period. */
  since?: Partial<Record<'more' | 'less' | 'new' | 'gone', Amounts>> | null;
  /** Today's approver key can't check it, so it isn't counted. */
  unchecked?: boolean;
}
/**
 * `beforeFiled`: the return is recorded since, and only its record counts;
 * `argument`: this address gave another figure than the one that is saved.
 */
export type StatedChoice =
  | ({ from: 'saved' | 'none' | 'beforeFiled' } & StatedKept)
  | { from: 'argument'; value: string; saved: StatedKept };

/** The body of POST /api/approvals/settings `vatLines`. */
export interface VatLinesBody {
  period: string;
  lines: Partial<Record<StatedLine, string | null>>;
  /** The reason is the page's: each line is exactly what is named. */
  asNamed?: boolean;
}

/** An older Pacioli works the return out without what is stated. */
export const STATED_SINCE = '0.4.90';

const KEYS = { '37': 'adjustmentDown', '38': 'adjustmentUp' } as const;
export function keptOf(ret: VatReturn, line: StatedLine): StatedKept | null {
  const x = ret.choices?.[KEYS[line]];
  return !x ? null : x.from === 'argument' ? x.saved : x;
}
export const namedOf = (ret: VatReturn, line: StatedLine): VatNamedFor | null =>
  (keptOf(ret, line)?.namedNow ?? ret.namedFor ?? []).find(
    (x) => x.line === line
  ) ?? null;
/** What counts as stated until the return is recorded, for its form. */
export const statedIn = (ret: VatReturn) =>
  Object.fromEntries(
    STATED_LINES.flatMap((line) => {
      const x = ret.choices?.[KEYS[line]];
      const value =
        x?.from === 'saved' || x?.from === 'argument'
          ? keptOf(ret, line)?.value
          : null;
      return value == null ? [] : [[line, value]];
    })
  ) as Partial<Record<StatedLine, string>>;
export const sumNamed = (x: VatNamedFor | null): bigint =>
  (x?.amounts ?? []).reduce((n, a) => n + dongOf(a.amount), 0n);

/** Empty is no answer, and 0 is one; undefined: it can't be read. */
export const figureOf = (text: string): bigint | null | undefined =>
  text.trim() ? typedDong(text) ?? undefined : null;

export const isAsNamed = (figure: bigint, x: VatNamedFor | null): boolean =>
  !!x && !x.undecided && sumNamed(x) === figure;

/** [40], [41] and [43] with these figures; only those that aren't 0. */
export function resultOf(
  page: VatFiledPage,
  ret: VatReturn,
  lines: Record<StatedLine, bigint | null>
): { id: '40' | '41' | '43'; value: bigint }[] | null {
  if (!page.now) return null;
  const of = (id: string) =>
    dongOf(String(ret.indicators.find((i) => i.id === id)?.value ?? ''));
  const its = { '37': lines['37'] ?? 0n, '38': lines['38'] ?? 0n };
  const all = besideFiled(page.now.net, its);
  const net = { '40': all['40'] - of('40b'), '43': all['43'] - of('42') };
  const some = [
    { id: '40' as const, value: net['40'] > 0n ? net['40'] : 0n },
    { id: '41' as const, value: all['43'] },
    { id: '43' as const, value: net['43'] > 0n ? net['43'] : 0n },
  ].filter((x) => x.value > 0n);
  return some.length ? some : [{ id: '40', value: 0n }];
}

/**
 * A refusal of what was given, in words for the owner; its own code and words
 * are for whoever helps. Null: it isn't about the figures.
 */
export function refusedFor(
  err: unknown
): { key: string; detail: string; isStale: boolean } | null {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_ERROR')
    return null;
  const { field } = (err.details ?? {}) as { field?: unknown };
  const is = (name: string) => field === `vatLines.${name}`;
  const key = is('asNamed') ? 'asNamed' : is('period') ? 'period' : 'other';
  return {
    key: `vatStated.refused.${key}`,
    detail: `${err.code}: ${err.message}`,
    isStale: key === 'asNamed',
  };
}

/** From an address: a link fills the fields in, and saves nothing. */
export function filledFrom(
  query: Record<string, unknown>
): Partial<Record<StatedLine, string>> {
  const one = (x: unknown) =>
    typeof x === 'string' && /^\d{1,15}$/.test(x) ? x : undefined;
  const [a, b] = [one(query.line37), one(query.line38)];
  return {
    ...(a === undefined ? {} : { '37': a }),
    ...(b === undefined ? {} : { '38': b }),
  };
}
