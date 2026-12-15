/**
 * issue 102 (ui r159): the Form 1120 summary page's helpers, on
 * `GET /api/view/form-1120-summary` (agent-tools get_form_1120_summary,
 * core2 r139e/r140): the answer's shape, which company sees the page, the
 * year and the tax depreciation in the address, the refusals in words,
 * which way a tie misses (never a signed amount in words, Product/UX
 * words-r159 S3-2) and the CSV's file name. Form 1120-S (r159b) reads the
 * same parts.
 */
import { isUs } from './donors';
import { amount1099 } from './scheduleC';
import type { CompanyView } from './views';

/** The first tax year Pacioli has Form 1120 for (its dated table). */
export const FORM_1120_FIRST_YEAR = 2025;
/**
 * Task vp1 (issue 154, Product/UX ga4 ask 4 S4-2): the last tax year
 * Pacioli has the IRS form for, for Forms 1120, 1120-S and 1065 alike (the
 * server's FORM_1120_YEARS, FORM_1120S_YEARS and FORM_1065_YEARS; a spec
 * pins it to them). A page opens on it rather than on a year the IRS hasn't
 * published.
 */
export const FORM_1120_LAST_YEAR = 2025;
export const C_CORPORATION = 'c-corp';

export type PlacedBy = 'company' | 'type' | 'standard' | 'name';

