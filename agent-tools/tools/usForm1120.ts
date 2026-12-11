/**
 * Pacioli (#102 part 1, preview; core2 r138, plan
 * team/core-dev-2/plan-102-form1120.md): `get_form_1120_summary`, a US C
 * corporation's tax year on Form 1120's page 1, Schedule L and Schedule
 * M-2, with which schedules are required; and
 * `set_account_form_1120_line`, the company's own line for an account.
 *
 * - Only a US company of type "c-corp" on the tax year's last day (#98),
 *   and only a tax year in the dated table (regional/forms/usForm1120.ts).
 *   The tax year is the company's fiscal year that begins in it, as stated
 *   (forms/fiscalYear.ts).
 * - Page 1: each income and expense account on the line the company set
 *   (`Account.form1120Line`, a group's for its sub-accounts), else its
 *   default (regional/forms/usCorpLines.ts); else listed unmapped, never
 *   guessed. Federal income tax, fines and penalties, entertainment and the
 *   books' gain or loss on an asset sale are outside page 1, each with its
 *   why. Meals on line 26 at the year's share. Line 28 is tied to the
 *   books' net income, each difference named; lines 29a onward are the
 *   preparer's, never computed (no tax figure: lead decision 2).
 * - Schedule L: the balance sheet at the year's start and end, per books
 *   (`Account.scheduleLLine`, shared with Form 1120-S, else defaults).
 * - Schedule M-2: retained earnings from L line 25 at the start to the end,
 *   tied to L line 25 at the end.
 *
 * A preview: every answer and the CSV say to check it with a US preparer.
 * Reads only; the write tool changes one setting and posts nothing.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  companyCountryCode,
  organizationTypeOn,
  storedOrganizationType,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import {
  CorpKey,
  L_CONTRA_KEYS,
  L_UNPLACED,
  LKey,
  PlacedBy,
  rootOfCorpKey,
  sideOfLKey,
  smallCorporationTest,
  SmallCorporationAnswer,
} from 'regional/forms/usCorpLines';
import {
  ESTIMATED_TAX_FIELD,
  ESTIMATED_TAX_SOURCE,
  ESTIMATED_TAX_WORDS,
  form1120Year,
  Form1120Year,
  FORM_1120_LINE_VALUES,
  FORM_1120_PREVIEW_NOTE,
  FORM_1120_YEARS,
  fromCents,
  installmentDues,
  keyOfLine,
  limitOf,
  lKeyOfLine,
  MEALS,
  NOT_ESTIMATED_TAX_WORDS,
  OUTSIDE,
  OUTSIDE_WHY,
  SCHEDULE_L_LINE_VALUES,
  unmappedWhy,
  toCents,
} from 'regional/forms/usForm1120';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { AgentToolError, fieldError } from '../errors';
import { usLegalHolidays } from 'models/payroll/us/rates';
import { fiscalYearOf } from '../forms/fiscalYear';
import {
  CorpChart,
  corpChart,
  DISTRIBUTIONS_PAYABLE_WORDS,
  carriedBeyond,
  equityMovements,
  openingEntryRowsOn,
  paidFromOpening,
  placeAccount,
  placeLAccount,
  scheduleLBalances,
} from '../forms/usLines';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { findChartAccount } from './chart';
import { deductibleMeals } from 'regional/forms/usScheduleC';
import {
  BookTaxItem,
  BookTaxKey,
  bookDepreciationOf,
  bookTaxItems,
  placedPLRows,
} from '../forms/usBookTax';
import { csvLine } from './vnReports';
import { formatOwnerAmount } from 'regional/forms/us990';

const ACCOUNT = ModelNameEnum.Account;
const PAGE1_FIELD = 'form1120Line';
const L_FIELD = 'scheduleLLine';
const C_CORP = 'c-corp';

/* ------------------------------------------------------------------ */
/* The gate and the year                                               */
/* ------------------------------------------------------------------ */

async function assertCCorp(fyo: Fyo, onDay?: string) {
  const country = await companyCountryCode(fyo);
  const type = onDay
    ? await organizationTypeOn(fyo, onDay)
    : await storedOrganizationType(fyo);
  if (country === 'us' && type === C_CORP) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `The Form 1120 summary is for a US C corporation (organization type "${C_CORP}")${
      onDay ? ` on the tax year's last day, ${onDay}` : ''
    }; this company is ${
      country === 'us'
        ? `of type ${type ? `"${type}"` : 'none'}`
        : 'not a US company'
    }.${
      country === 'us'
        ? ' An S corporation files Form 1120-S, a sole proprietor Schedule C.'
        : ''
    }`,
    {
      reason: 'FORM_1120_NOT_A_C_CORPORATION',
      organizationType: type,
      countryCode: country,
      // core2 r148 (ui-dev, Product/UX words-r159 S3-1): the day the type
      // was read on, when the gate runs for a tax year.
      ...(onDay ? { onDay } : {}),
    }
  );
}

function tableOf(value: string): Form1120Year {
  const y = form1120Year(Number(value));
  if (y) return y;
  const years = FORM_1120_YEARS.map((x) => x.year);
  const latest = Math.max(...years);
  throw fieldError(
    'taxYear',
    Number(value) > latest
      ? `The IRS hasn't published the ${value} Form 1120 yet; Pacioli will add it when it does.`
      : `Pacioli has Form 1120 for ${years.join(
          ', '
        )} only (the form's lines and rules come from that year's IRS form and instructions); ${value} isn't in its table, so there is no summary for it.`,
    'VALIDATION_ERROR',
    { years: years.map(String) }
  );
}

/**
 * The company's fiscal year that begins in the tax year [I-1120 Period
 * Covered]: the one holding its 31 December, if it starts in that year.
 */
async function taxYearSpan(fyo: Fyo, year: number) {
  const fy = await fiscalYearOf(fyo, `${year}-12-31`);
  if (fy.start.slice(0, 4) !== String(year))
    throw fieldError(
      'taxYear',
      `No fiscal year of this company begins in ${year}: the one holding ${year}-12-31 runs ${fy.start} to ${fy.end}. A Form 1120 for ${year} covers the calendar year or a fiscal year that begins in ${year}.`
    );
  return fy;
}

/* ------------------------------------------------------------------ */
/* The summary                                                         */
/* ------------------------------------------------------------------ */

/** core2 r140 (agreed with tools-dev): dollars, 0 or more, cents at most. */
export const TAX_DEPRECIATION_PATTERN = /^\d+(\.\d{1,2})?$/;

const summaryInput = s.object({
  taxYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'a tax year, e.g. 2025',
    description:
      'The tax year: the calendar year, or the fiscal year that begins in it (the 2025 return covers a fiscal year that begins in 2025). Only a year in the dated table (2025).',
  }),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": the summary for a preparer in `csv`, the preview line first.'
    )
  ),
  taxDepreciation: s.optional(
    s.string({
      pattern: TAX_DEPRECIATION_PATTERN,
      patternHint: 'the year’s tax depreciation in dollars, e.g. 7000.00',
      description:
        'Optional (core2 r140, shared with Form 1120-S): the year’s depreciation deducted on page 1 line 20, in dollars: Form 4562’s, less any on Form 1125-A or elsewhere on the return. Given: line 20 is this figure and Schedule M-1 reconciles the books’ (5a when the books’ is more, 8a when it is less). Not stored. Absent: line 20 is the books’ figure and 5a/8a are the preparer’s.',
    })
  ),
});
type SummaryInput = InferShape<typeof summaryInput.shape>;

type By = PlacedBy;

export interface Form1120Account {
  account: string;
  accountNumber: string | null;
  amount: string;
  by: By;
  from?: string;
}

export interface Form1120LineOut {
  line: string;
  label: string;
  kind: 'account' | 'total' | 'listed';
  /** null: listed, the preparer's. */
  amount: string | null;
  note: string | null;
  accounts: Form1120Account[];
}

export interface ScheduleLOut {
  line: string;
  label: string;
  /** "less" lines: in parentheses in (a)/(c); `net` is (b)/(d). */
  less: boolean;
  beginning: string;
  end: string;
  net: { beginning: string; end: string } | null;
  accounts: {
    account: string;
    accountNumber: string | null;
    beginning: string;
    end: string;
    by: By | 'unmapped' | 'books';
    from?: string;
  }[];
}

export interface Form1120Summary {
  status: 'preview';
  /** false while any account is on no line (line 28 isn't final). */
  complete: boolean;
  statusNote: string;
  taxYear: string;
  fromDate: string;
  toDate: string;
  /** Not 12 months: a short (or long) tax year, the preparer's. */
  months: number;
  currency: string;
  source: { form: string; instructions: string; checkedOn: string };
  /** core2 r140: the tax depreciation given (dollars), or null. */
  taxDepreciation: string | null;
  page1: Form1120LineOut[];
  meals: {
    line: '26';
    total: string;
    percent: number;
    deductible: string;
    notDeductible: string;
    source: string;
  };
  tie: {
    netIncomePerBooks: string;
    line28: string;
    differences: {
      kind: 'outside' | 'meals-not-deductible' | 'unmapped' | 'depreciation';
      account?: string;
      amount: string;
      why: string;
    }[];
    ties: boolean;
    difference: string;
    note: string;
  };
  outside: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    by: By;
    why: string;
  }[];
  unmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    /** core2 r139c: why it's on no line, and the choice when it's a federal tax that doesn't say which. */
    why: string;
  }[];
  scheduleL: {
    lines: ScheduleLOut[];
    unmapped: {
      account: string;
      accountNumber: string | null;
      rootType: string;
      line: string;
      beginning: string;
      end: string;
    }[];
    tie: {
      totalAssets: { beginning: string; end: string };
      line15: { beginning: string; end: string };
      line28: { beginning: string; end: string };
      ties: boolean;
      note: string;
    };
  };
  /**
   * core2 r139 (#102 part 2): Schedule M-1 from the books' book-to-tax
   * items (agent-tools/forms/usBookTax.ts), line 10 tied to page 1 line
   * 28. Listed lines are the preparer's (amount null; counted as 0).
   */
  scheduleM1: {
    /** As schedules.M1. */
    state: 'required' | 'notRequired' | 'M3Instead';
    note: string;
    lines: {
      line: string;
      label: string;
      kind: 'account' | 'total' | 'listed';
      amount: string | null;
      note: string | null;
    }[];
    items: {
      line: '2' | '5' | '5a' | '5c' | '7' | '8a';
      key: BookTaxKey;
      amount: string;
      accounts: BookTaxItem['accounts'];
      rule: string;
    }[];
    tie: {
      line10: string;
      line28: string;
      ties: boolean;
      difference: string;
      note: string;
    };
  };
  /**
   * core2 r139 (#102 part 2, plan §6): the year's federal income tax
   * payments, for Schedule J line 14, each with the installment it falls
   * in. Never guessed: with no account, none.
   */
  estimatedTax: {
    accounts: {
      account: string;
      accountNumber: string | null;
      by: 'company' | 'name';
    }[];
    payments: {
      date: string;
      account: string;
      amount: string;
      referenceType: string;
      referenceName: string;
      /** 1–4: the first installment due on or after it; null: after the 4th. */
      installment: number | null;
    }[];
    /** printed: the 15th; due: moved past a weekend or legal holiday. */
    installments: {
      installment: number;
      printed: string;
      due: string;
      paid: string;
    }[];
    total: string;
    line: 'Schedule J, line 14';
    /**
     * core2 r139d (verifier-2 r139 S2-1): on a payable, what paid down its
     * balance at the year's start (an earlier year's tax): not line 14.
     */
    earlierYear: {
      payments: {
        date: string;
        account: string;
        amount: string;
        referenceType: string;
        referenceName: string;
      }[];
      total: string;
    };
    /** Federal income tax paid out of cash or bank straight to the expense. */
    paidToExpense: {
      account: string;
      amount: string;
      references: string[];
      /** core2 r140 (Product/UX r139d S4 1): each payment, dated. */
      payments: { date: string; amount: string; referenceName: string }[];
      /**
       * core2 r151 (ui-dev, Product/UX r159 S4-1): the account's sentence,
       * here once (no longer repeated in \`estimatedTax.note\`).
       */
      note: string;
    }[];
    note: string;
    source: string;
  };
  scheduleM2: {
    lines: {
      line: string;
      label: string;
      amount: string | null;
      /** core2 r155: on line 1 when it carries last year's line 8 (Product/UX's (a)). */
      note?: string;
    }[];
    items: {
      line: '3' | '5a' | '5b' | '5c' | '6';
      date: string;
      account: string;
      amount: string;
      party: string | null;
      referenceType: string;
      referenceName: string;
      /** The other side's accounts (Product/UX r138c S4). */
      against: string[];
      /** The journal entry's remark, if any. */
      remark: string | null;
      note: string | null;
      /**
       * core2 r153: false on a declaration paid and counted in an earlier
       * year (listed on that year's line, not counted again here).
       */
      counted?: false;
      /** Through a payable: what settled it (C, r139). */
      settledBy?: { cash: string; property: string; open: string };
    }[];
    tie: {
      line8: string;
      scheduleL25: string;
      ties: boolean;
      difference: string;
      note: string;
      /**
       * core2 r156 (Product/UX's r155 S4, for the owner's page): the
       * note's sentences after its opener ([] when nothing is named).
       */
      reasons: string[];
    };
    /**
     * core2 r139d: dividends owed at the year's start (declared before it)
     * and paid in it. Not this year's lines: the book M-2 counts a
     * dividend when declared. Listed, with what paid them.
     */
    paidFromLastYear: {
      payments: {
        date: string;
        account: string;
        party: string | null;
        amount: string;
        kind: 'cash' | 'property';
        referenceType: string;
        referenceName: string;
      }[];
      total: string;
      note: string | null;
    };
  };
  schedules: {
    smallCorporation: SmallCorporationAnswer & { question13: boolean };
    L: 'required' | 'notRequired';
    M1: 'required' | 'notRequired' | 'M3Instead';
    M2: 'required' | 'notRequired';
    M3: 'required' | 'notRequired';
    /** Schedule K question 13's ask when it's Yes: from M-2 5a and 5c. */
    distributions: { cash: string; property: string } | null;
    note: string;
    limits: {
      id: string;
      when: string;
      amount: string;
      source: string;
      checkedOn: string;
    }[];
  };
  forThePreparer: {
    item:
      | 'lines-29a-36'
      | 'form-1125-a'
      | 'form-1125-e'
      | 'charitable-limit'
      | 'form-4562'
      | 'meals-exceptions'
      | 'loans-due-within-a-year'
      | 'stock-distributions'
      | 'short-tax-year'
      | 'schedule-j-line-13'
      | 'form-2220'
      | 'distribution-never-declared'
      | 'schedule-m2-line-1';
    line: string;
    amount: string | null;
    note: string;
  }[];
}

