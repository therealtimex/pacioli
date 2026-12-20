/**
 * Issue 241, round 2: the owner's covenant sets in Settings, one per lender
 * (agent-tools/covenants.ts saves and checks them). The words of a saved
 * set, the form a set is edited in, the request a save sends, and where a
 * refusal points. The server's checks decide; this only keeps the owner
 * from a form it would refuse.
 */
import { ApiError } from './api';
import { formatAmount } from './money';
import { typedRate } from './vndRates';
import type { Lang } from '../locales';

type Translate = (key: string, vars?: Record<string, string>) => string;

export const MEASURES = [
  'minimumCash',
  'currentRatio',
  'quickRatio',
  'debtToEquity',
  'dscr',
] as const;
export type Measure = typeof MEASURES[number];
export type Comparator = '>=' | '<=';
export type TestFrequency = 'monthly' | 'quarterly' | 'annually';
export const FREQUENCIES: TestFrequency[] = [
  'monthly',
  'quarterly',
  'annually',
];
export type DebtBasis = 'totalLiabilities' | 'borrowings';

/** A lender's usual direction: a floor, except debt to equity's ceiling. */
export const USUAL: Record<Measure, Comparator> = {
  minimumCash: '>=',
  currentRatio: '>=',
  quickRatio: '>=',
  debtToEquity: '<=',
  dscr: '>=',
};

export interface Covenant {
  measure: Measure;
  comparator: Comparator;
  threshold: string;
  testFrequency: TestFrequency;
  basis?: DebtBasis;
}

/** A set as GET /api/approvals/settings gives it. */
export interface CovenantSet {
  lender: string;
  covenants: Covenant[];
  loanAccounts: string[];
  interestAccounts: string[];
  incomeTaxAccounts: string[] | null;
  depreciationAccounts: string[] | null;
  amortisationAccounts: string[] | null;
  nextTwelveMonthsDebtService: { amount: string; statedOn: string } | null;
  note: string | null;
  actionId: string | null;
  savedOn: string | null;
  /** The saved terms can't be read: nothing is tested until saved again. */
  unreadable?: true;
}

export const ACCOUNT_LISTS = [
  'loanAccounts',
  'interestAccounts',
  'incomeTaxAccounts',
  'depreciationAccounts',
  'amortisationAccounts',
] as const;
export type AccountList = typeof ACCOUNT_LISTS[number];
/** The root type each list holds (the server refuses any other). */
export const LIST_ROOT: Record<AccountList, string> = {
  loanAccounts: 'Liability',
  interestAccounts: 'Expense',
  incomeTaxAccounts: 'Expense',
  depreciationAccounts: 'Expense',
  amortisationAccounts: 'Expense',
};

/** One measure's row in the form: tested or not, and its terms. */
export interface MeasureRow {
  tested: boolean;
  comparator: Comparator;
  /** The limit as typed, in the page's format. */
  threshold: string;
  /**
   * The saved limit and how it was first shown: untouched, the saved value
   * is sent as it is, so opening a row and pressing Save changes nothing in
   * any language.
   */
  saved: { value: string; shown: string } | null;
  testFrequency: TestFrequency;
  basis: DebtBasis;
}

export interface CovenantForm {
  lender: string;
  rows: Record<Measure, MeasureRow>;
  lists: Record<AccountList, string[]>;
  debtServiceAmount: string;
  debtServiceSaved: { value: string; shown: string } | null;
  debtServiceOn: string;
  note: string;
}

/**
 * A saved figure as shown, so it reads one way on every page: zeros past
 * two places dropped ("1.250" → 1.25), and exactly three places given a
 * fourth ("1.125" → 1.1250), since 1.125 on an en page could be 1125.
 * The value sent back untouched is the saved one (sentFigure).
 */
export function trimSaved(v: string): string {
  const kept = savedPlaces(v);
  return /\.\d{3}$/.test(kept) ? `${kept}0` : kept;
}

/**
 * Sweep 12-19 item 29 (Product/UX S4): a saved figure with its own places,
 * for the closed line, where nothing is typed back: zeros past two places
 * dropped ("1.250" → 1.25), a third place kept as saved ("1.125", as the
 * facility letter has it), not given trimSaved's fourth.
 */
export function savedPlaces(v: string): string {
  const [whole, frac] = v.split('.');
  if (frac === undefined || frac.length <= 2) return v;
  return `${whole}.${frac.replace(/0+$/, '').padEnd(2, '0')}`;
}

