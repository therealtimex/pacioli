/**
 * issue 101 (ui r161, words-r161 with Product/UX's answers): the Form
 * 1120-S summary page's helpers, on `GET /api/view/form-1120s-summary`
 * (agent-tools get_form_1120s_summary, tools r157–r165). The page shares
 * Form 1120's year, tax depreciation (line 14 here), refusals and
 * never-signed ties (lib/form1120.ts); this adds the answer's shape, who
 * sees the page, the S-corporation start against the year, the schedules
 * in words, the opening AAA and the checks.
 */
import { isUs } from './donors';
import type {
  Form1120,
  Form1120Account,
  ScheduleLLine,
  TaxDepreciationFrom,
} from './form1120';
import type { CompanyView } from './views';

export const S_CORPORATION = 's-corp';

type T = (key: string, params?: Record<string, string | number>) => string;

export interface Form1120SLine {
  line: string;
  label: string;
  kind: string;
  /** null: listed, the preparer's. */
  amount: string | null;
  note: string | null;
  accounts: Form1120Account[];
  /** The form's or instructions' line it follows, when the server says. */
  source?: string;
}
export interface Form1120SDistribution {
  date: string;
  account: string;
  amount: string;
  kind: 'cash' | 'property' | 'stock';
  party: string | null;
  referenceType: string;
  referenceName: string;
}
export type AAAOpeningBy = 'stated' | 'rolled' | 'firstSYear' | 'unknown';
export interface Form1120SCheck {
  check: 'no-wages' | 'out-of-proportion' | 'beyond-aaa' | string;
  shareholder: string | null;
  status: 'flag' | 'unknown' | string;
  amount: string | null;
  note: string;
  toState?: { setting: string; party?: string };
}
export interface Form1120SK1 {
  shareholder: string;
  shareDays: number;
  percent: string;
  boxes: { box: string; kLine: string; label: string; amount: string }[];
  /** Box 16 code D: the shareholder's own distributions. */
  distributions: string;
}

export interface Form1120S {
  status: 'preview';
  complete: boolean;
  statusNote: string;
  taxYear: string;
  fromDate: string;
  toDate: string;
  months: number;
  currency: string;
  taxDepreciation: string | null;
  /** issue 143 (task set4): where line 14's figure came from. */
  taxDepreciationFrom: TaxDepreciationFrom;
  source: {
    form: string;
    instructions: string;
    k1Instructions: string;
    checkedOn: string;
  };
  page1: Form1120SLine[];
  meals: {
    line: string;
    total: string;
    percent: number;
    deductible: string;
    notDeductible: string;
  };
  scheduleK: Form1120SLine[];
  tie: {
    netIncomePerBooks: string;
    line18: string;
    differences: Form1120['tie']['differences'];
    ties: boolean;
    difference: string;
    note: string;
  };
  outside: Form1120['outside'];
  unmapped: Form1120['unmapped'];
  scheduleL: {
    lines: ScheduleLLine[];
    unmapped: Form1120['scheduleL']['unmapped'];
    tie: {
      totalAssets: { beginning: string; end: string };
      line15: { beginning: string; end: string };
      line27: { beginning: string; end: string };
      ties: boolean;
      note: string;
    };
  };
  scheduleM1: {
    state: 'required' | 'notRequired' | 'M3Instead';
    note: string;
    lines: Form1120['scheduleM1']['lines'];
    items: Form1120['scheduleM1']['items'];
    tie: {
      line8: string;
      line18: string;
      ties: boolean;
      difference: string;
      note: string;
    };
  };
  scheduleM2: {
    lines: {
      line: string;
      label: string;
      aaa: string | null;
      ptep: string | null;
      accumulatedEP: string | null;
      otherAdjustments: string | null;
    }[];
    opening: {
      amount: string | null;
      by: AAAOpeningBy | string;
      note: string;
      toState?: { setting: string; fiscalYear?: string };
    };
    distributions: Form1120SDistribution[];
    note: string;
  };
  schedules: {
    note: string;
    smallCorporation?: {
      small: boolean;
      limit: string;
      question11?: boolean;
    } & Record<string, unknown>;
    L?: 'required' | 'notRequired';
    M1?: 'required' | 'notRequired' | 'M3Instead';
    M2?: 'required' | 'notRequired';
    M3?: 'required' | 'notRequired';
    limits?: ({ id: string; amount: string } & Record<string, unknown>)[];
  } & Record<string, unknown>;
  /**
   * null while the year's shareholders aren't all recorded (the view's
   * k1Note says why; ui r163b, verifier's milestone S2).
   */
  k1: Form1120SK1[] | null;
  k1Note: string;
  checks: Form1120SCheck[];
  forThePreparer: Form1120['forThePreparer'];
}

