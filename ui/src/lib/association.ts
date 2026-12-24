/**
 * ui r186 (issue 104 P6, on core r138; Product/UX words-r186 and r186b):
 * a homeowners' or condo association's pages: its statements by fund, its
 * units and unit owners, a unit's ledger, the kind of association.
 *
 * The server sends English row labels; the page words each row from its
 * place in the answer (a total, the excess, a fund-balance line by the
 * core's FUND_WORDS, an interfund line by its "Due from / Due to" form),
 * never from translating its text. Every other row is an account, named
 * as stored.
 */
import { ApiError } from './api';
import { toUnits, unitsToString } from './money';
import type { CompanyView } from './views';
import { pack } from '../locales';
import { formatDay } from './i18n';
import type {
  AssessmentRunView,
  AssessmentScheduleView,
  AssessmentSchedulesAnswer,
  DelinquentUnit,
  DelinquentUnitsAnswer,
  LateFeeRuleView,
  FundBalanceSheetAnswer,
  FundProfitAndLossAnswer,
  FundStatementLine,
  PropertyUnitsAnswer,
  PropertyUnitView,
  UnitLedgerAnswer,
  UnitLedgerTieView,
  UnitLedgerViewLine,
} from '../../../agent-tools/viewTypes';

export type {
  AssessmentRunView,
  AssessmentScheduleView,
  AssessmentSchedulesAnswer,
  DelinquentUnit,
  DelinquentUnitsAnswer,
  LateFeeRuleView,
  FundBalanceSheetAnswer,
  FundProfitAndLossAnswer,
  FundStatementLine,
  PropertyUnitsAnswer,
  PropertyUnitView,
  UnitLedgerAnswer,
  UnitLedgerTieView,
  UnitLedgerViewLine,
};

type T = (key: string, params?: Record<string, string | number>) => string;

/** A company on the homeowners' association pack. */
export const isAssociation = (c: CompanyView | null | undefined) =>
  c?.reportingPack === 'us-hoa';

/** Whether a statement's answer is by fund (core r138). */
export const isByFund = (
  a: unknown
): a is FundProfitAndLossAnswer | FundBalanceSheetAnswer =>
  !!a && (a as { groupBy?: unknown }).groupBy === 'fund';

/**
 * The core's words for the changes in fund balances (models/fund
 * fundStatements.ts FUND_WORDS; a ui spec pins them for parity), to the
 * page's keys.
 */
export const FUND_ROW_KEYS: Record<string, string> = {
  'Excess (deficit) of revenues over expenses': 'fundStmt.excess',
  'Fund balance at start': 'fundStmt.start',
  'Transfers in (out)': 'fundStmt.transfers',
  'Other changes in fund balances': 'fundStmt.otherChanges',
  'Fund balance at end': 'fundStmt.end',
};

/**
 * The core's last column is its total ("Total", FUND_WORDS.total; core r138
 * statements.ts `[...p.columns, FUND_WORDS.total]`): the page heads that
 * column in the reader's words itself (verifier-2 r160 S2-1).
 */
export const FUND_TOTAL_COLUMN = 'Total';

/** The funds, as stored, in the answer's order: its columns but the total. */
export function fundsOf(a: { columns: string[] }): string[] {
  const c = a.columns;
  return c.length && c[c.length - 1] === FUND_TOTAL_COLUMN ? c.slice(0, -1) : c;
}

/** A row of a statement by fund, its words already chosen. */
export interface FundRow {
  kind: 'heading' | 'account' | 'total' | 'result';
  label: string;
  /** The account behind it, when it is one. */
  account?: string;
  /** One per fund, then the total; none on a heading. */
  values: string[];
}

const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

/**
 * A line's words: an interfund line ("Due from reserve fund") by the fund
 * it names, from the statement's columns (en lower-cases it, as the
 * server does); a fund-balance line by its key; an account as stored.
 */
export function fundLineLabel(
  l: FundStatementLine,
  columns: string[],
  t: T,
  lang: string
): string {
  const due = /^Due (from|to) (.+)$/.exec(l.label);
  if (due && l.account && l.account !== l.label) {
    const fund = columns.find((c) => lower(c) === due[2] || c === due[2]);
    if (fund)
      return t(due[1] === 'from' ? 'fundStmt.dueFrom' : 'fundStmt.dueTo', {
        fund: lang === 'en' ? lower(fund) : fund,
      });
  }
  const key = FUND_ROW_KEYS[l.label];
  if (key && !l.account) return t(key);
  return l.account ?? l.label;
}

