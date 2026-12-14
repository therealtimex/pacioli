/**
 * issue 105 piece 105-7 (task f105; Product/UX words-105-7 and
 * PRODUCTUX-2): a private foundation's page, on three views:
 * - `GET /api/view/form-990pf-distribution` (105-5, with 105-7's page
 *   fields: `expiring`, `otherAssetAccounts`, `debtAccounts`, `stated`);
 * - `GET /api/view/investment-values` (105-3a);
 * - `GET /api/view/grants` (105-2c; rows say `rejected`).
 *
 * Every sentence is composed here from the views' figures, in the page's
 * language; the views' own `headline`, `reason` and `words` are English,
 * for agents, and never shown (PRODUCTUX-2 data note). Pure: the page and
 * the gallery pass `t`, `tn`, the amount format and the language.
 */
import { listNames } from './companies';
import { formatDay } from './i18n';
import type { TypesInForce } from './typeHistory';

export const PRIVATE_FOUNDATION = 'private-foundation';
/** Pacioli's Form 990-PF figures start with this year (105-5). */
export const FIRST_990PF_YEAR = 2025;

/** A private foundation today. */
export const isFoundation = (
  c: { organizationType?: string | null } | null | undefined
) => !!c && c.organizationType === PRIVATE_FOUNDATION;

/** The stretches the company was a private foundation (type history). */
export const foundationStretches = (types: TypesInForce | null | undefined) =>
  (types?.types ?? []).filter((s) => s.organizationType === PRIVATE_FOUNDATION);

/**
 * PRODUCTUX-2 §1: the menu shows the page while the company was a
 * foundation in any fiscal year, not only today.
 */
export const wasFoundation = (
  c: { organizationType?: string | null } | null | undefined,
  types: TypesInForce | null | undefined
) => isFoundation(c) || foundationStretches(types).length > 0;

/**
 * The years the year picker offers: each calendar year from 2025 to
 * `thisYear` a foundation stretch touches. Unknown history: today's type
 * decides (every year from 2025 when a foundation today).
 */
export function foundationYears(
  types: TypesInForce | null | undefined,
  thisYear: number,
  foundationToday: boolean
): string[] {
  const out: string[] = [];
  const stretches = foundationStretches(types);
  for (let y = thisYear; y >= FIRST_990PF_YEAR; y--) {
    const touches = types
      ? stretches.some(
          (s) =>
            s.from <= `${y}-12-31` && (s.to === null || s.to >= `${y}-01-01`)
        )
      : foundationToday;
    if (touches) out.push(String(y));
  }
  return out;
}

/** The first day a foundation stretch starts after `year`, if any. */
export function foundationFromAfter(
  types: TypesInForce | null | undefined,
  year: string
): string | null {
  return (
    foundationStretches(types)
      .map((s) => s.from)
      .filter((d) => d > `${year}-12-31`)
      .sort()[0] ?? null
  );
}

/* ------------------------------------------------------------------ */
/* The views, as far as the page reads them                            */
/* ------------------------------------------------------------------ */

export interface StatedFigure {
  amount: string;
  excess: { year: string; amount: string }[];
  source: string;
  recordedBy: string;
}

export type FigureKind = 'opening' | 'otherAssets' | 'acquisitionDebt';

export interface DistributionView {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  decided: boolean;
  yearInProgress: boolean;
  missing: {
    months: string[];
    opening: 'notStated' | 'previousUndecided' | null;
    otherAssets: boolean;
    acquisitionDebt: boolean;
  };
  partIX: {
    months: { asOf: string; investments: string | null }[];
    line6: string | null;
    shortYear: { days: number; ofYear: number } | null;
  };
  partX: { line2c: string };
  partXII: {
    line4a: string | null;
    line4d: string | null;
    line5: string | null;
    line6f: string | null;
    line8: string | null;
  };
  warnings: { kind: 'due' | 'late' | 'expiring' }[];
  due: {
    year: string;
    by: string;
    amount: string;
    distributed: string;
    left: string;
  } | null;
  expiring: { year: string; amount: string } | null;
  otherAssetAccounts: string[];
  debtAccounts: string[];
  previousYear: { year: string; decided: boolean } | null;
  stated: {
    openingRecordable: boolean;
    opening: StatedFigure | null;
    otherAssets: StatedFigure | null;
    acquisitionDebt: StatedFigure | null;
  };
}