/** Reports → Form 1120-S: a US company whose type is s-corp. */
export const isSCorporation = (
  c: Pick<CompanyView, 'country' | 'organizationType'> | null | undefined
) => !!c && isUs(c.country) && c.organizationType === S_CORPORATION;

export const form1120SFileName = (r: Pick<Form1120S, 'taxYear'>) =>
  `form-1120-s-${r.taxYear}-preview.csv`;

const mmddOf = (fiscalYearStart: string | null | undefined) =>
  /^\d{4}-(\d{2}-\d{2})$/.exec(fiscalYearStart ?? '')?.[1] ?? '01-01';

/**
 * Product/UX words-r161 S3-1 (and its Correction): what follows the
 * refusal's first sentence. `day`: the first day refused; `sFrom`: the
 * day the company becomes an S corporation, if later; `fiscalYearStart`:
 * any year's start (its month and day).
 * - Refused on a day after the year's start: the S status ended inside
 *   the year, two short tax years (IRC 1362(e)).
 * - S from inside the year: an election takes effect at the start of a
 *   tax year (IRC 1362(b)), so that date is the preparer's to check.
 * - S from after it: the first tax year that starts on or after that day.
 */
export function sRefusalNext(
  day: string | null,
  sFrom: string | null | undefined,
  shownYear: string,
  fiscalYearStart: string | null | undefined
): { key: string; params: Record<string, string> } | null {
  const mmdd = mmddOf(fiscalYearStart);
  const yearStart = `${shownYear}-${mmdd}`;
  if (day && day > yearStart)
    return { key: 'f1120s.refused.ended', params: {} };
  if (!sFrom) return null;
  const nextStart = `${Number(shownYear) + 1}-${mmdd}`;
  if (sFrom > yearStart && sFrom < nextStart)
    return { key: 'f1120s.refused.fromInside', params: { date: sFrom } };
  const y = Number(sFrom.slice(0, 4));
  return {
    key: 'f1120s.refused.fromLater',
    params: {
      date: sFrom,
      year: String(`${y}-${mmdd}` >= sFrom ? y : y + 1),
    },
  };
}

/**
 * Which schedules are required, in the page's words (words-r161;
 * Product/UX S4: question 11's number from the server's table when it
 * moves). The server's English only for a combination the page doesn't know.
 */
export function schedulesWords1120S(
  s: Form1120S['schedules'],
  money: (v: string) => string,
  t: T
): string {
  // Product/UX S4: the question's number from the server (question11).
  const question =
    Object.keys(s.smallCorporation ?? {})
      .map((k) => /^question(\d+)$/.exec(k)?.[1])
      .find(Boolean) ?? '11';
  if (s.L === 'required' && s.M1 === 'required' && s.M2 === 'required')
    return t('f1120.schedules.required');
  if (
    s.L === 'notRequired' &&
    s.M1 === 'notRequired' &&
    s.M2 === 'required' &&
    s.smallCorporation?.small
  )
    return t('f1120s.schedules.small', {
      limit: money(s.smallCorporation.limit),
      question,
    });
  const m3 = s.limits?.find((l) => l.id === 'scheduleM3');
  if (s.M1 === 'M3Instead' && s.M3 === 'required' && s.L === 'required' && m3)
    return t('f1120.schedules.m3', { limit: money(m3.amount) });
  return s.note;
}

/** Line 1 of column (a), by how it is known (words-r161). */
export function openingKey(by: string): string | null {
  return (
    (
      {
        stated: 'f1120s.opening.stated',
        rolled: 'f1120s.opening.rolled',
        firstSYear: 'f1120s.opening.firstSYear',
        unknown: 'f1120s.opening.unknown',
      } as Record<string, string>
    )[by] ?? null
  );
}

/** A K-1's percent without trailing zeros: "60.0000" → "60". */
export const percentWords = (p: string) =>
  p.includes('.') ? p.replace(/\.?0+$/, '') : p;

/** The approval card's names and statuses (Product/UX Q3, ui r156). */
export const CHECK_NAMES: Record<string, string> = {
  'no-wages': 'distChecks.name.wages',
  'out-of-proportion': 'distChecks.name.proportion',
  'beyond-aaa': 'distChecks.name.aaa',
};
export const CHECK_STATUSES: Record<string, string> = {
  flag: 'distChecks.status.listed',
  unknown: 'distChecks.status.unknown',
};
