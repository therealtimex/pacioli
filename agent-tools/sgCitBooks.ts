/**
 * Singapore corporate income tax (issue 120, preview): the front half the
 * Form C-S tools share, read-only from the books. `get_sg_form_cs_headline`
 * (tools/sgFormCsHeadline.ts) and `get_sg_form_cs_tax_adjustments`
 * (tools/sgFormCsTaxAdjustments.ts) both start here:
 *
 * - the company check, the financial year asked for and its year of
 *   assessment, and the refusals, each with its reason and the preview
 *   line, nothing read after one;
 * - the chart and the profit and loss, read as statements.ts reads them
 *   (closing entries left out), and a reader of accounts by name that
 *   names a missing or renamed default account (ACCOUNT_NOT_IN_CHART);
 * - item 1, the profit for the year with the Tax Expenses accounts added
 *   back (TAX_EXPENSES_ADDED_BACK);
 * - the warnings about the year (not ended, notes not published, short,
 *   due date passed);
 * - the money helpers: the exact amount to the cent, and the whole dollars
 *   to enter, rounded half away from zero.
 *
 * Nothing here files, submits, sends or saves anything.
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import { companyToday } from 'models/companyTimeZone';
import {
  FiscalYear,
  fiscalYearOf,
  isTwelveMonths,
  previousFiscalYear,
  statedFiscalYear,
} from 'models/fiscalYear';
import { calendarDateString } from 'models/posting/postingContent';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isSingaporeCompany } from 'regional/sg';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  ZERO,
} from './decimal';
import { AgentToolError } from './errors';
import {
  dueDateOf,
  SG_CIT_DEFAULTS,
  SG_CIT_QUOTES,
  SG_CIT_SOURCES,
  SG_CIT_YA_FIRST,
  SG_CIT_YA_LAST,
  SG_CIT_YA_NOTES_READ,
  SG_OWNER_QUESTIONS,
  SgCitSource,
  yearOfAssessment,
} from './sgCit';
import { GST_F5_PREVIEW_NOTE } from './tools/sgGstF5';
import { profitAndLoss } from './tools/statements';

/** Default account names on the Singapore chart that both tools read. */
export const REVENUE_GROUP = 'Direct Income';
export const TAX_GROUP = 'Tax Expenses';
/** Item 27's accounts (CIT-6) and item 28's (CIT-7). */
export const REMUNERATION_ACCOUNTS = [
  'Salaries',
  'Bonuses',
  'CPF',
  'Incentives',
  'Staff Commission Paid',
];
export const MEDICAL_ACCOUNTS = ['Medical Expenses'];

export const day = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' });
export const isoOf = (d: DateTime) => d.toISODate()!;
/** "1 April 2025": dates in the owner's words. */
export const inWords = (iso: string) => day(iso).toFormat('d LLLL yyyy');
export const fromMoney = (m: Money | undefined | null): Units =>
  m ? parseUnits(m.toString()) ?? ZERO : ZERO;
export const cents = (u: Units) => roundHalfAwayFromZero(u, 2);
export const exactOf = (u: Units) => formatUnits(cents(u), 2);
/** Whole dollars, half away from zero (CIT-14). */
export const wholeOf = (u: Units) =>
  formatUnits(roundHalfAwayFromZero(u, 0), 0);

/**
 * A year's length by its dates, not a rounded month count: whole months,
 * then the days after them. k months from a start end the day before its
 * date k months on, so 12 months from 29 February end on 28 February
 * (models/fiscalYear.ts isTwelveMonths, whose 12-month years are 12 and 0).
 * 21 March 2025 to 31 March 2026 is 12 months and 11 days; 12 January to
 * 31 December 2025 is 11 months and 20 days.
 */
export function lengthOf(fy: FiscalYear): {
  months: number;
  days: number;
  is: 'over' | 'under' | 'twelve';
} {
  if (isTwelveMonths(fy.start, fy.end))
    return { months: 12, days: 0, is: 'twelve' };
  const [y, m, d] = fy.start.split('-').map(Number);
  const endOf = (k: number) =>
    new Date(Date.UTC(y, m - 1 + k, d - 1)).toISOString().slice(0, 10);
  let months = 0;
  while (endOf(months + 1) <= fy.end) months++;
  const days = Math.round(day(fy.end).diff(day(endOf(months)), 'days').days);
  const over = months > 12 || (months === 12 && days > 0);
  return { months, days, is: over ? 'over' : 'under' };
}

