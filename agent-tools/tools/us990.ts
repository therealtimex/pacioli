/**
 * Pacioli (#94, preview): `get_form_990_summary`, which Form 990 return a US
 * nonprofit files for a fiscal year, and the figures it rests on.
 *
 * - Gross receipts: the year's income, every income account, credits less
 *   debits, year-end closing entries left out (get_profit_and_loss). The
 *   books never net a cost into income (event and gaming costs, the cost of
 *   goods sold are expense accounts), so this is the figure with nothing
 *   subtracted that the IRS asks for.
 * - The normally test (regional/forms/us990.ts): from the organization's
 *   first tax year (`firstTaxYear`) and each year's gross receipts, from
 *   the books when the whole year is in them, else as stated
 *   (`statedGrossReceipts`). A year nobody has is named, never taken as
 *   zero.
 * - Total assets at the year's end (get_balance_sheet).
 * - Only for a company set up with the US nonprofit pack
 *   (`reportingPack: us-nonprofit`, #89).
 *
 * A preview: every answer and the CSV say to review it with a US preparer;
 * it is never a filing. Part VIII's lines and Part IX's columns come with
 * #89's chart (plan-94 §4, §5).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import {
  decideReturn,
  FORM_990_ASSUMES,
  FORM_990_PREVIEW_NOTE,
  FORM_990_THRESHOLDS,
  fromCents,
  normallyTest,
  NormallyResult,
  toCents,
  YearReceipts,
} from 'regional/forms/us990';
import { AgentToolError, fieldError } from '../errors';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { balanceSheetAt, profitAndLoss } from './statements';
import { csvLine } from './vnReports';

export const US_NONPROFIT_PACK = 'us-nonprofit';

/**
 * The company's reporting pack (#89's AccountingSettings.reportingPack),
 * or null. The one place the tool reads it.
 */
export async function reportingPackOf(fyo: Fyo): Promise<string | null> {
  if (packOverride !== undefined) return packOverride;
  const v = await fyo.getValue('AccountingSettings', 'reportingPack');
  return typeof v === 'string' && v ? v : null;
}
/**
 * Tests only, until #89's field is on master (lead r127: "stub its read
 * behind one function"); goes when #89 merges.
 */
let packOverride: string | null | undefined;
export function setReportingPackForTests(pack: string | null | undefined) {
  packOverride = pack;
}

/** The fiscal year that begins in `year`: its first and last day. */
async function fiscalYearRange(
  fyo: Fyo,
  year: number
): Promise<{ fromDate: string; toDate: string }> {
  const v = await fyo.getValue('AccountingSettings', 'fiscalYearStart');
  const iso =
    v instanceof Date
      ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(
          2,
          '0'
        )}-${String(v.getDate()).padStart(2, '0')}`
      : String(v ?? '').slice(0, 10);
  const monthDay = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.slice(5) : '01-01';
  const fromDate = `${year}-${monthDay}`;
  const next = new Date(`${year + 1}-${monthDay}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() - 1);
  return { fromDate, toDate: next.toISOString().slice(0, 10) };
}

