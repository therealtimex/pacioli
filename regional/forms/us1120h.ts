/**
 * Pacioli (#104 P5, tools-dev; team/core-dev/plan-104.md §P5, Product/UX
 * W9 in PRODUCTUX-words-104.md): Form 1120-H, U.S. Income Tax Return for
 * Homeowners Associations, as a read-only preview. The engine here is pure:
 * it takes the year's figures already classed (each income account exempt
 * function income or not, each expense for the association's property or
 * not, and directly connected to non-exempt income or not, as P0's account
 * classes say) and the units, and gives the three tests with their items,
 * then, when the tests allow the form, lines 1–20. agent-tools reads the
 * books into it (P5's tool, on P0's chart).
 *
 * Sources, read 2026-12-11:
 * - [F-1120H] Form 1120-H (2025), https://www.irs.gov/pub/irs-pdf/f1120h.pdf:
 *   Items B–E and lines 1–20 as printed (labels below).
 * - [I-1120H] Instructions for Form 1120-H (2025),
 *   https://www.irs.gov/instructions/i1120h: Item B "At least 60% of the
 *   association's gross income for the tax year must consist of exempt
 *   function income"; Item C "At least 90% of the association's
 *   expenditures for the tax year must consist of expenses to acquire,
 *   build, provide, manage, maintain, and care for" association property,
 *   "Include current and capital expenditures", "Don't include investments
 *   or transfers of funds held to meet future costs"; line 20 "Multiply the
 *   amount on line 19 (taxable income) by 30% (0.30)", "If the amount on
 *   line 19 is zero or less than zero, enter -0- on line 20"; "When To
 *   File": the 15th day of the 4th month after the year ends, the 3rd for a
 *   fiscal year ending June 30. Timeshare associations (32%) aren't covered.
 * - [INFO-2001-0246] IRS information letter INFO 2001-0246,
 *   https://irs.gov/pub/irs-wd/01-0246.pdf, quoting Regulations section
 *   1.528-4: (b) a condominium management association's units are
 *   substantially all homes "if at least eighty-five percent of the total
 *   square footage of all units within the project is used by individuals
 *   for residential purposes"; (c) a residential real estate management
 *   association's lots or buildings "(including unimproved lots)" are "if at
 *   least eighty-five percent of the lots are zoned for residential
 *   purposes".
 *
 * Every test is decided on cents or whole counts, never on a rounded
 * percent. Pacioli files nothing.
 */
import { formatOwnerAmount, fromCents } from './us990';

export { fromCents, toCents } from './us990';

/** Product/UX W9: the shipped banner, word for word. */
export const FORM_1120H_PREVIEW_NOTE =
  'Preview: review with a US preparer. Not a filing. Pacioli never files a tax return.';

const F2025 = 'Form 1120-H (2025), https://www.irs.gov/pub/irs-pdf/f1120h.pdf';
const I2025 =
  'Instructions for Form 1120-H (2025), https://www.irs.gov/instructions/i1120h';
const REG_1_528_4 =
  'Regulations section 1.528-4(b) and (c), as quoted in IRS INFO 2001-0246, https://irs.gov/pub/irs-wd/01-0246.pdf';

/**
 * Form 1120-H Item A: the two kinds Pacioli covers (not timeshares), as
 * core-dev's P3a records them (HoaSettings.associationKind): a condominium
 * management association, or a residential real estate management
 * association (lots). PropertyUnit's check reads "Used as a home" for the
 * one and "Zoned residential" for the other.
 */
export type HoaKind = 'condominium' | 'residential';

/** Lines 1–7: gross income other than exempt function income. */
export const INCOME_LINES = {
  '1': 'Dividends',
  '2': 'Taxable interest',
  '3': 'Gross rents',
  '4': 'Gross royalties',
  '5': 'Capital gain net income (attach Schedule D (Form 1120))',
  '6': 'Net gain or (loss) from Form 4797, Part II, line 17 (attach Form 4797)',
  '7': 'Other income (excluding exempt function income) (attach statement)',
} as const;
export type IncomeLine = keyof typeof INCOME_LINES;