/** "12 months and 11 days", "9 months", "1 month and 1 day". */
export const lengthInWords = (l: { months: number; days: number }) =>
  [
    l.months || !l.days ? `${l.months} month${l.months === 1 ? '' : 's'}` : '',
    l.days ? `${l.days} day${l.days === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' and ');

export function refuse(
  reason: string,
  message: string,
  more: Record<string, unknown> = {}
) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    reason,
    preview: GST_F5_PREVIEW_NOTE,
    ...more,
  });
}

export interface SgFormCsAccount {
  account: string;
  amount: string;
}

export interface SgFormCsLeftOut extends SgFormCsAccount {
  why: string;
}

export interface SgFormCsWarning {
  code: string;
  message: string;
  [key: string]: unknown;
}

export interface ChartAccount {
  name: string;
  parentAccount: string | null;
  rootType: string;
  accountType: string | null;
  isGroup: boolean;
}

/** The chart: each account, and the leaves under a name (itself if a leaf). */
export async function chartOf(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'parentAccount', 'rootType', 'accountType', 'isGroup'],
  })) as unknown as ChartAccount[];
  const byName = new Map(rows.map((r) => [r.name, r]));
  const ancestors = (name: string): string[] => {
    const out: string[] = [];
    let at = byName.get(name);
    const seen = new Set<string>();
    while (at && !seen.has(at.name)) {
      seen.add(at.name);
      out.push(at.name);
      at = at.parentAccount ? byName.get(at.parentAccount) : undefined;
    }
    return out;
  };
  const leaves = rows.filter((r) => !r.isGroup);
  return {
    has: (name: string) => byName.has(name),
    /** The account by its name, or undefined. */
    get: (name: string) => byName.get(name),
    /** The account's name and the groups above it, nearest first. */
    ancestors,
    leaves,
    /** Leaves under `name`, itself included; null when not in the chart. */
    under(name: string): ChartAccount[] | null {
      if (!byName.has(name)) return null;
      return leaves.filter((l) => ancestors(l.name).includes(name));
    },
  };
}
export type SgCitChart = Awaited<ReturnType<typeof chartOf>>;

/**
 * Live ledger rows in from..to, closing entries left out: none means the
 * year is refused (no figures to show), never called dormant.
 */
export async function postedRowsIn(fyo: Fyo, from: string, to: string) {
  const closing = await closingEntryNamesForStatements(fyo);
  const lo = isoOf(day(from).minus({ days: 1 }));
  const hi = isoOf(day(to).plus({ days: 2 }));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date', 'referenceType', 'referenceName'],
    filters: { reverted: false, date: ['>=', lo, '<', hi] } as never,
  })) as { date: unknown; referenceType: string; referenceName: string }[];
  return rows.filter((r) => {
    const d = calendarDateString(r.date) ?? '';
    if (d < from || d > to) return false;
    return !(
      r.referenceType === ModelNameEnum.JournalEntry &&
      closing.has(r.referenceName)
    );
  }).length;
}

/** The year asked for, or the latest that has ended; refusals as they apply. */
export async function yearAsked(
  fyo: Fyo,
  args: { fiscalYearEnd?: string },
  today: string
): Promise<FiscalYear> {
  if (args.fiscalYearEnd) {
    const date = args.fiscalYearEnd;
    const fy = await fiscalYearOf(fyo, date);
    if (fy.end === date) return fy;
    const before = isoOf(day(fy.start).minus({ days: 1 }));
    const nearest =
      day(fy.end).diff(day(date), 'days').days <=
      day(date).diff(day(before), 'days').days
        ? fy.end
        : before;
    throw refuse(
      'SG_FORM_CS_NOT_A_YEAR_END',
      `${inWords(
        date
      )} isn't the last day of one of the company's financial years. The nearest is ${inWords(
        nearest
      )}: ask for that one, or check the financial year in Settings.`,
      { field: 'fiscalYearEnd', nearestYearEnd: nearest }
    );
  }
  const current = await fiscalYearOf(fyo, today);
  const stated = await statedFiscalYear(fyo);
  const last = await previousFiscalYear(fyo, current);
  if (stated && last.end < stated.start) {
    throw refuse(
      'SG_FORM_CS_NO_ENDED_YEAR',
      `None of the company's financial years has ended yet: the current one runs from ${inWords(
        current.start
      )} to ${inWords(current.end)}. Give fiscalYearEnd ${
        current.end
      } for that year's figures to date.`,
      { field: 'fiscalYearEnd', currentYearEnd: current.end }
    );
  }
  return last;
}

