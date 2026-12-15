/**
 * Task vf1 (issue 153; sw1 follow-up 1): a view's refusal of a field, in
 * the owner's language. The views answer 400 VALIDATION_ERROR with
 * details.issues (agent-tools/viewHttp.ts); each issue carries the agent's
 * English sentence (`message`) and, since vf1, the input rule it broke
 * (`rule`, agent-tools/fieldRules.ts) with its bounds (`params`). A page
 * says the rule in its own words and never shows the English.
 */
import type { Ref } from 'vue';
import type { FieldRule } from '../../../agent-tools/fieldRules';
import { ApiError } from './api';
import { amt, day, num, today } from './format';
import { focusFirstFilter } from './listPage';
import { t, tn } from './session';

/** One issue of a view's refusal, as the view gives it. */
export interface ViewFieldIssue {
  field?: string;
  message?: string;
  rule?: string;
  params?: Record<string, string | number | null>;
}

type Params = ViewFieldIssue['params'];
const bound = (p: Params, k: string) =>
  p && typeof p[k] === 'number' ? (p[k] as number) : undefined;

/** A whole number's words, from the bounds the spec has. */
function whole(p: Params): string {
  const min = bound(p, 'min');
  const max = bound(p, 'max');
  if (min !== undefined && max !== undefined)
    return t('fieldRefused.wholeRange', { min: num(min), max: num(max) });
  if (min !== undefined)
    return t('fieldRefused.wholeAtLeast', { min: num(min) });
  if (max !== undefined)
    return t('fieldRefused.wholeAtMost', { max: num(max) });
  return t('fieldRefused.whole');
}

const fallback = () => t('fieldRefused.fallback');

/**
 * vf1 follow-up 5: a bound said with its noun in the plural form its
 * number takes ("1 character", pl "2 znaki", "5 znaków").
 */
function counted(key: string, k: 'min' | 'max', p: Params): string {
  const v = bound(p, k);
  return tn(key, v ?? 0, { [k]: num(v) });
}

/** Every rule's words (a rule added on the server fails the typecheck). */
const WORDS: Record<FieldRule, (p: Params) => string> = {
  required: () => t('fieldRefused.required'),
  empty: () => t('fieldRefused.required'),
  minLength: (p) => counted('fieldRefused.minLength', 'min', p),
  maxLength: (p) => counted('fieldRefused.maxLength', 'max', p),
  pattern: (p) =>
    p?.format === 'year'
      ? t('fieldRefused.year', { year: today().slice(0, 4) })
      : t('fieldRefused.pattern'),
  date: () => t('fieldRefused.date'),
  calendarDate: () => t('fieldRefused.calendarDate'),
  integer: whole,
  min: whole,
  max: whole,
  number: () => t('fieldRefused.number'),
  positive: () => t('fieldRefused.positive'),
  decimals: (p) => t('fieldRefused.decimals', { max: num(bound(p, 'max')) }),
  money: () => t('fieldRefused.money', { example: amt('1250.00') }),
  boolean: () => t('fieldRefused.boolean'),
  enum: () => t('fieldRefused.enum'),
  minItems: (p) => counted('fieldRefused.minItems', 'min', p),
  maxItems: (p) => counted('fieldRefused.maxItems', 'max', p),
  onOrAfter: (p) =>
    t('fieldRefused.onOrAfter', {
      date: day(typeof p?.date === 'string' ? p.date : ''),
    }),
  unknown: (p) =>
    t('fieldRefused.unknown', {
      value: typeof p?.value === 'string' ? p.value : '',
    }),
  type: fallback,
  unknownField: fallback,
  column: fallback,
};

/** The rules the words cover (a spec pins them to the server's list). */
export const WORDED_RULES = Object.keys(WORDS) as FieldRule[];

/**
 * An issue's words in the session's language: its rule's, or, with no
 * rule the page knows (a business sentence), the plain fallback. The
 * English sentence is the agent's and never shown.
 */
export function refusalWords(issue: ViewFieldIssue): string {
  const words =
    issue.rule && Object.prototype.hasOwnProperty.call(WORDS, issue.rule)
      ? WORDS[issue.rule as FieldRule]
      : fallback;
  return words(issue.params);
}

/** A page's own words for a field (e.g. Overdue's days), by field. */
export type OwnWords = Record<string, (issue: ViewFieldIssue) => string>;

/**
 * A view's refusal of its query, by field ({ field: words in the owner's
 * language }), or null for any other error (the page shows those as
 * usual). A page's `own` words for a field come first.
 */
export function viewFieldIssues(
  err: unknown,
  own: OwnWords = {}
): Record<string, string> | null {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_ERROR')
    return null;
  const issues = (err.details as { issues?: ViewFieldIssue[] } | undefined)
    ?.issues;
  if (!Array.isArray(issues) || !issues.length) return null;
  const out: Record<string, string> = {};
  for (const i of issues)
    if (i?.field && !(i.field in out))
      out[i.field] = Object.prototype.hasOwnProperty.call(own, i.field)
        ? own[i.field](i)
        : refusalWords(i);
  return Object.keys(out).length ? out : null;
}

/**
 * Task sw1's focus rule (Overdue), for every page: a refusal of what the
 * owner applied takes focus to its field (or the Filters button while the
 * bar is folded, lib/listPage.ts); a refusal on opening the page (from the
 * address) does not move focus. FieldError's role="alert" says it.
 *
 * - `applied(same)`: Apply was pressed; `same` when the values are the
 *   ones already read (nothing new loads): a refusal already shown takes
 *   focus at once.
 * - `take()`: at the start of each load: whether this load is Apply's.
 * - `focus()`: the first refused field, in `ids` order.
 */
export function refusalFocus(
  ids: Record<string, string>,
  errors: Ref<Record<string, string>>
) {
  let armed = false;
  const focus = () => {
    const field = Object.keys(ids).find((f) => errors.value[f]);
    if (field) focusFirstFilter(ids[field]);
  };
  return {
    applied(same: boolean) {
      armed = !same;
      if (same) focus();
    },
    take() {
      const was = armed;
      armed = false;
      return was;
    },
    focus,
  };
}

/**
 * Whether Apply's next address query is the one already read (missing and
 * empty are the same): then nothing new loads, and `applied(true)`.
 */
export function sameQuery(
  now: Record<string, unknown>,
  next: Record<string, unknown>
): boolean {
  const text = (v: unknown) => (v === undefined || v === null ? '' : String(v));
  return [...new Set([...Object.keys(now), ...Object.keys(next)])].every(
    (k) => text(now[k]) === text(next[k])
  );
}