/** Lines 9–15: deductions directly connected to that income. */
export const DEDUCTION_LINES = {
  '9': 'Salaries and wages',
  '10': 'Repairs and maintenance',
  '11': 'Rents',
  '12': 'Taxes and licenses',
  '13': 'Interest',
  '14': 'Depreciation (attach Form 4562)',
  '15': 'Other deductions (attach statement)',
} as const;
export type DeductionLine = keyof typeof DEDUCTION_LINES;

/** The dated rows: the year's figures, from its own form and instructions. */
export interface Form1120HYear {
  /** Tax years beginning on or after this day. */
  effectiveFrom: string;
  grossIncomePercent: number;
  expenditurePercent: number;
  homesPercent: number;
  specificDeduction: bigint;
  /** Line 20, as a fraction in hundredths of a percent (3000 = 30%). */
  rateBasisPoints: bigint;
  source: string;
  checkedOn: string;
}

export const FORM_1120H_YEARS: readonly Form1120HYear[] = [
  {
    effectiveFrom: '2025-01-01',
    grossIncomePercent: 60,
    expenditurePercent: 90,
    homesPercent: 85,
    specificDeduction: 10000n,
    rateBasisPoints: 3000n,
    source: `${F2025}; ${I2025}; ${REG_1_528_4}`,
    checkedOn: '2026-12-11',
  },
];

/** The row in force for a tax year beginning on `yearStart`; none before. */
export function form1120HYear(yearStart: string): Form1120HYear | undefined {
  return [...FORM_1120H_YEARS]
    .filter((r) => r.effectiveFrom <= yearStart)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
}

/* ------------------------------------------------------------- input */

export interface IncomeItem {
  account: string;
  /** The year's amount, credits less debits, in cents. */
  amount: bigint;
  /**
   * exempt: exempt function income (assessments, dues and fees from owners
   * as owners); other: gross income that isn't; taxExempt: tax-exempt
   * interest (Item E: not gross income at all).
   */
  class: 'exempt' | 'other' | 'taxExempt';
  /** For `other`: its line (default 7, Other income). */
  line?: IncomeLine;
}

export interface ExpenditureItem {
  account: string;
  /** The year's amount, debits less credits, in cents. */
  amount: bigint;
  /** expense: an expense account; capital: spending capitalised (15xx). */
  kind: 'expense' | 'capital';
  /** To acquire, build, manage, maintain and care for association property. */
  property: boolean;
  /** Directly connected to non-exempt gross income: a deduction (9–15). */
  directlyConnected: boolean;
  /** For a directly connected one: its line (default 15). */
  line?: DeductionLine;
}

export interface ExcludedItem {
  account: string;
  amount: bigint;
  /** transfer: to a fund held for future costs; investment. */
  why: 'transfer' | 'investment';
}

export interface UnitItem {
  name: string;
  /** Used by individuals as a home (a condominium), or zoned residential (a lot). */
  residential: boolean;
  /** Square feet; a condominium's test needs every unit's. */
  area: number | null;
}

export interface Form1120HInput {
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  /** Item A; null: not recorded. */
  kind: HoaKind | null;
  income: readonly IncomeItem[];
  expenditures: readonly ExpenditureItem[];
  excluded: readonly ExcludedItem[];
  units: readonly UnitItem[];
}

/* ------------------------------------------------------------ output */

export type TestResult = 'met' | 'not-met' | 'not-stated';

export interface Form1120HTest {
  result: TestResult;
  /** The share, one decimal, "100" or "98.4"; null when not stated. */
  percent: string | null;
  needed: number;
  /** Percentage points short, one decimal; null when met or not stated. */
  shortBy: string | null;
  words: string;
}