/** A saved figure, shown in the page's format, and kept beside it. */
function savedFigure(value: string | undefined, lang: string) {
  if (!value) return { text: '', saved: null };
  const shown = shownDecimal(trimSaved(value), lang);
  return { text: shown, saved: { value, shown } };
}

/** The form for a saved set, or an empty one for a new lender. */
export function formOf(set: CovenantSet | null, lang: string): CovenantForm {
  const rows = Object.fromEntries(
    MEASURES.map((m) => {
      const c = set?.covenants.find((x) => x.measure === m);
      const limit = savedFigure(c?.threshold, lang);
      return [
        m,
        {
          tested: !!c,
          comparator: c?.comparator ?? USUAL[m],
          threshold: limit.text,
          saved: limit.saved,
          testFrequency:
            c?.testFrequency ?? (m === 'minimumCash' ? 'monthly' : 'quarterly'),
          basis: c?.basis ?? 'totalLiabilities',
        },
      ];
    })
  ) as Record<Measure, MeasureRow>;
  const lists = Object.fromEntries(
    ACCOUNT_LISTS.map((l) => [l, [...(set?.[l] ?? [])]])
  ) as Record<AccountList, string[]>;
  const amount = savedFigure(set?.nextTwelveMonthsDebtService?.amount, lang);
  return {
    lender: set?.lender ?? '',
    rows,
    lists,
    debtServiceAmount: amount.text,
    debtServiceSaved: amount.saved,
    debtServiceOn: set?.nextTwelveMonthsDebtService?.statedOn ?? '',
    note: set?.note ?? '',
  };
}

/** What the server takes: up to 15 digits, then up to 6 decimals. */
const LIMITS = { int: 15, frac: 6 };

/**
 * A limit or amount as typed, read the page's way (as the rates pages
 * read a rate: "1,25" is 1.25 on a vi or pl page, "500.000" is 500000 on a
 * vi page): plain digits ("1.25"), or why it can't be read.
 */
export type Figure =
  | { value: string }
  | { problem: string; vars?: Record<string, string> };

export function typedFigure(text: string, lang: string): Figure {
  const r = typedRate(text, lang as Lang, LIMITS);
  if ('rate' in r) return { value: r.rate };
  switch (r.problem) {
    case 'empty':
    case 'zero':
      return {
        problem: 'notPositive',
        vars: { example: shownDecimal('1.25', lang) },
      };
    case 'twoWays':
      // The two ways to type it again, each with one reading on this page.
      return {
        problem: 'twoWays',
        vars: {
          grouped: shownDecimal(r.grouped, lang),
          decimal: shownDecimal(r.decimal, lang),
        },
      };
    case 'decimals':
      return { problem: 'tooManyDecimals' };
    case 'long':
      return { problem: 'tooLong' };
    default:
      return {
        problem: 'notNumber',
        vars: { example: shownDecimal('1.25', lang) },
      };
  }
}

/** The value to send: the saved one when untouched, else the one read. */
function sentFigure(
  text: string,
  saved: { value: string; shown: string } | null,
  lang: string
): string | null {
  if (saved && text === saved.shown) return saved.value;
  const f = typedFigure(text, lang);
  return 'value' in f ? f.value : null;
}

/** What a typed figure reads as, in the page's format (null: unread). */
export function readBack(text: string, lang: string): string | null {
  if (!text.trim()) return null;
  const f = typedFigure(text, lang);
  return 'value' in f ? shownDecimal(f.value, lang) : null;
}

/** A problem the form found: its key under settings.covenants.problem. */
export interface Problem {
  key: string;
  vars?: Record<string, string>;
}

/**
 * What the form can't send, by field (the server's own names under
 * `covenants.`), so the owner is told before saving. Empty: it can be sent.
 */
export function formProblems(
  f: CovenantForm,
  lang: string
): Record<string, Problem> {
  const out: Record<string, Problem> = {};
  if (!f.lender.trim()) out.lender = { key: 'noLender' };
  for (const m of MEASURES) {
    const r = f.rows[m];
    if (!r.tested || (r.saved && r.threshold === r.saved.shown)) continue;
    const read = typedFigure(r.threshold, lang);
    if ('problem' in read)
      out[`threshold.${m}`] = { key: read.problem, vars: read.vars };
  }
  const needs: Problem = { key: 'needsAccounts' };
  if (f.rows.dscr.tested) {
    if (!f.lists.loanAccounts.length) out.loanAccounts = needs;
    if (!f.lists.interestAccounts.length) out.interestAccounts = needs;
  }
  if (
    f.rows.debtToEquity.tested &&
    f.rows.debtToEquity.basis === 'borrowings' &&
    !f.lists.loanAccounts.length
  )
    out.loanAccounts = needs;
  const amount = f.debtServiceAmount.trim();
  if (amount && sentFigure(amount, f.debtServiceSaved, lang) === null) {
    const read = typedFigure(amount, lang);
    if ('problem' in read)
      out.debtService = { key: read.problem, vars: read.vars };
  }
  if (amount && !/^\d{4}-\d{2}-\d{2}$/.test(f.debtServiceOn))
    out.debtServiceOn = { key: 'noDate' };
  return out;
}