const byName = <T extends { account: string }>(xs: T[]) =>
  xs.sort((a, b) => a.account.localeCompare(b.account));

/** The key a company's page-1 value stands for this year. */
const page1KeyOf =
  (y: Form1120Year) =>
  (value: string): CorpKey | 'outside' | undefined =>
    value === OUTSIDE ? 'outside' : keyOfLine(y, value);

export async function form1120Summary(
  ctx: { fyo: Fyo },
  args: SummaryInput
): Promise<Form1120Summary> {
  const fyo = ctx.fyo;
  const table = tableOf(args.taxYear);
  const fy = await taxYearSpan(fyo, table.year);
  const fromDate = fy.start;
  const toDate = fy.end;
  await assertCCorp(fyo, toDate);
  const chart = await corpChart(fyo, [
    PAGE1_FIELD,
    L_FIELD,
    ESTIMATED_TAX_FIELD,
  ]);
  const currency = String(
    (await fyo.getValue('AccountingSettings', 'currency')) ?? 'USD'
  );

  /* ---- page 1 ---- */
  const keyOf = page1KeyOf(table);
  const pl = await placedPLRows(
    fyo,
    chart,
    { fromDate, toDate },
    PAGE1_FIELD,
    keyOf
  );
  const sums = new Map<string, bigint>();
  const accountsOf = new Map<string, Form1120Account[]>();
  const outside: Form1120Summary['outside'] = [];
  const unmapped: Form1120Summary['unmapped'] = [];
  let netIncome = 0n;
  let mealsTotal = 0n;
  for (const r of pl) {
    const natural = r.natural;
    netIncome += r.rootType === 'Income' ? natural : -natural;
    const place = r.place;
    if (!place) {
      unmapped.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        why: unmappedWhy(r.account, r.rootType),
      });
      continue;
    }
    const where =
      place.key === 'outside'
        ? { outside: OUTSIDE_WHY.company }
        : table.places[place.key];
    if ('outside' in where) {
      outside.push({
        account: r.account,
        accountNumber: r.accountNumber,
        rootType: r.rootType,
        amount: fromCents(natural),
        by: place.by,
        why: where.outside,
      });
      continue;
    }
    // Returns and allowances (1b) are an income account's debits.
    const onLine = place.key === 'returnsAllowances' ? -natural : natural;
    if (place.key === 'meals') mealsTotal += onLine;
    sums.set(where.line, (sums.get(where.line) ?? 0n) + onLine);
    accountsOf.set(where.line, [
      ...(accountsOf.get(where.line) ?? []),
      {
        account: r.account,
        accountNumber: r.accountNumber,
        amount: fromCents(onLine),
        by: place.by,
        ...(place.from ? { from: place.from } : {}),
      },
    ]);
  }
  const mealsLimit = limitOf(table, 'meals');
  const mealsPercent = Number(mealsLimit.amount);
  const mealsDeductible = deductibleMeals(mealsTotal, mealsPercent);
  // core2 r140: the tax depreciation given is line 20.
  const taxDep =
    args.taxDepreciation === undefined
      ? undefined
      : toCents(args.taxDepreciation);
  const bookDep = bookDepreciationOf(pl);
  const of = (l: string) =>
    l === '26'
      ? (sums.get('26') ?? 0n) - mealsTotal + mealsDeductible
      : l === '20' && taxDep !== undefined
      ? taxDep
      : sums.get(l) ?? 0n;
  const l1c = of('1a') - of('1b');
  const l3 = l1c - of('2');
  const l11 =
    l3 + ['4', '5', '6', '7', '8', '9', '10'].reduce((t, l) => t + of(l), 0n);
  const l27 = table.page1
    .filter(
      (l) =>
        l.kind === 'account' && Number(l.line) >= 12 && Number(l.line) <= 26
    )
    .reduce((t, l) => t + of(l.line), 0n);
  const l28 = l11 - l27;
  const totals: Record<string, bigint> = {
    '1c': l1c,
    '3': l3,
    '11': l11,
    '27': l27,
    '28': l28,
  };
  const page1: Form1120LineOut[] = table.page1.map((l) => ({
    line: l.line,
    label: l.label,
    kind: l.kind,
    amount:
      l.kind === 'listed'
        ? null
        : fromCents(l.kind === 'total' ? totals[l.line] : of(l.line)),
    note:
      l.kind === 'listed'
        ? 'The preparer’s: never computed by Pacioli.'
        : l.line === '26' && mealsTotal !== 0n
        ? `Includes meals at ${mealsPercent}%: ${formatOwnerAmount(
            mealsDeductible
          )} of ${formatOwnerAmount(mealsTotal)}.`
        : l.line === '20' && taxDep === undefined
        ? bookDep !== 0n
          ? `The books’ depreciation, ${formatOwnerAmount(
              bookDep
            )}. If the tax depreciation (Form 4562) differs, give it, and the difference goes on Schedule M-1.`
          : null
        : l.line === '20' && taxDep !== undefined
        ? bookDep === 0n && taxDep !== 0n
          ? `The books show no depreciation. The tax figure given, ${formatOwnerAmount(
              taxDep
            )}, is all on Schedule M-1, line 8a.`
          : taxDep === bookDep
          ? `The tax figure given (Form 4562): ${formatOwnerAmount(
              taxDep
            )}, the same as the books’.`
          : `The tax figure given (Form 4562): ${formatOwnerAmount(
              taxDep
            )}. The books’ depreciation, ${formatOwnerAmount(
              bookDep
            )}, is reconciled on Schedule M-1, line ${
              bookDep > taxDep ? '5a' : '8a'
            }.`
        : null,
    accounts: byName(accountsOf.get(l.line) ?? []),
  }));

  const differences: Form1120Summary['tie']['differences'] = [];
  for (const o of outside)
    differences.push({
      kind: 'outside',
      account: o.account,
      // An expense outside adds back; income outside takes away.
      amount: fromCents(
        o.rootType === 'Expense' ? toCents(o.amount) : -toCents(o.amount)
      ),
      why: o.why,
    });
  if (mealsTotal !== mealsDeductible)
    differences.push({
      kind: 'meals-not-deductible',
      amount: fromCents(mealsTotal - mealsDeductible),
      why: `the meals not deductible: ${100 - mealsPercent}% (${
        mealsLimit.source
      })`,
    });
  for (const u of unmapped)
    differences.push({
      kind: 'unmapped',
      account: u.account,
      amount: fromCents(
        u.rootType === 'Expense' ? toCents(u.amount) : -toCents(u.amount)
      ),
      why: u.why,
    });
  if (taxDep !== undefined && taxDep !== bookDep)
    differences.push({
      kind: 'depreciation',
      amount: fromCents(bookDep - taxDep),
      why: `the tax depreciation given (Form 4562), ${formatOwnerAmount(
        taxDep
      )}, in place of the books’ ${formatOwnerAmount(bookDep)}`,
    });
  const diffSum = differences.reduce((t, d) => t + toCents(d.amount), 0n);

  /* ---- Schedule M-1 (core2 r139) ---- */
  const bookTax = bookTaxItems(pl, { percent: mealsPercent }, taxDep);
  const m1Line = (b: BookTaxItem): '2' | '5' | '5a' | '5c' | '7' | '8a' =>
    b.side === 'income'
      ? '7'
      : b.side === 'deduction'
      ? '8a'
      : b.key === 'bookDepreciation'
      ? '5a'
      : b.key === 'federalIncomeTax'
      ? '2'
      : b.key === 'mealsNotDeducted' || b.key === 'entertainment'
      ? '5c'
      : '5';
  const m1Items: Form1120Summary['scheduleM1']['items'] = bookTax
    .filter((b) => !b.listed)
    .map((b) => ({
      line: m1Line(b),
      key: b.key,
      amount: b.amount,
      accounts: b.accounts,
      rule: b.rule,
    }));
  const m1Sum = (...lines: string[]) =>
    m1Items
      .filter((i) => lines.includes(i.line))
      .reduce((t, i) => t + toCents(i.amount), 0n);
  const bookDepreciation = bookTax.find((b) => b.key === 'bookDepreciation');
  const m1Amounts: Record<string, bigint> = {
    '1': netIncome,
    '2': m1Sum('2'),
    '5': m1Sum('5', '5a', '5c'),
    '5a': m1Sum('5a'),
    '5c': m1Sum('5c'),
    '7': m1Sum('7'),
    '8': m1Sum('8a'),
    '8a': m1Sum('8a'),
  };
  m1Amounts['6'] = m1Amounts['1'] + m1Amounts['2'] + m1Amounts['5'];
  m1Amounts['9'] = m1Amounts['7'] + m1Amounts['8'];
  m1Amounts['10'] = m1Amounts['6'] - m1Amounts['9'];
  // core2 r140: with the tax depreciation given, 5a, 8a and 8 are figures.
  const given = (line: string) =>
    taxDep !== undefined && ['5a', '8', '8a'].includes(line);
  const depNote = (line: '5a' | '8a') => {
    if (taxDep === undefined) return null;
    const book = formatOwnerAmount(bookDep);
    const tax = formatOwnerAmount(taxDep);
    if (taxDep === bookDep)
      return 'None: the tax figure given equals the books’ depreciation.';
    if (line === '5a')
      return bookDep > taxDep
        ? `The books’ depreciation, ${book}, less the tax figure given, ${tax}.`
        : 'None: the tax figure given is more than the books’ depreciation (line 8a).';
    return taxDep > bookDep
      ? `The tax figure given, ${tax}, less the books’ depreciation, ${book}.`
      : 'None: the tax figure given is less than the books’ depreciation (line 5a).';
  };
  const m1Notes: Record<string, string> = {
    '3': 'The preparer’s: Pacioli doesn’t net capital gains and losses (Schedule D).',
    '4': 'The preparer’s: income taxable this year that the books don’t have.',
    '5a':
      depNote('5a') ??
      (bookDepreciation
        ? `The preparer’s: the books’ depreciation, ${formatOwnerAmount(
            bookDepreciation.amount
          )}, is deducted on page 1 as booked; when the tax figure (Form 4562) is less, the difference goes here.`
        : 'The preparer’s: when the books’ depreciation is more than the tax figure (Form 4562).'),
    '5b': 'The preparer’s: charitable contributions over the year’s limit.',
    '8':
      taxDep !== undefined
        ? 'Line 8a; other deductions the books don’t have (8b among them) are the preparer’s.'
        : 'The preparer’s: deductions the books don’t have.',
    '8a':
      depNote('8a') ??
      (bookDepreciation
        ? `The preparer’s: the books’ depreciation, ${formatOwnerAmount(
            bookDepreciation.amount
          )}, is deducted on page 1 as booked; when the tax figure (Form 4562) is more, the difference goes here.`
        : 'The preparer’s: when the tax depreciation (Form 4562) is more than the books’.'),
    '8b': 'The preparer’s: a carryover of charitable contributions deducted this year.',
  };
  const m1Difference = m1Amounts['10'] - l28;
  const m1Unmapped = unmapped.map((u) => u.account);
  const scheduleM1: Omit<Form1120Summary['scheduleM1'], 'state' | 'note'> = {
    lines: table.m1.map((l) => ({
      line: l.line,
      label: l.label,
      kind: given(l.line) ? ('account' as const) : l.kind,
      amount:
        l.kind === 'listed' && !given(l.line)
          ? null
          : fromCents(m1Amounts[l.line] ?? 0n),
      note: m1Notes[l.line] ?? null,
    })),
    items: m1Items,
    tie: {
      line10: fromCents(m1Amounts['10']),
      line28: fromCents(l28),
      ties: m1Difference === 0n,
      difference: fromCents(m1Difference),
      note:
        m1Difference === 0n
          ? 'Line 10 equals page 1, line 28. The listed lines count as 0 here; the preparer’s figures change both.'
          : `Line 10 is ${formatOwnerAmount(
              m1Difference < 0n ? -m1Difference : m1Difference
            )} ${
              m1Difference < 0n ? 'less' : 'more'
            } than page 1, line 28: accounts on no line (${m1Unmapped.join(
              '; '
            )}) are in the books’ income but not on page 1. Choose their lines.`,
    },
  };

  /* ---- Schedule L ---- */
  const lb = await scheduleLBalances(
    fyo,
    chart,
    { fromDate, toDate },
    L_FIELD,
    lKeyOfLine
  );
  const byKey = new Map<LKey, ScheduleLOut['accounts']>();
  const lUnmapped: Form1120Summary['scheduleL']['unmapped'] = [];
  const keyLine = new Map<LKey, string>();
  for (const l of table.scheduleL)
    for (const k of l.keys ?? []) keyLine.set(k, l.line);
  const natural = (key: LKey, dr: bigint) => {
    const n = sideOfLKey(key) === 'asset' ? dr : -dr;
    return L_CONTRA_KEYS.includes(key) ? -n : n;
  };
  const add = (key: LKey, row: ScheduleLOut['accounts'][number]) =>
    byKey.set(key, [...(byKey.get(key) ?? []), row]);
  for (const a of lb.accounts) {
    const side =
      a.rootType === 'Asset'
        ? 'asset'
        : a.rootType === 'Liability'
        ? 'liability'
        : 'equity';
    const key = a.placement?.key ?? L_UNPLACED[side];
    const row = {
      account: a.account,
      accountNumber: a.accountNumber,
      beginning: fromCents(natural(key, a.beginning)),
      end: fromCents(natural(key, a.end)),
      by: a.placement?.by ?? ('unmapped' as const),
      ...(a.placement?.from ? { from: a.placement.from } : {}),
    };
    add(key, row);
    if (!a.placement)
      lUnmapped.push({
        account: a.account,
        accountNumber: a.accountNumber,
        rootType: a.rootType,
        line: keyLine.get(key) ?? '',
        beginning: row.beginning,
        end: row.end,
      });
  }
  if (lb.profitNotClosed.beginning !== 0n || lb.profitNotClosed.end !== 0n)
    add('retained', {
      account: 'Income and expense not yet closed',
      accountNumber: null,
      beginning: fromCents(-lb.profitNotClosed.beginning),
      end: fromCents(-lb.profitNotClosed.end),
      by: 'books',
    });
  const lineSum = (
    keys: readonly LKey[] | undefined,
    at: 'beginning' | 'end'
  ) =>
    (keys ?? []).reduce(
      (t, k) =>
        t + (byKey.get(k) ?? []).reduce((u, r) => u + toCents(r[at]), 0n),
      0n
    );
  const lValues = new Map<string, { beginning: bigint; end: bigint }>();
  let assets = { beginning: 0n, end: 0n };
  let claims = { beginning: 0n, end: 0n };
  for (const l of table.scheduleL) {
    if (!l.keys) continue;
    const v = {
      beginning: lineSum(l.keys, 'beginning'),
      end: lineSum(l.keys, 'end'),
    };
    lValues.set(l.line, v);
    const sign = l.less ? -1n : 1n;
    const side = sideOfLKey(l.keys[0]);
    const into = side === 'asset' ? assets : claims;
    const next = {
      beginning: into.beginning + sign * v.beginning,
      end: into.end + sign * v.end,
    };
    if (side === 'asset') assets = next;
    else claims = next;
  }
  const lLines: ScheduleLOut[] = [];
  let prev: { beginning: bigint; end: bigint } | null = null;
  for (const l of table.scheduleL) {
    const v = l.total
      ? l.total === 'assets'
        ? assets
        : claims
      : (lValues.get(l.line) as { beginning: bigint; end: bigint });
    lLines.push({
      line: l.line,
      label: l.label,
      less: !!l.less,
      beginning: fromCents(v.beginning),
      end: fromCents(v.end),
      net:
        l.less && prev && l.line !== '27'
          ? {
              beginning: fromCents(prev.beginning - v.beginning),
              end: fromCents(prev.end - v.end),
            }
          : null,
      accounts: byName(l.keys ? l.keys.flatMap((k) => byKey.get(k) ?? []) : []),
    });
    prev = v;
  }
  // The balance sheet's own total assets, from every asset account.
  const totalAssets = lb.accounts
    .filter((a) => a.rootType === 'Asset')
    .reduce(
      (t, a) => ({ beginning: t.beginning + a.beginning, end: t.end + a.end }),
      { beginning: 0n, end: 0n }
    );
  const lTies =
    totalAssets.beginning === assets.beginning &&
    totalAssets.end === assets.end &&
    assets.beginning === claims.beginning &&
    assets.end === claims.end;

  /* ---- Schedule M-2 ---- */
  // Every equity account on line 25, with or without a balance at either
  // end (a dividend declared and paid in the year still moves).
  const retainedAccounts = [...chart.values()]
    .filter(
      (r) =>
        !r.isGroup &&
        r.rootType === 'Equity' &&
        placeLAccount(chart, r.name, L_FIELD, lKeyOfLine)?.key === 'retained'
    )
    .map((r) => r.name);
  // The company's own Schedule L lines tell capital stock (a stock
  // dividend, 5b) from other equity such as an appropriation (6).
  const moves = await equityMovements(
    fyo,
    chart,
    retainedAccounts,
    { fromDate, toDate },
    (name) => placeLAccount(chart, name, L_FIELD, lKeyOfLine)?.key
  );
  const fromLastYear = await paidFromOpening(fyo, chart, retainedAccounts, {
    fromDate,
    toDate,
  });
  const fromLastYearTotal = fromLastYear.reduce(
    (t, p) => t + toCents(p.amount),
    0n
  );
  const items: Form1120Summary['scheduleM2']['items'] = [];
  const m2 = new Map<string, bigint>();
  // Product/UX r138c S4: each item names its entry's remark.
  const jeNames = [
    ...new Set(
      moves
        .filter((m) => m.referenceType === ModelNameEnum.JournalEntry)
        .map((m) => m.referenceName)
    ),
  ];
  const remarks = new Map(
    jeNames.length
      ? (
          (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
            fields: ['name', 'userRemark'],
            filters: { name: ['in', jeNames] },
          })) as Record<string, unknown>[]
        ).map((j) => [String(j.name), (j.userRemark as string) || null])
      : []
  );
  // core2 r152 (Product/UX's answer to r152, (C)): a C corporation keeps
  // no shareholder register, so a payment beyond on a dividends payable
  // counts whoever it names; to a party nothing was ever declared to (in
  // any year), the item says so for the preparer, naming a supplier or a
  // customer in these books first.
  const neverDeclared = new Map<string, boolean>();
  const declaredToNever = async (party: string) => {
    const had = neverDeclared.get(party);
    if (had !== undefined) return had;
    const payables = [...chart.values()]
      .filter(
        (a) =>
          a.rootType === 'Liability' && DISTRIBUTIONS_PAYABLE_WORDS.test(a.name)
      )
      .map((a) => a.name);
    const credits = payables.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['referenceName', 'credit', 'debit'],
          filters: {
            reverted: false,
            party,
            account: ['in', payables],
          } as never,
        })) as Record<string, unknown>[])
      : [];
    const refs = [
      ...new Set(
        credits
          .filter(
            (r) =>
              toCents(fyo.pesa(String(r.credit ?? 0)).round(2)) >
              toCents(fyo.pesa(String(r.debit ?? 0)).round(2))
          )
          .map((r) => String(r.referenceName))
      ),
    ];
    const sides = refs.length
      ? ((await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
          fields: ['account'],
          filters: { reverted: false, referenceName: ['in', refs] } as never,
        })) as Record<string, unknown>[])
      : [];
    const never = !sides.some(
      (o) => chart.get(String(o.account))?.rootType === 'Equity'
    );
    neverDeclared.set(party, never);
    return never;
  };
  const tradeWords = async (party: string) => {
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['role'],
      filters: { name: party },
    })) as Record<string, unknown>[];
    // core2 r157 (Product/UX on tools r165, verifier-2's r164 S4-2; one
    // rule with the Form 1120-S): a submitted, uncancelled invoice dated
    // in the tax year, or one of any earlier date still open at the
    // year's end (the party's trade account still owing that way then).
    const invoiced = async (
      schema: string,
      owing: 'Payable' | 'Receivable'
    ) => {
      const dates = (
        (await fyo.db.getAllRaw(schema, {
          fields: ['date'],
          filters: { party, submitted: true, cancelled: false } as never,
        })) as Record<string, unknown>[]
      ).map((r) => new Date(String(r.date)).toISOString().slice(0, 10));
      if (dates.some((d) => d >= fromDate && d <= toDate)) return true;
      if (!dates.some((d) => d < fromDate)) return false;
      const trade = [...chart.values()]
        .filter((x) => x.accountType === owing)
        .map((x) => x.name);
      if (!trade.length) return false;
      let open = 0n;
      for (const r of (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        {
          fields: ['date', 'debit', 'credit'],
          filters: { reverted: false, party, account: ['in', trade] },
        }
      )) as Record<string, unknown>[]) {
        if (new Date(String(r.date)).toISOString().slice(0, 10) > toDate)
          continue;
        const d = toCents(fyo.pesa(String(r.debit ?? 0)).round(2));
        const c = toCents(fyo.pesa(String(r.credit ?? 0)).round(2));
        open += owing === 'Payable' ? c - d : d - c;
      }
      return open > 0n;
    };
    const supplier =
      row?.role === 'Supplier' ||
      (await invoiced(ModelNameEnum.PurchaseInvoice, 'Payable'));
    const customer =
      row?.role === 'Customer' ||
      (await invoiced(ModelNameEnum.SalesInvoice, 'Receivable'));
    return supplier && customer
      ? ', a supplier and a customer in these books,'
      : supplier
      ? ', a supplier in these books,'
      : customer
      ? ', a customer in these books,'
      : '';
  };
  const neverDeclaredItems: Form1120Summary['forThePreparer'] = [];
  const lineWords = (ls: string[]) =>
    ls.length === 1
      ? `line ${ls[0]}`
      : `lines ${ls.slice(0, -1).join(', ')} and ${ls[ls.length - 1]}`;
  const andList = (xs: string[]) =>
    xs.length <= 1
      ? xs.join('')
      : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  /** The tax year (as the company states it) a day falls in. */
  const taxYearOfDay = (d: string) =>
    d.slice(5) >= fromDate.slice(5)
      ? Number(d.slice(0, 4))
      : Number(d.slice(0, 4)) - 1;
  let earlierTotal = 0n;
  const earlierRefs: string[] = [];
  let beyondTotal = 0n;
  const beyondRefs: string[] = [];
  const beyondLines: string[] = [];
  const earlierYears = new Set<number>();
  const earlierDates = new Set<string>();
  /**
   * core2 r155 (Product/UX's (a)): what was paid beyond what was declared
   * before the year and counted in an earlier year's line 5a or 5c, still
   * a debit at the year's start (line 1 carries it) and at its end.
   */
  const dayAfter = (d: string) => {
    const x = new Date(`${d}T00:00:00.000Z`);
    x.setUTCDate(x.getUTCDate() + 1);
    return x.toISOString().slice(0, 10);
  };
  const carriedIn = await carriedBeyond(fyo, chart, fromDate);
  // core2 r156 (Product/UX's r155 S3-1): what is still carried at the
  // year's end is what the year's declarations left of the payments
  // carried in (they settle the newest first, as the items say), as far
  // as the party is still in debit for them at the end (a return cancels
  // the oldest first, r149).
  const taken = new Map<string, bigint>();
  for (const m of moves)
    if (m.kind === 'earlier')
      for (const e of m.countedEarlier ?? []) {
        const k = `${m.party ?? ''}|${e.referenceName}`;
        taken.set(k, (taken.get(k) ?? 0n) + toCents(e.amount));
      }
  const endDebit = new Map<string, bigint>();
  for (const c of await carriedBeyond(fyo, chart, dayAfter(toDate)))
    if (c.date < fromDate)
      endDebit.set(
        `${c.account}|${c.party}`,
        (endDebit.get(`${c.account}|${c.party}`) ?? 0n) + c.amount
      );
  // core2 r157 (verifier-2's r155 S3-1, Product/UX's answer): money a
  // party paid back in the year on a payable named for distributions (a
  // credit naming them in an entry that brings in cash and touches no
  // equity) returns what was carried in for them, after the year's
  // declarations took theirs, oldest first, at most what is carried (more
  // is a credit owed back to them, not line 3). It goes on line 3.
  const dayOf = (v: unknown) => new Date(String(v)).toISOString().slice(0, 10);
  const centsOf = (v: unknown) => toCents(fyo.pesa(String(v ?? 0)).round(2));
  const returnsOf = new Map<
    string,
    { date: string; referenceName: string; amount: bigint }[]
  >();
  for (const key of new Set(carriedIn.map((c) => `${c.account}|${c.party}`))) {
    const [account, party] = key.split('|');
    const net = new Map<string, { date: string; amount: bigint }>();
    for (const r of (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['date', 'debit', 'credit', 'referenceName'],
        filters: { reverted: false, account, party, date: ['>=', fromDate] },
        orderBy: ['date', 'created'],
        order: 'asc',
      }
    )) as Record<string, unknown>[]) {
      const d = dayOf(r.date);
      if (d > toDate) continue;
      const ref = String(r.referenceName);
      const had = net.get(ref) ?? { date: d, amount: 0n };
      had.amount += centsOf(r.credit) - centsOf(r.debit);
      net.set(ref, had);
    }
    const found: { date: string; referenceName: string; amount: bigint }[] = [];
    for (const [ref, { date, amount }] of net) {
      if (amount <= 0n) continue;
      const rows = (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        {
          fields: ['account', 'debit', 'credit'],
          filters: { reverted: false, referenceName: ref },
        }
      )) as Record<string, unknown>[];
      const equity = rows.some(
        (o) => chart.get(String(o.account))?.rootType === 'Equity'
      );
      const cashIn = rows.some(
        (o) =>
          centsOf(o.debit) > centsOf(o.credit) &&
          ['Cash', 'Bank', 'Receivable'].includes(
            chart.get(String(o.account))?.accountType ?? ''
          )
      );
      if (!equity && cashIn) found.push({ date, referenceName: ref, amount });
    }
    if (found.length) returnsOf.set(key, found);
  }
  const returned: {
    account: string;
    party: string;
    date: string;
    referenceName: string;
    amount: bigint;
    of: typeof carriedIn;
  }[] = [];
  const stillOut: typeof carriedIn = [];
  for (const key of new Set(carriedIn.map((c) => `${c.account}|${c.party}`))) {
    const left = carriedIn
      .filter((c) => `${c.account}|${c.party}` === key)
      .map((c) => {
        const k = `${c.party}|${c.referenceName}`;
        const x = taken.get(k) ?? 0n;
        const t = x < c.amount ? x : c.amount;
        taken.set(k, x - t);
        return { ...c, amount: c.amount - t };
      })
      .filter((c) => c.amount > 0n);
    // core2 r157: then the year's returns, each from the oldest left.
    for (const r of returnsOf.get(key) ?? []) {
      let want = r.amount;
      const of: typeof carriedIn = [];
      for (let i = left.length - 1; i >= 0 && want > 0n; i--) {
        if (left[i].amount <= 0n) continue;
        const t = left[i].amount < want ? left[i].amount : want;
        of.push({ ...left[i], amount: t });
        left[i] = { ...left[i], amount: left[i].amount - t };
        want -= t;
      }
      const got = r.amount - want;
      if (got > 0n) {
        const [account, party] = key.split('|');
        returned.push({ account, party, ...r, amount: got, of });
      }
    }
    // newest first: trim the oldest (the list's end) down to the end debit.
    let over =
      left.reduce((t, c) => t + c.amount, 0n) - (endDebit.get(key) ?? 0n);
    for (let i = left.length - 1; i >= 0 && over > 0n; i--) {
      const t = left[i].amount < over ? left[i].amount : over;
      left[i] = { ...left[i], amount: left[i].amount - t };
      over -= t;
    }
    stillOut.push(...left.filter((c) => c.amount > 0n));
  }
  const sumOf = (cs: { amount: bigint }[]) =>
    cs.reduce((t, c) => t + c.amount, 0n);
  /** "1,000.00 paid in 2025 beyond what was declared (JV-…) was counted in 2025's line 5a" */
  const paidEarlierWords = (cs: typeof carriedIn) => {
    const byDate = [...cs].sort((a, b) => a.date.localeCompare(b.date));
    const years = [...new Set(byDate.map((c) => taxYearOfDay(c.date)))];
    const refs = [...new Set(byDate.map((c) => c.referenceName))];
    const lines = [
      ...new Set(byDate.map((c) => (c.kind === 'property' ? '5c' : '5a'))),
    ].sort();
    return `${formatOwnerAmount(fromCents(sumOf(cs)))} paid in ${andList(
      years.map(String)
    )} beyond what was declared (${andList(refs)}) was counted in ${andList(
      years.map((y) => `${y}'s`)
    )} ${lineWords(lines)}`;
  };
  const earlierLines = new Set<string>();
  /**
   * core2 r153 (Product/UX's r150 S3 and answer (A)): the parts of line 8's
   * difference from Schedule L line 25 the return counts in another year
   * than the books; "Line 8 is … less/more" only when they are all of it.
   */
  // core2 r157: each return on line 3, with Product/UX's words.
  for (const r of returned) {
    const from = carriedIn.filter(
      (c) =>
        c.account === r.account &&
        c.party === r.party &&
        r.of.some((o) => o.referenceName === c.referenceName)
    );
    const byDate = [...from].sort((a, b) => a.date.localeCompare(b.date));
    const years = [...new Set(byDate.map((c) => taxYearOfDay(c.date)))];
    const lines = [
      ...new Set(byDate.map((c) => (c.kind === 'property' ? '5c' : '5a'))),
    ].sort();
    const note = `${formatOwnerAmount(
      fromCents(r.amount)
    )} of the ${formatOwnerAmount(fromCents(sumOf(from)))} paid in ${andList(
      years.map(String)
    )} beyond what was declared (${andList([
      ...new Set(byDate.map((c) => c.referenceName)),
    ])}) was returned on ${r.date} (${r.referenceName}). ${andList(
      years.map((y) => `${y}'s`)
    )} ${lineWords(
      lines
    )} counted it as a dividend, so it's added back here; the books' retained earnings never fell. How the repayment is treated for the shareholder is the preparer's.`;
    m2.set('3', (m2.get('3') ?? 0n) + r.amount);
    items.push({
      line: '3',
      date: r.date,
      account: r.account,
      amount: fromCents(r.amount),
      party: r.party,
      referenceType: ModelNameEnum.JournalEntry,
      referenceName: r.referenceName,
      against: [],
      remark: remarks.get(r.referenceName) ?? null,
      note,
    });
  }
  const returnedTotal = sumOf(returned);
  const tieWords = (difference: bigint) => {
    const less = [
      beyondTotal
        ? `${formatOwnerAmount(
            fromCents(beyondTotal)
          )} paid from dividends payables beyond what was declared (${andList(
            beyondRefs
          )}) is counted in ${lineWords(
            [...new Set(beyondLines)].sort()
          )}; the books' retained earnings fall only when it's declared.`
        : '',
      // core2 r155: carried in line 1 and still not declared at the end.
      stillOut.length
        ? `${paidEarlierWords(
            stillOut
          )}; the books' retained earnings fall only when it's declared.`
        : '',
    ].filter(Boolean);
    // core2 r155 (Product/UX's (a), condition 3): what line 1 carried and
    // this year declared closes here: no difference, said once.
    // core2 r157 (Product/UX): a return closes like a declaration; both
    // in one year, one sentence naming both.
    const declaredPart = `declared on ${andList(
      [...earlierDates].sort()
    )} (${andList(earlierRefs)}) and isn't counted again in ${lineWords(
      [...earlierLines].sort()
    )}`;
    const returnedPart = `returned on ${andList(
      [...new Set(returned.map((r) => r.date))].sort()
    )} (${andList([
      ...new Set(returned.map((r) => r.referenceName)),
    ])}) and is added back on line 3`;
    const closes =
      earlierTotal && returnedTotal
        ? `The ${formatOwnerAmount(
            fromCents(earlierTotal + returnedTotal)
          )} carried in line 1 closes here: ${formatOwnerAmount(
            fromCents(earlierTotal)
          )} was ${declaredPart}, and ${formatOwnerAmount(
            fromCents(returnedTotal)
          )} was ${returnedPart}.`
        : earlierTotal
        ? `The ${formatOwnerAmount(
            fromCents(earlierTotal)
          )} carried in line 1 closes here: it was ${declaredPart}.`
        : returnedTotal
        ? `The ${formatOwnerAmount(
            fromCents(returnedTotal)
          )} carried in line 1 closes here: it was ${returnedPart}.`
        : '';
    const net = -(beyondTotal + sumOf(stillOut));
    const whole = net === difference;
    const lead = !less.length
      ? ''
      : whole
      ? `Line 8 is ${formatOwnerAmount(
          fromCents(-net)
        )} less than Schedule L line 25: ${less.join(' ')}`
      : `Part of it: ${less.join(' ')}`;
    return {
      named: less.length > 0,
      note: [lead, closes].filter(Boolean),
      // core2 r157 (Product/UX's r156 S4): the page shows the difference
      // itself, so the reasons give the cause without "Line 8 is X less
      // than Schedule L line 25:" ("Part of it:" stays).
      reasons: [...(less.length && whole ? less : [lead]), closes].filter(
        Boolean
      ),
    };
  };
  for (const m of moves) {
    if (m.kind === 'internal') continue;
    if (m.kind === 'earlier') {
      // core2 r153 (Product/UX's answer (A)): declared now, paid and
      // counted in an earlier year: listed, not counted again.
      const ce = m.countedEarlier ?? [];
      const lines = [
        ...new Set(ce.map((e) => (e.kind === 'property' ? '5c' : '5a'))),
      ].sort();
      const years = [...new Set(ce.map((e) => taxYearOfDay(e.date)))].sort();
      earlierTotal += toCents(m.amount);
      if (!earlierRefs.includes(m.referenceName))
        earlierRefs.push(m.referenceName);
      earlierDates.add(m.date);
      for (const y of years) earlierYears.add(y);
      for (const l of lines.length ? lines : ['5a']) earlierLines.add(l);
      items.push({
        line: (lines[0] ?? '5a') as '5a' | '5c',
        date: m.date,
        account: m.account,
        amount: m.amount,
        party: m.party,
        referenceType: m.referenceType,
        referenceName: m.referenceName,
        against: m.against,
        remark: remarks.get(m.referenceName) ?? null,
        note: `${m.party ? `${m.party}: ` : ''}${formatOwnerAmount(
          m.amount
        )} declared ${m.date} was paid on ${andList(
          // core2 r154 (verifier-2 r153 S4): oldest first.
          [...new Set(ce.map((e) => e.date))].sort()
        )} and counted in ${andList(years.map((y) => `${y}'s`))} ${lineWords(
          lines.length ? lines : ['5a']
        )}: not counted again.`,
        counted: false,
      });
      continue;
    }
    const line =
      m.side === 'credit'
        ? '3'
        : m.kind === 'cash'
        ? '5a'
        : m.kind === 'stock'
        ? '5b'
        : m.kind === 'property'
        ? '5c'
        : '6';
    m2.set(line, (m2.get(line) ?? 0n) + toCents(m.amount));
    items.push({
      line,
      date: m.date,
      account: m.account,
      amount: m.amount,
      party: m.party,
      referenceType: m.referenceType,
      referenceName: m.referenceName,
      against: m.against,
      remark: remarks.get(m.referenceName) ?? null,
      // verifier-2 r138 S4-2: money or property coming back in.
      note:
        line === '3' && (m.kind === 'cash' || m.kind === 'property')
          ? 'Other increase: cash or property back into retained earnings, such as a distribution returned or reversed. A preparer may net a reversal against line 5 instead.'
          : null,
      ...(m.settledBy ? { settledBy: m.settledBy } : {}),
    });
    if (m.paidBeyond) {
      beyondTotal += toCents(m.amount);
      if (!beyondRefs.includes(m.referenceName))
        beyondRefs.push(m.referenceName);
      beyondLines.push(line);
    }
    if (m.paidBeyond && m.party && (await declaredToNever(m.party))) {
      const note = `${m.party}${await tradeWords(
        m.party
      )} was paid ${formatOwnerAmount(m.amount)} from ${m.against.join(
        '; '
      )} (${m.referenceName}, ${
        m.date
      }), and nothing was ever declared to them. It's counted as a dividend to them (Schedule M-2, line ${line}). If they aren't a shareholder, the entry is moved to the right account and this changes.`;
      items[items.length - 1].note = note;
      neverDeclaredItems.push({
        item: 'distribution-never-declared',
        line: `Schedule M-2, ${line}`,
        amount: m.amount,
        note,
      });
    }
  }
  const m = (l: string) => m2.get(l) ?? 0n;
  const l25 = lValues.get('25') ?? { beginning: 0n, end: 0n };
  // core2 r155 (Product/UX's (a)): line 1 continues last year's line 8,
  // which counted payments beyond what was declared before the books did.
  const carriedTotal = sumOf(carriedIn);
  const m2l1 = l25.beginning - carriedTotal;
  const lastYear = taxYearOfDay(fromDate) - 1;
  const m2l4 = m2l1 + netIncome + m('3');
  const m2l7 = m('5a') + m('5b') + m('5c') + m('6');
  const m2l8 = m2l4 - m2l7;
  const m2Tie = tieWords(m2l8 - l25.end);
  const m2Amounts: Record<string, bigint> = {
    '1': m2l1,
    '2': netIncome,
    '3': m('3'),
    '4': m2l4,
    '5a': m('5a'),
    '5b': m('5b'),
    '5c': m('5c'),
    '6': m('6'),
    '7': m2l7,
    '8': m2l8,
  };

  /* ---- which schedules ---- */
  const totalReceipts =
    of('1a') +
    ['4', '5', '6', '7', '8', '9', '10'].reduce((t, l) => t + of(l), 0n);
  const small = smallCorporationTest(
    { totalReceipts, totalAssets: assets.end },
    limitOf(table, 'smallCorporation')
  );
  const m3Limit = limitOf(table, 'scheduleM3');
  const m3 = assets.end >= toCents(m3Limit.amount);
  const e1125Limit = limitOf(table, 'form1125E');
  /* ---- estimated tax payments (core2 r139, r139d) ---- */
  const ledgerCents = (v: unknown) =>
    toCents(
      fyo
        .pesa(String(v ?? 0))
        .abs()
        .round(2)
    );
  const LEDGER = ModelNameEnum.AccountingLedgerEntry;
  const etAccounts: Form1120Summary['estimatedTax']['accounts'] = [];
  for (const a of chart.values()) {
    if (a.isGroup || (a.rootType !== 'Asset' && a.rootType !== 'Liability'))
      continue;
    const own = a.own[ESTIMATED_TAX_FIELD];
    const by =
      own === 'yes'
        ? 'company'
        : own === 'no'
        ? null
        : ESTIMATED_TAX_WORDS.test(a.name) &&
          !NOT_ESTIMATED_TAX_WORDS.test(a.name)
        ? 'name'
        : null;
    if (by)
      etAccounts.push({ account: a.name, accountNumber: a.accountNumber, by });
  }
  byName(etAccounts);
  const dues = installmentDues(fromDate, usLegalHolidays);
  // core2 r140 (Product/UX r139d S4 2): any Opening Entry dated the year's
  // first day, wherever the books begin, states the year's start.
  const openingRows = await openingEntryRowsOn(fyo, fromDate);
  const openingRefs = new Set(openingRows.map((r) => r.referenceName));
  /** Debits to `accounts` in the year, in entries paying out of cash or bank. */
  const cashDebits = async (accounts: string[]) => {
    if (!accounts.length) return [];
    const rows = (
      (await fyo.db.getAllRaw(LEDGER, {
        fields: [
          'account',
          'date',
          'debit',
          'credit',
          'referenceType',
          'referenceName',
        ],
        filters: {
          reverted: false,
          account: ['in', accounts],
          date: ['>=', fromDate, '<=', toDate],
        },
        orderBy: ['date', 'created'],
        order: 'asc',
      })) as Record<string, unknown>[]
    ).filter(
      (r) =>
        !openingRefs.has(String(r.referenceName)) &&
        ledgerCents(r.debit) > ledgerCents(r.credit)
    );
    const refs = [...new Set(rows.map((r) => String(r.referenceName)))];
    const sides = refs.length
      ? ((await fyo.db.getAllRaw(LEDGER, {
          fields: [
            'account',
            'credit',
            'debit',
            'referenceType',
            'referenceName',
          ],
          filters: { reverted: false, referenceName: ['in', refs] },
        })) as Record<string, unknown>[])
      : [];
    return rows
      .filter((r) =>
        sides.some((o) => {
          const c = chart.get(String(o.account));
          return (
            String(o.referenceType) === String(r.referenceType) &&
            String(o.referenceName) === String(r.referenceName) &&
            (c?.accountType === 'Cash' || c?.accountType === 'Bank') &&
            ledgerCents(o.credit) > ledgerCents(o.debit)
          );
        })
      )
      .map((r) => ({
        date: new Date(String(r.date)).toISOString().slice(0, 10),
        account: String(r.account),
        amount: ledgerCents(r.debit) - ledgerCents(r.credit),
        referenceType: String(r.referenceType),
        referenceName: String(r.referenceName),
      }));
  };
  // verifier-2 r139 S2-1: on a liability, a payment first settles what
  // it owed at the year's start (an earlier year's tax), oldest first, as
  // C does for payables; only the rest is this year's estimated tax.
  const owedAtStart = new Map<string, bigint>();
  const etLiabilities = etAccounts
    .map((a) => a.account)
    .filter((a) => chart.get(a)?.rootType === 'Liability');
  if (etLiabilities.length) {
    for (const r of (await fyo.db.getAllRaw(LEDGER, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        reverted: false,
        account: ['in', etLiabilities],
        date: ['<', fromDate],
      },
    })) as Record<string, unknown>[])
      owedAtStart.set(
        String(r.account),
        (owedAtStart.get(String(r.account)) ?? 0n) +
          ledgerCents(r.credit) -
          ledgerCents(r.debit)
      );
    for (const r of openingRows)
      if (etLiabilities.includes(r.account))
        owedAtStart.set(
          r.account,
          (owedAtStart.get(r.account) ?? 0n) +
            ledgerCents(r.credit) -
            ledgerCents(r.debit)
        );
  }
  const etPayments: Form1120Summary['estimatedTax']['payments'] = [];
  const etEarlier: Form1120Summary['estimatedTax']['earlierYear']['payments'] =
    [];
  for (const p of await cashDebits(etAccounts.map((a) => a.account))) {
    const owed = owedAtStart.get(p.account) ?? 0n;
    const earlier = owed > 0n ? (p.amount < owed ? p.amount : owed) : 0n;
    if (earlier > 0n) {
      owedAtStart.set(p.account, owed - earlier);
      etEarlier.push({ ...p, amount: fromCents(earlier) });
    }
    const rest = p.amount - earlier;
    if (rest <= 0n) continue;
    const n = dues.findIndex((d) => p.date <= d.due);
    etPayments.push({
      ...p,
      amount: fromCents(rest),
      installment: n === -1 ? null : n + 1,
    });
  }
  // Product/UX r139b S3, verifier-2 r139 S3-1: federal income tax paid
  // straight to the expense isn't read as a payment; named, with the way
  // out.
  const taxExpense = pl
    .filter((r) => r.place?.key === 'federalIncomeTax')
    .map((r) => r.account);
  const toExpense = new Map<
    string,
    {
      amount: bigint;
      refs: string[];
      payments: { date: string; amount: string; referenceName: string }[];
    }
  >();
  for (const p of await cashDebits(taxExpense)) {
    const e = toExpense.get(p.account) ?? {
      amount: 0n,
      refs: [],
      payments: [],
    };
    e.amount += p.amount;
    if (!e.refs.includes(p.referenceName)) e.refs.push(p.referenceName);
    e.payments.push({
      date: p.date,
      amount: fromCents(p.amount),
      referenceName: p.referenceName,
    });
    toExpense.set(p.account, e);
  }
  const paidToExpense = [...toExpense]
    .map(([account, e]) => ({
      account,
      amount: fromCents(e.amount),
      references: e.refs,
      payments: e.payments,
      note: `${account} (an expense) was paid ${formatOwnerAmount(
        fromCents(e.amount)
      )} out of cash or bank (${e.refs.join(
        '; '
      )}): a payment booked to the expense isn’t read as an estimated tax payment. Move it to an asset account such as Prepaid Federal Income Tax, or your preparer enters it.`,
    }))
    .sort((a, b) => a.account.localeCompare(b.account));
  const etTotal = etPayments.reduce((t, p) => t + toCents(p.amount), 0n);
  const etEarlierTotal = etEarlier.reduce((t, p) => t + toCents(p.amount), 0n);
  const unknownYears = [
    ...new Set(
      dues.filter((d) => !d.holidaysKnown).map((d) => d.printed.slice(0, 4))
    ),
  ];
  const etNote = [
    !etAccounts.length
      ? 'No account holds the federal income tax payments yet: set the account that holds them. Pacioli doesn’t guess.'
      : `The year’s payments into ${etAccounts
          .map((a) => a.account)
          .join(
            '; '
          )} out of cash or bank, for Schedule J line 14. Each installment is due by the 15th of the tax year’s 4th, 6th, 9th and 12th months, moved past a weekend or legal holiday to the next business day (the due date shown). Whether installments were required and on time (Form 2220) is the preparer’s.`,
    etEarlier.length
      ? `${formatOwnerAmount(
          etEarlierTotal
        )} paid this year settled what ${etLiabilities.join(
          '; '
        )} owed at the year’s start, an earlier year’s tax: not this year’s estimated tax, listed apart.`
      : null,
    // core2 r151 (ui-dev, Product/UX r159 S4-1): a payment paid straight
    // to the expense is in \`paidToExpense\`, its sentence there (\`note\`),
    // not repeated in this note.
    unknownYears.length
      ? `${unknownYears.join(
          ', '
        )}'s legal holidays aren't in Pacioli yet: a due date then is moved past weekends only.`
      : null,
  ]
    .filter(Boolean)
    .join(' ');
  const estimatedTax: Form1120Summary['estimatedTax'] = {
    accounts: etAccounts,
    payments: etPayments,
    installments: dues.map((d, i) => ({
      installment: i + 1,
      printed: d.printed,
      due: d.due,
      paid: fromCents(
        etPayments
          .filter((p) => p.installment === i + 1)
          .reduce((t, p) => t + toCents(p.amount), 0n)
      ),
    })),
    total: fromCents(etTotal),
    line: 'Schedule J, line 14',
    earlierYear: { payments: etEarlier, total: fromCents(etEarlierTotal) },
    paidToExpense,
    note: etNote,
    source: ESTIMATED_TAX_SOURCE,
  };

  const forThePreparer: Form1120Summary['forThePreparer'] = [
    {
      item: 'lines-29a-36',
      line: '29a–36',
      amount: null,
      note: 'The net operating loss and special deductions, the tax (Schedule J), payments and credits, any penalty: the preparer’s. Pacioli computes no tax.',
    },
  ];
  forThePreparer.push(...neverDeclaredItems);
  // core2 r155 (Product/UX's (a), condition 4).
  if (carriedTotal)
    forThePreparer.push({
      item: 'schedule-m2-line-1',
      line: 'Schedule M-2, 1',
      amount: fromCents(m2l1),
      note: `Line 1 is ${lastYear}'s line 8 as Pacioli works it out from these books. If the ${lastYear} return was filed with a different line 8, line 1 is the filed figure: the preparer's.`,
    });
  if (of('2') !== 0n)
    forThePreparer.push({
      item: 'form-1125-a',
      line: '2',
      amount: fromCents(of('2')),
      note: `Cost of goods sold comes from Form 1125-A (${table.instructions}, Line 2); the books' figure is shown.`,
    });
  forThePreparer.push(
    {
      item: 'schedule-j-line-13',
      line: 'Schedule J, 13',
      amount: null,
      note: 'Last year’s overpayment credited to this year: on last year’s return, not in this year’s books.',
    },
    {
      item: 'form-2220',
      line: 'Schedule J, 14',
      amount: null,
      note: `Whether estimated tax was required (expected tax of ${
        limitOf(table, 'estimatedTax').amount
      } or more) and paid on time: Form 2220, Underpayment of Estimated Tax by Corporations.`,
    }
  );
  if (totalReceipts >= toCents(e1125Limit.amount))
    forThePreparer.push({
      item: 'form-1125-e',
      line: '12',
      amount: fromCents(of('12')),
      note: `Total receipts are ${formatOwnerAmount(
        totalReceipts
      )}, ${formatOwnerAmount(
        e1125Limit.amount
      )} or more: Form 1125-E, Compensation of Officers (${
        e1125Limit.source
      }).`,
    });
  if (of('19') !== 0n) {
    const charityLimit = limitOf(table, 'charity');
    const pct = BigInt(Number(charityLimit.amount));
    const base = l28 + of('19');
    forThePreparer.push({
      item: 'charitable-limit',
      line: '19',
      amount: fromCents(of('19')),
      note: `The books' contributions are on line 19. Generally at most ${
        charityLimit.amount
      }% of taxable income figured without them: here ${formatOwnerAmount(
        base > 0n ? (base * pct) / 100n : 0n
      )} before any special deduction or carryover (${
        charityLimit.source
      }). Not applied: the preparer's.`,
    });
  }
  if (of('20') !== 0n || bookDep !== 0n)
    forThePreparer.push({
      item: 'form-4562',
      line: '20',
      amount: fromCents(of('20')),
      note:
        taxDep !== undefined
          ? `Line 20 uses the tax figure given, ${formatOwnerAmount(
              taxDep
            )}. Form 4562 itself is the preparer’s.`
          : 'Depreciation on the return comes from Form 4562; the books’ figure is the book figure. Schedule M-1 reconciles the two.',
    });
  if (mealsTotal !== 0n)
    forThePreparer.push({
      item: 'meals-exceptions',
      line: '26',
      amount: fromCents(mealsTotal),
      note: `Meals at ${mealsPercent}%. Exceptions (section 274(k)(2), 274(n)(2)) aren't applied: the preparer's.`,
    });
  const notes = byKey.get('longTermNotes') ?? [];
  if (notes.some((r) => toCents(r.end) !== 0n))
    forThePreparer.push({
      item: 'loans-due-within-a-year',
      line: '17/20',
      amount: fromCents(lValues.get('20')?.end ?? 0n),
      note: 'The books keep no due dates: loans are on line 20. The part due within a year goes on line 17.',
    });
  if (m('5b') !== 0n)
    forThePreparer.push({
      item: 'stock-distributions',
      line: 'M-2 5b',
      amount: fromCents(m('5b')),
      note: 'Retained earnings moved to stock: shown as a stock distribution. The preparer confirms.',
    });
  if (fy.months !== 12)
    forThePreparer.push({
      item: 'short-tax-year',
      line: 'top of page 1',
      amount: null,
      note: `This tax year is ${fy.months} months (${fromDate} to ${toDate}), not 12: the preparer decides how it's filed.`,
    });

  const complete = unmapped.length === 0;
  return {
    status: 'preview',
    complete,
    statusNote: complete
      ? FORM_1120_PREVIEW_NOTE
      : `${FORM_1120_PREVIEW_NOTE} Not final: ${unmapped.length} account${
          unmapped.length === 1 ? ' is' : 's are'
        } on no line.`,
    taxYear: String(table.year),
    fromDate,
    toDate,
    months: fy.months,
    currency,
    source: {
      form: table.form,
      instructions: table.instructions,
      checkedOn: table.checkedOn,
    },
    taxDepreciation: taxDep === undefined ? null : fromCents(taxDep),
    page1,
    meals: {
      line: '26',
      total: fromCents(mealsTotal),
      percent: mealsPercent,
      deductible: fromCents(mealsDeductible),
      notDeductible: fromCents(mealsTotal - mealsDeductible),
      source: mealsLimit.source,
    },
    tie: {
      netIncomePerBooks: fromCents(netIncome),
      line28: fromCents(l28),
      differences,
      ties: netIncome + diffSum === l28,
      difference: fromCents(l28 - netIncome - diffSum),
      note: complete
        ? 'Line 28 is the net income per books plus each difference named.'
        : 'Line 28 leaves out the unmapped accounts; it is final once each is on a line.',
    },
    outside: byName(outside),
    unmapped: byName(unmapped),
    scheduleL: {
      lines: lLines,
      unmapped: byName(lUnmapped),
      tie: {
        totalAssets: {
          beginning: fromCents(totalAssets.beginning),
          end: fromCents(totalAssets.end),
        },
        line15: {
          beginning: fromCents(assets.beginning),
          end: fromCents(assets.end),
        },
        line28: {
          beginning: fromCents(claims.beginning),
          end: fromCents(claims.end),
        },
        ties: lTies,
        note: 'Schedule L is the books’ balance sheet: line 15 is its total assets, and line 28 equals line 15. Income and expense not yet closed are in retained earnings (line 25).',
      },
    },
    estimatedTax,
    scheduleM1: {
      ...scheduleM1,
      state: small.small ? 'notRequired' : m3 ? 'M3Instead' : 'required',
      note: small.small
        ? 'Not required: Schedule K question 13 is Yes (receipts and assets under the limit). Shown anyway.'
        : m3
        ? 'Schedule M-3 is required instead (total assets at the year’s end at the limit or more); Pacioli doesn’t build it. M-1 is shown for its reconciliation.'
        : 'Required.',
    },
    scheduleM2: {
      lines: table.m2.map((l) => ({
        line: l.line,
        label: l.label,
        amount: fromCents(m2Amounts[l.line]),
        ...(l.line === '1' && carriedTotal
          ? {
              note: `Line 1 is ${lastYear}'s line 8, ${formatOwnerAmount(
                fromCents(carriedTotal)
              )} less than the books' retained earnings at the year's start (Schedule L line 25): ${paidEarlierWords(
                carriedIn
              )}, and the books' retained earnings fall only when it's declared.`,
            }
          : {}),
      })),
      items,
      tie: {
        line8: fromCents(m2l8),
        scheduleL25: fromCents(l25.end),
        ties: m2l8 === l25.end,
        difference: fromCents(m2l8 - l25.end),
        // core2 r154 (Product/UX's r153 S4): with a difference named, the
        // opener says what line 8 should be, not what it is.
        note: [
          m2Tie.named
            ? 'Line 8 should equal Schedule L line 25 at the year’s end; a difference is shown, never forced.'
            : 'Line 8 is Schedule L line 25 at the year’s end. A difference is shown, never forced.',
          ...m2Tie.note,
        ].join(' '),
        reasons: m2Tie.reasons,
      },
      paidFromLastYear: {
        payments: fromLastYear,
        total: fromCents(fromLastYearTotal),
        note: fromLastYear.length
          ? `Dividends owed at the year’s start and paid in it: ${formatOwnerAmount(
              fromLastYearTotal
            )}. They were declared before the year, so they reduced retained earnings then (that year’s line 5); paying them now isn’t on this year’s Schedule M-2.`
          : null,
      },
    },
    schedules: {
      smallCorporation: { ...small, question13: small.small },
      L: small.small ? 'notRequired' : 'required',
      M1: small.small ? 'notRequired' : m3 ? 'M3Instead' : 'required',
      M2: small.small ? 'notRequired' : 'required',
      M3: m3 ? 'required' : 'notRequired',
      distributions: small.small
        ? { cash: fromCents(m('5a')), property: fromCents(m('5c')) }
        : null,
      note: small.small
        ? `Total receipts and total assets at the year's end are both under ${formatOwnerAmount(
            small.limit
          )}: Schedule K question 13 is Yes, and Schedules L, M-1 and M-2 aren't required (shown anyway). Question 13 then asks for the year's cash distributions and the book value of property distributions.`
        : m3
        ? `Total assets at the year's end are ${formatOwnerAmount(
            m3Limit.amount
          )} or more: Schedule M-3 is required instead of Schedule M-1. Pacioli doesn't build Schedule M-3.`
        : 'Schedules L, M-1 and M-2 are required.',
      limits: table.limits.map((l) => ({
        id: l.id,
        when: l.when,
        amount: l.amount,
        source: l.source,
        checkedOn: l.checkedOn,
      })),
    },
    forThePreparer,
  };
}

