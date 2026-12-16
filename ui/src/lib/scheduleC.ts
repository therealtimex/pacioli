/**
 * issue 99 (task 99): the Schedule C summary page's helpers, on
 * `GET /api/view/schedule-c-summary` (agent-tools get_schedule_c_summary):
 * the answer's shape, which company sees the page, the year, the 1099
 * totals in the address, the refusals in words and the CSV's file name.
 */
import { isUs } from './donors';
import type { CompanyView } from './views';

/** The first tax year Pacioli has Schedule C for (its dated table). */
export const SCHEDULE_C_FIRST_YEAR = 2026;
export const SOLE_PROPRIETOR = 'sole-proprietor';

export interface ScheduleCAccount {
  account: string;
  accountNumber: string | null;
  amount: string;
  by: 'company' | 'type' | 'standard' | 'name';
  from?: string;
}
export interface ScheduleCLine {
  line: string;
  part: 'I' | 'II' | 'III';
  label: string;
  kind: 'account' | 'total' | 'listed';
  amount: string | null;
  listed?: true;
  note: string | null;
  accounts: ScheduleCAccount[];
}
export interface ScheduleC {
  status: 'preview';
  /** v2: false while any account is on no line. */
  complete: boolean;
  statusNote: string;
  year: string;
  fromDate: string;
  toDate: string;
  currency: string;
  source: { form: string; instructions: string; checkedOn: string };
  /** issue 172 (task us2): lines F, I and J and the 471(c) treatment. */
  header: ScheduleCHeader;
  lines: ScheduleCLine[];
  meals: {
    line: '24b';
    total: string;
    percent: number;
    deductible: string;
    notDeductible: string;
    rule: string;
    source: string;
  };
  tie: {
    profitAndLoss: string;
    line31: string;
    differences: {
      kind: 'meals-not-deductible' | 'outside' | 'unmapped';
      account?: string;
      amount: string;
      why: string;
    }[];
    ties: boolean;
    difference: string;
    /** v2: accounts on no line and what line 31 leaves out; null: none. */
    unplaced: { accounts: number; amount: string } | null;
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
  }[];
  draws: { account: string; amount: string; note: string }[];
  forThePreparer: {
    item:
      | 'home-office'
      | 'vehicle'
      | 'depreciation'
      | 'self-employment-tax'
      | 'meals-80-percent';
    line: string;
    amount: string | null;
    note: string;
  }[];
  received1099: {
    forms: { form: string; payer: string; amount: string }[];
    total: string;
    line1: string;
    overLine1: boolean;
    note: string;
  };
}

/* ---- issue 172 (task us2): Schedule C's header answers ---- */

export type AccountingMethod = 'cash' | 'accrual' | 'other';
export type Inventory471c = 'inventory' | 'supplies' | 'books';
export type YesNo = 'yes' | 'no';
export type AnswerFrom = 'argument' | 'saved' | 'none';
export const ACCOUNTING_METHODS: AccountingMethod[] = [
  'cash',
  'accrual',
  'other',
];
export const INVENTORY_471C: Inventory471c[] = [
  'inventory',
  'supplies',
  'books',
];
/** As the server keeps it (agent-tools/scheduleCChoices.ts). */
export const OTHER_METHOD_MAX = 60;

interface Stated {
  from: AnswerFrom;
  statedFor: string | null;
  savedOn: string | null;
  actionId: string | null;
  note: string;
}
export interface ScheduleCHeader {
  lineF: Stated & { method: AccountingMethod | null; other: string | null };
  inventory471c: Stated & { choice: Inventory471c | null; source: string };
  lineI: {
    answer: YesNo | null;
    reportablePayees: number;
    markedPayees: number;
    note: string;
  };
  lineJ: Stated & { answer: YesNo | null; asked: boolean };
  labels: { F: string; I: string; J: string; inventory471c: string };
  source: string;
  checkedOn: string;
}

/** A word to say: a locale key and its values. */
export interface Said {
  key: string;
  vars?: Record<string, string | number>;
}
export interface HeaderRow {
  id: 'f' | 'inv' | 'i' | 'j';
  label: string;
  answer: Said;
  /** A second line under the answer (carried, saved on), or null. */
  more: Said | null;
}

const NOT_SET: Said = { key: 'scheduleC.hdr.notSetLine' };
const INVENTORY_KEY: Record<Inventory471c, string> = {
  inventory: 'scheduleC.hdr.invInventory',
  supplies: 'scheduleC.hdr.invSupplies',
  books: 'scheduleC.hdr.invBooks',
};
const carriedSaid = (s: { from: AnswerFrom; statedFor: string | null }) =>
  s.from === 'saved' && s.statedFor
    ? { key: 'scheduleC.hdr.statedFor', vars: { year: s.statedFor } }
    : null;

/**
 * The card's (and the print sheet's) four rows: F, inventory, I, J, each
 * answer in words, never the stored key. `savedOn` gives J's day in the
 * page's format.
 */