const valuesOf = (l: FundStatementLine) => [...l.amounts, l.total];

/** The statement of revenues, expenses and changes in fund balances. */
export function fundActivityRows(
  a: FundProfitAndLossAnswer,
  t: T,
  lang: string
): FundRow[] {
  const line = (l: FundStatementLine, kind: FundRow['kind']): FundRow => ({
    kind,
    label: fundLineLabel(l, fundsOf(a), t, lang),
    ...(l.account ? { account: l.account } : {}),
    values: valuesOf(l),
  });
  const heading = (key: string): FundRow => ({
    kind: 'heading',
    label: t(key),
    values: [],
  });
  return [
    heading('fundStmt.revenues'),
    ...a.revenues.map((l) => line(l, 'account')),
    { ...line(a.totalRevenues, 'total'), label: t('fundStmt.totalRevenues') },
    heading('fundStmt.expenses'),
    ...a.expenses.map((l) => line(l, 'account')),
    { ...line(a.totalExpenses, 'total'), label: t('fundStmt.totalExpenses') },
    { ...line(a.excess, 'result'), label: t('fundStmt.excess') },
    heading('fundStmt.changes'),
    ...a.changesInFundBalances.map((l) =>
      line(l, FUND_ROW_KEYS[l.label] === 'fundStmt.end' ? 'result' : 'account')
    ),
  ];
}

/** The balance sheet by fund. */
export function fundPositionRows(
  b: FundBalanceSheetAnswer,
  t: T,
  lang: string
): FundRow[] {
  const line = (l: FundStatementLine, kind: FundRow['kind']): FundRow => ({
    kind,
    label: fundLineLabel(l, fundsOf(b), t, lang),
    ...(l.account ? { account: l.account } : {}),
    values: valuesOf(l),
  });
  const heading = (key: string): FundRow => ({
    kind: 'heading',
    label: t(key),
    values: [],
  });
  return [
    heading('fundStmt.assets'),
    ...b.assets.map((l) => line(l, 'account')),
    { ...line(b.totalAssets, 'total'), label: t('fundStmt.totalAssets') },
    heading('fundStmt.liabilities'),
    ...b.liabilities.map((l) => line(l, 'account')),
    {
      ...line(b.totalLiabilities, 'total'),
      label: t('fundStmt.totalLiabilities'),
    },
    // Product/UX words-r186 Q1: the balance sheet's own last row.
    { ...line(b.fundBalances, 'result'), label: t('fundStmt.fundBalances') },
  ];
}

/**
 * Product/UX r186 S3 (S18): a balance sheet by fund that doesn't balance
 * names the first fund whose assets less liabilities isn't its fund
 * balance, with both figures; "at least one fund" only when no column
 * shows it (an answer without the figures). '' when it balances.
 */
export function notBalancedWords(
  b: FundBalanceSheetAnswer,
  t: T,
  money: (v: string) => string,
  lang: string
): string {
  if (b.balanced) return '';
  // A missing figure is not 0 (toUnits reads '' as 0): the page can't tell.
  const at = (l: FundStatementLine, i: number) =>
    l.amounts[i] === undefined || l.amounts[i] === null
      ? null
      : toUnits(l.amounts[i]);
  const funds = fundsOf(b);
  for (let i = 0; i < funds.length; i++) {
    const assets = at(b.totalAssets, i);
    const liabilities = at(b.totalLiabilities, i);
    const balance = at(b.fundBalances, i);
    if (assets === null || liabilities === null || balance === null) break;
    const net = assets - liabilities;
    if (net !== balance)
      return t('fundStmt.notBalancedFund', {
        // In a sentence: en lower-cases it, as Due from / Due to.
        fund: lang === 'en' ? lower(funds[i]) : funds[i],
        net: money(unitsToString(net)),
        balance: money(b.fundBalances.amounts[i]),
      });
  }
  return t('fundStmt.notBalanced');
}

/* ------------------------------------------------------------------ */
/* Units                                                                */
/* ------------------------------------------------------------------ */

/**
 * The home column's heading by the kind of association (U5–U7): a
 * condominium counts units used as homes, a residential association lots
 * zoned residential; none chosen yet, what the column counts toward.
 */