export interface Form1120HPreview {
  status: 'preview';
  statusNote: string;
  fiscalYear: string;
  fromDate: string;
  toDate: string;
  kind: HoaKind | null;
  grossIncome: Form1120HTest & {
    exempt: string;
    total: string;
    items: { account: string; amount: string; class: 'exempt' | 'other' }[];
  };
  expenditure: Form1120HTest & {
    property: string;
    total: string;
    items: {
      account: string;
      amount: string;
      kind: 'expense' | 'capital';
      property: boolean;
    }[];
    excluded: { account: string; amount: string; why: string }[];
    excludedNote: string;
  };
  homes: Form1120HTest & {
    basis: 'area' | 'lots' | null;
    residential: string | null;
    total: string | null;
    missingArea: string[];
  };
  /** Items B–E as the form asks them. */
  items: { B: string; C: string; D: string; E: string };
  /** All three met, or homes not stated (the owner confirms it). */
  mayFile1120H: boolean;
  /** When not: why, in words; when it may: null. */
  notThisYear: string | null;
  /** Lines 1–20 when the form is open to the year; else null. */
  lines:
    | {
        line: string;
        label: string;
        amount: string;
        accounts: { account: string; amount: string }[];
        /** Sweep 12-12 (verifier-2 r187 S4-1): why line 19 is 0.00. */
        note?: string;
      }[]
    | null;
  taxableIncome: string | null;
  tax: string | null;
  dueDate: string;
  /** W9's gloss of exempt function income, shown once before the tests. */
  glossNote: string;
  dueNote: string;
  choice: string;
  notCovered: string;
  year: { effectiveFrom: string; source: string; checkedOn: string };
}

/* ---------------------------------------------------------- helpers */

/**
 * Where the owner records the association's kind: core-dev's P3a
 * (HoaSettings.associationKind; Settings, the Association tab, "Kind of
 * association", or the agent tool update_hoa_settings). core-dev's proposal
 * of 12-11, pending Product/UX's words-p3a; settled when the tool is wired.
 */
export const FORM_1120H_KIND_WHERE = 'Settings, on the Association tab';

/** Product/UX words-104-p5 §1: W9's gloss, once, on its own line. */
export const FORM_1120H_GLOSS =
  'Exempt function income: what owners pay as owners, such as assessments, dues and fees.';

/**
 * A share for display, cut down to one decimal, never up ("98.4", "99.0",
 * 59.99 → "59.9"), or whole when it is exactly whole ("100", "85"). Cutting
 * down never shows a failed test at or over its threshold (Product/UX
 * words-104-p5 S3), and a rounded figure never looks exact.
 */
export function percentText(part: bigint, whole: bigint): string {
  if ((part * 100n) % whole === 0n) return String((part * 100n) / whole);
  const tenths = (part * 1000n) / whole;
  return `${tenths / 10n}.${tenths % 10n}`;
}

/** part / whole ≥ needed%, exactly. */
const meets = (part: bigint, whole: bigint, needed: number) =>
  part * 100n >= BigInt(needed) * whole;

/**
 * How far short: the threshold less the figure shown (percentText), so the
 * two add up (Product/UX words-104-p5 S3); at least 0.1 when not met.
 */
function shortText(part: bigint, whole: bigint, needed: number): string {
  const tenths = BigInt(needed) * 10n - (part * 1000n) / whole;
  const w = tenths / 10n;
  const f = tenths % 10n;
  return f === 0n ? String(w) : `${w}.${f}`;
}

const sum = (xs: readonly { amount: bigint }[]) =>
  xs.reduce((a, x) => a + x.amount, 0n);

