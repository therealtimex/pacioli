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
 * - Part VIII (`partVIII`): the form US-990-PVIII on the #32 engine, by
 *   account number (regional/forms/us990.ts); membership dues on line 2
 *   unless `duesOnLine1b` names the account. Its gross receipts line ties
 *   to `grossReceipts` (`partVIII.check`).
 * - Part IX (`partIX`): the year's expenses by function, the column by the
 *   account's group (5xxx program, 6xxx management, 7xxx fundraising), the
 *   line by PART_IX_LINES; event, gaming and stock costs are left out with
 *   where they go. Its total ties to the year's expenses less those.
 *
 * A preview: every answer and the CSV say to review it with a US preparer;
 * it is never a filing (plan-94).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import {
  decideReturn,
  DUES_DEFAULT_ACCOUNT,
  FORM_990_ASSUMES,
  FORM_990_PREVIEW_NOTE,
  FORM_990PF_RETURN,
  FORM_990_THRESHOLDS,
  fromCents,
  mayGoOnLine1b,
  normallyTest,
  NormallyResult,
  PART_IX_LEFT_OUT,
  PART_IX_LINES,
  partIXColumn,
  partVIIIDefinition,
  toCents,
  YearReceipts,
} from 'regional/forms/us990';
import { US_NONPROFIT } from 'models/statements/packWords';
import {
  FOUNDATION_NOT_COVERED,
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { evaluateForm } from '../forms/engine';
import { formAccountNumbers } from '../forms/validate';
import { AgentToolError, fieldError } from '../errors';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { balanceSheetAt, profitAndLoss } from './statements';
import { getTrialBalance } from './trialBalance';
import { csvLine } from './vnReports';

export const US_NONPROFIT_PACK = US_NONPROFIT;

/**
 * The company's reporting pack (#89's AccountingSettings.reportingPack, set
 * at setup by the chart), or null. The one place the tool reads it.
 */
export async function reportingPackOf(fyo: Fyo): Promise<string | null> {
  const v = await fyo.getValue('AccountingSettings', 'reportingPack');
  return typeof v === 'string' && v ? v : null;
}

/** The fiscal year that begins in `year`: its first and last day. */
export async function fiscalYearRange(
  fyo: Fyo,
  year: number
): Promise<{ fromDate: string; toDate: string }> {
  // r129: the stored calendar day, not the cached Date. Local getters on a
  // Date gave the day before west of UTC, and a Date made in one zone reads
  // as another day in the next (as budgets.ts reads it).
  const [stored] = await fyo.db.getSingleValues({
    fieldname: 'fiscalYearStart',
    parent: 'AccountingSettings',
  });
  const v = stored?.value;
  const iso =
    v instanceof Date
      ? storedCalendarDate(v) ?? ''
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
  return d instanceof Date ? storedCalendarDate(d) : String(d).slice(0, 10);
}

async function incomeOf(
  fyo: Fyo,
  range: { fromDate: string; toDate: string }
): Promise<bigint> {
  return (await incomeAndExpenses(fyo, range)).income;
}

async function incomeAndExpenses(
  fyo: Fyo,
  range: { fromDate: string; toDate: string }
): Promise<{ income: bigint; expenses: bigint }> {
  const pl = await profitAndLoss(fyo, { ...range, wholeRange: true });
  return {
    income: toCents(moneyToString(pl.income.total.total)),
    expenses: toCents(moneyToString(pl.expense.total.total)),
  };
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
  firstTaxYearShort: s.optional(
    s.boolean(
      'Matters only in the third tax year. true: the organization was formed after the first day of its first tax year (a short first year), so it is under three years old at the end of its third; false: it existed on that day (the three-year rule). Not given: both the three-year and the two-year rule are run; when they differ the answer is the preparer’s question, not chosen.'
    )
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
  duesOnLine1b: s.optional(
    s.array(
      s.string({
        pattern: /^\d{3,10}$/,
        patternHint: 'an account number, e.g. 4220',
      }),
      {
        max: 20,
        description: `Part VIII: income accounts (by number, under 4100 or 4200) whose membership dues are contributions (members get no significant benefit), so on line 1b. Membership dues (${DUES_DEFAULT_ACCOUNT}) are on line 2 otherwise.`,
      }
    )
  ),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first, then Part VIII and Part IX.'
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
    /** Decided over on this year's floor (the year not wholly in the books). */
    onFloor: boolean;
    missing: string[];
    /** The third tax year when the first may have been short (both rules). */
    ageQuestion: {
      firstTaxYearShort: boolean | null;
      threeYearWithinLimit: boolean | null;
      twoYear: {
        needs: string[];
        average: string | null;
        limit: string;
        withinLimit: boolean | null;
        missing: string[];
      };
      agree: boolean | null;
      note: string;
    } | null;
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
  /** #105-1: the year is a private foundation's (it files 990-PF). */
  privateFoundation: boolean;
  /** #105-1 (Product/UX words-105 A4): above the Form 990 lines. */
  formLinesNote: string | null;
  /** #105-6: where a foundation's year has its Form 990-PF summary (the page's link). */
  form990pfSummary: { route: string; fiscalYear: string } | null;
  /** #105-1 (Product/UX words-105 A5): what isn't covered, said once. */
  notCovered: string | null;
  /** #105-1: where the 990-PF answer comes from. */
  foundationSource?: { source: string; checkedOn: string };
  assumes: readonly string[];
  threshold: typeof FORM_990_THRESHOLDS[number] | null;
  thresholds: typeof FORM_990_THRESHOLDS;
  partVIII: PartVIII;
  partIX: PartIX;
}

export interface PartVIII {
  form: 'US-990-PVIII';
  /** Accounts set on line 1b by this call (else dues are on line 2). */
  duesOnLine1b: string[];
  lines: {
    line: string;
    label: string;
    amount: string;
    note: string | null;
    /** A line the pack can't fill: why. */
    none?: string;
    memo?: true;
    accounts: {
      accountNumber: string | null;
      account: string;
      label: string;
      amount: string;
    }[];
  }[];
  /** Income accounts no line takes (a company's own 44xx), and those with figures. */
  unmapped: { account: string; accountNumber: string | null }[];
  leftOut: { account: string; amount: string }[];
  /** Line GR (12 + 8b + 9b) against `grossReceipts` from the books. */
  check: {
    grossReceipts: string;
    partVIII: string;
    ties: boolean;
    difference: string;
  };
}

export interface PartIX {
  requiredFor: ['990'];
  lines: {
    line: string;
    label: string;
    total: string;
    program: string;
    management: string;
    fundraising: string;
    note: string | null;
    accounts: {
      accountNumber: string | null;
      account: string;
      column: string;
      amount: string;
    }[];
  }[];
  /** Expense accounts on 24e only because no line names them. */
  unmappedToLine: { accountNumber: string | null; account: string }[];
  /** Expense accounts with figures that Part IX leaves out, and where they go. */
  notInPartIX: {
    accountNumber: string | null;
    account: string;
    amount: string;
    why: string;
  }[];
  /** Line 25 (A) against the year's expenses less those left out. */
  check: {
    expenses: string;
    leftOut: string;
    partIX: string;
    ties: boolean;
    difference: string;
  };
}

const neg = (a: string) => fromCents(-toCents(a));

async function partVIIIOf(
  ctx: ToolContext,
  range: { fromDate: string; toDate: string },
  onLine1b: string[],
  grossReceipts: bigint
): Promise<PartVIII> {
  const def = partVIIIDefinition(onLine1b);
  const out = await evaluateForm(ctx, def, range);
  const lines = out.lines.map((l) => {
    const src = def.lines.find((d) => d.code === l.code)!;
    // The engine's trace for the one column: an account line's terms.
    const trace = (l.trace[0] ?? {}) as {
      terms?: {
        term: { sign?: number };
        accounts: {
          account: string;
          accountNumber: string | null;
          label: string;
          amount: string;
        }[];
      }[];
    };
    const accounts: PartVIII['lines'][number]['accounts'] = [];
    for (const term of trace.terms ?? []) {
      for (const a of term.accounts) {
        accounts.push({
          accountNumber: a.accountNumber,
          account: a.account,
          label: a.label,
          amount: (term.term.sign ?? 1) === -1 ? neg(a.amount) : a.amount,
        });
      }
    }
    return {
      line: l.code,
      label: l.label.en,
      // v121: only an interim form's figure can be null (indeterminate).
      amount: l.amounts.current!,
      note: l.note,
      ...(src.source.kind === 'none' ? { none: src.source.reason } : {}),
      ...(src.memo ? { memo: true as const } : {}),
      accounts,
    };
  });
  const gr = toCents(lines.find((l) => l.line === 'GR')!.amount);
  return {
    form: 'US-990-PVIII',
    duesOnLine1b: onLine1b,
    lines,
    unmapped: out.coverage.unmapped.map((u) => ({
      account: u.account,
      accountNumber: u.accountNumber,
    })),
    leftOut: out.leftOut.map((x) => ({
      account: x.account,
      amount: neg(x.balance),
    })),
    check: {
      grossReceipts: fromCents(grossReceipts),
      partVIII: fromCents(gr),
      ties: gr === grossReceipts,
      difference: fromCents(gr - grossReceipts),
    },
  };
}

async function partIXOf(
  ctx: ToolContext,
  range: { fromDate: string; toDate: string },
  expenses: bigint
): Promise<PartIX> {
  const chart = (await ctx.fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount'],
  })) as {
    name: string;
    accountNumber: string | null;
    parentAccount: string | null;
  }[];
  const numbers = formAccountNumbers(
    chart.map((a) => ({
      name: String(a.name),
      accountNumber: a.accountNumber || null,
      parentAccount: a.parentAccount || null,
    }))
  );
  const tb = (await getTrialBalance.run(ctx, {
    bookStartOpening: false,
    ...range,
    excludeClosingEntries: true,
  })) as {
    accounts: {
      account: string;
      accountNumber: string | null;
      rootType: string;
      debit: string;
      credit: string;
    }[];
  };
  type Cols = Record<'program' | 'management' | 'fundraising', bigint>;
  const sums = new Map<string, Cols>(
    PART_IX_LINES.map((l) => [
      l.line,
      { program: 0n, management: 0n, fundraising: 0n },
    ])
  );
  const accountsOf = new Map<string, PartIX['lines'][number]['accounts']>(
    PART_IX_LINES.map((l) => [l.line, []])
  );
  const unmappedToLine: PartIX['unmappedToLine'] = [];
  const notInPartIX: PartIX['notInPartIX'] = [];
  let leftOut = 0n;
  for (const r of tb.accounts) {
    if (r.rootType !== 'Expense') continue;
    const amount = toCents(r.debit) - toCents(r.credit);
    if (amount === 0n) continue;
    const number = r.accountNumber || numbers.get(r.account) || null;
    const away = number
      ? PART_IX_LEFT_OUT.find((x) => number.startsWith(x.prefix))
      : undefined;
    const column = number ? partIXColumn(number) : null;
    if (away || !column) {
      leftOut += amount;
      notInPartIX.push({
        accountNumber: r.accountNumber,
        account: r.account,
        amount: fromCents(amount),
        why:
          away?.why ??
          'not under 5000, 6000 or 7000 (program services, management and general, fundraising): the preparer places it',
      });
      continue;
    }
    const named = PART_IX_LINES.find((l) =>
      l.prefixes.some((p) => (number as string).startsWith(p))
    );
    const line = named?.line ?? '24e';
    if (!named)
      unmappedToLine.push({
        accountNumber: r.accountNumber,
        account: r.account,
      });
    sums.get(line)![column] += amount;
    accountsOf.get(line)!.push({
      accountNumber: r.accountNumber,
      account: r.account,
      column,
      amount: fromCents(amount),
    });
  }
  const total: Cols = { program: 0n, management: 0n, fundraising: 0n };
  const row = (
    line: string,
    label: string,
    c: Cols,
    note: string | null,
    accounts: PartIX['lines'][number]['accounts']
  ) => ({
    line,
    label,
    total: fromCents(c.program + c.management + c.fundraising),
    program: fromCents(c.program),
    management: fromCents(c.management),
    fundraising: fromCents(c.fundraising),
    note,
    accounts,
  });
  const lines = PART_IX_LINES.map((l) => {
    const c = sums.get(l.line)!;
    total.program += c.program;
    total.management += c.management;
    total.fundraising += c.fundraising;
    return row(l.line, l.label, c, l.note ?? null, accountsOf.get(l.line)!);
  });
  lines.push(row('25', 'Total functional expenses', total, null, []));
  const partIX = total.program + total.management + total.fundraising;
  return {
    requiredFor: ['990'],
    lines,
    unmappedToLine,
    notInPartIX,
    check: {
      expenses: fromCents(expenses),
      leftOut: fromCents(leftOut),
      partIX: fromCents(partIX),
      ties: partIX === expenses - leftOut,
      difference: fromCents(partIX - (expenses - leftOut)),
    },
  };
}