export const homeColumnKey = (kind: PropertyUnitsAnswer['associationKind']) =>
  `propUnits.col.home.${kind ?? 'none'}`;

/** A residential association measures lots, not area: no Area column. */
export const showsArea = (kind: PropertyUnitsAnswer['associationKind']) =>
  kind !== 'residential';

/**
 * Product/UX r186 S4 (U10): the shares' total, said only when shares are
 * used and they don't add up to 100; null otherwise.
 */
export function sharesTotalOff(p: PropertyUnitsAnswer): string | null {
  if (!p.units.some((u) => u.share !== null && u.share !== '')) return null;
  const total = toUnits(p.sharesTotal);
  return total === null || total === toUnits('100') ? null : p.sharesTotal;
}

/**
 * Product/UX r186 Q3: a share is from 0 to 100 with at most 4 decimal
 * places (the core's SHARE_OUT_OF_RANGE). Said at the field, never
 * rounded. '' (no share) is fine.
 */
export function shareOk(v: string): boolean {
  const s = v.trim();
  if (!s) return true;
  if (!/^\d+(\.\d{1,4})?$/.test(s)) return false;
  return Number(s) <= 100;
}

/** An area: a plain positive number, or empty. */
export const areaOk = (v: string) =>
  !v.trim() || /^\d+(\.\d+)?$/.test(v.trim());

/**
 * Product/UX r186 S4-3: an area as typed ("850", "850.5"), not as stored
 * ("850.00"); square feet, said in the heading.
 */
export function areaShown(v: string | null): string {
  if (v === null || v === '') return '—';
  return /^\d+\.\d+$/.test(v) ? v.replace(/\.?0+$/, '') : v;
}

/**
 * ui r189 (core r140, words-r186f W3): what "Withdraw the latest change"
 * will withdraw: the unit's latest owner change (the latest From date),
 * who owns it from that date after (the latest earlier change, or none),
 * and the posted invoices the ledger shows billing that owner from that
 * date, not credited in full (they stay as they are). null for a unit
 * with no owner change (W4).
 */
export interface WithdrawPreview {
  unit: string;
  party: string;
  date: string;
  previous: string | null;
  billed: string[];
}
export function withdrawPreview(
  u: PropertyUnitView,
  lines: {
    invoice: string;
    date: string;
    unitOwner: string;
    returnAgainst: string | null;
    billed: string;
  }[] = []
): WithdrawPreview | null {
  const owners = [...u.unitOwners].sort((a, b) =>
    a.fromDate.localeCompare(b.fromDate)
  );
  const last = owners[owners.length - 1];
  if (!last) return null;
  const earlier = owners.filter((o) => o.fromDate < last.fromDate);
  const credited = new Map<string, bigint>();
  for (const l of lines)
    if (l.returnAgainst)
      credited.set(
        l.returnAgainst,
        (credited.get(l.returnAgainst) ?? 0n) + (toUnits(l.billed) ?? 0n)
      );
  const billed = lines
    .filter(
      (l) =>
        !l.returnAgainst &&
        l.unitOwner === last.party &&
        l.date >= last.fromDate &&
        (toUnits(l.billed) ?? 0n) + (credited.get(l.invoice) ?? 0n) > 0n
    )
    .map((l) => l.invoice);
  return {
    unit: u.name,
    party: last.party,
    date: last.fromDate,
    previous: earlier.length ? earlier[earlier.length - 1].party : null,
    billed,
  };
}