/** The 15th of the 4th month after the year ends (3rd for a June 30 end). */
export function dueDateOf(toDate: string): string {
  const [y, m] = toDate.split('-').map(Number);
  const months = m === 6 ? 3 : 4;
  const t = m + months;
  const yy = y + Math.floor((t - 1) / 12);
  const mm = ((t - 1) % 12) + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-15`;
}

/**
 * The due date moved past a weekend to the Monday (Product/UX words-104-p5
 * S4: show the moved date). Legal holidays aren't moved here; the due
 * words say so.
 */
export function dueDateMoved(due: string): string {
  const d = new Date(`${due}T00:00:00Z`);
  const wd = d.getUTCDay();
  if (wd === 6) d.setUTCDate(d.getUTCDate() + 2);
  else if (wd === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/* ----------------------------------------------------------- engine */

/** Sweep 12-12: line 19 when line 17 is under the specific deduction. */
// Product/UX words-sweep-1212 #1: the figure named.
export function line19FloorNote(below: bigint) {
  return `Line 19 is 0.00, not ${formatOwnerAmount(
    below
  )}: taxable income is what's left after the deductions, if anything, and an association can't carry a loss to another year.`;
}

export function form1120HPreview(input: Form1120HInput): Form1120HPreview {
  const row = form1120HYear(input.fromDate);
  if (!row)
    throw new RangeError(
      `Form 1120-H: Pacioli has the figures for tax years from ${FORM_1120H_YEARS[0].effectiveFrom} only; ${input.fiscalYear} begins ${input.fromDate}.`
    );
  const year = input.fiscalYear;

  // Item B, the gross income test.
  const gross = input.income.filter((x) => x.class !== 'taxExempt');
  const exempt = sum(gross.filter((x) => x.class === 'exempt'));
  const grossTotal = sum(gross);
  const g = row.grossIncomePercent;
  const grossIncome: Form1120HPreview['grossIncome'] = (() => {
    const items = gross.map((x) => ({
      account: x.account,
      amount: fromCents(x.amount),
      class: x.class as 'exempt' | 'other',
    }));
    if (grossTotal <= 0n)
      return {
        result: 'not-stated' as const,
        percent: null,
        needed: g,
        shortBy: null,
        words: `Gross income test: no gross income is recorded for ${year} yet, so there's nothing to measure. Record the year's assessments and other income first.`,
        exempt: fromCents(exempt),
        total: fromCents(grossTotal),
        items,
      };
    const pct = percentText(exempt, grossTotal);
    const ok = meets(exempt, grossTotal, g);
    const short = ok ? null : shortText(exempt, grossTotal, g);
    return {
      result: ok ? ('met' as const) : ('not-met' as const),
      percent: pct,
      needed: g,
      shortBy: short,
      words: `Gross income test: ${pct}% of gross income is exempt function income (at least ${g}% needed). ${
        ok ? 'Met.' : `Not met, short by ${short ?? ''} percentage points.`
      }`,
      exempt: fromCents(exempt),
      total: fromCents(grossTotal),
      items,
    };
  })();

  // Item C over Item D, the expenditure test.
  const property = sum(input.expenditures.filter((x) => x.property));
  const spent = sum(input.expenditures);
  const e = row.expenditurePercent;
  const expenditureBase = {
    property: fromCents(property),
    total: fromCents(spent),
    items: input.expenditures.map((x) => ({
      account: x.account,
      amount: fromCents(x.amount),
      kind: x.kind,
      property: x.property,
    })),
    excluded: input.excluded.map((x) => ({
      account: x.account,
      amount: fromCents(x.amount),
      why: x.why,
    })),
    excludedNote:
      "Transfers to funds held for future costs (such as the reserve) and investments aren't expenditures for the test (Form 1120-H instructions, Item C).",
  };
  const expenditure: Form1120HPreview['expenditure'] =
    spent <= 0n
      ? {
          result: 'not-stated',
          percent: null,
          needed: e,
          shortBy: null,
          words: `Expenditure test: no expenditures are recorded for ${year} yet, so there's nothing to measure. Record the year's expenses first.`,
          ...expenditureBase,
        }
      : (() => {
          const pct = percentText(property, spent);
          const ok = meets(property, spent, e);
          const short = ok ? null : shortText(property, spent, e);
          return {
            result: ok ? ('met' as const) : ('not-met' as const),
            percent: pct,
            needed: e,
            shortBy: short,
            words: `Expenditure test: ${pct}% of expenditures are for the association's property (at least ${e}% needed). ${
              ok
                ? 'Met.'
                : `Not met, short by ${short ?? ''} percentage points.`
            }`,
            ...expenditureBase,
          };
        })();

  // The homes test (Regulations section 1.528-4).
  const h = row.homesPercent;
  const homes: Form1120HPreview['homes'] = (() => {
    const base = { needed: h, shortBy: null as string | null };
    if (!input.kind)
      return {
        ...base,
        result: 'not-stated' as const,
        percent: null,
        basis: null,
        residential: null,
        total: null,
        missingArea: [],
        // Product/UX words-104-p5 §2: the setting's own names, and where.
        words: `Homes test: not stated. Record the kind of association (condominium management or residential real estate management) in ${FORM_1120H_KIND_WHERE}. A condominium's test counts the units' area used as homes; a residential association's counts the lots zoned residential. At least ${h}% is needed either way.`,
      };
    if (input.kind === 'condominium') {
      const missing = input.units
        .filter((u) => u.area === null || !(u.area > 0))
        .map((u) => u.name);
      if (!input.units.length || missing.length)
        return {
          ...base,
          result: 'not-stated' as const,
          percent: null,
          basis: 'area' as const,
          residential: null,
          total: null,
          missingArea: missing,
          words: `Homes test: not stated. Confirm that at least ${h}% of the units' area is used as homes, or give each unit's area and use.`,
        };
      // Square feet to hundredths, so a decimal area decides exactly.
      const hund = (a: number) => BigInt(Math.round(a * 100));
      const all = input.units.reduce((s, u) => s + hund(u.area!), 0n);
      const res = input.units
        .filter((u) => u.residential)
        .reduce((s, u) => s + hund(u.area!), 0n);
      const pct = percentText(res, all);
      const ok = meets(res, all, h);
      const short = ok ? null : shortText(res, all, h);
      return {
        needed: h,
        shortBy: short,
        result: ok ? ('met' as const) : ('not-met' as const),
        percent: pct,
        basis: 'area' as const,
        residential: (Number(res) / 100).toString(),
        total: (Number(all) / 100).toString(),
        missingArea: [],
        words: `Homes test: ${pct}% of the units' area is used as homes (at least ${h}% needed). ${
          ok ? 'Met.' : `Not met, short by ${short ?? ''} percentage points.`
        }`,
      };
    }
    if (!input.units.length)
      return {
        ...base,
        result: 'not-stated' as const,
        percent: null,
        basis: 'lots' as const,
        residential: null,
        total: null,
        missingArea: [],
        words: `Homes test: not stated. Confirm that at least ${h}% of the lots are zoned residential, or record each lot.`,
      };
    const all = BigInt(input.units.length);
    const res = BigInt(input.units.filter((u) => u.residential).length);
    const pct = percentText(res, all);
    const ok = meets(res, all, h);
    const short = ok ? null : shortText(res, all, h);
    return {
      needed: h,
      shortBy: short,
      result: ok ? ('met' as const) : ('not-met' as const),
      percent: pct,
      basis: 'lots' as const,
      residential: String(res),
      total: String(all),
      missingArea: [],
      words: `Homes test: ${pct}% of the lots are zoned residential (at least ${h}% needed). ${
        ok ? 'Met.' : `Not met, short by ${short ?? ''} percentage points.`
      }`,
    };
  })();

  const failed = [grossIncome, expenditure, homes].filter(
    (x) => x.result === 'not-met'
  );
  const undecided = [grossIncome, expenditure].some(
    (x) => x.result === 'not-stated'
  );
  const mayFile1120H = !failed.length && !undecided;
  const notThisYear = failed.length
    ? `${failed
        .map((x) => x.words)
        .join(
          ' '
        )} For ${year} the association can't use Form 1120-H; it would file Form 1120. Check with your preparer.`
    : undecided
    ? `Whether the association can use Form 1120-H for ${year} isn't known yet: ${[
        grossIncome,
        expenditure,
      ]
        .filter((x) => x.result === 'not-stated')
        .map((x) => x.words)
        .join(' ')}`
    : null;

  // Lines 1–20, only when the form is open to the year.
  let lines: Form1120HPreview['lines'] = null;
  let taxableIncome: string | null = null;
  let tax: string | null = null;
  if (mayFile1120H) {
    const out: NonNullable<Form1120HPreview['lines']> = [];
    const other = gross.filter((x) => x.class === 'other');
    let l8 = 0n;
    for (const [line, label] of Object.entries(INCOME_LINES)) {
      const on = other.filter((x) => (x.line ?? '7') === line);
      const amount = sum(on);
      l8 += amount;
      out.push({
        line,
        label,
        amount: fromCents(amount),
        accounts: on.map((x) => ({
          account: x.account,
          amount: fromCents(x.amount),
        })),
      });
    }
    out.push({
      line: '8',
      label:
        'Gross income (excluding exempt function income). Add lines 1 through 7',
      amount: fromCents(l8),
      accounts: [],
    });
    const connected = input.expenditures.filter(
      (x) => x.kind === 'expense' && x.directlyConnected
    );
    let l16 = 0n;
    for (const [line, label] of Object.entries(DEDUCTION_LINES)) {
      const on = connected.filter((x) => (x.line ?? '15') === line);
      const amount = sum(on);
      l16 += amount;
      out.push({
        line,
        label,
        amount: fromCents(amount),
        accounts: on.map((x) => ({
          account: x.account,
          amount: fromCents(x.amount),
        })),
      });
    }
    const l17 = l8 - l16;
    // Sweep 12-12 (verifier-2 r187 S4-1): taxable income is "the excess,
    // if any" (Instructions for Form 1120-H (2025), Definitions), with no
    // net operating loss deduction, so line 19 is never below 0.
    const l19raw = l17 - row.specificDeduction;
    const l19 = l19raw < 0n ? 0n : l19raw;
    // Line 20: 30% of line 19, half a cent up; 0 when line 19 is 0 or less.
    const l20 =
      l19 > 0n ? (l19 * row.rateBasisPoints * 2n + 10000n) / 20000n : 0n;
    out.push(
      {
        line: '16',
        label: 'Total deductions. Add lines 9 through 15',
        amount: fromCents(l16),
        accounts: [],
      },
      {
        line: '17',
        label:
          'Taxable income before specific deduction of $100. Subtract line 16 from line 8',
        amount: fromCents(l17),
        accounts: [],
      },
      {
        line: '18',
        label: 'Specific deduction of $100',
        amount: fromCents(row.specificDeduction),
        accounts: [],
      },
      {
        line: '19',
        label: 'Taxable income. Subtract line 18 from line 17',
        amount: fromCents(l19),
        accounts: [],
        ...(l19raw < 0n ? { note: line19FloorNote(l19raw) } : {}),
      },
      {
        line: '20',
        label: 'Enter 30% (0.30) of line 19',
        amount: fromCents(l20),
        accounts: [],
      }
    );
    lines = out;
    taxableIncome = fromCents(l19);
    tax = fromCents(l20);
  }

  const totalExpenditures = spent;
  const due15 = dueDateOf(input.toDate);
  const dueDate = dueDateMoved(due15);
  const nth = input.toDate.slice(5, 7) === '06' ? '3rd' : '4th';
  return {
    status: 'preview',
    statusNote: FORM_1120H_PREVIEW_NOTE,
    fiscalYear: year,
    fromDate: input.fromDate,
    toDate: input.toDate,
    kind: input.kind,
    grossIncome,
    expenditure,
    homes,
    items: {
      B: fromCents(exempt),
      C: fromCents(property),
      D: fromCents(totalExpenditures),
      E: fromCents(sum(input.income.filter((x) => x.class === 'taxExempt'))),
    },
    mayFile1120H,
    notThisYear,
    lines,
    taxableIncome,
    tax,
    dueDate,
    glossNote: FORM_1120H_GLOSS,
    dueNote:
      dueDate === due15
        ? `Due ${dueDate}: the 15th day of the ${nth} month after the year ends (the next business day if that is a legal holiday).`
        : `Due ${dueDate}: the 15th day of the ${nth} month after the year ends is ${due15}, a weekend, so it moves to the next business day.`,
    choice: `The association chooses each year between Form 1120-H${
      tax !== null ? ` (its tax for ${year}: ${formatOwnerAmount(tax)})` : ''
    } and Form 1120, which can give less tax; Pacioli doesn't compare them. Check with your preparer.`,
    notCovered: 'Not covered: timeshare associations (taxed at 32%).',
    year: {
      effectiveFrom: row.effectiveFrom,
      source: row.source,
      checkedOn: row.checkedOn,
    },
  };
}

