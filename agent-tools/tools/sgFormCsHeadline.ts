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
 * - The company check, the year, the refusals, item 1 and the warnings
 *   about the year are ../sgCitBooks.ts's, shared with the Form C-S tax
 *   adjustments (sgFormCsTaxAdjustments.ts).
 */
import { parseUnits, Units, ZERO } from '../decimal';
import {
  SG_CIT_DEFAULTS,
  SG_CIT_SOURCE,
  SG_CIT_SOURCES,
  SG_FORM_CS_LABELS,
  SG_FORM_CS_LITE_THRESHOLD,
  SG_FORM_CS_NOT_FILLED,
  SG_FORM_CS_THRESHOLD,
  SG_FORM_CS_WORDS,
  SG_OWNER_QUESTIONS,
  sgFormCsNotSgdWords,
  SgCitSource,
  SgFormCsSummary,
  SgOwnerQuestion,
} from '../sgCit';
import {
  booksCurrencyOf,
  cents,
  exactOf,
  fromMoney,
  inWords,
  item1Of,
  MEDICAL_ACCOUNTS,
  medicalWarningOf,
  plReaderOf,
  REMUNERATION_ACCOUNTS,
  REVENUE_GROUP,
  sgCitBooksOf,
  sgCitYearOf,
  SgFormCsAccount,
  SgFormCsLeftOut,
  SgFormCsWarning,
  wholeOf,
  yearOut,
  yearWarningsOf,
} from '../sgCitBooks';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { GST_F5_PREVIEW_NOTE } from './sgGstF5';
import { balanceSheetAt } from './statements';

