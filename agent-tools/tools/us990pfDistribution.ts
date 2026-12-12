/**
 * Pacioli (#105 piece 105-5, preview; plan-105 §5): a private foundation's
 * minimum distribution, `get_form_990pf_distribution`, Form 990-PF Parts
 * IX–XII, from the books, rolled from year to year. The engine is
 * regional/forms/us990pfDistribution.ts.
 *
 * - The month-end investment values: get_investment_values (105-3a).
 * - Cash (1000), other assets (asset leaves outside 1000, 1400 and 1900)
 *   and debt (2700) at each month's start and end: the trial balance of
 *   the month.
 * - The excise tax: get_form_990pf_excise_tax's figure (105-4), and its
 *   investment shares.
 * - Qualifying distributions: grants paid, 5500 less the change in 2500
 *   (the interim basis until the Grant record, 105-2a, lands); program
 *   expenses (5xxx); management and general (6xxx) less the investment
 *   share, 6400 depreciation, 6500 and 6600; on the cash basis by the
 *   change in 2010, 2100 and 2200. Fundraising and other expenses are
 *   listed, not counted.
 * - Last year's figures: Pacioli's own answer for last year when that year
 *   is wholly in the books and a foundation's; otherwise the opening the
 *   owner recorded (agent-tools/form990pfFigures.ts); otherwise not known.
 * Read only; posts nothing. A preview, never a filing.
 */
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearOf } from 'models/fiscalYear';
import { accountRows, AccountRow, isUnder } from 'models/foundation/valuations';
import {
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { fromCents, toCents } from 'regional/forms/us990';
import { storedCalendarDate } from 'utils/dates';
import {
  Balance,
  DistributionInput,
  distributionPreview,
  DistributionPreview,
  FORM_990PF_FIRST_YEAR,
} from 'regional/forms/us990pfDistribution';
import { AgentToolError } from '../errors';
import {
  fiscalYearBeginningIn,
  preparerFigure,
  previousYearInBooks,
  typeSaid,
} from '../form990pfFigures';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { investmentValuesOf } from './investmentValues';
import { getTrialBalance } from './trialBalance';
import { exciseTaxOf } from './us990pf';

const CASH = '1000';
const INVESTMENTS = '1400';
const OPENING = '1900';
const DEBT = '2700';
const GRANTS = '5500';
const GRANTS_PAYABLE = '2500';
/** 105-2a: an earlier year's grant reduced back to income. */
const GRANTS_WRITTEN_BACK = '4920';
const PROGRAM = '5000';
const MANAGEMENT = '6000';
const DEPRECIATION = '6400';
const FEES = '6500';
const EXCISE = '6600';
const PAYABLES = ['2010', '2100', '2200'];

interface TbRow {
  account: string;
  rootType: string;
  openingDebit: unknown;
  openingCredit: unknown;
  debit: unknown;
  credit: unknown;
  closingDebit: unknown;
  closingCredit: unknown;
}

const cents = (v: unknown) =>
  toCents(typeof v === 'string' ? v : moneyToString(v as never));

async function trialBalance(
  ctx: ToolContext,
  fromDate: string,
  toDate: string
): Promise<TbRow[]> {
  const tb = (await getTrialBalance.run(ctx, {
    fromDate,
    toDate,
    excludeClosingEntries: true,
  })) as { accounts: TbRow[] };
  return tb.accounts;
}

const dayAfter = (iso: string, n = 1) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** #105-7: a figure the owner recorded from the preparer, as the page shows it. */
export interface StatedFigure {
  amount: string;
  excess: { year: string; amount: string }[];
  source: string;
  recordedBy: string;
}

export type Distribution = DistributionPreview & {
  previousYear: { year: string; decided: boolean } | null;
  /**
   * #105-7 (task f105; Product/UX PRODUCTUX-2 S2-1): the preparer's figures
   * recorded for this year, and whether an opening can be recorded (only
   * for a foundation's first year in Pacioli: no previous year in the books).
   */
  stated: {
    openingRecordable: boolean;
    opening: StatedFigure | null;
    otherAssets: StatedFigure | null;
    acquisitionDebt: StatedFigure | null;
  };
};

export async function distributionOf(
  ctx: ToolContext,
  fiscalYear: string,
  opts: { today?: string } = {}
): Promise<Distribution> {
  const { fyo } = ctx;
  const year = Number(fiscalYear);
  const first = Number(FORM_990PF_FIRST_YEAR.effectiveFrom.slice(0, 4));
  if (year < first)
    // As the excise tax's year refusal: plain words.
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `Pacioli's Form 990-PF figures start with ${first}, so there's no minimum distribution for ${year}. Choose ${first} or later.`,
      { field: 'fiscalYear', reason: 'FORM_990PF_YEAR_BEFORE_THE_FORM' }
    );
  const fy = await fiscalYearBeginningIn(fyo, year);
  if (!fy)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `No fiscal year of this company begins in ${year}.`,
      { field: 'fiscalYear', reason: 'FORM_990PF_NO_SUCH_YEAR' }
    );
  const range = { fromDate: fy.start, toDate: fy.end };
  const at = await organizationTypeOn(fyo, fy.start);
  const atEnd = await organizationTypeOn(fyo, fy.end);
  if (at !== PRIVATE_FOUNDATION && atEnd !== PRIVATE_FOUNDATION)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The minimum distribution is for a private foundation, and this company is ${typeSaid(
        at
      )} in ${year}. If it is a foundation, change its type in Settings.`,
      { reason: 'FORM_990PF_NOT_A_FOUNDATION_YEAR', organizationType: at }
    );
  // A part year is refused here, in the excise tax's words.
  const excise = await exciseTaxOf(ctx, fiscalYear, range);
  const today = opts.today ?? (await companyToday(fyo));
  const rows = await accountRows(fyo);
  const leaf = (name: string) =>
    rows.find((r) => r.name === name && !r.isGroup) ?? null;
  const under = (name: string, code: string) => isUnder(rows, name, code);

  // Part IX: the months.
  const values = await investmentValuesOf(ctx, fiscalYear, { range, today });
  const months: DistributionInput['months'] = [];
  const otherAssets = new Set<string>();
  const debts = new Set<string>();
  const isOther = (r: AccountRow) =>
    r.rootType === 'Asset' &&
    !under(r.name, CASH) &&
    !under(r.name, INVESTMENTS) &&
    !under(r.name, OPENING);
  for (const m of values.months) {
    const start = m.asOf.slice(0, 8) + '01';
    const from = start < range.fromDate ? range.fromDate : start;
    const tb = await trialBalance(ctx, from, m.asOf);
    let cashStart = 0n;
    let cashEnd = 0n;
    for (const r of tb) {
      const row = leaf(r.account);
      if (!row) continue;
      const opening = cents(r.openingDebit) - cents(r.openingCredit);
      const closing = cents(r.closingDebit) - cents(r.closingCredit);
      if (under(r.account, CASH)) {
        cashStart += opening;
        cashEnd += closing;
      } else if (isOther(row) && (opening !== 0n || closing !== 0n))
        otherAssets.add(r.account);
      else if (under(r.account, DEBT) && (opening !== 0n || closing !== 0n))
        debts.add(r.account);
    }
    months.push({
      asOf: m.asOf,
      investments: m.valued ? (m.total === null ? 0n : toCents(m.total)) : null,
      cashStart,
      cashEnd,
    });
  }

  // Part XI: the year's expenses and payables.
  const year_ = await trialBalance(ctx, range.fromDate, range.toDate);
  const counted = new Map(
    excise.investmentExpenses.shared.map((x) => [x.account, toCents(x.counted)])
  );
  let grantsExpense = 0n;
  let grantsPayableChange = 0n;
  const expenses: Balance[] = [];
  const payables: Balance[] = [];
  const notCounted: Balance[] = [];
  const leftOut: DistributionInput['leftOut'] = [];
  for (const r of year_) {
    const row = leaf(r.account);
    if (!row) continue;
    const change =
      cents(r.closingCredit) -
      cents(r.closingDebit) -
      (cents(r.openingCredit) - cents(r.openingDebit));
    if (under(r.account, GRANTS_PAYABLE)) {
      grantsPayableChange += change;
      continue;
    }
    if (PAYABLES.some((c) => under(r.account, c))) {
      if (change !== 0n) payables.push({ account: r.account, amount: change });
      continue;
    }
    if (row.rootType !== 'Expense') continue;
    const amount = cents(r.debit) - cents(r.credit);
    if (amount === 0n) continue;
    if (under(r.account, GRANTS)) grantsExpense += amount;
    else if (under(r.account, PROGRAM))
      expenses.push({ account: r.account, amount });
    else if (under(r.account, FEES))
      leftOut.push({ account: r.account, amount, why: 'investment' });
    else if (under(r.account, EXCISE))
      leftOut.push({ account: r.account, amount, why: 'excise' });
    else if (under(r.account, DEPRECIATION))
      leftOut.push({ account: r.account, amount, why: 'depreciation' });
    else if (under(r.account, MANAGEMENT)) {
      const share = counted.get(r.account) ?? 0n;
      if (share !== 0n)
        leftOut.push({ account: r.account, amount: share, why: 'investment' });
      if (amount - share !== 0n)
        expenses.push({ account: r.account, amount: amount - share });
    } else notCounted.push({ account: r.account, amount });
  }

  // verifier-2 r194 S2-1: a reduction to 4920 lowers 2500 but pays nothing.
  // Per voucher, the part of its debit to 2500 that its credit to 4920
  // matches.
  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: { reverted: false },
  })) as Record<string, unknown>[];
  const back = new Map<string, { payable: bigint; income: bigint }>();
  for (const l of ledger) {
    const d =
      l.date instanceof Date
        ? storedCalendarDate(l.date) ?? ''
        : String(l.date ?? '').slice(0, 10);
    if (d < range.fromDate || d > range.toDate) continue;
    const account = String(l.account);
    const k = `${String(l.referenceType)}\u0000${String(l.referenceName)}`;
    const v = back.get(k) ?? { payable: 0n, income: 0n };
    if (under(account, GRANTS_PAYABLE))
      v.payable += cents(fyo.pesa(l.debit as number));
    else if (under(account, GRANTS_WRITTEN_BACK))
      v.income += cents(fyo.pesa(l.credit as number));
    back.set(k, v);
  }
  let grantsWrittenBack = 0n;
  for (const v of back.values())
    grantsWrittenBack += v.payable < v.income ? v.payable : v.income;

  // Part XII: last year's figures.
  const prev = await previousYearInBooks(fyo, range.fromDate);
  let opening: DistributionInput['opening'];
  let previousYear: Distribution['previousYear'] = null;
  if (prev) {
    const before = await distributionOf(ctx, prev.year, { today });
    previousYear = { year: prev.year, decided: before.decided };
    opening = before.carry
      ? { from: 'books', ...before.carry }
      : { from: 'unknown', why: 'previousUndecided' };
  } else {
    const stated = await preparerFigure(fyo, 'opening', fiscalYear);
    opening = stated
      ? {
          from: 'stated',
          undistributed: stated.amount,
          older: 0n,
          excess: stated.excess,
          source: stated.source,
        }
      : { from: 'unknown', why: 'notStated' };
  }
  const statedOf = async (kind: 'otherAssets' | 'acquisitionDebt') => {
    const f = await preparerFigure(fyo, kind, fiscalYear);
    return f ? { amount: f.amount, source: f.source } : null;
  };
  const next = await fiscalYearOf(fyo, dayAfter(range.toDate));
  const byName = (a: string, b: string) => a.localeCompare(b);
  const preview = distributionPreview({
    fiscalYear,
    ...range,
    nextToDate: next.end,
    today,
    months,
    otherAssetAccounts: [...otherAssets].sort(byName),
    otherAssetsStated: await statedOf('otherAssets'),
    debtAccounts: [...debts].sort(byName),
    debtStated: await statedOf('acquisitionDebt'),
    tax: toCents(excise.tax),
    grantsExpense,
    grantsPayableChange,
    grantsWrittenBack,
    expenses,
    payables,
    notCounted,
    leftOut,
    opening,
  });
  const shown = async (
    kind: 'opening' | 'otherAssets' | 'acquisitionDebt'
  ): Promise<StatedFigure | null> => {
    const f = await preparerFigure(fyo, kind, fiscalYear);
    return f
      ? {
          amount: fromCents(f.amount),
          excess: f.excess.map((e) => ({
            year: String(e.year),
            amount: fromCents(e.amount),
          })),
          source: f.source,
          recordedBy: f.approverId,
        }
      : null;
  };
  return {
    ...preview,
    previousYear,
    stated: {
      openingRecordable: !prev,
      opening: await shown('opening'),
      otherAssets: await shown('otherAssets'),
      acquisitionDebt: await shown('acquisitionDebt'),
    },
  };
}

const distributionInput = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
    description: 'The fiscal year, by the calendar year it begins in.',
  }),
});

export const getForm990pfDistribution: ReadTool = {
  name: 'get_form_990pf_distribution',
  kind: 'read',
  description:
    "#105 (US private foundations, preview): the minimum distribution, Form 990-PF Parts IX–XII, for a fiscal year, from the books. Part IX: 1a the average of the month-end investment values (get_investment_values; a month without a value is in `missing.months`, never 0), 1b the average monthly cash, 1c other assets and 2 debt for investments (the preparer's figures; 0 when no account has a balance, else undetermined and listed in `recordAt`), 4 = 1.5% of 3, 6 = 5% of 5 (for a short year × days ÷ 365). Part X: the distributable amount, 6 less the excise tax (get_form_990pf_excise_tax). Part XI: qualifying distributions, grants paid (5500 less the change in 2500, less grants reduced back to income, Dr 2500 / Cr 4920: `grantsWrittenBack`) and the charitable expenses, on the cash basis by the change in payables; fundraising and other expenses are listed, not counted. Part XII: last year's undistributed income and extra distributions carried in (Pacioli's own answer for last year when it is wholly in the books and a foundation's, else the opening the owner recorded), applied in the form's order; 6f is what to distribute by the end of next year. `decided` false names what is missing; `warnings` (due from 90 days before, late, expiring carryover), `headline` and `reason` in words; `recordAt` points to the approval page's settings, Form 990-PF: figures from your preparer (POST /api/approvals/settings form990pfFigure, the owner's only). Read only. Refused (VALIDATION_ERROR on fiscalYear) before 2025; (BUSINESS_RULE_VIOLATION, FORM_990PF_NOT_A_FOUNDATION_YEAR) for a year the company isn't a private foundation; a part year as the excise tax (EXCISE_PART_YEAR).",
  input: distributionInput,
  async run(ctx, input) {
    const { fiscalYear } = input as InferShape<typeof distributionInput.shape>;
    // `carry` (cents) is for next year's answer; Part XII says it.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { carry, ...answer } = await distributionOf(ctx, fiscalYear);
    return answer;
  },
};
