/**
 * Pacioli (issue 120, preview): `get_sg_form_cs_headline`, the
 * headline figures of Singapore's Form C-S for one financial year, read-only
 * from the books. It prepares figures and a preview only: it never files,
 * submits or sends anything, makes no network call, and gives no tax figure
 * (no rate, chargeable income, exemption, rebate or tax payable).
 *
 * - The financial year is the company's own (models/fiscalYear.ts, from
 *   AccountingSettings); January is never assumed. The year of assessment
 *   is the year after the one it ends in (IRAS Explanatory Notes to Form
 *   C-S (YA 2026), Part A); only YA 2026 and 2027
 *   are read (YA 2027 on the YA 2026 notes, with a warning).
 * - Figures come from the profit and loss (closing entries left out) and
 *   the balance sheet, both as statements.ts reads them, by the Singapore
 *   chart's account names (fixtures/verified/sg.json), each choice a
 *   labelled default (sgCit.ts SG_CIT_DEFAULTS). A missing or renamed
 *   account makes its part 0, with ACCOUNT_NOT_IN_CHART naming it.
 * - The revenue limits are tested on the exact amount to the cent,
 *   "or below"; the figure to enter is in whole dollars beside it.
 * - What the books can't say (incorporation, how income is taxed, claims,
 *   investment holding, dormancy, last year's form) comes back as owner
 *   questions, never answered here. A year with no posted entries is
 *   refused without calling the company dormant.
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
} from '../decimal';
import { AgentToolError } from '../errors';
import {
  dueDateOf,
  SG_CIT_DEFAULTS,
  SG_CIT_SOURCE,
  SG_CIT_SOURCES,
  SG_CIT_YA_FIRST,
  SG_CIT_YA_LAST,
  SG_CIT_YA_NOTES_READ,
  SG_FORM_CS_LABELS,
  SG_FORM_CS_LITE_THRESHOLD,
  SG_FORM_CS_NOT_FILLED,
  SG_FORM_CS_THRESHOLD,
  SG_FORM_CS_WORDS,
  SG_OWNER_QUESTIONS,
  SgCitSource,
  SgFormCsSummary,
  SgOwnerQuestion,
  yearOfAssessment,
} from '../sgCit';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { GST_F5_PREVIEW_NOTE } from './sgGstF5';
import { balanceSheetAt, profitAndLoss } from './statements';

export const sgFormCsHeadlineInput = s.object({
  fiscalYearEnd: s.optional(
    s.date(
      'The last day of one of the company’s financial years (YYYY-MM-DD), as set in Settings. Left out: the latest financial year that has ended.'
    )
  ),
});
export type SgFormCsHeadlineArgs = InferShape<
  typeof sgFormCsHeadlineInput.shape
>;

/** Default account names on the Singapore chart, by item. */
const REVENUE_GROUP = 'Direct Income';
const COST_GROUP = 'Expenses-Direct';
const TAX_GROUP = 'Tax Expenses';
const CARD_GROUP = 'Accounts Receivable';
const PL_ITEMS: {
  item: number;
  names: string[];
  leftOut?: string[];
  default: string;
}[] = [
  { item: 26, names: ['Directors Fees'], default: 'CIT-6' },
  {
    item: 27,
    names: [
      'Salaries',
      'Bonuses',
      'CPF',
      'Incentives',
      'Staff Commission Paid',
    ],
    leftOut: ['SDF', 'FWL', 'Staff Welfare'],
    default: 'CIT-6',
  },
  { item: 28, names: ['Medical Expenses'], default: 'CIT-7' },
  {
    item: 29,
    names: ['Travel Expenses', 'Staff Transport'],
    default: 'CIT-7',
  },
  {
    item: 30,
    names: ['Entertainment Expenses'],
    leftOut: ['Staff Meals'],
    default: 'CIT-7',
  },
];
const BS_ITEMS: { item: number; accountType: string; default: string }[] = [
  { item: 31, accountType: 'Stock', default: 'CIT-8' },
  { item: 32, accountType: 'Receivable', default: 'CIT-8' },
];

const day = (iso: string) => DateTime.fromISO(iso, { zone: 'utc' });
const isoOf = (d: DateTime) => d.toISODate()!;
/** "1 April 2025": dates in the owner's words. */
const inWords = (iso: string) => day(iso).toFormat('d LLLL yyyy');
const fromMoney = (m: Money | undefined | null): Units =>
  m ? parseUnits(m.toString()) ?? ZERO : ZERO;
const cents = (u: Units) => roundHalfAwayFromZero(u, 2);
const exactOf = (u: Units) => formatUnits(cents(u), 2);
/** Whole dollars, half away from zero (CIT-14). */
const wholeOf = (u: Units) => formatUnits(roundHalfAwayFromZero(u, 0), 0);