export function headerRows(
  h: ScheduleCHeader,
  year: string,
  savedOn: (iso: string) => string
): HeaderRow[] {
  const f = h.lineF;
  const fAnswer: Said = !f.method
    ? NOT_SET
    : f.method === 'other'
    ? { key: 'scheduleC.hdr.otherIs', vars: { words: f.other ?? '' } }
    : {
        key:
          f.method === 'cash' ? 'scheduleC.hdr.cash' : 'scheduleC.hdr.accrual',
      };
  const inv = h.inventory471c;
  const i = h.lineI;
  const iAnswer: Said =
    i.answer === null
      ? { key: 'scheduleC.hdr.iUnknown', vars: { year } }
      : i.answer === 'yes'
      ? { key: 'scheduleC.hdr.iYes', vars: { n: i.reportablePayees } }
      : {
          key: i.markedPayees
            ? 'scheduleC.hdr.iNo'
            : 'scheduleC.hdr.iNoneMarked',
        };
  const j = h.lineJ;
  const jAnswer: Said = !j.asked
    ? { key: 'scheduleC.hdr.jNotAsked' }
    : !j.answer
    ? NOT_SET
    : { key: j.answer === 'yes' ? 'scheduleC.hdr.yes' : 'scheduleC.hdr.no' };
  return [
    {
      id: 'f',
      label: 'scheduleC.hdr.f',
      answer: fAnswer,
      more: carriedSaid(f),
    },
    {
      id: 'inv',
      label: 'scheduleC.hdr.inv',
      answer: inv.choice ? { key: INVENTORY_KEY[inv.choice] } : NOT_SET,
      more: carriedSaid(inv),
    },
    { id: 'i', label: 'scheduleC.hdr.i', answer: iAnswer, more: null },
    {
      id: 'j',
      label: 'scheduleC.hdr.j',
      answer: jAnswer,
      more:
        j.asked && j.from === 'saved' && j.savedOn
          ? { key: 'scheduleC.hdr.savedOn', vars: { date: savedOn(j.savedOn) } }
          : null,
    },
  ];
}

/** The owner's form: each group's pick, '' for "Not set". */
export interface HeaderPicks {
  method: AccountingMethod | '';
  other: string;
  inventory: Inventory471c | '';
  filed: YesNo | '';
}

/** The picks the header shows now (the form's starting point). */
export function headerPicks(h: ScheduleCHeader): HeaderPicks {
  return {
    method: h.lineF.method ?? '',
    other: h.lineF.other ?? '',
    inventory: h.inventory471c.choice ?? '',
    filed: h.lineJ.answer ?? '',
  };
}

/**
 * POST /api/approvals/settings `scheduleCChoices`: only the groups that
 * changed (null clears one); null when nothing did. J is sent only when
 * it's asked (line I is yes).
 */
export function scheduleCChoicesBody(
  year: string,
  was: HeaderPicks,
  now: HeaderPicks,
  jAsked: boolean
): Record<string, string | null> | null {
  const body: Record<string, string | null> = {};
  const other = now.method === 'other' ? now.other.trim() : '';
  if (
    now.method !== was.method ||
    other !== (was.method === 'other' ? was.other.trim() : '')
  ) {
    body.accountingMethod = now.method || null;
    if (now.method === 'other') body.accountingMethodOther = other;
  }
  if (now.inventory !== was.inventory)
    body.inventory471c = now.inventory || null;
  if (jAsked && now.filed !== was.filed) body.filed1099 = now.filed || null;
  return Object.keys(body).length ? { year, ...body } : null;
}

/** Reports → Schedule C: a US company whose type is sole-proprietor. */
export const isSoleProprietor = (
  c: Pick<CompanyView, 'country' | 'organizationType'> | null | undefined
) => !!c && isUs(c.country) && c.organizationType === SOLE_PROPRIETOR;

/**
 * The year to show: the address's, else the latest year that has ended
 * (the one an owner files for), never before the table's first.
 */
export function scheduleCYearOf(q: unknown, today: string): string {
  if (typeof q === 'string' && /^\d{4}$/.test(q)) return q;
  return String(Math.max(SCHEDULE_C_FIRST_YEAR, Number(today.slice(0, 4)) - 1));
}

/** The years to choose from: this year back to the table's first. */
export function scheduleCYears(today: string, shown: string): string[] {
  const last = Math.max(Number(today.slice(0, 4)), Number(shown));
  const out: string[] = [];
  for (let y = last; y >= SCHEDULE_C_FIRST_YEAR; y--) out.push(String(y));
  return out;
}

/** A 1099 total typed on the page: "" (none) or a plain amount. */
export function amount1099(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[,\s]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? s : null;
}

/** The view's query: the year, and the 1099 totals given. */
export function scheduleCQuery(
  year: string,
  nec: string | null,
  k: string | null
): Record<string, string> {
  return {
    year,
    ...(nec ? { nec } : {}),
    ...(k ? { k } : {}),
  };
}

/** The view's refusals the page says in words (not as an error). */
export function scheduleCRefusalKey(err: unknown): string | null {
  const d = (
    err as {
      details?: { reason?: unknown; field?: unknown; countryCode?: unknown };
    } | null
  )?.details;
  if (d?.reason === 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR')
    // ui r185 (sweep 470(2), words-r185 W3): off the US, the country is
    // why, not the type.
    return 'countryCode' in d && d.countryCode !== 'us'
      ? 'scheduleC.refused.notUs'
      : 'scheduleC.refused.notSoleProprietor';
  if (d?.field === 'year') return 'scheduleC.refused.year';
  return null;
}

/** A line's own words (vi/pl under the printed English label). */
export const scheduleCLineKey = (line: string) => `scheduleC.line.${line}`;

/** How an account came to be on its line, in words. */
export const scheduleCByKey = (by: string) => `scheduleC.by.${by}`;

export const scheduleCFileName = (r: Pick<ScheduleC, 'year'>) =>
  `schedule-c-${r.year}-preview.csv`;