export async function form990Summary(
  ctx: ToolContext,
  args: SummaryInput
): Promise<Form990Summary> {
  const fyo = ctx.fyo;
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
  const onLine1b: string[] = [];
  for (const [i, n] of (args.duesOnLine1b ?? []).entries()) {
    const field = `duesOnLine1b[${i}]`;
    if (onLine1b.includes(n)) throw fieldError(field, `${n} is given twice`);
    const rows = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'rootType'],
      filters: { accountNumber: n },
    })) as { name: string; rootType: string }[];
    if (!rows.length)
      throw fieldError(field, `no account has the number ${n}`, 'NOT_FOUND');
    if (rows[0].rootType !== 'Income' || !mayGoOnLine1b(n))
      throw fieldError(
        field,
        `${n} (${rows[0].name}) can't go on line 1b: only income accounts under 4100 or 4200 that hold membership dues, not 4130, 4140 or 4210`
      );
    onLine1b.push(n);
  }
  const range = await fiscalYearRange(fyo, year);
  const from = await booksFrom(fyo);
  /**
   * Wholly in the books: they start by its first day; or it's the first tax
   * year and they start within it (the organization began then). Books
   * that start after the first tax year don't have it: it is stated.
   */
  const inBooks = async (y: number) => {
    const r = await fiscalYearRange(fyo, y);
    return y === first
      ? from === null || from <= r.toDate
      : from !== null && from <= r.fromDate;
  };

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
  const thisYearPl = await incomeAndExpenses(fyo, range);
  const thisYearBooks = thisYearPl.income;
  const thisYear = known.get(year);
  // This year not wholly in the books nor stated: the books' figure so far
  // is a floor; it can prove the test over, never within.
  const floor: YearReceipts | null = thisYear
    ? null
    : { fiscalYear: year, amount: thisYearBooks, source: 'books-floor' };
  const normally: NormallyResult = normallyTest(year, first, known, {
    floor,
    firstTaxYearShort: args.firstTaxYearShort ?? null,
  });
  const bs = await balanceSheetAt(fyo, [
    { date: range.toDate, periodStart: range.fromDate },
  ]);
  const assets = toCents(moneyToString(bs.columns[0].totalAsset));
  let decision: {
    returnType: string;
    reasons: string[];
    mayInstead: string[];
    threshold: typeof FORM_990_THRESHOLDS[number] | null;
  } = decideReturn({
    fiscalYear: year,
    grossReceipts: thisYear?.amount ?? thisYearBooks,
    grossReceiptsComplete: !!thisYear,
    totalAssets: assets,
    normally,
  });
  // #105-1: a private foundation's year (the type, dated, on the year's
  // first and last days) files Form 990-PF, whatever the tests say; the
  // Form 990 lines are kept for reference. A change of type is held to a
  // fiscal year's start, so a year is one or the other; one that isn't is
  // the preparer's question, never decided here.
  const foundation = [
    (await organizationTypeOn(fyo, range.fromDate)) === PRIVATE_FOUNDATION,
    (await organizationTypeOn(fyo, range.toDate)) === PRIVATE_FOUNDATION,
  ];
  const privateFoundation = foundation[0] && foundation[1];
  if (privateFoundation)
    decision = {
      returnType: FORM_990PF_RETURN.returnType,
      reasons: [FORM_990PF_RETURN.reason],
      mayInstead: [],
      threshold: null,
    };
  else if (foundation[0] || foundation[1])
    decision = {
      returnType: 'undetermined',
      reasons: [
        `The organization is a private foundation on ${
          foundation[0] ? range.fromDate : range.toDate
        } but not on ${
          foundation[0] ? range.toDate : range.fromDate
        }, so ${year} isn't wholly a private foundation's year: which return covers it is a question for your US preparer.`,
      ],
      mayInstead: [],
      threshold: null,
    };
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
      source: thisYear?.source === 'stated' ? 'stated' : 'books',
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
      onFloor: normally.onFloor,
      missing: normally.missing,
      ageQuestion: normally.ageQuestion
        ? {
            firstTaxYearShort: normally.ageQuestion.firstTaxYearShort,
            threeYearWithinLimit: normally.ageQuestion.threeYearWithinLimit,
            twoYear: {
              needs: normally.ageQuestion.twoYear.needs.map(String),
              average:
                normally.ageQuestion.twoYear.average === null
                  ? null
                  : fromCents(normally.ageQuestion.twoYear.average),
              limit: fromCents(normally.ageQuestion.twoYear.limit),
              withinLimit: normally.ageQuestion.twoYear.withinLimit,
              missing: normally.ageQuestion.twoYear.missing,
            },
            agree: normally.ageQuestion.agree,
            note: normally.ageQuestion.note,
          }
        : null,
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
    privateFoundation,
    formLinesNote: privateFoundation ? FORM_990PF_RETURN.formLinesNote : null,
    form990pfSummary: privateFoundation
      ? { route: '/api/view/form-990pf-summary', fiscalYear: String(year) }
      : null,
    notCovered: privateFoundation ? FOUNDATION_NOT_COVERED : null,
    assumes: privateFoundation ? FORM_990PF_RETURN.assumes : FORM_990_ASSUMES,
    ...(privateFoundation
      ? {
          foundationSource: {
            source: FORM_990PF_RETURN.source,
            checkedOn: FORM_990PF_RETURN.checkedOn,
          },
        }
      : {}),
    threshold: decision.threshold,
    thresholds: FORM_990_THRESHOLDS,
    partVIII: await partVIIIOf(ctx, range, onLine1b, thisYearBooks),
    partIX: await partIXOf(ctx, range, thisYearPl.expenses),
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
    ...(r.formLinesNote ? [['formLinesNote', r.formLinesNote]] : []),
    ...(r.notCovered ? [['notCovered', r.notCovered]] : []),
    ...(r.foundationSource
      ? [
          ['foundationSource', r.foundationSource.source],
          ['foundationCheckedOn', r.foundationSource.checkedOn],
        ]
      : []),
    ...r.assumes.map((a) => ['assumes', a]),
  ];
  const nums = (xs: { accountNumber: string | null; account: string }[]) =>
    xs.map((a) => a.accountNumber ?? a.account).join('; ');
  return `${[
    csvLine(['key', 'value', 'source', 'note']),
    ...rows.map((x) => csvLine(x)),
    csvLine(['part', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.partVIII.lines.map((l) =>
      csvLine([
        'VIII',
        l.line,
        l.label,
        l.none ? '' : l.amount,
        nums(l.accounts),
        l.none ?? l.note ?? '',
      ])
    ),
    csvLine([
      'part',
      'line',
      'label',
      'total',
      'program',
      'management',
      'fundraising',
      'accounts',
    ]),
    ...r.partIX.lines.map((l) =>
      csvLine([
        'IX',
        l.line,
        l.label,
        l.total,
        l.program,
        l.management,
        l.fundraising,
        nums(l.accounts),
      ])
    ),
    ...r.partVIII.unmapped.map((u) =>
      csvLine(['unmapped', 'VIII', u.accountNumber ?? '', u.account])
    ),
    ...r.partIX.notInPartIX.map((u) =>
      csvLine([
        'notInPartIX',
        u.accountNumber ?? '',
        u.account,
        u.amount,
        '',
        u.why,
      ])
    ),
  ].join('\n')}\n`;
}