/** The financial year answered, after the refusals. */
export interface SgCitYear {
  fy: FiscalYear;
  /** "1 April 2024 to 31 March 2025". */
  period: string;
  length: ReturnType<typeof lengthOf>;
  ya: number;
  today: string;
  ended: boolean;
  /** The year's end, or today for a year not ended (figures to date). */
  figuresTo: string;
}

/**
 * The company check, the year asked for and its year of assessment, and
 * the refusals, in order: outside Singapore, not a year end, no year
 * ended, a year over 12 months, a year of assessment not read, and no
 * posted entries. `opts.today` stands in for the company's today (specs);
 * `opts.twelveMonthsSource` is what the over-12-months refusal cites
 * (IRAS's notes, note 1, unless given).
 */
export async function sgCitYearOf(
  fyo: Fyo,
  args: { fiscalYearEnd?: string },
  opts: { today?: string; twelveMonthsSource?: SgCitSource } = {}
): Promise<SgCitYear> {
  if (!isSingaporeCompany(fyo)) {
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    throw refuse(
      'SG_FORM_CS_NOT_SINGAPORE',
      `Form C-S is Singapore's corporate income tax return, and this company isn't set up as a Singapore company${
        country && country !== 'Singapore' ? ` (its country is ${country})` : ''
      }, so Pacioli doesn't prepare its figures. Nothing was read. Open a Singapore company's books to see them.`,
      { field: 'fiscalYearEnd' }
    );
  }
  const today = opts.today ?? (await companyToday(fyo));
  const fy = await yearAsked(fyo, args, today);
  const period = `${inWords(fy.start)} to ${inWords(fy.end)}`;

  const length = lengthOf(fy);
  if (length.is === 'over') {
    throw refuse(
      'SG_FORM_CS_YEAR_OVER_12_MONTHS',
      `The financial year ${period} is ${lengthInWords(
        length
      )}, longer than 12 months. IRAS's notes have the company attribute a first year like this to two years of assessment, as "the basis period for each YA should not exceed 12 months"; Pacioli doesn't attribute it: the accountant does. Nothing was read.`,
      {
        field: 'fiscalYearEnd',
        financialYear: { start: fy.start, end: fy.end },
        months: length.months,
        days: length.days,
        default: { question: 'CIT-16', assumed: SG_CIT_DEFAULTS['CIT-16'] },
        source: opts.twelveMonthsSource ?? SG_CIT_SOURCES.twelveMonths,
      }
    );
  }

  const ya = yearOfAssessment(fy.end);
  if (ya < SG_CIT_YA_FIRST || ya > SG_CIT_YA_LAST) {
    throw refuse(
      'SG_FORM_CS_YA_NOT_READ',
      `The financial year ${period} is for the year of assessment ${ya}. Pacioli has read IRAS's notes for Form C-S for ${SG_CIT_YA_FIRST} only, and answers for the years of assessment ${SG_CIT_YA_FIRST} and ${SG_CIT_YA_LAST}. Nothing was read; ask the accountant for that year.`,
      { field: 'fiscalYearEnd', ya }
    );
  }

  const ended = fy.end < today;
  const figuresTo = ended ? fy.end : today;
  const posted =
    figuresTo < fy.start ? 0 : await postedRowsIn(fyo, fy.start, figuresTo);
  if (!posted) {
    throw refuse(
      'SG_FORM_CS_NO_POSTED_ENTRIES',
      `No entries are posted in the financial year ${period}${
        ended ? '' : ` up to ${inWords(figuresTo)}`
      } (drafts and cancelled documents don't count), so there are no figures to show. That alone doesn't make the company dormant: only the owner can say. Ask the owner whether the company carried on business or had any income that year; the accountant then confirms which form applies, as IRAS has a form for dormant companies.`,
      {
        field: 'fiscalYearEnd',
        financialYear: { start: fy.start, end: fy.end },
        ownerQuestion: SG_OWNER_QUESTIONS.dormant,
      }
    );
  }
  return { fy, period, length, ya, today, ended, figuresTo };
}