/* ------------------------------------------------ default classes */

/**
 * The defaults by account number on P0's chart (core-dev, e5fad822; P5 owns
 * them, and the owner's override with them). Prefixes, the longest that
 * matches wins. An income account the table doesn't name is "other" on
 * line 7 and listed (`unclassed`), so nothing counts as exempt function
 * income unseen; an expense account is the association's property unless
 * named.
 */
export const INCOME_DEFAULTS: readonly {
  prefix: string;
  class: 'exempt' | 'other';
  line?: IncomeLine;
  note?: string;
}[] = [
  { prefix: '41', class: 'exempt' },
  {
    prefix: '4200',
    class: 'exempt',
    note: 'Late fees and fines are counted as exempt function income here. Whether they are is a question for your preparer.',
  },
  {
    prefix: '4300',
    class: 'other',
    line: '7',
    note: "Members' payments for special use of the association's facilities aren't exempt function income (Form 1120-H instructions). Shown on line 7, Other income; your preparer may report them as gross rents (line 3) instead.",
  },
  { prefix: '4910', class: 'other', line: '2' },
  {
    prefix: '4950',
    class: 'other',
    line: '2',
    note: "Interest earned on the reserve (money set aside for future costs) isn't exempt function income (Form 1120-H instructions).",
  },
  { prefix: '4920', class: 'other', line: '7' },
  {
    prefix: '4930',
    class: 'exempt',
    note: 'Discounts on assessments reduce exempt function income.',
  },
];