/** The date of the books' first live ledger row, or null with none. */
async function booksFrom(fyo: Fyo): Promise<string | null> {
  const rows = (await fyo.db.getAll(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date?: Date | string }[];
  const d = rows[0]?.date;
  if (!d) return null;
  return d instanceof Date
    ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`
    : String(d).slice(0, 10);
}

async function incomeOf(
  fyo: Fyo,
  range: { fromDate: string; toDate: string }
): Promise<bigint> {
  const pl = await profitAndLoss(fyo, { ...range, wholeRange: true });
  return toCents(moneyToString(pl.income.total.total));
}

const yearText = s.string({
  pattern: /^\d{4}$/,
  patternHint: 'a year, e.g. 2026',
});

const summaryInput = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
    description:
      'The fiscal year, by the calendar year it begins in (a calendar-year organization: the year).',
  }),
  firstTaxYear: s.optional(
    s.string({
      pattern: /^\d{4}$/,
      patternHint: 'a year, e.g. 2024',
      description:
        'The organization’s first tax year (by the year it begins in), which decides the normally test’s rule. Without it the test is undetermined.',
    })
  ),
  statedGrossReceipts: s.optional(
    s.array(
      s.object({
        fiscalYear: yearText,
        amount: s.money({
          description: 'That year’s gross receipts in dollars.',
        }),
        source: s.string({
          max: 200,
          description:
            'Where the figure comes from, e.g. "2025 Form 990-N". Echoed, never checked.',
        }),
      }),
      { max: 10 }
    )
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first.'
    )
  ),
});
type SummaryInput = InferShape<typeof summaryInput.shape>;

export interface Form990Summary {
  status: 'preview';
  statusNote: string;
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  currency: string;
  booksFrom: string | null;
  grossReceipts: {
    amount: string;
    source: 'books' | 'stated';
    /** false: the year isn't wholly in the books and wasn't stated. */
    complete: boolean;
    /** The books' figure when the year was stated in their place. */
    fromBooks?: string;
    basis: string;
  };
  normally: {
    decided: boolean;
    rule: string | null;
    needs: string[];
    years: {
      fiscalYear: string;
      amount: string;
      source: string;
      statedSource?: string;
    }[];
    average: string | null;
    limit: string;
    withinLimit: boolean | null;
    missing: string[];
    fromKnownYearsOnly: {
      note: string;
      years: string[];
      average: string;
      limit: string;
      wouldBeWithinLimit: boolean;
    } | null;
  };
  totalAssets: { amount: string; asOf: string };
  returnType: string;
  reasons: string[];
  mayInstead: string[];
  assumes: readonly string[];
  threshold: typeof FORM_990_THRESHOLDS[number] | null;
  thresholds: typeof FORM_990_THRESHOLDS;
}

export async function form990Summary(
  fyo: Fyo,
  args: SummaryInput
): Promise<Form990Summary> {
  const pack = await reportingPackOf(fyo);
  if (pack !== US_NONPROFIT_PACK) {
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `The Form 990 summary is for a company set up with the US nonprofit chart (reportingPack "${US_NONPROFIT_PACK}"); this company's reportingPack is ${
        pack ? `"${pack}"` : 'none'
      }. A company gets it at setup, by choosing the chart "United States - Nonprofit (net assets)"; an existing company isn't converted.`,
      { reason: 'FORM_990_NOT_A_NONPROFIT', reportingPack: pack }
    );
  }
  const year = Number(args.fiscalYear);
  const first =
    args.firstTaxYear !== undefined ? Number(args.firstTaxYear) : null;
  if (first !== null && first > year)
    throw fieldError(
      'firstTaxYear',
      `${first} is after fiscalYear ${year}: the organization didn't exist in ${year}`
    );
  const range = await fiscalYearRange(fyo, year);
  const from = await booksFrom(fyo);
  /** Wholly in the books: they start by its first day, or it's the first tax year. */
  const inBooks = async (y: number) =>
    y === first ||
    (from !== null && from <= (await fiscalYearRange(fyo, y)).fromDate);

  const stated = new Map<number, YearReceipts>();
  for (const [i, x] of (args.statedGrossReceipts ?? []).entries()) {
    const y = Number(x.fiscalYear);
    if (stated.has(y))
      throw fieldError(
        `statedGrossReceipts[${i}].fiscalYear`,
        `${y} is given twice`
      );
    if (first !== null && y < first)
      throw fieldError(
        `statedGrossReceipts[${i}].fiscalYear`,
        `${y} is before firstTaxYear ${first}`
      );
    if (y > year)
      throw fieldError(
        `statedGrossReceipts[${i}].fiscalYear`,
        `${y} is after fiscalYear ${year}`
      );
    if (await inBooks(y))
      throw fieldError(
        `statedGrossReceipts[${i}].fiscalYear`,
        `${y} is in the books (${
          from ? `they start ${from}` : 'the first tax year'
        }): its gross receipts come from them, not stated`
      );
    stated.set(y, {
      fiscalYear: y,
      amount: toCents(String(x.amount)),
      source: 'stated',
      statedSource: x.source,
    });
  }

  // Each year the test may need: from the books when wholly in them, else
  // as stated; else missing (never zero).
  const known = new Map<number, YearReceipts>(stated);
  for (const y of [year - 2, year - 1, year]) {
    if (first !== null && y < first) continue;
    if (known.has(y) || !(await inBooks(y))) continue;
    known.set(y, {
      fiscalYear: y,
      amount: await incomeOf(fyo, await fiscalYearRange(fyo, y)),
      source: 'books',
    });
  }
  const thisYearBooks = await incomeOf(fyo, range);
  const thisYear = known.get(year);
  const normally: NormallyResult = normallyTest(year, first, known);
  const bs = await balanceSheetAt(fyo, [
    { date: range.toDate, periodStart: range.fromDate },
  ]);
  const assets = toCents(moneyToString(bs.columns[0].totalAsset));
  const decision = decideReturn({
    fiscalYear: year,
    grossReceipts: thisYear?.amount ?? thisYearBooks,
    grossReceiptsComplete: !!thisYear,
    totalAssets: assets,
    normally,
  });
  const currency = String(fyo.singles.SystemSettings?.currency ?? '');
  const yr = (x: YearReceipts) => ({
    fiscalYear: String(x.fiscalYear),
    amount: fromCents(x.amount),
    source: x.source,
    ...(x.statedSource ? { statedSource: x.statedSource } : {}),
  });
  return {
    status: 'preview',
    statusNote: FORM_990_PREVIEW_NOTE,
    fiscalYear: String(year),
    ...range,
    currency,
    booksFrom: from,
    grossReceipts: {
      amount: fromCents(thisYear?.amount ?? thisYearBooks),
      source: thisYear?.source ?? 'books',
      complete: !!thisYear,
      ...(thisYear?.source === 'stated'
        ? { fromBooks: fromCents(thisYearBooks) }
        : {}),
      basis:
        'every income account, credits less debits, year-end closing entries left out: the books net no cost into income, so nothing is subtracted',
    },
    normally: {
      decided: normally.decided,
      rule: normally.rule,
      needs: normally.needs.map(String),
      years: normally.years.map(yr),
      average: normally.average === null ? null : fromCents(normally.average),
      limit: fromCents(normally.limit),
      withinLimit: normally.withinLimit,
      missing: normally.missing,
      fromKnownYearsOnly: normally.fromKnownYearsOnly
        ? {
            note: `Not the test: what the years Pacioli has (${normally.fromKnownYearsOnly.years
              .map((x) => x.fiscalYear)
              .join(', ')}) would give; it needs ${normally.missing.join(
              ' and '
            )} as well.`,
            years: normally.fromKnownYearsOnly.years.map((x) =>
              String(x.fiscalYear)
            ),
            average: fromCents(normally.fromKnownYearsOnly.average),
            limit: fromCents(normally.fromKnownYearsOnly.limit),
            wouldBeWithinLimit: normally.fromKnownYearsOnly.wouldBeWithinLimit,
          }
        : null,
    },
    totalAssets: { amount: fromCents(assets), asOf: range.toDate },
    returnType: decision.returnType,
    reasons: decision.reasons,
    mayInstead: decision.mayInstead,
    assumes: FORM_990_ASSUMES,
    threshold: decision.threshold,
    thresholds: FORM_990_THRESHOLDS,
  };
}