/**
 * The chart and the profit and loss for the year, as statements.ts reads
 * it (closing entries left out), each account's amount by its name.
 */
export async function sgCitBooksOf(fyo: Fyo, year: SgCitYear) {
  const chart = await chartOf(fyo);
  const pl = await profitAndLoss(fyo, {
    fromDate: year.fy.start,
    toDate: year.figuresTo,
    wholeRange: true,
  });
  const plAmount = new Map<string, Units>();
  for (const r of [...pl.income.accounts, ...pl.expense.accounts]) {
    plAmount.set(r.account, fromMoney(r.total));
  }
  return { chart, pl, plAmount };
}
export type SgCitBooks = Awaited<ReturnType<typeof sgCitBooksOf>>;

/**
 * Reads the profit and loss by account name; a default account that isn't
 * in the chart counts 0 and is named in ACCOUNT_NOT_IN_CHART.
 */
export function plReaderOf(
  books: Pick<SgCitBooks, 'chart' | 'plAmount'>,
  warnings: SgFormCsWarning[]
) {
  const { chart, plAmount } = books;
  const missing = (item: number, account: string, extra = '') =>
    warnings.push({
      code: 'ACCOUNT_NOT_IN_CHART',
      message: `Item ${item} reads the account "${account}", which isn't in the chart (renamed or removed), so it counts 0 for it.${extra} The accountant can say which account holds it now.`,
      item,
      account,
    });

  /** The leaves under `names`, their P&L amounts and total. */
  const fromPl = (item: number, names: string[], extra = '') => {
    const accounts: SgFormCsAccount[] = [];
    let total = ZERO;
    for (const name of names) {
      const leaves = chart.under(name);
      if (!leaves) {
        missing(item, name, extra);
        continue;
      }
      for (const l of leaves) {
        const a = plAmount.get(l.name) ?? ZERO;
        total += a;
        accounts.push({ account: l.name, amount: exactOf(a) });
      }
    }
    return { accounts, total };
  };
  const leftOutOf = (names: string[], why: string): SgFormCsLeftOut[] =>
    names.flatMap((name) =>
      (chart.under(name) ?? [])
        .map((l) => ({ l, a: plAmount.get(l.name) ?? ZERO }))
        .filter(({ a }) => cents(a) !== ZERO)
        .map(({ l, a }) => ({ account: l.name, amount: exactOf(a), why }))
    );
  return { missing, fromPl, leftOutOf };
}
export type SgCitPlReader = ReturnType<typeof plReaderOf>;

/**
 * Item 1 (CIT-2): the profit for the year plus the Tax Expenses accounts,
 * with TAX_EXPENSES_ADDED_BACK naming those added back.
 */
export function item1Of(
  read: SgCitPlReader,
  pl: SgCitBooks['pl'],
  warnings: SgFormCsWarning[]
) {
  const profit = fromMoney(pl.netProfit.total);
  const tax = read.fromPl(1, [TAX_GROUP]);
  const how = `The profit for the year in the profit and loss, ${exactOf(
    profit
  )}, with the accounts listed here (income tax booked as an expense) added back.`;
  const addedBack = tax.accounts.filter((a) => a.amount !== '0.00');
  if (cents(tax.total) !== ZERO) {
    warnings.push({
      code: 'TAX_EXPENSES_ADDED_BACK',
      message: `Item 1 adds back the accounts under Tax Expenses, on the view that they hold income tax and nothing else: ${addedBack
        .map((a) => `${a.account} ${a.amount}`)
        .join(
          ', '
        )}. Ask the owner to confirm it. Any other tax or cost booked there, such as property tax, stamp duty or GST that can't be claimed, would make item 1 too high.`,
      accounts: addedBack,
    });
  }
  return { profit, tax, total: profit + tax.total, how };
}