/** The request body's `covenants`. */
export type CovenantSetRequest = ReturnType<typeof requestOf>;

/** The request body's `covenants` for a form. */
export function requestOf(f: CovenantForm, lang: string) {
  const covenants = MEASURES.filter((m) => f.rows[m].tested).map((m) => {
    const r = f.rows[m];
    return {
      measure: m,
      comparator: r.comparator,
      threshold: sentFigure(r.threshold, r.saved, lang) ?? r.threshold.trim(),
      testFrequency: r.testFrequency,
      ...(m === 'debtToEquity' ? { basis: r.basis } : {}),
    };
  });
  const optional = (l: AccountList) =>
    f.lists[l].length ? [...f.lists[l]] : null;
  const amount = f.debtServiceAmount.trim()
    ? sentFigure(f.debtServiceAmount, f.debtServiceSaved, lang)
    : null;
  return {
    lender: f.lender.trim(),
    covenants,
    loanAccounts: [...f.lists.loanAccounts],
    interestAccounts: [...f.lists.interestAccounts],
    incomeTaxAccounts: optional('incomeTaxAccounts'),
    depreciationAccounts: optional('depreciationAccounts'),
    amortisationAccounts: optional('amortisationAccounts'),
    nextTwelveMonthsDebtService: amount
      ? { amount, statedOn: f.debtServiceOn }
      : null,
    note: f.note.trim() || null,
  };
}

/** A decimal with as many places as it was given ("1.50" stays 1.50). */
export function shownDecimal(v: string, lang: string): string {
  const places = (v.split('.')[1] ?? '').length;
  return formatAmount(v, places, lang as never);
}

/** One covenant in words: "minimum cash at least 100,000, tested monthly". */
export function covenantWords(c: Covenant, t: Translate, lang: string) {
  return t(
    c.basis ? 'settings.covenants.termBasis' : 'settings.covenants.term',
    {
      basis: c.basis ? t(`settings.covenants.basis.${c.basis}`) : '',
      measure: t(`settings.covenants.measure.${c.measure}`),
      comparator: t(
        c.comparator === '>='
          ? 'settings.covenants.atLeast'
          : 'settings.covenants.atMost'
      ),
      threshold: shownDecimal(savedPlaces(c.threshold), lang),
      frequency: t(`settings.covenants.frequency.${c.testFrequency}`),
    }
  );
}

/**
 * The closed row's lines for a set: one per covenant (Product/UX: the owner
 * compares them with the facility letter clause by clause), or one saying
 * nothing is tested, or that the saved terms can't be read.
 */
export function setLines(set: CovenantSet, t: Translate, lang: string) {
  if (set.unreadable) return [t('settings.covenants.lineUnreadable')];
  return set.covenants.length
    ? set.covenants.map((c) => covenantWords(c, t, lang))
    : [t('settings.covenants.lineNone')];
}

/** The server's refusal reasons the form says in the reader's words. */
export const REFUSALS = [
  'notInChart',
  'rootType',
  'measureTwice',
  'basisOnlyDebt',
  'needsAccounts',
] as const;
export type CovenantRefusal = typeof REFUSALS[number];

/**
 * Where a save's refusal points (a list, or a measure's threshold), and
 * its words; null when the reader's words can't say it (the page shows the
 * server's own).
 */
export function refusalAt(
  err: unknown,
  t: Translate
): { field: string; words: string } | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as {
    field?: string;
    refusal?: string;
    account?: string;
    rootType?: string;
  };
  const refusal = REFUSALS.find((r) => r === d.refusal);
  const list = /^covenants\.(\w+)/.exec(d.field ?? '')?.[1];
  if (!refusal || !list) return null;
  const field = (ACCOUNT_LISTS as readonly string[]).includes(list)
    ? list
    : 'measures';
  return {
    field,
    words: t(`settings.covenants.refused.${refusal}`, {
      name: d.account ?? '',
      list: field === 'measures' ? '' : t(`settings.covenants.list.${field}`),
    }),
  };
}