export interface ValuesMonth {
  asOf: string;
  valued: boolean;
  accounts: {
    account: string;
    held: boolean;
    fairValue: string | null;
    source: string | null;
    recordedBy: string | null;
  }[];
  total: string | null;
  missing: string[];
  noBalance: string[];
}

export interface ValuesView {
  fiscalYear: string;
  accounts: string[];
  months: ValuesMonth[];
  allValued: boolean;
}

export interface GrantRow {
  grant: string;
  grantee: string;
  purpose: string;
  approvedOn: string;
  amount: string;
  paid: string;
  reduced: string;
  left: string;
  waiting: string;
  awaiting: boolean;
  rejected?: boolean;
}

export interface GrantsView {
  totals: {
    counted: number;
    awaiting: number;
    approved: string;
    paid: string;
    reduced: string;
    left: string;
    waiting: string;
  };
  grants: GrantRow[];
}

export type GrantEntryState = 'posted' | 'waiting' | 'cancelled' | 'recorded';

export interface GrantDetail extends GrantRow {
  entries: {
    kind: 'commitment' | 'payment' | 'reduction';
    entry: string | null;
    date: string;
    amount: string | null;
    state: GrantEntryState;
  }[];
}

/* ------------------------------------------------------------------ */
/* Words                                                                */
/* ------------------------------------------------------------------ */

export interface Words {
  t: (key: string, params?: Record<string, string | number>) => string;
  tn: (
    key: string,
    count: number,
    params?: Record<string, string | number>
  ) => string;
  amt: (v: string) => string;
  lang: string;
}

const isPositive = (v: string | null | undefined) => !!v && Number(v) > 0;