/** The summary for a preparer: the preview line first, `key,value` rows. */
export function form1120Csv(r: Form1120Summary): string {
  const nums = (xs: { account: string; accountNumber: string | null }[]) =>
    xs.map((a) => a.accountNumber ?? a.account).join('; ');
  return `${[
    csvLine(['key', 'value', 'source', 'note']),
    csvLine(['status', r.statusNote]),
    csvLine(['taxYear', r.taxYear]),
    csvLine(['fromDate', r.fromDate]),
    csvLine(['toDate', r.toDate]),
    csvLine(['currency', r.currency]),
    csvLine(['form', r.source.form, '', `checked ${r.source.checkedOn}`]),
    csvLine(['instructions', r.source.instructions]),
    // core2 r140 (Product/UX words-r140 S3-1): which depreciation line 20 uses.
    csvLine([
      'taxDepreciation',
      r.taxDepreciation ?? '',
      '',
      r.taxDepreciation === null
        ? 'not given: line 20 is the books’ depreciation'
        : 'given: line 20 is this figure; Schedule M-1 reconciles the books’',
    ]),
    csvLine(['page1', 'line', 'label', 'amount', 'accounts', 'note']),
    ...r.page1.map((l) =>
      csvLine([
        'page1',
        l.line,
        l.label,
        l.amount ?? '',
        nums(l.accounts),
        l.note ?? '',
      ])
    ),
    csvLine([
      'tie',
      'net income per books',
      r.tie.netIncomePerBooks,
      'line 28',
      r.tie.line28,
      'difference',
      r.tie.difference,
    ]),
    ...r.tie.differences.map((d) =>
      csvLine(['difference', d.kind, d.account ?? '', d.amount, d.why])
    ),
    ...r.outside.map((x) =>
      csvLine(['outside', x.accountNumber ?? '', x.account, x.amount, x.why])
    ),
    csvLine([
      'unmapped',
      'account number',
      'account',
      'amount',
      'root type',
      'why',
    ]),
    ...r.unmapped.map((x) =>
      csvLine([
        'unmapped',
        x.accountNumber ?? '',
        x.account,
        x.amount,
        x.rootType,
        x.why,
      ])
    ),
    csvLine([
      'scheduleL',
      'line',
      'label',
      'beginning',
      'end',
      'net beginning',
      'net end',
      'accounts',
    ]),
    ...r.scheduleL.lines.map((l) =>
      csvLine([
        'scheduleL',
        l.line,
        l.label,
        l.beginning,
        l.end,
        l.net?.beginning ?? '',
        l.net?.end ?? '',
        nums(l.accounts),
      ])
    ),
    ...r.scheduleL.unmapped.map((x) =>
      csvLine([
        'scheduleL-unmapped',
        x.accountNumber ?? '',
        x.account,
        x.line,
        x.beginning,
        x.end,
      ])
    ),
    // core2 r139: M-1, each part under its own header row.
    csvLine(['scheduleM1', 'line', 'label', 'amount', 'note']),
    ...r.scheduleM1.lines.map((l) =>
      csvLine(['scheduleM1', l.line, l.label, l.amount ?? '', l.note ?? ''])
    ),
    csvLine(['scheduleM1-item', 'line', 'key', 'amount', 'accounts', 'rule']),
    ...r.scheduleM1.items.map((x) =>
      csvLine([
        'scheduleM1-item',
        x.line,
        x.key,
        x.amount,
        nums(x.accounts),
        x.rule,
      ])
    ),
    // Product/UX r139 S4-1: a header row, ties and the note, as the 1120-S.
    csvLine([
      'scheduleM1-tie',
      'line 10',
      'line 28',
      'difference',
      'ties',
      'note',
    ]),
    csvLine([
      'scheduleM1-tie',
      r.scheduleM1.tie.line10,
      r.scheduleM1.tie.line28,
      r.scheduleM1.tie.difference,
      r.scheduleM1.tie.ties ? 'yes' : 'no',
      r.scheduleM1.tie.note,
    ]),
    ...r.scheduleM2.lines.map((l) =>
      csvLine(['scheduleM2', l.line, l.label, l.amount ?? ''])
    ),
    // Product/UX r138c S4: the item rows under their own header row.
    csvLine([
      'scheduleM2-item',
      'line',
      'date',
      'account',
      'amount',
      'reference',
      'against',
      'remark',
      'note',
    ]),
    ...r.scheduleM2.items.map((x) =>
      csvLine([
        'scheduleM2-item',
        x.line,
        x.date,
        x.account,
        x.amount,
        x.referenceName,
        x.against.join('; '),
        x.remark ?? '',
        x.note ?? '',
      ])
    ),
    ...(r.scheduleM2.paidFromLastYear.payments.length
      ? [
          csvLine([
            'scheduleM2-paid-from-last-year',
            'date',
            'account',
            'party',
            'amount',
            'kind',
            'reference',
            'note',
          ]),
          ...r.scheduleM2.paidFromLastYear.payments.map((x) =>
            csvLine([
              'scheduleM2-paid-from-last-year',
              x.date,
              x.account,
              x.party ?? '',
              x.amount,
              x.kind,
              x.referenceName,
              r.scheduleM2.paidFromLastYear.note ?? '',
            ])
          ),
        ]
      : []),
    csvLine([
      'schedules',
      `Schedule L ${stateWords(r.schedules.L)}`,
      `Schedule M-1 ${stateWords(r.schedules.M1)}`,
      `Schedule M-2 ${stateWords(r.schedules.M2)}`,
      `Schedule M-3 ${stateWords(r.schedules.M3)}`,
      r.schedules.note,
    ]),
    // core2 r139d: the estimated tax payments (Schedule J line 14).
    csvLine(['estimatedTax', 'line', 'total', 'note']),
    csvLine([
      'estimatedTax',
      r.estimatedTax.line,
      r.estimatedTax.total,
      r.estimatedTax.note,
    ]),
    csvLine([
      'estimatedTax-installment',
      'installment',
      'printed',
      'due',
      'paid',
    ]),
    ...r.estimatedTax.installments.map((x) =>
      csvLine([
        'estimatedTax-installment',
        String(x.installment),
        x.printed,
        x.due,
        x.paid,
      ])
    ),
    csvLine([
      'estimatedTax-payment',
      'date',
      'account',
      'amount',
      'installment',
      'reference',
    ]),
    ...r.estimatedTax.payments.map((x) =>
      csvLine([
        'estimatedTax-payment',
        x.date,
        x.account,
        x.amount,
        x.installment === null ? 'after the 4th' : String(x.installment),
        x.referenceName,
      ])
    ),
    ...r.estimatedTax.earlierYear.payments.map((x) =>
      csvLine([
        'estimatedTax-payment',
        x.date,
        x.account,
        x.amount,
        'an earlier year’s tax',
        x.referenceName,
      ])
    ),
    ...r.estimatedTax.paidToExpense.flatMap((x) =>
      x.payments.map((p) =>
        csvLine([
          'estimatedTax-payment',
          p.date,
          x.account,
          p.amount,
          'paid to the expense: not read',
          p.referenceName,
        ])
      )
    ),
    ...r.forThePreparer.map((x) =>
      csvLine(['preparer', x.item, x.line, x.amount ?? '', x.note])
    ),
  ].join('\n')}\n`;
}

