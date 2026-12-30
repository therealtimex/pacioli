import type { FctChoiceSource } from './fctChoices';
import type { CitLedger, CitVndSource } from './citVnd';
/**
 * issue 109 part 2 (ui r143): Vietnam's provisional corporate income tax
 * by quarter for a year, as `GET /api/view/cit-quarters` gives it
 * (agent-tools get_cit_quarters, agent r182/r183): what each quarter set
 * aside on 3334, what was paid for it, against the year's estimate and the
 * 80% the four quarters must reach. A read-only preview: no
 * quarterly return (Circular 89/2026 Art. 21.1(a));
 * each quarter's last day to pay is the server's (issue 109 F). This file checks the page's inputs, says the
 * view's answer and refusals in words and writes the plain CSV.
 */
import { accountCode, csvCell } from './vatReturn';
import { wholeDong } from './pitReturn';
import type { TaxLedgerRow } from './pitReturn';

export interface CitQuarter {
  quarter: string;
  fromDate: string;
  toDate: string;
  /** The last day to pay it; null before the decree (July 2026). */
  dueOn: string | null;
  /** dueOn is 30 April or 1 May: the first working day after them. */
  onHoliday: boolean;
  setAside: string;
  /** Q1 only, when an earlier year's tax booked in Q1 was stated. */
  ofWhichPriorYear?: string;
  paid: string;
  paidAfterYearEnd: string;
  unpaid: string;
}

export interface CitQuarters {
  /** issue 287: the owner hasn't saved the VAT method. */
  vatMethodNotSaved?: { message: string; before?: string };
  preview: string;
  year: number;
  currency: string;
  /** The fourth quarter's, where the 80% is measured. */
  deadline: { confirmed: boolean; date: string; note: string };
  quarters: CitQuarter[];
  openingOwed: {
    amount: string;
    paid: string;
    note: string;
    /** Issue 400: what came back of a balance overpaid on 1 January. */
    takenBack?: CameBack[];
    /** Tax of an earlier year owed again, as its payment came back. */
    reopened?: CameBack[];
    unpaid?: string;
  };
  priorYearInQ1: {
    amount: string;
    paid: string;
    unpaid: string;
    note: string;
  } | null;
  yearTotals: {
    /** agent r186: optional; null when not given. */
    annualEstimate: string | null;
    annualFinalised: string | null;
    setAside: string;
    setAsidePercentOfEstimate: number | null;
    provisionalPaid: string;
    paidInYear: string;
    paidAfterYearEnd: string;
    paidByDeadline: string;
    paidLate: string;
    paidAhead: string;
    provisionalPaidPercent: number | null;
    /** null: neither the estimate nor the finalised tax given (agent r186). */
    requiredShare: {
      percent: number;
      basis: string;
      of: 'annualEstimate' | 'annualFinalised';
      amount: string;
      cite: string;
      priorYearLeftOut: string;
      caveat: string;
    } | null;
    /** On the fourth quarter's last day. */
    meetsShare: boolean | null;
    /**
     * What is short now, payments after that day counted; null also when the
     * books can't tell (the issue's otherPaid).
     */
    stillShort: string | null;
    /** The server's words when the 80% isn't measured. */
    shareNotMeasured?: string;
    perQuarter: string;
  };
  ledger: CitLedger;
  vndLedger?: CitLedger;
  vndFrom?: CitVndSource;
  annualFinalisation: { produced: boolean; form: string };
  /** Decree 141/2026's check on the prior year (null before 2026). */
  exemption?: CitExemption | null;
  issues: {
    code: string;
    message: string;
    entries?: string[];
    paid?: string;
    required?: string;
    shortfall?: string;
    /** CIT_PROVISIONAL_SHORT: the last day, and what was paid since. */
    dueOn?: string;
    paidLate?: string;
    stillShort?: string | null;
    otherPaid?: string;
    against?: string;
    /** CIT_FIRST_THREE_YEARS: the earliest first registration it asks for. */
    registeredFrom?: number;
    /** FCT_SAVED_PAYMENT_GONE (issue 128): the saved names gone. */
    payments?: string[];
    /** FCT_SAVED_PAYMENT_GONE (task w1215b): the CIT account's code. */
    account?: string;
  }[];
  note?: string;
  /**
   * issue 130 (task set2b): where the Q1 amount came from: the address
   * (`argument`), the owner's amount saved on the CIT return page, or
   * none. Absent from an older answer.
   */
  choices?: {
    note: string;
    priorYearInQ1: CitQ1Source;
    /** issue 128 (task fc1): the payments of foreign contractors' CIT. */
    fctPayments?: FctChoiceSource;
  };
}

/** issue 130 (task set2b): the Q1 amount the view used, and its source. */
export interface CitQ1Source {
  value: string | null;
  from: 'argument' | 'saved' | 'none';
  savedOn?: string | null;
  actionId?: string | null;
}