/** Expense accounts that aren't for the association's property. */
export const NOT_PROPERTY: readonly { prefix: string; note: string }[] = [
  {
    prefix: '6800',
    note: "Income taxes don't count as spending on the association's property.",
  },
];

/** Balance-sheet movements: capital spending, and what the tests leave out. */
export const CAPITAL_PREFIX = '15';
export const EXCLUDED_PREFIXES: readonly {
  prefix: string;
  why: ExcludedItem['why'];
}[] = [
  { prefix: '39', why: 'transfer' },
  { prefix: '14', why: 'investment' },
];

const longest = <T extends { prefix: string }>(
  rows: readonly T[],
  n: string
): T | undefined =>
  rows
    .filter((r) => n.startsWith(r.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];

/** An income account's default class and line, and whether it was named. */
export function defaultIncomeClass(accountNumber: string): {
  class: 'exempt' | 'other';
  line: IncomeLine | undefined;
  named: boolean;
  note: string | null;
} {
  const r = longest(INCOME_DEFAULTS, accountNumber);
  return r
    ? {
        class: r.class,
        line: r.class === 'other' ? r.line ?? '7' : undefined,
        named: true,
        note: r.note ?? null,
      }
    : { class: 'other', line: '7', named: false, note: null };
}

/** An expense account's default: property, unless named; never connected. */
export function defaultExpenseClass(accountNumber: string): {
  property: boolean;
  directlyConnected: false;
  note: string | null;
} {
  const r = longest(NOT_PROPERTY, accountNumber);
  return { property: !r, directlyConnected: false, note: r?.note ?? null };
}