export const getForm1120Summary: ReadTool = {
  name: 'get_form_1120_summary',
  kind: 'read',
  description: `United States C corporations (#102, preview): a tax year's books on Form 1120, U.S. Corporation Income Tax Return: page 1, Schedule L, Schedule M-1 and Schedule M-2, and which schedules are required. Only for a US company of organization type "c-corp" on the tax year's last day (BUSINESS_RULE_VIOLATION, details.reason FORM_1120_NOT_A_C_CORPORATION and details.onDay that day, otherwise), and only for a tax year in Pacioli's dated table (2025, from the IRS's 2025 form and instructions; VALIDATION_ERROR on taxYear otherwise, and for a year the IRS hasn't published). \`taxYear\` is the calendar year, or the fiscal year that begins in it, as the company states its year (VALIDATION_ERROR when none begins in it). \`page1\`: lines 1a to 36 as printed; account lines with their accounts and amounts, totals (1c, 3, 11, 27, 28) worked out, 29a–36 listed (amount null: the preparer's; no tax is computed). An account's \`by\`: "company" (set with set_account_form_1120_line, or on a group above it, \`from\`), "type", "standard" (the Standard chart's accounts by name) or "name" (words in a company's own account's name). Line 1b takes income accounts' debits. Line 20: the books' depreciation, or \`taxDepreciation\` when given (echoed as \`taxDepreciation\`; Schedule M-1 5a or 8a carries the difference and the tie names it, kind "depreciation"). \`meals\`: line 26 holds meals at the year's 50%. \`outside\`: accounts never on page 1, each with its why (federal income tax, fines and penalties, entertainment, the books' gain or loss on an asset sale, tax-exempt interest, or the company's choice). \`unmapped\`: income and expense accounts on no line, never guessed; \`complete\` false while any. \`tie\`: line 28 against the net income per books (closing entries left out), each difference named. \`scheduleL\`: the books' balance sheet at the year's start (an Opening Entry starting the books on its first day counts there) and end, lines 1–28; "less" lines (2b, 10b, 11b, 13b, 27) positive with \`net\` the (b)/(d) figure; an account's line is the company's (\`Account.scheduleLLine\`, shared with Form 1120-S) or its default by type, Standard name, words or group; \`scheduleL.unmapped\` lists the rest, on line 14, 21 or 26; income and expense not yet closed are in line 25; \`tie\` line 15 against the balance sheet's total assets and line 28. \`scheduleM1\`: lines 1–10 as printed from the books' book-to-tax items (\`items\`, each with its key, accounts and rule): 1 net income per books; 2 federal income tax; 5 expenses not deducted (5c meals not deducted and entertainment; fines, the books' asset-sale loss and accounts set outside itemized); 7 income not on the return (tax-exempt interest, the books' asset-sale gain); 3, 4, 5a, 5b, 8, 8a, 8b listed for the preparer (amount null: tax depreciation, the charity limit, capital losses, income not on the books), counted as 0 (with \`taxDepreciation\` given, 5a, 8 and 8a are figures: the books' over the tax figure on 5a, the tax figure over the books' on 8a, an item keyed bookDepreciation or taxDepreciation); \`tie\` line 10 against page 1 line 28, a difference named by the accounts on no line; \`state\` and \`note\` as \`schedules.M1\`. \`scheduleM2\`: retained earnings (line 25) from the start (\`paidFromLastYear\`: dividends owed at the start, before the year or on an Opening Entry dated its first day, and paid in the year, listed, not on its lines; such an Opening Entry that also touches retained earnings or a dividends account is that day's declaration): net income per books, other increases, distributions by what was given (cash, stock, property: the other side of the entry; an entry giving both cash and property split by what each gave), other decreases (an appropriation to another equity line among them), \`items\` each movement, with \`against\` (the other side's accounts), \`remark\` (the entry's), \`note\` (cash or property back in on line 3: a reversal a preparer may net against line 5) and, through a payable, \`settledBy\`; moves among line 25's own accounts (Dividends Paid closed to Retained Earnings) left out; \`tie\` line 8 against L line 25 at the end. \`schedules\`: Schedule K question 13 (total receipts and total assets both under 250,000: L, M-1, M-2 not required, with the year's distributions), M-3 at total assets of 10,000,000 or more, with the dated \`limits\` and sources. \`estimatedTax\`: the year's federal income tax payments, for Schedule J line 14: the accounts holding them (the company's, set with set_account_form_1120_line estimatedTax, else an asset or liability named for them, never one for another tax or for withholding; none: none, never guessed), each debit to them paid out of cash or bank in the tax year with its installment (the first due on or after it: the 15th of the 4th, 6th, 9th and 12th months, \`due\` moved past weekends and US legal holidays, \`printed\` the 15th; a year without the holiday table: weekends only, said), the four installments with what was paid, and the total. On a liability a payment first pays what it owed at the year's start (before the year, or on an Opening Entry dated its first day) (\`earlierYear\`: an earlier year's tax, not line 14). \`paidToExpense\`: federal income tax paid out of cash or bank straight to the expense, named (not read as a payment), each payment dated, with its sentence in \`note\` (not repeated in \`estimatedTax.note\`). \`forThePreparer\`: listed, never decided (Schedule J line 13, Form 2220 among them; \`distribution-never-declared\`: a payment beyond on a dividends payable to a party nothing was ever declared to, counted on M-2 as a dividend to them, said also on its M-2 item's \`note\`: a C corporation keeps no shareholder register). Amounts are decimal strings in dollars. ${FORM_1120_PREVIEW_NOTE} format "csv": the summary as rows, the preview line first.`,
  input: summaryInput,
  async run(ctx, args: SummaryInput) {
    const r = await form1120Summary(ctx, args);
    if (args.format !== 'csv') return r;
    return {
      status: r.status,
      statusNote: r.statusNote,
      taxYear: r.taxYear,
      csv: form1120Csv(r),
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_account_form_1120_line                                          */
/* ------------------------------------------------------------------ */

const ALL_VALUES = [
  ...new Set([...FORM_1120_LINE_VALUES, ...SCHEDULE_L_LINE_VALUES]),
];

const setInput = s.object({
  ...writeFields,
  account: s.string({
    max: 200,
    description: 'The account or group, by name or code.',
  }),
  line: s.optional(
    s.nullable(
      s.enum(ALL_VALUES as unknown as readonly [string, ...string[]]),
      'The Form 1120 line. An income or expense account: a page-1 line (income 1a, 1b, 4–10; expense 2, 12–26), "meals" (line 26 at the year’s share) or "outside" (never on page 1). A balance-sheet account: its Schedule L line (assets 1–14, liabilities 16–21, equity 22a–27), shared with Form 1120-S. null: the default again. A group’s line applies to its sub-accounts that have none. Omitted: unchanged.'
    )
  ),
  estimatedTax: s.optional(
    s.nullable(
      s.boolean(),
      'core2 r139: whether this asset or liability account holds the federal income tax payments (get_form_1120_summary estimatedTax, Schedule J line 14). true or false: the company’s; null: the default by name again. Omitted: unchanged. The account itself only.'
    )
  ),
});

interface Who {
  idempotencyKey: string;
  agentId: string;
  reason: string;
}

/** An account's root in words: "an expense account" (Product/UX r138 S4-3). */
const kindOf = (rootType: string) =>
  ({
    Income: 'an income account',
    Expense: 'an expense account',
    Asset: 'an asset account',
    Liability: 'a liability account',
    Equity: 'an equity account',
  }[rootType] ?? `a ${rootType} account`);

/** A schedule's state in words, for the CSV (Product/UX r138 S4-1). */
const stateWords = (v: string) =>
  ({
    required: 'required',
    notRequired: 'not required',
    M3Instead: 'Schedule M-3 instead',
  }[v] ?? v);

const isPL = (rootType: string) =>
  rootType === 'Income' || rootType === 'Expense';

async function lineState(fyo: Fyo, name: string) {
  const chart: CorpChart = await corpChart(fyo, [
    PAGE1_FIELD,
    L_FIELD,
    ESTIMATED_TAX_FIELD,
  ]);
  const a = chart.get(name);
  const latest = FORM_1120_YEARS[FORM_1120_YEARS.length - 1];
  if (!a) return { own: null, line: null, by: null, estimatedTax: null };
  const etOwn = a.own[ESTIMATED_TAX_FIELD] || null;
  const estimatedTax =
    a.rootType === 'Asset' || a.rootType === 'Liability'
      ? {
          own: etOwn,
          holds:
            etOwn === 'yes' ||
            (etOwn !== 'no' &&
              !a.isGroup &&
              ESTIMATED_TAX_WORDS.test(a.name) &&
              !NOT_ESTIMATED_TAX_WORDS.test(a.name)),
          by: etOwn ? 'company' : 'name',
        }
      : null;
  if (isPL(a.rootType)) {
    const p = placeAccount(chart, name, PAGE1_FIELD, page1KeyOf(latest));
    const where = !p || p.key === 'outside' ? null : latest.places[p.key];
    return {
      own: a.own[PAGE1_FIELD] || null,
      line: !p
        ? null
        : p.key === 'outside' || (where && 'outside' in where)
        ? OUTSIDE
        : p.key === 'meals'
        ? MEALS
        : (where as { line: string }).line,
      by: p?.by ?? null,
      estimatedTax,
    };
  }
  const p = placeLAccount(chart, name, L_FIELD, lKeyOfLine);
  return {
    own: a.own[L_FIELD] || null,
    line: p
      ? latest.scheduleL.find((l) => l.keys?.includes(p.key))?.line ?? null
      : null,
    by: p?.by ?? null,
    estimatedTax,
  };
}

export const setAccountForm1120LineTool: WriteTool = {
  name: 'set_account_form_1120_line',
  kind: 'write',
  description:
    '#102 (US C corporations, preview): the Form 1120 line of an account or group, for get_form_1120_summary. An income or expense account takes a page-1 line, "meals" or "outside" (Account.form1120Line); a balance-sheet account takes a Schedule L line (Account.scheduleLLine, shared with Form 1120-S). Master data: a recorded configuration change, no approval, posts nothing. Only for a US C corporation (BUSINESS_RULE_VIOLATION, FORM_1120_NOT_A_C_CORPORATION). A line of the wrong kind for the account (an income account on an expense line, an asset on a liability line, a page-1 line on a balance-sheet account): VALIDATION_ERROR on line. The same setting again: changed false, no record. Leaves an AuditRecord (AccountForm1120LineChanged). core2 r139: estimatedTax (true, false, or null for the default by name) marks an asset or liability account as holding the federal income tax payments (get_form_1120_summary estimatedTax); on another account: VALIDATION_ERROR on estimatedTax. line and estimatedTax are each optional (omitted: unchanged), one at least. Returns the account, before and after (own setting, the line it goes on, by what, and for a balance-sheet account estimatedTax {own, holds, by}) and the auditRecord.',
  input: setInput,
  async run(ctx, input: InferShape<typeof setInput.shape> & Who, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      const auditRecord = configAuditName(call.key, call.reference.name);
      const changed = await fyo.db.exists(
        ModelNameEnum.AuditRecord,
        auditRecord
      );
      const now = await lineState(fyo, call.reference.name);
      return {
        result: {
          account: call.reference.name,
          before: now,
          after: now,
          changed,
          auditRecord: changed ? auditRecord : null,
        },
        reference: call.reference,
      };
    }
    await assertCCorp(fyo);
    const account = await findChartAccount(fyo, input.account, 'account');
    if (input.line === undefined && input.estimatedTax === undefined)
      throw fieldError('line', 'give line, estimatedTax, or both');
    const pl = isPL(account.rootType);
    if (
      input.estimatedTax !== undefined &&
      (pl || account.rootType === 'Equity')
    )
      throw fieldError(
        'estimatedTax',
        `the federal income tax payments are held on an asset or liability account; "${
          account.name
        }" is ${kindOf(
          account.rootType
        )}. A payment booked to an expense isn’t read as an estimated tax payment: move it to an asset account such as Prepaid Federal Income Tax and set that one, or your preparer enters it.`
      );
    const nextEt =
      input.estimatedTax === undefined
        ? undefined
        : input.estimatedTax === null
        ? ''
        : input.estimatedTax
        ? 'yes'
        : 'no';
    const field = pl ? PAGE1_FIELD : L_FIELD;
    const asked = input.line ?? '';
    if (asked) {
      if (pl) {
        const latest = FORM_1120_YEARS[FORM_1120_YEARS.length - 1];
        const key = asked === OUTSIDE ? undefined : keyOfLine(latest, asked);
        if (asked !== OUTSIDE && !FORM_1120_LINE_VALUES.includes(asked))
          throw fieldError(
            'line',
            `"${account.name}" is ${kindOf(
              account.rootType
            )}: it takes a page-1 line, "meals" or "outside"; ${asked} is a Schedule L line`
          );
        if (key && rootOfCorpKey(key) !== account.rootType)
          throw fieldError(
            'line',
            `line ${asked} takes ${
              rootOfCorpKey(key) === 'Income' ? 'income' : 'expense'
            } accounts; "${account.name}" is ${kindOf(account.rootType)}`
          );
      } else {
        const key = lKeyOfLine(asked);
        const side =
          account.rootType === 'Asset'
            ? 'asset'
            : account.rootType === 'Liability'
            ? 'liability'
            : 'equity';
        if (!key)
          throw fieldError(
            'line',
            `"${account.name}" is ${kindOf(
              account.rootType
            )}: it takes a Schedule L line (assets 1–14, liabilities 16–21, equity 22a–27); ${asked} is not one`
          );
        if (sideOfLKey(key) !== side)
          throw fieldError(
            'line',
            `Schedule L line ${asked} is for ${
              sideOfLKey(key) === 'asset'
                ? 'assets'
                : sideOfLKey(key) === 'liability'
                ? 'liabilities'
                : 'equity'
            }; "${account.name}" is ${kindOf(account.rootType)}`
          );
      }
    }
    const reference = { schemaName: ACCOUNT, name: account.name };
    const before = await lineState(fyo, account.name);
    const next = input.line === undefined ? before.own ?? '' : input.line ?? '';
    if (
      (before.own ?? '') === next &&
      (nextEt === undefined || (before.estimatedTax?.own ?? '') === nextEt)
    )
      return {
        result: {
          account: account.name,
          before,
          after: before,
          changed: false,
          auditRecord: null,
        },
        reference,
      };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc(ACCOUNT, account.name, {
        skipDocumentCache: true,
      });
      if ((before.own ?? '') !== next) await doc.setAndSync(field, next);
      if (nextEt !== undefined && (before.estimatedTax?.own ?? '') !== nextEt)
        await doc.setAndSync(ESTIMATED_TAX_FIELD, nextEt);
      const record = await recordConfigAudit(fyo, {
        tool: 'set_account_form_1120_line',
        kind: 'AccountForm1120LineChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: ACCOUNT,
        targetName: account.name,
        before,
        after: await lineState(fyo, account.name),
      });
      await call.attach(ACCOUNT, account.name);
      return record;
    });
    return {
      result: {
        account: account.name,
        before,
        after: await lineState(fyo, account.name),
        changed: true,
        auditRecord,
      },
      reference,
    };
  },
};