/**
 * issue 130 (task set2b): the Q1 field's tag: 'saved' or 'link' when the
 * field holds what the view used for this year, from there; null when the
 * owner has changed it since, or nothing is to be said.
 */
export function citQ1Tag(
  form: Pick<CitInputs, 'year' | 'priorYearInQ1'>,
  shown: { year: string; source: CitQ1Source } | null
): 'saved' | 'link' | null {
  if (!shown || shown.source.from === 'none' || shown.year !== form.year)
    return null;
  const norm = (v: string) => (v.trim() ? dongOf(v) ?? v.trim() : '');
  if (norm(form.priorYearInQ1) !== norm(shown.source.value ?? '')) return null;
  return shown.source.from === 'saved' ? 'saved' : 'link';
}

/** Decree 141/2026 Art. 2: the prior year's revenue against 1 billion. */
export interface CitExemption {
  priorYear: number;
  /** Issue 116 piece 5: null for a micro-enterprise's Circular 132 year. */
  priorYearRevenue: { total: string } | null;
}

/**
 * Task pw1 (fx111 Product/UX S3-2, issue 109): Decree 141/2026's two notes,
 * CIT_EXEMPTION_CHECK (nothing booked in the prior year: a company in its
 * first year), CIT_EXEMPTION_PRIOR_TT132 (issue 116: a micro-enterprise's
 * prior year on Circular 132, not read) and CIT_MAY_BE_EXEMPT, in the session's words; null for any
 * other issue, or without the figures it needs. The view's English stays
 * the agent's.
 */
export function exemptionIssueWords(
  code: string,
  year: number,
  exemption: CitExemption | null | undefined,
  t: (key: string, params?: Record<string, string | number>) => string,
  money: (v: string) => string
): string | null {
  const prior = exemption?.priorYear ?? year - 1;
  if (code === 'CIT_EXEMPTION_CHECK')
    return t('citQuarters.issue.exemptionCheck', { prior, year });
  if (code === 'CIT_EXEMPTION_PRIOR_TT132')
    return t('citQuarters.issue.priorTt132', { prior, year });
  const total = exemption?.priorYearRevenue?.total;
  if (code === 'CIT_MAY_BE_EXEMPT' && total)
    return t('citQuarters.issue.mayBeExempt', {
      prior,
      year,
      total: money(total),
    });
  return null;
}

/**
 * Issue 400: a payment that is counted and that a person should look at, on the
 * quarters and on the return; null for any other issue.
 */
export function paymentIssueWords(
  i: { code: string } & Record<string, unknown>,
  t: (key: string, params?: Record<string, string | number>) => string,
  money: (v: string) => string
): string | null {
  if (i.code === 'CIT_PAYMENT_CHECK' && Array.isArray(i.checks))
    return (i.checks as { name: string; amount: string; accounts: string[] }[])
      .map((c) =>
        t('citQuarters.issue.paymentCheck', {
          name: c.name,
          amount: money(c.amount),
          accounts: c.accounts.map(accountCode).join(', '),
        })
      )
      .join(' ');
  if (i.code === 'CIT_PAYMENT_SHARED' && Array.isArray(i.shared))
    return t('citQuarters.issue.paymentShared', {
      names: (i.shared as { name: string }[]).map((x) => x.name).join(', '),
    });
  return null;
}

/** Issue 400: money that came back, by the entry. */
export interface CameBack {
  name: string;
  date: string;
  amount: string;
}
export const cameBackWords = (
  x: CameBack,
  t: (key: string, params?: Record<string, string | number>) => string,
  money: (v: string) => string,
  day: (v: string) => string
) =>
  t('citQuarters.ledger.cameBack', {
    amount: money(x.amount),
    date: day(x.date),
    name: x.name,
  });

/** Issue 400: why an entry isn't counted, and what came back of a payment. */
export const citRowNotes = (
  d: TaxLedgerRow,
  t: (key: string, params?: Record<string, string | number>) => string,
  money: (v: string) => string,
  day: (v: string) => string
): string[] => [
  ...(d.reason
    ? [
        t(`citQuarters.leftOut.${d.reason}`, {
          accounts: (d.accounts ?? []).map(accountCode).join(', '),
        }),
      ]
    : []),
  ...(d.takenBack ?? []).map((x) => cameBackWords(x, t, money, day)),
];

/** The first year: the first finalised under Circular 89/2026. */
export const CIT_FIRST_YEAR = 2026;

/** The page's inputs, as the address keeps them. */
export interface CitInputs {
  year: string;
  annualEstimate: string;
  annualFinalised: string;
  priorYearInQ1: string;
}

/**
 * Whole đồng as digits, or null: the PIT runs' rule (Product/UX S2 on
 * r143): groups of three, a final .00 or ,00 dropped, nothing else.
 */
export function dongOf(v: string): string | null {
  return wholeDong(v, 18);
}