export const getForm990Summary: ReadTool = {
  name: 'get_form_990_summary',
  kind: 'read',
  description: `United States nonprofits (#94, preview): which Form 990 return the organization files for a fiscal year, and why. Only for a company set up with the US nonprofit chart (reportingPack "us-nonprofit"; BUSINESS_RULE_VIOLATION, details.reason FORM_990_NOT_A_NONPROFIT, otherwise). \`grossReceipts\`: the year's income, every income account, closing entries left out (the books net no cost into income, so nothing is subtracted). \`normally\`: the "normally $50,000 or less" test, by the organization's age from \`firstTaxYear\`: its first year alone (75,000), its first two years averaged (60,000), or the three years ending with this one averaged (50,000); each year from the books when wholly in them, else from \`statedGrossReceipts\` (refused for a year in the books); a year nobody has is listed in \`missing\`, never taken as zero, and \`fromKnownYearsOnly\` says what the years it has would give, labelled as not the test. This year, when not wholly in the books nor stated, is a floor (source "books-floor"): if the years with it are already over the limit, the test is decided over (\`onFloor\`), so not 990-N. In the third tax year, unless \`firstTaxYearShort\` is false, the two-year rule is run too (\`ageQuestion\`): Appendix B goes by age and doesn't say on which date it counts, so when the rules differ the answer is "undetermined", the preparer's question, with both results. \`totalAssets\` at the year's end. \`returnType\`: "990" when gross receipts reach 200,000; else "990-N" when normally within the limit, whatever the assets (at total assets of 500,000 or more \`mayInstead\` is only "990"); else "990" at total assets of 500,000 or more, "990-EZ" under (on a floor: while the whole year stays under 200,000); "undetermined" when the test lacks a year or firstTaxYear, or its rule is the preparer's question; with \`reasons\`, \`mayInstead\` (a bigger return it may file), \`assumes\` (not a private foundation, a supporting organization, a church) and the dated \`threshold\` row used (\`thresholds\`: the whole table, with source and checkedOn). #105-1: for a year the company is a private foundation (organizationType "private-foundation" on the year's first and last days), \`returnType\` is "990-PF" whatever its size (\`privateFoundation\` true, \`threshold\` null, \`foundationSource\`), \`formLinesNote\` says the Form 990 lines are kept for reference, and \`notCovered\` names the foundations Pacioli doesn't cover; a year that is a foundation's on one of those days only is "undetermined". Amounts are decimal strings in dollars. \`partVIII\`: Part VIII (Statement of Revenue, column A) by line, from the form US-990-PVIII by account number (4320 on 1c, 4140 on 1e, 4130 also on the 1g memo, 4210/4220 on 2, 43xx but 4320/4340 on 8a with 81xx–83xx on 8b, 4340 on 9a with 84xx on 9b, 49xx on 3 and 11), each line with its accounts, \`none\` with why for a line the pack can't fill, \`unmapped\` income accounts, and \`check\` (line GR = 12 + 8b + 9b against grossReceipts). Membership dues (4220) are on line 2; \`duesOnLine1b\` names accounts whose dues are contributions, for line 1b. \`partIX\`: Part IX by line with columns total, program (5xxx), management (6xxx) and fundraising (7xxx), \`unmappedToLine\` (on 24e), \`notInPartIX\` (event, gaming and stock costs, exchange differences, with where they go) and \`check\` against the year's expenses; \`requiredFor: ["990"]\`. ${FORM_990_PREVIEW_NOTE} format "csv": the summary as key,value rows, the preview line first, then Part VIII and Part IX rows.`,
  input: summaryInput,
  async run(ctx, args: SummaryInput) {
    const r = await form990Summary(ctx, args);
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