/**
 * A year's length by its dates, not a rounded month count: whole months,
 * then the days after them. k months from a start end the day before its
 * date k months on, so 12 months from 29 February end on 28 February
 * (models/fiscalYear.ts isTwelveMonths, whose 12-month years are 12 and 0).
 * 21 March 2025 to 31 March 2026 is 12 months and 11 days; 12 January to
 * 31 December 2025 is 11 months and 20 days.
 */
function lengthOf(fy: FiscalYear): {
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
const lengthInWords = (l: { months: number; days: number }) =>
  [
    l.months || !l.days ? `${l.months} month${l.months === 1 ? '' : 's'}` : '',
    l.days ? `${l.days} day${l.days === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' and ');

function refuse(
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

export interface SgFormCsItem {
  item: number;
  label: string;
  exact: string;
  toEnter: string;
  how: string;
  accounts: SgFormCsAccount[];
  leftOut?: SgFormCsLeftOut[];
  source: SgCitSource;
  default: string;
}

export interface SgFormCsWarning {
  code: string;
  message: string;
  [key: string]: unknown;
}

interface ChartAccount {
  name: string;
  parentAccount: string | null;
  rootType: string;
  accountType: string | null;
  isGroup: boolean;
}

/** The chart: each account, and the leaves under a name (itself if a leaf). */
async function chartOf(fyo: Fyo) {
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
    leaves,
    /** Leaves under `name`, itself included; null when not in the chart. */
    under(name: string): ChartAccount[] | null {
      if (!byName.has(name)) return null;
      return leaves.filter((l) => ancestors(l.name).includes(name));
    },
  };
}

/**
 * Live ledger rows in from..to, closing entries left out: none means the
 * year is refused (no figures to show), never called dormant.
 */
async function postedRowsIn(fyo: Fyo, from: string, to: string) {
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
async function yearAsked(
  fyo: Fyo,
  args: SgFormCsHeadlineArgs,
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

/**
 * The headline figures; `opts.today` stands in for the company's today
 * (specs). Refusals are BUSINESS_RULE_VIOLATION with details.reason and
 * the preview line; nothing is read after one.
 */
export async function sgFormCsHeadlineOf(
  ctx: ToolContext,
  args: SgFormCsHeadlineArgs,
  opts: { today?: string } = {}
) {
  const { fyo } = ctx;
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
        source: SG_CIT_SOURCES.twelveMonths,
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

  // The figures: the profit and loss and the balance sheet as statements.ts
  // reads them (closing entries left out of the profit and loss).
  const chart = await chartOf(fyo);
  const pl = await profitAndLoss(fyo, {
    fromDate: fy.start,
    toDate: figuresTo,
    wholeRange: true,
  });
  const plAmount = new Map<string, Units>();
  for (const r of [...pl.income.accounts, ...pl.expense.accounts]) {
    plAmount.set(r.account, fromMoney(r.total));
  }
  const bs = await balanceSheetAt(fyo, [
    { date: figuresTo, periodStart: fy.start },
  ]);
  const bsAmount = new Map<string, Units>();
  for (const r of bs.asset) bsAmount.set(r.account, fromMoney(r.balances[0]));

  const warnings: SgFormCsWarning[] = [];
  const used = new Set<string>(['CIT-14']);
  const missing = (item: number, account: string, extra = '') =>
    warnings.push({
      code: 'ACCOUNT_NOT_IN_CHART',
      message: `Item ${item} reads the account "${account}", which isn't in the chart (renamed or removed), so it counts 0 for it.${extra} The accountant can say which account holds it now.`,
      item,
      account,
    });
  const noTyped = (item: number, accountType: string) =>
    warnings.push({
      code: 'ACCOUNT_NOT_IN_CHART',
      message: `Item ${item} reads the accounts of type ${accountType}, and the chart has none, so it is 0. The accountant can say which account holds it.`,
      item,
      accountType,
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
  const row = (
    item: number,
    total: Units,
    how: string,
    accounts: SgFormCsAccount[],
    def: string,
    source: SgCitSource,
    leftOut?: SgFormCsLeftOut[]
  ): SgFormCsItem => {
    used.add(def);
    return {
      item,
      label: SG_FORM_CS_LABELS[item],
      exact: exactOf(total),
      toEnter: wholeOf(total),
      how,
      accounts,
      ...(leftOut && leftOut.length ? { leftOut } : {}),
      source,
      default: def,
    };
  };

  // Item 24, revenue (CIT-1): Direct Income; other income left out.
  const rev = fromPl(
    24,
    [REVENUE_GROUP],
    ' Revenue then reads 0, so the form it points to isn’t reliable.'
  );
  const revenueNames = new Set(rev.accounts.map((a) => a.account));
  const otherIncome = chart.leaves
    .filter((l) => l.rootType === 'Income' && !revenueNames.has(l.name))
    .map((l) => ({ l, a: plAmount.get(l.name) ?? ZERO }))
    .filter(({ a }) => cents(a) !== ZERO)
    .map(({ l, a }) => ({
      account: l.name,
      amount: exactOf(a),
      why: 'Not under Direct Income, so left out of revenue; the accountant decides whether it comes from the company’s principal activities.',
    }));
  const revenue = row(
    24,
    rev.total,
    'The accounts under Direct Income, as in the profit and loss.',
    rev.accounts,
    'CIT-1',
    SG_CIT_SOURCES.revenue,
    otherIncome
  );
  if (otherIncome.length) {
    warnings.push({
      code: 'INCOME_LEFT_OUT_OF_REVENUE',
      message: `Income outside Direct Income is left out of revenue: ${otherIncome
        .map((o) => `${o.account} ${o.amount}`)
        .join(
          ', '
        )}. The accountant confirms none of it comes from the company's principal activities.`,
      accounts: otherIncome.map(({ account, amount }) => ({ account, amount })),
    });
  }

  // Item 25, gross profit (CIT-17): revenue less Expenses-Direct.
  const cost = fromPl(25, [COST_GROUP]);
  const gross = row(
    25,
    rev.total - cost.total,
    'Revenue (item 24) less the accounts under Expenses-Direct listed here.',
    cost.accounts,
    'CIT-17',
    SG_CIT_SOURCES.partC
  );

  // Item 1 (CIT-2): the profit for the year plus Tax Expenses.
  const profit = fromMoney(pl.netProfit.total);
  const tax = fromPl(1, [TAX_GROUP]);
  const item1 = row(
    1,
    profit + tax.total,
    `The profit for the year in the profit and loss, ${exactOf(
      profit
    )}, with the accounts listed here (income tax booked as an expense) added back.`,
    tax.accounts,
    'CIT-2',
    SG_CIT_SOURCES.partB
  );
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

  const plRows = PL_ITEMS.map((spec) => {
    const read = fromPl(spec.item, spec.names);
    return row(
      spec.item,
      read.total,
      'The accounts listed here, as in the profit and loss.',
      read.accounts,
      spec.default,
      SG_CIT_SOURCES.partC,
      leftOutOf(
        spec.leftOut ?? [],
        'Left out of this item by default; the accountant can move it in.'
      )
    );
  });

  // Items 31 and 32 (CIT-8): the balances at the end of the period read.
  const bsRows = BS_ITEMS.map((spec) => {
    const typed = chart.leaves.filter(
      (l) => l.accountType === spec.accountType
    );
    if (!typed.length) noTyped(spec.item, spec.accountType);
    let total = ZERO;
    const accounts = typed.map((l) => {
      const a = bsAmount.get(l.name) ?? ZERO;
      total += a;
      return { account: l.name, amount: exactOf(a) };
    });
    const leftOut =
      spec.item === 32
        ? (chart.under(CARD_GROUP) ?? [])
            .filter((l) => l.accountType !== spec.accountType)
            .map((l) => ({ l, a: bsAmount.get(l.name) ?? ZERO }))
            .filter(({ a }) => cents(a) !== ZERO)
            .map(({ l, a }) => ({
              account: l.name,
              amount: exactOf(a),
              why: 'A card receivable, not a trade receivable, by default; the accountant can move it in.',
            }))
        : undefined;
    return row(
      spec.item,
      total,
      `The balances on ${spec.accountType} accounts on ${inWords(
        figuresTo
      )}, as in the balance sheet.`,
      accounts,
      spec.default,
      SG_CIT_SOURCES.partC,
      leftOut
    );
  });

  // Eligibility: on the exact revenue to the cent, "or below".
  const exact = cents(rev.total);
  const lite = exact <= parseUnits(SG_FORM_CS_LITE_THRESHOLD)!;
  const cs = exact <= parseUnits(SG_FORM_CS_THRESHOLD)!;
  const summary: SgFormCsSummary = lite
    ? 'lite-or-cs-if'
    : cs
    ? 'cs-if'
    : 'form-c-unless-concession';
  const q = SG_OWNER_QUESTIONS;
  const ownerQuestions: SgOwnerQuestion[] = [
    q.incorporated,
    q.normalIncome,
    q.claims,
    q.investmentHolding,
    q.dormant,
    ...(cs ? [] : [q.concession]),
  ];

  // Warnings about the year and the books.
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
  const currency = (fyo.singles.SystemSettings?.currency as string) || '';
  if (currency !== 'SGD') {
    used.add('CIT-15');
    warnings.push({
      code: 'BOOKS_NOT_SGD',
      message: `The books are kept in ${
        currency || 'another currency'
      }, not Singapore dollars; the figures are as booked, not converted.`,
      currency,
    });
  }

  const defaults = Object.keys(SG_CIT_DEFAULTS)
    .filter((k) => used.has(k))
    .map((k) => ({ question: k, assumed: SG_CIT_DEFAULTS[k] }));

  return {
    preview: GST_F5_PREVIEW_NOTE,
    form: 'Form C-S headline figures',
    source: SG_CIT_SOURCE,
    currency,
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
      dueDate,
      basis: SG_CIT_SOURCES.financialYear,
      dueDateSource: SG_CIT_SOURCES.dueDate,
    },
    revenue,
    eligibility: {
      lite: { threshold: SG_FORM_CS_LITE_THRESHOLD, withinRevenue: lite },
      cs: { threshold: SG_FORM_CS_THRESHOLD, withinRevenue: cs },
      formC: { aboveCsThreshold: !cs },
      summary,
      words: SG_FORM_CS_WORDS[summary],
      source: SG_CIT_SOURCES.eligibility,
    },
    ownerQuestions,
    items: [item1, revenue, gross, ...plRows, ...bsRows],
    notFilled: SG_FORM_CS_NOT_FILLED,
    defaults,
    warnings,
  };
}