/**
 * ui r144 (Product/UX r143 S4-3): `part` as a percent of `whole`, rounded
 * half up to two decimals ("69.17" for 83 of 120; the view cuts it to
 * 69.16), with no trailing zeros ("80", "73.3"); null for no whole.
 * Plain digits, for the page to write in the reader's marks.
 */
export function percentOf(part: string, whole: string | null): string | null {
  const units = (v: string | null) => {
    const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec((v ?? '').trim());
    return m ? BigInt(`${m[1]}${m[2]}${(m[3] ?? '').padEnd(2, '0')}`) : null;
  };
  const p = units(part);
  const w = units(whole);
  if (p === null || w === null || w === 0n) return null;
  const neg = p < 0n !== w < 0n;
  const a = p < 0n ? -p : p;
  const b = w < 0n ? -w : w;
  const hundredths = (a * 10000n * 2n + b) / (2n * b);
  const int = hundredths / 100n;
  const frac = String(hundredths % 100n)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return `${neg && hundredths ? '-' : ''}${int}${frac ? `.${frac}` : ''}`;
}

/**
 * The view's query from the inputs, or the fields that aren't right (i18n
 * keys by field): the year from 2026, every amount whole đồng of 0 or
 * more. The estimate is optional (agent r186): without it, or the
 * finalised tax, the quarters are read and the 80% isn't measured.
 */
export function citQuery(
  i: CitInputs
):
  | { query: Record<string, string> }
  | { problems: Partial<Record<keyof CitInputs, string>> } {
  const problems: Partial<Record<keyof CitInputs, string>> = {};
  const query: Record<string, string> = {};
  if (!/^\d{4}$/.test(i.year) || Number(i.year) < CIT_FIRST_YEAR)
    problems.year = 'citQuarters.problem.year';
  else query.year = i.year;
  for (const k of [
    'annualEstimate',
    'annualFinalised',
    'priorYearInQ1',
  ] as const) {
    const v = i[k].trim();
    if (!v) continue;
    const d = dongOf(v);
    if (d === null) problems[k] = 'citQuarters.problem.amount';
    else query[k] = d;
  }
  return Object.keys(problems).length ? { problems } : { query };
}

/** The inputs from the address (strings; '' where not given). */
export function citInputsOf(q: Record<string, unknown>): CitInputs {
  const s = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
  return {
    year: s('year'),
    annualEstimate: s('annualEstimate'),
    annualFinalised: s('annualFinalised'),
    priorYearInQ1: s('priorYearInQ1'),
  };
}

/** A refusal's words (an i18n key), or null for another error. */
export function citRefusalKey(err: unknown): string | null {
  const e = err as {
    code?: unknown;
    details?: { field?: unknown };
  } | null;
  if (e?.code === 'BUSINESS_RULE_VIOLATION' && e.details?.field === 'region')
    return 'citQuarters.refused.notVietnam';
  return null;
}

/**
 * The quarters as a CSV: the year and what it was measured against, then
 * one row per quarter, then the year's totals. Plain values, as the view
 * gives them.
 */
export function citQuartersCsv(c: CitQuarters): string {
  const y = c.yearTotals;
  const rows: string[][] = [
    ['year', String(c.year)],
    ['currency', c.currency],
    ['preview', c.preview],
    ['deadline', c.deadline.date],
    [],
    [
      'quarter',
      'fromDate',
      'toDate',
      'dueOn',
      'setAside',
      'ofWhichPriorYear',
      'paid',
      'paidAfterYearEnd',
      'unpaid',
    ],
    ...c.quarters.map((q) => [
      q.quarter,
      q.fromDate,
      q.toDate,
      // 30 April and 1 May: the day after them isn't known, so no date.
      q.onHoliday ? '' : q.dueOn ?? '',
      q.setAside,
      q.ofWhichPriorYear ?? '',
      q.paid,
      q.paidAfterYearEnd,
      q.unpaid,
    ]),
    [],
    ['openingOwed', c.openingOwed.amount],
    ['priorYearInQ1', c.priorYearInQ1?.amount ?? ''],
    ['annualEstimate', y.annualEstimate ?? ''],
    ['annualFinalised', y.annualFinalised ?? ''],
    ['setAside', y.setAside],
    ['provisionalPaid', y.provisionalPaid],
    ['paidAfterYearEnd', y.paidAfterYearEnd],
    ['paidByDeadline', y.paidByDeadline],
    ['paidLate', y.paidLate],
    y.requiredShare
      ? [
          `requiredShare (${y.requiredShare.percent}%, ${y.requiredShare.basis})`,
          y.requiredShare.amount,
        ]
      : ['requiredShare', 'not measured'],
    ['meetsShare', y.meetsShare === null ? '' : y.meetsShare ? 'yes' : 'no'],
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "CIT-quarters-2026.csv". */
export const citQuartersFileName = (c: CitQuarters) =>
  `CIT-quarters-${c.year}.csv`;