export interface Form1120Account {
  account: string;
  accountNumber: string | null;
  amount: string;
  by: PlacedBy;
  from?: string;
}
export interface Form1120Line {
  line: string;
  label: string;
  kind: 'account' | 'total' | 'listed';
  /** null: listed, the preparer's. */
  amount: string | null;
  note: string | null;
  accounts: Form1120Account[];
}
export interface ScheduleLLine {
  line: string;
  label: string;
  /** "less" lines: in parentheses; `net` is (b)/(d). */
  less: boolean;
  beginning: string;
  end: string;
  net: { beginning: string; end: string } | null;
  accounts: {
    account: string;
    accountNumber: string | null;
    beginning: string;
    end: string;
    by: string;
    from?: string;
  }[];
}
export interface Form1120Payment {
  date: string;
  account: string;
  amount: string;
  referenceType: string;
  referenceName: string;
}
export interface Form1120 {
  status: 'preview';
  /** false while any account is on no line (line 28 isn't final). */
  complete: boolean;
  statusNote: string;
  taxYear: string;
  fromDate: string;
  toDate: string;
  /** Not 12: a short (or long) tax year. */
  months: number;
  currency: string;
  source: { form: string; instructions: string; checkedOn: string };
  /** The tax depreciation line 20 uses (given or saved), or null. */
  taxDepreciation: string | null;
  /** issue 143 (task set4): where it came from, and the owner's saved figure. */
  taxDepreciationFrom: TaxDepreciationFrom;
  page1: Form1120Line[];
  meals: {
    line: string;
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
      kind: string;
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
    by: string;
    why: string;
  }[];
  unmapped: {
    account: string;
    accountNumber: string | null;
    rootType: string;
    amount: string;
    why: string;
  }[];
  scheduleL: {
    lines: ScheduleLLine[];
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
  scheduleM1: {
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
      line: string;
      key: string;
      amount: string;
      accounts: {
        account: string;
        accountNumber: string | null;
        amount: string;
      }[];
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
  scheduleM2: {
    lines: {
      line: string;
      label: string;
      amount: string | null;
      /** core2 r155: on line 1 when it carries last year's line 8. */
      note?: string | null;
    }[];
    items: (Form1120Payment & {
      line: string;
      party: string | null;
      against: string[];
      remark: string | null;
      note: string | null;
      /**
       * core2 r153: false on a declaration paid and counted in an earlier
       * year: listed, not counted in this year's line.
       */
      counted?: false;
    })[];
    tie: {
      line8: string;
      scheduleL25: string;
      ties: boolean;
      difference: string;
      note: string;
      /**
       * core2 r156: the tie note's sentences after its opener ([] when
       * nothing is named): the page says its own opener, then these.
       */
      reasons?: string[];
    };
    paidFromLastYear?: {
      payments: Form1120Payment[];
      total: string;
      note: string | null;
    };
  };
  estimatedTax: {
    accounts: { account: string; accountNumber: string | null; by: string }[];
    payments: (Form1120Payment & { installment: number | null })[];
    installments: {
      installment: number;
      printed: string;
      due: string;
      paid: string;
    }[];
    total: string;
    line: string;
    earlierYear: { payments: Form1120Payment[]; total: string };
    paidToExpense: {
      account: string;
      amount: string;
      references: string[];
      payments: { date: string; amount: string; referenceName: string }[];
    }[];
    note: string;
    source: string;
  };
  schedules: {
    /** The server's English; the page says its own (ui r159a). */
    note: string;
    smallCorporation?: {
      small: boolean;
      limit: string;
    } & Record<string, unknown>;
    L?: 'required' | 'notRequired';
    M1?: 'required' | 'notRequired' | 'M3Instead';
    M2?: 'required' | 'notRequired';
    M3?: 'required' | 'notRequired';
    /** Schedule K question 13's ask when it's Yes. */
    distributions?: { cash: string; property: string } | null;
    limits?: ({ id: string; amount: string } & Record<string, unknown>)[];
  } & Record<string, unknown>;
  forThePreparer: {
    item: string;
    line: string;
    amount: string | null;
    note: string;
  }[];
}

/** Reports → Form 1120: a US company whose type is c-corp. */
export const isCCorporation = (
  c: Pick<CompanyView, 'country' | 'organizationType'> | null | undefined
) => !!c && isUs(c.country) && c.organizationType === C_CORPORATION;

/**
 * The year to show: the address's, else the latest year that has ended
 * (the one a return is filed for), kept within the table: never before its
 * first year, nor after its last (task vp1: in January 2027 that's still
 * 2025, not 2026, which has no form yet).
 */
export function form1120YearOf(q: unknown, today: string): string {
  if (typeof q === 'string' && /^\d{4}$/.test(q)) return q;
  const ended = Number(today.slice(0, 4)) - 1;
  return String(
    Math.min(FORM_1120_LAST_YEAR, Math.max(FORM_1120_FIRST_YEAR, ended))
  );
}

/** The years to choose from: this year back to the table's first. */
export function form1120Years(today: string, shown: string): string[] {
  const last = Math.max(Number(today.slice(0, 4)), Number(shown));
  const out: string[] = [];
  for (let y = last; y >= FORM_1120_FIRST_YEAR; y--) out.push(String(y));
  return out;
}

/**
 * issue 143 (task set4): which tax depreciation a summary used: the
 * address's (`argument`), the owner's saved one, or none (the books');
 * `saved` is the owner's figure for the year, also when the address
 * overrides it.
 */
export interface TaxDepreciationFrom {
  from: 'argument' | 'saved' | 'none';
  saved: {
    amount: string;
    source: string;
    savedOn: string | null;
    actionId: string | null;
  } | null;
  note: string;
}

/** The tax depreciation typed or in the address: a plain dollar amount. */
export const taxDepreciationOf = (v: unknown): string | null => amount1099(v);

/** The view's query: the year, and the tax depreciation when given. */
export function form1120Query(
  taxYear: string,
  taxDepreciation: string | null
): Record<string, string> {
  return { taxYear, ...(taxDepreciation ? { taxDepreciation } : {}) };
}

/** A refusal the page says in words (not as an error). */
export type Form1120Refusal =
  | {
      kind: 'type';
      /** The type on the tax year's last day; null: none set. */
      type: string | null;
      /** core-dev-2: the year's last day, once the details carry it. */
      onDay: string | null;
      /** Form 1120-S (ui r161): the day the company becomes one, if later. */
      sFrom?: string | null;
      /** Form 1120-S: the company's country code when refused for it. */
      country?: string | null;
    }
  | { kind: 'later' | 'earlier'; years: string[] }
  | { kind: 'noFiscalYear' };

export function form1120Refusal(
  err: unknown,
  year: string,
  reason = 'FORM_1120_NOT_A_C_CORPORATION'
): Form1120Refusal | null {
  const d = (err as { details?: Record<string, unknown> } | null)?.details;
  if (!d) return null;
  if (d.reason === reason)
    return {
      kind: 'type',
      type: typeof d.organizationType === 'string' ? d.organizationType : null,
      // Form 1120-S's refusal names the day as `day` (ui r161).
      onDay:
        typeof d.onDay === 'string'
          ? d.onDay
          : typeof d.day === 'string'
          ? d.day
          : null,
      ...(typeof d.sCorporationFrom === 'string'
        ? { sFrom: d.sCorporationFrom }
        : {}),
      // Form 1120-S: said only when not a US company (its own refusal).
      ...(typeof d.countryCode === 'string' && d.countryCode !== 'us'
        ? { country: d.countryCode }
        : {}),
    };
  if (d.field !== 'taxYear') return null;
  if (!Array.isArray(d.years)) return { kind: 'noFiscalYear' };
  const years = d.years.map(String);
  return { kind: laterThanTable(year, years) ? 'later' : 'earlier', years };
}

/** Whether a year refused as not in the table is after every one in it. */
export function laterThanTable(year: string, years: string[]): boolean {
  return years.length > 0 && years.every((y) => Number(year) > Number(y));
}

/**
 * The return a company of another type files (Product/UX S3-1), and the
 * page for it here when there is one.
 */
export function returnFor(
  type: string | null
): { form: string; to: string | null } | null {
  switch (type) {
    case 's-corp':
      return { form: 'Form 1120-S', to: '/form-1120-s' };
    case 'c-corp':
      return { form: 'Form 1120', to: '/form-1120' };
    case 'sole-proprietor':
      return { form: 'Schedule C (Form 1040)', to: '/schedule-c' };
    case 'partnership':
      // ui r162 (issue 100 P5): its page now.
      return { form: 'Form 1065', to: '/form-1065' };
    case 'nonprofit':
      return { form: 'Form 990', to: null };
    default:
      return null;
  }
}

export const cents = (v: string): bigint => {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim());
  if (!m) return 0n;
  const c = BigInt(m[2]) * 100n + BigInt((m[3] ?? '0').padEnd(2, '0'));
  return m[1] === '-' ? -c : c;
};
const fromCents = (c: bigint) =>
  `${c / 100n}.${String(c % 100n).padStart(2, '0')}`;

/**
 * Which way `a` misses `b`, never signed (Product/UX S3-2): null when
 * equal, else 'more' or 'less' with the amount as a plain positive figure.
 */
export function missBy(
  a: string,
  b: string
): { way: 'more' | 'less'; amount: string } | null {
  const d = cents(a) - cents(b);
  if (d === 0n) return null;
  return { way: d > 0n ? 'more' : 'less', amount: fromCents(d > 0n ? d : -d) };
}

/** A signed server difference, as a way and a plain amount. */
export function wayOf(
  signed: string
): { way: 'more' | 'less'; amount: string } | null {
  return missBy(signed, '0');
}

/**
 * ui r159a (Product/UX r159 S3-1, words-r159a): "Which schedules are
 * required" in the page's words from the fields; the server's English note
 * only for a combination the page doesn't know. `money` groups an amount.
 */
export function schedulesWords(
  s: Form1120['schedules'],
  money: (v: string) => string,
  t: (key: string, params?: Record<string, string | number>) => string
): string {
  const all = [s.L, s.M1, s.M2];
  if (all.every((x) => x === 'required') && s.M3 !== 'required')
    return t('f1120.schedules.required');
  if (
    all.every((x) => x === 'notRequired') &&
    s.smallCorporation?.small &&
    s.distributions
  )
    return t('f1120.schedules.small', {
      limit: money(s.smallCorporation.limit),
      cash: money(s.distributions.cash),
      property: money(s.distributions.property),
    });
  const m3 = s.limits?.find((l) => l.id === 'scheduleM3');
  if (
    s.M1 === 'M3Instead' &&
    s.M3 === 'required' &&
    s.L === 'required' &&
    s.M2 === 'required' &&
    m3
  )
    return t('f1120.schedules.m3', { limit: money(m3.amount) });
  return s.note;
}

export const form1120FileName = (r: Pick<Form1120, 'taxYear'>) =>
  `form-1120-${r.taxYear}-preview.csv`;