/** The summary for a preparer: the preview line first, `key,value` rows. */
export function form990Csv(r: Form990Summary): string {
  const rows: string[][] = [
    ['status', r.statusNote],
    ['fiscalYear', r.fiscalYear],
    ['fromDate', r.fromDate],
    ['toDate', r.toDate],
    ['currency', r.currency],
    ['returnType', r.returnType],
    ...r.reasons.map((x) => ['reason', x]),
    ['grossReceipts', r.grossReceipts.amount],
    ['grossReceiptsSource', r.grossReceipts.source],
    ['totalAssets', r.totalAssets.amount],
    ['normallyRule', r.normally.rule ?? ''],
    ['normallyAverage', r.normally.average ?? ''],
    ['normallyLimit', r.normally.limit],
    ...r.normally.years.map((y) => [
      `normallyYear ${y.fiscalYear}`,
      y.amount,
      y.source,
      y.statedSource ?? '',
    ]),
    ...r.normally.missing.map((m) => ['missing', m]),
    ...(r.threshold
      ? [
          ['thresholdSource', r.threshold.source],
          ['thresholdCheckedOn', r.threshold.checkedOn],
        ]
      : []),
    ...r.assumes.map((a) => ['assumes', a]),
  ];
  return `${[
    csvLine(['key', 'value', 'source', 'note']),
    ...rows.map((x) => csvLine(x)),
  ].join('\n')}\n`;
}

export const getForm990Summary: ReadTool = {
  name: 'get_form_990_summary',
  kind: 'read',
  description: `United States nonprofits (#94, preview): which Form 990 return the organization files for a fiscal year, and why. Only for a company set up with the US nonprofit chart (reportingPack "us-nonprofit"; BUSINESS_RULE_VIOLATION, details.reason FORM_990_NOT_A_NONPROFIT, otherwise). \`grossReceipts\`: the year's income, every income account, closing entries left out (the books net no cost into income, so nothing is subtracted). \`normally\`: the "normally $50,000 or less" test, by the organization's age from \`firstTaxYear\`: its first year alone (75,000), its first two years averaged (60,000), or the three years ending with this one averaged (50,000); each year from the books when wholly in them, else from \`statedGrossReceipts\` (refused for a year in the books); a year nobody has is listed in \`missing\`, never taken as zero, and \`fromKnownYearsOnly\` says what the years it has would give, labelled as not the test. \`totalAssets\` at the year's end. \`returnType\`: "990" when gross receipts reach 200,000 or total assets 500,000; else "990-N" when normally within the limit, "990-EZ" when not; "undetermined" when the test lacks a year or firstTaxYear; with \`reasons\`, \`mayInstead\` (a bigger return it may file), \`assumes\` (not a private foundation, a supporting organization, a church) and the dated \`threshold\` row used (\`thresholds\`: the whole table, with source and checkedOn). Amounts are decimal strings in dollars. ${FORM_990_PREVIEW_NOTE} format "csv": the summary as key,value rows, the preview line first.`,
  input: summaryInput,
  async run(ctx, args: SummaryInput) {
    const r = await form990Summary(ctx.fyo, args);
    if (args.format !== 'csv') return r;
    return {
      status: r.status,
      statusNote: r.statusNote,
      fiscalYear: r.fiscalYear,
      returnType: r.returnType,
      csv: form990Csv(r),
    };
  },
};