export const getSgFormCsHeadlineTool: ReadTool = {
  name: 'get_sg_form_cs_headline',
  kind: 'read',
  description:
    'Singapore, preview: the headline figures of Form C-S, the corporate income tax return for small companies, for one financial year, read-only from the books. It prepares figures only: it never files, submits or sends anything, and gives no tax figure (no chargeable income, tax, exemption, rebate or tax payable). `fiscalYearEnd` ("YYYY-MM-DD"): the last day of one of the company’s financial years, as set in Settings (never assumed to end in December); left out, the latest financial year that has ended before the company’s today. Answer: `preview`; `source` (IRAS’s pages); `currency`; `financialYear` {start, end, months, days, ended, figuresTo} (its length by its dates: whole months, then days); `ya` {year (the year of assessment: the year after the financial year ends), dueDate (30 November), basis, dueDateSource}; `revenue` (item 24); `eligibility` {lite and cs, each {threshold, withinRevenue} tested on the exact revenue to the cent, "or below" ($200,000 and $5 million); formC {aboveCsThreshold}; summary: lite-or-cs-if, cs-if or form-c-unless-concession; words; source}; `ownerQuestions` [{id, question, why, source}]: ask the owner, never answer them from the books (incorporated in Singapore, only normally taxed income, no excluded claims, investment holding, dormant, and above $5 million whether it filed Form C-S the year before); `items`, items 1 and 24 to 32 in IRAS’s order, each {item, label, exact (to the cent), toEnter (whole dollars, half away from zero), how, accounts [{account, amount}], leftOut? [{account, amount, why}], source, default}; `notFilled` (Part B items 2 to 20, items 21 to 23 and Part C items 33 to 48, with why); `defaults` [{question, assumed}], each assumed answer to the accountant’s question it is labelled with (CIT-n); `warnings` [{code, message, ...}]: YEAR_NOT_ENDED (a year in progress, figures to date), YA_NOTES_NOT_PUBLISHED, SHORT_YEAR, DUE_DATE_PASSED, BOOKS_NOT_SGD, ACCOUNT_NOT_IN_CHART (a default account renamed or removed: it counts 0, named), INCOME_LEFT_OUT_OF_REVENUE, TAX_EXPENSES_ADDED_BACK (item 1 adds back the Tax Expenses accounts, named: the owner confirms they hold only income tax). Refused (BUSINESS_RULE_VIOLATION, details.reason, details.preview): SG_FORM_CS_NOT_SINGAPORE, SG_FORM_CS_NOT_A_YEAR_END (details.nearestYearEnd), SG_FORM_CS_NO_ENDED_YEAR, SG_FORM_CS_YEAR_OVER_12_MONTHS (a first year over 12 months, by its dates: the accountant attributes it to two years of assessment), SG_FORM_CS_YA_NOT_READ (years of assessment 2026 and 2027 only), SG_FORM_CS_NO_POSTED_ENTRIES (no posted entry in the year; this never means the company is dormant: ask the owner).',
  input: sgFormCsHeadlineInput,
  run: (ctx, args: SgFormCsHeadlineArgs) => sgFormCsHeadlineOf(ctx, args),
};