/** "March 2026", "tháng 3 năm 2026", "marzec 2026". */
export function monthOf(asOf: string, lang: string): string {
  const d = new Date(`${asOf.slice(0, 7)}-01T00:00:00Z`);
  try {
    return new Intl.DateTimeFormat(lang, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  } catch {
    return asOf.slice(0, 7);
  }
}

/** "A, B, and C" (en), "A, B và C" (vi), "A, B i C" (pl). */
export const list = (names: string[], lang: string) => listNames(names, lang);

/** The day a year later than `day` (the next fiscal year's end). */
export function yearAfter(day: string): string {
  return `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
}

/** The tracker: headline, reason, and the year's notes (PRODUCTUX-2 S2-2). */
export function distributionWords(d: DistributionView, w: Words) {
  const { t, amt } = w;
  const year = d.fiscalYear;
  const last = String(Number(year) - 1);
  if (!d.decided) {
    const ended = d.partIX.months.length;
    const missingMonths = d.missing.months;
    const clauses: string[] = [];
    if (!ended) clauses.push(t('foundation.dist.clause.noMonth', { year }));
    else if (missingMonths.length && missingMonths.length === ended)
      clauses.push(
        t(
          d.yearInProgress
            ? 'foundation.dist.clause.allMonthsSoFar'
            : 'foundation.dist.clause.allMonths',
          { year }
        )
      );
    else if (missingMonths.length)
      clauses.push(
        t('foundation.dist.clause.months', {
          months: list(
            missingMonths.map((m) => monthOf(`${m}-01`, w.lang)),
            w.lang
          ),
        })
      );
    if (d.missing.opening === 'notStated')
      clauses.push(t('foundation.dist.clause.opening'));
    if (d.missing.opening === 'previousUndecided')
      clauses.push(t('foundation.dist.clause.previous', { last }));
    if (d.missing.otherAssets)
      clauses.push(t('foundation.dist.clause.otherAssets'));
    if (d.missing.acquisitionDebt)
      clauses.push(t('foundation.dist.clause.debt'));
    // The endings, in this order; "records" once.
    const others =
      missingMonths.length > 0 ||
      d.missing.otherAssets ||
      d.missing.acquisitionDebt;
    const items =
      missingMonths.length +
      (d.missing.otherAssets ? 1 : 0) +
      (d.missing.acquisitionDebt ? 1 : 0);
    const endings = [
      ...(!ended
        ? [
            t('foundation.dist.end.noMonth', {
              month: monthOf(d.fromDate, w.lang),
            }),
          ]
        : []),
      ...(d.missing.opening === 'previousUndecided'
        ? [t('foundation.dist.end.previous', { last })]
        : []),
      ...(d.missing.opening === 'notStated'
        ? [
            t(
              others
                ? 'foundation.dist.end.openingMore'
                : 'foundation.dist.end.opening'
            ),
          ]
        : others
        ? [
            t(
              items === 1 && !missingMonths.length
                ? 'foundation.dist.end.recordOne'
                : 'foundation.dist.end.record'
            ),
          ]
        : []),
    ];
    return {
      headline: t('foundation.dist.cantYet', {
        clauses: list(clauses, w.lang),
      }),
      reason: endings.join(' ') || null,
      notes: [] as string[],
    };
  }
  const by = yearAfter(d.toDate);
  const sixF = d.partXII.line6f;
  const headline = isPositive(sixF)
    ? t('foundation.dist.headline', { date: by, amount: amt(sixF!) })
    : t('foundation.dist.met', { year, date: by });
  const fourA = d.partXII.line4a;
  const reason = t(
    isPositive(d.partXII.line5)
      ? isPositive(fourA)
        ? 'foundation.dist.reasonOwnCarried'
        : 'foundation.dist.reasonCarried'
      : isPositive(fourA)
      ? 'foundation.dist.reasonOwn'
      : 'foundation.dist.reason',
    {
      mir: amt(d.partIX.line6 ?? '0'),
      // PRODUCTUX-3 S4-1: the excise tax clause only when there is one.
      tax: isPositive(d.partX.line2c)
        ? t('foundation.dist.taxClause', { tax: amt(d.partX.line2c) })
        : '',
      year,
      last,
      distributed: amt(d.partXII.line4d ?? '0'),
      first: amt(fourA ?? '0'),
      carried: amt(d.partXII.line5 ?? '0'),
    }
  );
  const notes: string[] = [];
  if (d.partIX.shortYear)
    notes.push(
      t('foundation.dist.shortYear', {
        year,
        days: d.partIX.shortYear.days,
        ofYear: d.partIX.shortYear.ofYear,
        amount: amt(d.partIX.line6 ?? '0'),
      })
    );
  const lastMonth = d.partIX.months[d.partIX.months.length - 1];
  if (d.yearInProgress && lastMonth)
    notes.push(
      t('foundation.dist.yearInProgress', {
        year,
        // pl reads the month's end date (PRODUCTUX-3 S3-1: the genitive);
        // one placeholder name in every language (ui #23).
        month:
          w.lang === 'pl'
            ? formatDay(w.lang, lastMonth.asOf)
            : monthOf(lastMonth.asOf, w.lang),
      })
    );
  return { headline, reason, notes };
}

/** The warnings, in the view's order (due and late from `due`). */
export function warningWords(d: DistributionView, w: Words) {
  const { t, amt } = w;
  const out: { kind: 'due' | 'late' | 'expiring'; words: string }[] = [];
  for (const x of d.warnings) {
    if (x.kind === 'expiring') {
      if (d.expiring)
        out.push({
          kind: x.kind,
          words: t('foundation.warn.expiring', {
            amount: amt(d.expiring.amount),
            year: d.expiring.year,
          }),
        });
      continue;
    }
    if (!d.due) continue;
    out.push({
      kind: x.kind,
      words: t(
        x.kind === 'late' ? 'foundation.warn.late' : 'foundation.warn.due',
        {
          year: d.due.year,
          date: d.due.by,
          amount: amt(d.due.amount),
          distributed: amt(d.due.distributed),
          left: amt(d.due.left),
        }
      ),
    });
  }
  return out;
}

/** A month's line (105-3a as built, B2), with the no-balance note. */
export function monthWords(m: ValuesMonth, w: Words): string {
  const { t, tn, amt } = w;
  const month = monthOf(m.asOf, w.lang);
  const valued = m.accounts.filter((a) => a.fairValue !== null);
  const head = m.missing.length
    ? valued.length === 0
      ? t('foundation.values.gap', { month })
      : t(
          m.missing.length === 1
            ? 'foundation.values.missingOne'
            : 'foundation.values.missingMany',
          { month, accounts: list(m.missing, w.lang) }
        )
    : !valued.length
    ? t('foundation.values.nothingHeld', { month })
    : tn('foundation.values.valued', valued.length, {
        month,
        total: amt(m.total ?? '0'),
      });
  // vi months are lowercase ("tháng 3 năm 2026"); a line starts with a capital.
  const line = head.charAt(0).toLocaleUpperCase(w.lang) + head.slice(1);
  return m.noBalance.length
    ? `${line} ${tn('foundation.values.noBalance', m.noBalance.length, {
        accounts: list(m.noBalance, w.lang),
      })}`
    : line;
}

/** "Recorded by you, from '…'" (B2), or by its approver. */
export function recordedWords(
  by: { recordedBy: string | null; source: string | null },
  me: string | null | undefined,
  t: Words['t']
): string {
  return by.recordedBy && me && by.recordedBy === me
    ? t('foundation.recordedByYou', { source: by.source ?? '' })
    : t('foundation.recordedBy', {
        name: by.recordedBy ?? '',
        source: by.source ?? '',
      });
}

const noStop = (s: string) => s.replace(/[.。]\s*$/, '');

/**
 * The grants' headline (PRODUCTUX-2 S3-a). PRODUCTUX-3 S2-1: a rejected
 * commitment isn't waiting: the view's `totals.awaiting` counts it, so the
 * page counts from the rows, and the rejected ones get their own clause,
 * last, with one full stop for the sentence.
 */
export function grantsHeadline(g: GrantsView, w: Words): string {
  const { tn, amt } = w;
  const n = g.totals.counted;
  const waiting = g.grants.filter((r) => r.awaiting && !r.rejected).length;
  const rejected = g.grants.filter((r) => r.awaiting && r.rejected).length;
  if (!n && !waiting && !rejected) return '';
  const rejectedMore = rejected
    ? tn('foundation.grants.rejectedMore', rejected)
    : '';
  if (!n) {
    if (!waiting) return tn('foundation.grants.onlyRejected', rejected);
    const only = tn('foundation.grants.onlyAwaiting', waiting);
    return rejected ? `${noStop(only)}${rejectedMore}.` : only;
  }
  const head = tn(
    isPositive(g.totals.reduced)
      ? 'foundation.grants.headlineReduced'
      : 'foundation.grants.headline',
    n,
    {
      approved: amt(g.totals.approved),
      paid: amt(g.totals.paid),
      reduced: amt(g.totals.reduced),
      left: amt(g.totals.left),
    }
  );
  if (!waiting && !rejected) return head;
  const parts = [noStop(head)];
  if (waiting)
    parts.push(noStop(tn('foundation.grants.awaitingMore', waiting)));
  if (rejected) parts.push(rejectedMore);
  return `${parts.join('')}.`;
}

/** A grant's history line (B1, 105-2a G4), in the page's language. */
export function grantLine(
  g: GrantRow,
  w: Words,
  opts: { viewer: boolean }
): string {
  const { t, amt } = w;
  const head = { date: g.approvedOn, amount: amt(g.amount) };
  if (g.awaiting && g.rejected)
    return t(
      opts.viewer
        ? 'foundation.grants.rejectedViewer'
        : 'foundation.grants.rejected',
      head
    );
  if (g.awaiting) return t('foundation.grants.awaiting', head);
  return [
    t('foundation.grants.line', {
      ...head,
      paid: amt(g.paid),
      left: amt(g.left),
    }),
    ...(isPositive(g.reduced)
      ? [t('foundation.grants.reduced', { amount: amt(g.reduced) })]
      : []),
    ...(isPositive(g.waiting)
      ? [t('foundation.grants.waiting', { amount: amt(g.waiting) })]
      : []),
  ].join(' · ');
}

/**
 * One entry: "Commitment JV-1004, 2026-03-10, 30,000.00, posted", the date
 * the language's way (PRODUCTUX-3 S3-2). A rejected grant's commitment
 * still waits in the view; here it says "rejected" (PRODUCTUX-3 S2-1).
 */
export function entryWords(
  e: GrantDetail['entries'][number],
  w: Words,
  opts: { rejected?: boolean } = {}
) {
  const { t, amt } = w;
  const kind = t(`foundation.entry.kind.${e.kind}`);
  const state =
    opts.rejected && e.kind === 'commitment' && e.state === 'waiting'
      ? 'rejected'
      : e.state;
  return [
    e.entry ? `${kind} ${e.entry}` : kind,
    formatDay(w.lang, e.date),
    ...(e.amount ? [amt(e.amount)] : []),
    t(`foundation.entry.state.${state}`),
  ].join(', ');
}

/* ------------------------------------------------------------------ */
/* The forms' own checks                                                */
/* ------------------------------------------------------------------ */

const AMOUNT = /^\d{1,13}(\.\d{1,2})?$/;
/** "412,000.00" → "412000.00"; null when it isn't an amount. */
export function amountOf(v: string): string | null {
  const s = v.trim().replace(/,/g, '');
  if (/^-\d/.test(s)) return '-';
  return AMOUNT.test(s) ? s : null;
}

export interface ValueInput {
  account: string;
  fairValue: string;
  source: string;
}

/** The first problem at a field: its index, field and words; null: none. */
export function valuesFormIssue(
  rows: ValueInput[],
  t: Words['t']
): { index: number; field: 'value' | 'source'; words: string } | null {
  let any = false;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const v = r.fairValue.trim();
    const src = r.source.trim();
    if (!v && !src) continue;
    any = true;
    if (!v)
      return {
        index: i,
        field: 'value',
        words: t('foundation.values.needValue', { account: r.account }),
      };
    const a = amountOf(v);
    if (a === '-')
      return {
        index: i,
        field: 'value',
        words: t('foundation.values.belowZero'),
      };
    if (a === null)
      return {
        index: i,
        field: 'value',
        words: t('foundation.values.notAmount', { value: v }),
      };
    if (!src)
      return {
        index: i,
        field: 'source',
        words: t('foundation.values.needSource', { account: r.account }),
      };
  }
  if (any) return null;
  // PRODUCTUX-3 S4-3: one field asks for that account's value.
  return {
    index: 0,
    field: 'value',
    words:
      rows.length === 1
        ? t('foundation.values.needValue', { account: rows[0].account })
        : t('foundation.values.needOne'),
  };
}

/**
 * PRODUCTUX-2 §3 S4: the form's fields. Recording: the accounts that held
 * investments with no value yet. Changing: every account with a value or
 * that held investments, with the recorded values.
 */
export function formRows(m: ValuesMonth, change: boolean): ValueInput[] {
  return m.accounts
    .filter((a) =>
      change ? a.held || a.fairValue !== null : a.held && a.fairValue === null
    )
    .map((a) => ({
      account: a.account,
      fairValue: change ? a.fairValue ?? '' : '',
      source: change ? a.source ?? '' : '',
    }));
}

/** A figure's own check: its field and words; null: none. */
export function figureIssue(
  amount: string,
  source: string,
  t: Words['t']
): { field: 'amount' | 'source'; words: string } | null {
  const a = amountOf(amount);
  if (!amount.trim())
    return { field: 'amount', words: t('foundation.figures.needAmount') };
  if (a === '-')
    return { field: 'amount', words: t('foundation.figures.belowZero') };
  if (a === null)
    return { field: 'amount', words: t('foundation.figures.needAmount') };
  if (!source.trim())
    return { field: 'source', words: t('foundation.figures.needSource') };
  return null;
}

/** Which preparer figures the year shows (PRODUCTUX-2 S2-1); [] → no card. */
export function figuresShown(d: DistributionView): FigureKind[] {
  const out: FigureKind[] = [];
  if (
    d.stated.openingRecordable &&
    (d.missing.opening === 'notStated' || d.stated.opening)
  )
    out.push('opening');
  if (d.otherAssetAccounts.length || d.stated.otherAssets)
    out.push('otherAssets');
  if (d.debtAccounts.length || d.stated.acquisitionDebt)
    out.push('acquisitionDebt');
  return out;
}

/**
 * PRODUCTUX-2 §3 S3: a server refusal of a value or a figure, in the page's
 * words, by its field and reason; null: not one of these (the caller shows
 * the usual error). `details` is the ApiError's.
 */
export function refusalWords(
  details: Record<string, unknown> | undefined,
  t: Words['t'],
  asked: { account?: string; value?: string }
): { field: 'value' | 'source'; words: string } | null {
  const d = details ?? {};
  const field = typeof d.field === 'string' ? d.field : '';
  const reason = typeof d.reason === 'string' ? d.reason : '';
  if (reason === 'FORM_990PF_BELOW_ZERO')
    return { field: 'value', words: t('foundation.figures.belowZero') };
  if (reason === 'FORM_990PF_NOT_AN_AMOUNT')
    return { field: 'value', words: t('foundation.figures.needAmount') };
  if (field === 'form990pfFigure.source')
    return { field: 'source', words: t('foundation.figures.needSource') };
  if (field === 'investmentValuation.fairValue')
    return {
      field: 'value',
      words: /^\s*-/.test(asked.value ?? '')
        ? t('foundation.values.belowZero')
        : t('foundation.values.notAmount', { value: asked.value ?? '' }),
    };
  if (field === 'investmentValuation.source')
    return {
      field: 'source',
      words: t('foundation.values.needSource', {
        account: asked.account ?? '',
      }),
    };
  return null;
}

/**
 * Task set3 P3b (G3 S10e item 3): the refusals that aren't at a field, in
 * the session's words, not "BUSINESS_RULE_VIOLATION: …": the company isn't
 * a private foundation on that day or in that year, or the year is one the
 * figures can't take. null for another error (shown as it comes).
 */
export function foundationRefusal(
  details: Record<string, unknown> | undefined,
  t: Words['t'],
  asked: { date?: string; year?: string; lang?: string }
): string | null {
  const d = details ?? {};
  const reason = typeof d.reason === 'string' ? d.reason : '';
  const from = typeof d.foundationFrom === 'string' ? d.foundationFrom : '';
  const day = (v: string) => (asked.lang ? formatDay(asked.lang, v) : v);
  if (reason === 'VALUATION_NOT_A_FOUNDATION')
    return [
      t('foundation.refused.notOnDay', { date: day(asked.date ?? '') }),
      from ? t('foundation.refused.from', { date: day(from) }) : '',
    ]
      .filter(Boolean)
      .join(' ');
  if (reason === 'FORM_990PF_NOT_A_FOUNDATION_YEAR')
    return t('foundation.refused.notInYear', { year: asked.year ?? '' });
  if (reason === 'FORM_990PF_NO_SUCH_YEAR')
    return t('foundation.refused.noSuchYear', { year: asked.year ?? '' });
  if (reason === 'FORM_990PF_YEAR_BEFORE_THE_FORM')
    return t('foundation.refused.beforeTheForm', { year: asked.year ?? '' });
  return null;
}