/**
 * MEDICAL_ABOVE_ONE_PERCENT (CIT-7): item 28's accounts are more than 1%
 * of item 27's, the cap IRAS's notes put on deductible medical expenses
 * (2% with certain schemes). A hint for the tax computation only: no
 * figure moves. Exactly 1% doesn't warn. `more` ends the message.
 */
export function medicalWarningOf(
  medical: Units,
  remuneration: Units,
  more = ''
): SgFormCsWarning | null {
  const m = cents(medical);
  const r = cents(remuneration);
  if (m <= ZERO || m * 100n <= r) return null;
  const threshold = exactOf(r > ZERO ? r / 100n : ZERO);
  return {
    code: 'MEDICAL_ABOVE_ONE_PERCENT',
    message: `Medical expenses (item 28), ${exactOf(
      m
    )}, are more than 1% of the remuneration in item 27, ${exactOf(
      r
    )} (1% of it is ${threshold}). IRAS's notes say: "${
      SG_CIT_QUOTES.medicalCap
    }" The cap rises to 2% for a company that gives its employees certain medical insurance or tops up their Medisave accounts, under IRAS's conditions. Item 28 stays as in the financial statements; the accountant works out in the tax computation whether part of it isn't deductible.${more}`,
    item: 28,
    medical: exactOf(m),
    remuneration: exactOf(r),
    threshold,
    question: 'CIT-7',
    source: SG_CIT_SOURCES.medicalCap,
  };
}

/** The warnings about the year: not ended, notes not published, short, due date passed. */
export function yearWarningsOf(year: SgCitYear): SgFormCsWarning[] {
  const { period, length, ya, today, ended, figuresTo } = year;
  const warnings: SgFormCsWarning[] = [];
  if (!ended) {
    warnings.push({
      code: 'YEAR_NOT_ENDED',
      message: `The financial year ${period} hasn't ended: the figures are to ${inWords(
        figuresTo
      )}, today, and will change.`,
      figuresTo,
    });
  }
  if (ya > SG_CIT_YA_NOTES_READ) {
    warnings.push({
      code: 'YA_NOTES_NOT_PUBLISHED',
      message: `This is the year of assessment ${ya}. Pacioli has read IRAS's notes for ${SG_CIT_YA_NOTES_READ} only (IRAS hadn't published those for ${ya} when this was built), so the items follow the ${SG_CIT_YA_NOTES_READ} notes; the accountant checks them against ${ya}'s.`,
      ya,
    });
  }
  if (length.is === 'under') {
    warnings.push({
      code: 'SHORT_YEAR',
      message: `The financial year ${period} is ${lengthInWords(
        length
      )}, shorter than 12 months.`,
      months: length.months,
      days: length.days,
    });
  }
  const dueDate = dueDateOf(ya);
  if (dueDate < today) {
    warnings.push({
      code: 'DUE_DATE_PASSED',
      message: `IRAS's due date for the year of assessment ${ya}, ${inWords(
        dueDate
      )}, has passed.`,
      dueDate,
    });
  }
  return warnings;
}

/** The books' currency, from System Settings ('' when unset). */
export const booksCurrencyOf = (fyo: Fyo) =>
  (fyo.singles.SystemSettings?.currency as string) || '';

/** The financial year and the year of assessment, as both answers give them. */
export function yearOut(year: SgCitYear) {
  const { fy, length, ya, ended, figuresTo } = year;
  return {
    financialYear: {
      start: fy.start,
      end: fy.end,
      months: length.months,
      days: length.days,
      ended,
      figuresTo,
    },
    ya: {
      year: ya,
      dueDate: dueDateOf(ya),
      basis: SG_CIT_SOURCES.financialYear,
      dueDateSource: SG_CIT_SOURCES.dueDate,
    },
  };
}