export type { SgFormCsAccount, SgFormCsLeftOut, SgFormCsWarning };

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
const COST_GROUP = 'Expenses-Direct';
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
    names: REMUNERATION_ACCOUNTS,
    leftOut: ['SDF', 'FWL', 'Staff Welfare'],
    default: 'CIT-6',
  },
  { item: 28, names: MEDICAL_ACCOUNTS, default: 'CIT-7' },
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
  const year = await sgCitYearOf(fyo, args, opts);
  const { figuresTo } = year;

  // The figures: the profit and loss and the balance sheet as statements.ts
  // reads them (closing entries left out of the profit and loss).
  const { chart, pl, plAmount } = await sgCitBooksOf(fyo, year);
  const bs = await balanceSheetAt(fyo, [
    { date: figuresTo, periodStart: year.fy.start },
  ]);
  const bsAmount = new Map<string, Units>();
  for (const r of bs.asset) bsAmount.set(r.account, fromMoney(r.balances[0]));

  const warnings: SgFormCsWarning[] = [];
  const used = new Set<string>(['CIT-14']);
  const reader = plReaderOf({ chart, plAmount }, warnings);
  const { fromPl, leftOutOf } = reader;
  const noTyped = (item: number, accountType: string) =>
    warnings.push({
      code: 'ACCOUNT_NOT_IN_CHART',
      message: `Item ${item} reads the accounts of type ${accountType}, and the chart has none, so it is 0. The accountant can say which account holds it.`,
      item,
      accountType,
    });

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

  // Books not in SGD point to no form (issue 120), so a revenue account
  // not in the chart says only that revenue reads 0.
  const currency = booksCurrencyOf(fyo);
  const sgd = currency === 'SGD';

  // Item 24, revenue (CIT-1): Direct Income; other income left out.
  const rev = fromPl(
    24,
    [REVENUE_GROUP],
    sgd
      ? ' Revenue then reads 0, so the form it points to isn’t reliable.'
      : ' Revenue then reads 0.'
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
  const one = item1Of(reader, pl, warnings);
  const item1 = row(
    1,
    one.total,
    one.how,
    one.tax.accounts,
    'CIT-2',
    SG_CIT_SOURCES.partB
  );

  const plTotals = new Map<number, Units>();
  const plRows = PL_ITEMS.map((spec) => {
    const read = fromPl(spec.item, spec.names);
    plTotals.set(spec.item, read.total);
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

  // Item 28 above 1% of item 27 (CIT-7): a hint only; no figure moves.
  const medical = medicalWarningOf(
    plTotals.get(28) ?? ZERO,
    plTotals.get(27) ?? ZERO
  );
  if (medical) warnings.push(medical);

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

  // Eligibility: on the exact revenue to the cent, "or below". Books not in
  // SGD aren't compared (issue 120): the limits are in Singapore dollars,
  // so each test is null (not known) and the summary is 'not-sgd'.
  const exact = cents(rev.total);
  const lite = sgd ? exact <= parseUnits(SG_FORM_CS_LITE_THRESHOLD)! : null;
  const cs = sgd ? exact <= parseUnits(SG_FORM_CS_THRESHOLD)! : null;
  const summary: SgFormCsSummary = !sgd
    ? 'not-sgd'
    : lite
    ? 'lite-or-cs-if'
    : cs
    ? 'cs-if'
    : 'form-c-unless-concession';
  const q = SG_OWNER_QUESTIONS;
  // The concession question: above $5 million, or not known (books not in
  // SGD), as it may apply once the revenue is in Singapore dollars.
  const ownerQuestions: SgOwnerQuestion[] = [
    q.incorporated,
    q.normalIncome,
    q.claims,
    q.investmentHolding,
    q.dormant,
    ...(cs === true ? [] : [q.concession]),
  ];

  // Warnings about the year and the books.
  warnings.push(...yearWarningsOf(year));
  if (!sgd) {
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
    ...yearOut(year),
    revenue,
    eligibility: {
      lite: { threshold: SG_FORM_CS_LITE_THRESHOLD, withinRevenue: lite },
      cs: { threshold: SG_FORM_CS_THRESHOLD, withinRevenue: cs },
      formC: { aboveCsThreshold: cs === null ? null : !cs },
      summary,
      words:
        summary === 'not-sgd'
          ? sgFormCsNotSgdWords(currency)
          : SG_FORM_CS_WORDS[summary],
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
    'Singapore, preview: the headline figures of Form C-S, the corporate income tax return for small companies, for one financial year, read-only from the books. It prepares figures only: it never files, submits or sends anything, and gives no tax figure (no chargeable income, tax, exemption, rebate or tax payable). `fiscalYearEnd` ("YYYY-MM-DD"): the last day of one of the company’s financial years, as set in Settings (never assumed to end in December); left out, the latest financial year that has ended before the company’s today. Answer: `preview`; `source` (IRAS’s pages); `currency`; `financialYear` {start, end, months, days, ended, figuresTo} (its length by its dates: whole months, then days); `ya` {year (the year of assessment: the year after the financial year ends), dueDate (30 November), basis, dueDateSource}; `revenue` (item 24); `eligibility` {lite and cs, each {threshold, withinRevenue} tested on the exact revenue to the cent, "or below" ($200,000 and $5 million); formC {aboveCsThreshold}; summary: lite-or-cs-if, cs-if, form-c-unless-concession or not-sgd (books not in SGD: nothing is compared, as the limits are in Singapore dollars, so withinRevenue and aboveCsThreshold are null); words; source}; `ownerQuestions` [{id, question, why, source}]: ask the owner, never answer them from the books (incorporated in Singapore, only normally taxed income, no excluded claims, investment holding, dormant, and, above $5 million or when the books aren’t in SGD, whether it filed Form C-S the year before); `items`, items 1 and 24 to 32 in IRAS’s order, each {item, label, exact (to the cent), toEnter (whole dollars, half away from zero), how, accounts [{account, amount}], leftOut? [{account, amount, why}], source, default}; `notFilled` (Part B items 2 to 20, items 21 to 23 and Part C items 33 to 48, with why); `defaults` [{question, assumed}], each assumed answer to the accountant’s question it is labelled with (CIT-n); `warnings` [{code, message, ...}]: YEAR_NOT_ENDED (a year in progress, figures to date), YA_NOTES_NOT_PUBLISHED, SHORT_YEAR, DUE_DATE_PASSED, BOOKS_NOT_SGD, ACCOUNT_NOT_IN_CHART (a default account renamed or removed: it counts 0, named), INCOME_LEFT_OUT_OF_REVENUE, TAX_EXPENSES_ADDED_BACK (item 1 adds back the Tax Expenses accounts, named: the owner confirms they hold only income tax), MEDICAL_ABOVE_ONE_PERCENT (item 28 is more than 1% of item 27, the cap IRAS puts on deductible medical expenses; a hint for the tax computation, labelled CIT-7: no figure moves). Refused (BUSINESS_RULE_VIOLATION, details.reason, details.preview): SG_FORM_CS_NOT_SINGAPORE, SG_FORM_CS_NOT_A_YEAR_END (details.nearestYearEnd), SG_FORM_CS_NO_ENDED_YEAR, SG_FORM_CS_YEAR_OVER_12_MONTHS (a first year over 12 months, by its dates: the accountant attributes it to two years of assessment), SG_FORM_CS_YA_NOT_READ (years of assessment 2026 and 2027 only), SG_FORM_CS_NO_POSTED_ENTRIES (no posted entry in the year; this never means the company is dormant: ask the owner).',
  input: sgFormCsHeadlineInput,
  run: (ctx, args: SgFormCsHeadlineArgs) => sgFormCsHeadlineOf(ctx, args),
};