/** W3: what the withdraw will do, before the owner presses it. */
export function withdrawPreviewWords(p: WithdrawPreview, t: T): string {
  const v = { unit: p.unit, date: p.date, party: p.party };
  return [
    t(
      p.previous
        ? 'propUnits.withdraw.willPrevious'
        : 'propUnits.withdraw.willNone',
      { ...v, previous: p.previous ?? '' }
    ),
    p.billed.length
      ? t(
          // Product/UX PRODUCTUX-1 S4-1: one invoice has its own words.
          p.billed.length === 1
            ? 'propUnits.withdraw.willBilledOne'
            : 'propUnits.withdraw.willBilled',
          { ...v, list: p.billed.join(', ') }
        )
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * W6, W7: the withdraw done, from the answer's fields (never its English
 * `words`): who it was, who owns it from that date now, and the posted
 * invoices still billing them, with the way out.
 */
export function withdrawDoneWords(
  a: {
    unit?: PropertyUnitView | null;
    withdrawn: { party: string; fromDate: string };
    billedInvoices: string[];
  },
  unitName: string,
  t: T
): string {
  const { party, fromDate: date } = a.withdrawn;
  const previous = a.unit?.unitOwner ?? null;
  const v = { unit: unitName, date, party, previous: previous ?? '' };
  const n = a.billedInvoices.length;
  const billedKey =
    n === 0
      ? ''
      : `propUnits.withdraw.billed${n === 1 ? 'Single' : 'Several'}${
          previous ? 'Previous' : ''
        }`;
  return [
    t(
      previous
        ? 'propUnits.withdraw.donePrevious'
        : 'propUnits.withdraw.doneNone',
      v
    ),
    billedKey
      ? t(billedKey, { ...v, n, list: a.billedInvoices.join(', ') })
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * The unit's owners for its ledger page (words-r186f H): every change in
 * date order, a withdrawn one kept and marked.
 */
export function ownerHistory(
  u: PropertyUnitView
): { party: string; fromDate: string; withdrawn: boolean }[] {
  return [
    ...u.unitOwners.map((o) => ({ ...o, withdrawn: false })),
    ...(u.withdrawnUnitOwners ?? []).map((o) => ({ ...o, withdrawn: true })),
  ].sort(
    (a, b) =>
      a.fromDate.localeCompare(b.fromDate) ||
      Number(b.withdrawn) - Number(a.withdrawn)
  );
}

/** Which owner a unit has from a day (its `unitOwners`), if any. */
export const ownerFrom = (u: PropertyUnitView | undefined, date: string) =>
  u?.unitOwners.find((o) => o.fromDate === date)?.party ?? null;

/** Where a unit refusal is said, and its words. */
export interface UnitRefusal {
  field: 'name' | 'share' | 'party' | 'from' | 'unit' | null;
  words: string;
}

/**
 * The association card's refusal in the session's words (G3 S10d): this
 * company isn't an association. null for another error, which the card
 * shows as the app does (handleError).
 */
export function associationKindRefusal(err: unknown, t: T): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  return d.reason === 'NOT_AN_ASSOCIATION'
    ? t('settings.association.refusedNotAssociation')
    : null;
}

/**
 * The owner's two forms' refusals in the session's words, at their field;
 * null for another error (shown as it comes). `form` is the add form or
 * the change-of-owner form; `asked` what was sent.
 */
export function unitRefusal(
  err: unknown,
  form: 'add' | 'owner' | 'withdraw',
  asked: { unit: string; party?: string; date?: string },
  t: T,
  units: PropertyUnitView[]
): UnitRefusal | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const reason = typeof d.reason === 'string' ? d.reason : '';
  const field = typeof d.field === 'string' ? d.field : '';
  if (reason === 'NOT_AN_ASSOCIATION')
    return { field: null, words: t('propUnits.refused.notAssociation') };
  if (reason === 'SHARE_OUT_OF_RANGE')
    return { field: 'share', words: t('propUnits.refused.share') };
  // ui r189 (W8): a page left open, the change already withdrawn.
  if (reason === 'UNIT_OWNER_NONE')
    return {
      field: 'unit',
      words: t('propUnits.withdraw.refusedNone', { unit: asked.unit }),
    };
  if (reason === 'OWNERS_OUT_OF_ORDER') {
    const a = ownerFrom(
      units.find((u) => u.name === asked.unit),
      asked.date ?? ''
    );
    return a
      ? {
          field: 'from',
          words: t('propUnits.refused.ownersOutOfOrder', {
            unit: asked.unit,
            date: asked.date ?? '',
            owner: a,
          }),
        }
      : null;
  }
  if (err.code === 'CONFLICT' && field === 'name')
    return {
      field: 'name',
      words: t('propUnits.add.exists', { unit: asked.unit }),
    };
  if (field === 'unitOwner.party' || (form === 'owner' && field === 'party'))
    return {
      field: 'party',
      words: t(
        form === 'add'
          ? 'propUnits.refused.noPartyAdd'
          : 'propUnits.refused.noParty',
        { party: asked.party ?? '' }
      ),
    };
  if (err.code === 'NOT_FOUND' && field === 'unit')
    return {
      field: 'unit',
      words: t('propUnits.refused.noUnit', { unit: asked.unit }),
    };
  return null;
}

/* ------------------------------------------------------------------ */
/* A unit's ledger                                                      */
/* ------------------------------------------------------------------ */

/**
 * A ledger line's unit owner with the dates of their ownership (Product/UX
 * words-p3a A4): "until" when it ended, "from" when it started after the
 * unit's first owner, else the name.
 */
export function ownerWords(l: UnitLedgerViewLine, t: T): string {
  if (l.unitOwnerUntil)
    return t('propUnits.ownerUntil', {
      name: l.unitOwner,
      date: l.unitOwnerUntil,
    });
  if (l.unitOwnerFrom)
    return t('propUnits.ownerFrom', {
      name: l.unitOwner,
      date: l.unitOwnerFrom,
    });
  return l.unitOwner;
}

/**
 * The tie of the units' outstanding to the receivable account (L5/L6),
 * worded from its figures, never from `words` (which says "=" even when
 * it doesn't tie): tied, the sum; not, the sum, the balance and the
 * difference, the ask to the agent (Product/UX r186 Q4).
 */
export function tieWords(
  x: UnitLedgerTieView,
  t: T,
  money: (v: string) => string
): string {
  // Issue 334: owed, but in no unit's ledger; "0.00" (an older server: none).
  const owed = toUnits(x.withoutInvoice ?? '') ?? 0n;
  const amount = money(unitsToString(owed));
  const params = {
    without: owed ? t('unitLedger.tie.without', { amount }) : '',
    units: money(x.unitsOutstanding),
    noUnit: money(x.noUnitOutstanding),
    unapplied: money(x.unappliedReceipts),
    balance: money(x.balance),
    account: x.account,
  };
  const note = owed ? ` ${t('unitLedger.tie.withoutNote', { amount })}` : '';
  if (x.ties) return t('unitLedger.tie', params) + note;
  const sum =
    (toUnits(x.unitsOutstanding) ?? 0n) +
    (toUnits(x.noUnitOutstanding) ?? 0n) +
    owed -
    (toUnits(x.unappliedReceipts) ?? 0n);
  const diff = (toUnits(x.balance) ?? 0n) - sum;
  return (
    t('unitLedger.tieOff', {
      ...params,
      sum: money(unitsToString(sum)),
      diff: money(unitsToString(diff < 0n ? -diff : diff)),
    }) + note
  );
}

/* ------------------------------------------------------------------ */
/* task u104 (issue 104 P6): assessments, delinquency, the late fee    */
/* ------------------------------------------------------------------ */

type TN = (
  key: string,
  count: number,
  params?: Record<string, string | number>
) => string;

/** "2026-04-01" → "April 2026", the language's way (UTC: a calendar month). */
export function periodName(period: string, lang: string): string {
  const [y, m] = period.split('-').map(Number);
  if (!y || !m) return period;
  try {
    return new Intl.DateTimeFormat(pack(lang).locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(Date.UTC(y, m - 1, 1));
  } catch {
    return period.slice(0, 7);
  }
}

/** A due period's work left, as `periodWork` (models/hoa/assessmentPlan). */
export interface DueWork {
  /** Nothing drafted yet: no run, or the whole period skipped last. */
  notDrafted: string[];
  /** Drafted, with these units skipped (their latest run), per unit. */
  skipped: { unit: string; code: string; periods: string[] }[];
}

/**
 * Splits `dueAsOf` the way `periodWork` does (Product/UX PRODUCTUX-2
 * S2-1): a period drafted with a unit skipped isn't "not drafted"; asking
 * the agent again skips the unit again until the cause is fixed.
 */
export function dueWork(s: AssessmentScheduleView): DueWork {
  const runs = s.runs ?? [];
  const notDrafted: string[] = [];
  const skipped: DueWork['skipped'] = [];
  for (const period of s.dueAsOf) {
    const rows = runs.filter((r) => r.period === period);
    const latest = rows[rows.length - 1];
    if (!latest || (latest.unit === null && latest.outcome === 'skipped')) {
      notDrafted.push(period);
      continue;
    }
    const last = new Map<string, AssessmentRunView>();
    for (const r of rows) if (r.unit !== null) last.set(r.unit, r);
    const units = [...last.values()].filter((r) => r.outcome === 'skipped');
    if (!units.length) {
      notDrafted.push(period);
      continue;
    }
    for (const r of units) {
      const code = r.code ?? '';
      const at = skipped.find((x) => x.unit === r.unit && x.code === code);
      if (at) at.periods.push(period);
      else skipped.push({ unit: r.unit!, code, periods: [period] });
    }
  }
  skipped.sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
  return { notDrafted, skipped };
}

/**
 * Past its end, with nothing left to draft (skipped units may remain).
 * `nextDue` is the first period with work left, a skipped unit's too.
 */
export const scheduleEnded = (s: AssessmentScheduleView, asOf: string) =>
  !!s.endDate &&
  s.endDate < asOf &&
  !dueWork(s).notDrafted.length &&
  (!s.nextDue || s.dueAsOf.includes(s.nextDue));

/** The next period to bill, when none is due (not a retry's period). */
export const nextPeriod = (s: AssessmentScheduleView): string | null =>
  s.nextDue && !s.dueAsOf.includes(s.nextDue) ? s.nextDue : null;

/** A schedule's terms, each as [label key, value] (Product/UX: a dl). */
export function scheduleTerms(
  s: AssessmentScheduleView,
  t: T,
  tn: TN,
  money: (v: string) => string,
  lang = 'en'
): [string, string][] {
  const amount =
    s.basis === 'equal'
      ? t(`assess.basis.equal.${s.frequency}`, {
          amount: money(s.perUnit ?? '0'),
        })
      : t(`assess.basis.share.${s.frequency}`, {
          amount: money(s.periodTotal ?? '0'),
        });
  const day = s.dayOfMonth ?? Number(s.startDate.slice(8, 10));
  return [
    ['assess.term.amount', amount],
    [
      'assess.term.billed',
      day === -1 ? t('assess.billed.last') : t('assess.billed.day', { day }),
    ],
    [
      'assess.term.due',
      s.dueDays === 0
        ? t('assess.dueSameDay')
        : tn('assess.dueDays', s.dueDays),
    ],
    [
      'assess.term.runs',
      s.endDate
        ? t('assess.runs.fromUntil', {
            from: formatDay(lang, s.startDate),
            until: formatDay(lang, s.endDate),
          })
        : t('assess.runs.from', { from: formatDay(lang, s.startDate) }),
    ],
    ['assess.term.item', s.item],
  ];
}

export interface PeriodSummary {
  period: string;
  posted: number;
  waiting: number;
  discarded: number;
  cancelled: number;
  /** Units whose latest run in the period is a skip. */
  skipped: { unit: string; code: string }[];
  /** The whole period skipped (nothing drafted), by this code. */
  whole: string | null;
}

/**
 * A schedule's runs by period, newest first. A unit's latest run counts (a
 * skip drafted later is no longer skipped); a whole-period skip only while
 * nothing in the period was drafted.
 */
export function periodSummaries(runs: AssessmentRunView[]): PeriodSummary[] {
  const by = new Map<string, AssessmentRunView[]>();
  for (const r of runs) by.set(r.period, [...(by.get(r.period) ?? []), r]);
  const out: PeriodSummary[] = [];
  for (const [period, list] of by) {
    const last = new Map<string, AssessmentRunView>();
    let whole: string | null = null;
    for (const r of list)
      if (r.unit === null)
        whole = r.outcome === 'skipped' ? r.code ?? '' : null;
      else last.set(r.unit, r);
    const drafted = [...last.values()].filter((r) => r.outcome === 'drafted');
    const count = (st: AssessmentRunView['status']) =>
      drafted.filter((r) => r.status === st).length;
    out.push({
      period,
      posted: count('posted'),
      waiting: count('draft'),
      discarded: count('discarded'),
      cancelled: count('cancelled'),
      skipped: [...last.values()]
        .filter((r) => r.outcome === 'skipped')
        .map((r) => ({ unit: r.unit!, code: r.code ?? '' })),
      whole: drafted.length ? null : whole,
    });
  }
  return out.sort((a, b) =>
    a.period < b.period ? 1 : a.period > b.period ? -1 : 0
  );
}

/** Skip codes the page words; another is shown as its code. */
const SKIP_WORDS = new Set([
  'UNIT_NO_OWNER',
  'NO_ACTIVE_UNITS',
  'SHARE_MISSING',
  'SHARES_DONT_ADD_UP',
  'PERIOD_LOCKED',
]);
export const skipWhy = (code: string, t: T) =>
  SKIP_WORDS.has(code) ? t(`assess.skip.code.${code}`) : code;

/**
 * The late-fee rule in words (W8), the language's way. task w1212 (u104
 * follow-up): the percent too, with `num` ("1,5" in vi and pl).
 */
export function lateFeeWords(
  r: Omit<LateFeeRuleView, 'words'>,
  t: T,
  tn: TN,
  money: (v: string) => string,
  num: (v: string) => string = (v) => v
): string {
  const grace = r.graceDays
    ? tn('lateFee.grace', r.graceDays)
    : t('lateFee.graceNone');
  const min = r.minimumOverdue
    ? t('lateFee.min', { minimum: money(r.minimumOverdue) })
    : '';
  const params = {
    amount: r.amount ? money(r.amount) : '',
    percent: r.percent ? num(r.percent) : '',
    grace,
    min,
  };
  if (r.amount && r.percent) return t('lateFee.rule.both', params);
  if (r.amount) return t('lateFee.rule.amount', params);
  return t('lateFee.rule.percent', params);
}

/**
 * h104 S4-2: per withdrawn owner change, the posted invoices (not credit
 * notes) for the unit dated on or after it, billing that party, not
 * credited in full, and on a day the party isn't the unit's owner anyway
 * (withdrawUnitOwner's own test, from the ledger's lines).
 */
export function withdrawnStillBilled(
  lines: UnitLedgerViewLine[],
  history: { party: string; fromDate: string; withdrawn: boolean }[]
): { party: string; invoices: string[] }[] {
  const owners = history
    .filter((o) => !o.withdrawn)
    .sort((a, b) => (a.fromDate < b.fromDate ? -1 : 1));
  const ownerOn = (date: string) =>
    owners.filter((o) => o.fromDate <= date).pop()?.party ?? null;
  const credited = new Map<string, bigint>();
  for (const l of lines)
    if (l.returnAgainst)
      credited.set(
        l.returnAgainst,
        (credited.get(l.returnAgainst) ?? 0n) + (toUnits(l.billed) ?? 0n)
      );
  const out: { party: string; invoices: string[] }[] = [];
  for (const w of history.filter((o) => o.withdrawn)) {
    const invoices = lines
      .filter(
        (l) =>
          !l.returnAgainst &&
          l.unitOwner === w.party &&
          l.date >= w.fromDate &&
          ownerOn(l.date) !== w.party &&
          (toUnits(l.billed) ?? 0n) + (credited.get(l.invoice) ?? 0n) > 0n
      )
      .map((l) => l.invoice);
    const seen = out.find((x) => x.party === w.party);
    if (seen) seen.invoices = [...new Set([...seen.invoices, ...invoices])];
    else if (invoices.length) out.push({ party: w.party, invoices });
  }
  return out.filter((x) => x.invoices.length);
}

/** A sentence's parts around one {placeholder}, for a link in its place. */
export function splitAround(
  sentence: string,
  marker: string
): [string, string] {
  const i = sentence.indexOf(marker);
  return i < 0
    ? [sentence, '']
    : [sentence.slice(0, i), sentence.slice(i + marker.length)];
}

/** Whether a unit's late fees are none (shown as "—"). */
export const noFees = (u: DelinquentUnit) =>
  (toUnits(u.lateFeesCharged) ?? 0n) === 0n;

/** Issue 356: an amount below zero is on the unit owner's side. */
export const isCredit = (amount: string) => /^-.*[1-9]/.test(amount);
export const unsigned = (amount: string) => amount.replace(/^-/, '');

/**
 * Issue 356 (Product/UX): what the signs on a credit note's row mean. Nothing
 * says that money is still due: it may have been paid back by an entry that
 * doesn't name the note.
 */
export function creditNoteFacts(line: {
  returnAgainst: string | null;
  paid: string;
  outstanding: string;
}): { key: string; amount: string }[] {
  if (!line.returnAgainst) return [];
  return [
    { key: 'unitLedger.paidBack', amount: line.paid },
    { key: 'unitLedger.notMatched', amount: line.outstanding },
  ]
    .filter((f) => isCredit(f.amount))
    .map((f) => ({ ...f, amount: unsigned(f.amount) }));
}
