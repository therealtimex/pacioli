import type { SavedEarlier } from './earlierReturns';
import type { CitLedger, CitVndSource } from './citVnd';
/**
 * issue 109 part 3 (ui r144): Vietnam's annual corporate income tax return,
 * 03/TNDN, a read-only preview from `GET /api/view/cit-return`
 * (agent-tools get_cit_return, agent r184). The page's question lives in
 * the address (year, a stated rate, the non-deductible expense accounts,
 * an earlier year's tax booked in Q1), so a reload reads it once.
 *
 * No Vue, no DOM: the query from the inputs, the view's refusals in the
 * session's words, the not-filled lines grouped by why, and the CSV.
 * Tested in ui/tests/testUiR144.spec.ts.
 */
import { csvCell } from './vatReturn';
import { wholeDong } from './pitReturn';
import { toUnits } from './money';
import type { TaxDeadline } from './taxDue';
import type { CitExemption } from './citQuarters';
import type { NotByBank } from './view';
import { hiddenChartTypeOf } from './organizationType';

/** The first year Circular 89/2026's 03/TNDN finalises (the view's floor). */
export const CIT_RETURN_FIRST_YEAR = 2026;

export interface CitReturnB4Row {
  code: string;
  amount: string;
  accounts: string[];
  alreadyCounted?: string[];
  note?: string;
}
export interface CitReturnPayment {
  name: string;
  date: string;
  forYear: string;
}
export interface CitReturnIndicator {
  id: string;
  label: string;
  /** An amount ("123.00"), a percent (C7a, C8a), or null (C8a at 20%). */
  value: string | number | null;
  basis?: 'books' | 'secondary' | 'stated' | string;
  from?: string;
  /** B4: the accounts named, each with its year's amount. */
  accounts?: CitReturnB4Row[];
  note?: string;
  /** B4: what Pacioli doesn't check (purchases paid in cash). */
  notChecked?: string;
  /** B4, issue 293: paid in cash in the year, and in the one before. */
  notByBank?: NotByBank | null;
  notByBankYearBefore?: NotByBank | null;
  /** G1, issue 400: what came back of it. */
  takenBack?: { name: string; date: string; amount: string }[];
  /** G2: the payments counted, and the window they're counted in. */
  payments?: CitReturnPayment[];
  window?: { from: string; to: string; note: string };
}
export interface CitReturnIssue {
  code: string;
  message: string;
  basis?: string;
  entries?: string[];
  loss?: string;
  from?: string;
  [k: string]: unknown;
}
export interface CitReturn {
  /** issue 287: the owner hasn't saved the VAT method. */
  vatMethodNotSaved?: { message: string; before?: string };
  ledger?: CitLedger;
  vndFrom?: CitVndSource;
  q1SetAside?: string;
  preview: string;
  form: string;
  year: number;
  period: { from: string; to: string };
  /** issue 109 F: when the form and its tax are due. */
  deadline: TaxDeadline | null;
  source: { read: string; rates: string };
  currency: string;
  indicators: CitReturnIndicator[];
  result: { kind: 'payable' | 'overpaid' | 'settled'; amount: string };
  loss: string | null;
  notFilled: {
    id: string;
    label: string;
    why: string;
    value: null;
    /** issue 270: C2 of a cooperative, the exemption of its fund. */
    note?: string;
  }[];
  appendices: { form: string; filled: boolean; why: string }[];
  provisional: {
    share: {
      percent: number;
      basis: string;
      of: string;
      amount: string;
      cite?: string;
    };
    meetsShare: boolean;
    issues: CitReturnIssue[];
  };
  issues: CitReturnIssue[];
  note: string;
  /** Issue 277: what the owner entered of the earlier returns. */
  earlierReturns?: SavedEarlier;
  /** get_cit_quarters' Decree 141/2026 check (null before 2026). */
  exemption?: CitExemption | null;
  /**
   * ui r188 (issue 111 P3, core2 r184): a company with a related party
   * gets the interest cap, a block beside the form (no form figure moves).
   */
  interestCap?: CitReturnInterestCap;
}

/** The interest cap's block as get_cit_return gives it (core2 r184). */
export interface CitReturnInterestCap {
  title: string;
  why: string;
  help: string;
  /** Until an interest account is named: the prompt, and no rows. */
  prompt?: string;
  rows?: { id: string; label: string; value: string; accounts?: string[] }[];
  over?: string;
  note?: string;
  /** Task fx111: Pacioli's own exchange differences, left out. */
  exchangeDifferences?: { losses: string; gains: string; entries: string[] };
  exchangeNote?: string;
  formUnchanged: true;
}

/** The page's inputs, as typed (strings; the accounts as codes). */
export interface CitReturnInputs {
  year: string;
  rate: string;
  nonDeductibleAccounts: string[];
  priorYearInQ1: string;
  /** ui r188: the 635 accounts that hold loan interest (the cap). */
  interestAccounts: string[];
  /** ui r188: the 515 accounts that hold interest earned (netted). */
  interestIncomeAccounts: string[];
}
type Problems = Partial<Record<keyof CitReturnInputs, string>>;

/**
 * A stated rate as the view takes it ("15", "17.5"; a comma as the decimal
 * mark too), above 0 and at most 50; '' for none (the general 20%); null
 * for anything else.
 */
export function rateOf(v: string): string | null {
  const s = v.trim().replace(/\s*%$/, '').replace(',', '.');
  if (!s) return '';
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  if (!(n > 0 && n <= 50)) return null;
  // "15.0" → "15", "17.50" → "17.5": what the view and the address keep.
  return String(n);
}

/** The inputs that name accounts, each sent comma-separated. */
const ACCOUNT_LISTS = [
  'nonDeductibleAccounts',
  'interestAccounts',
  'interestIncomeAccounts',
] as const;

/** The view's query from the inputs, or what is wrong at each field. */
export function citReturnQuery(
  i: CitReturnInputs,
  /**
   * issue 130: lists the address names even when empty ("none for this
   * view", over the owner's saved list): sent as an empty value.
   */
  present: readonly CitChoiceKey[] = []
): { query: Record<string, string> } | { problems: Problems } {
  const problems: Problems = {};
  const query: Record<string, string> = {};
  if (!/^\d{4}$/.test(i.year) || Number(i.year) < CIT_RETURN_FIRST_YEAR)
    problems.year = 'citQuarters.problem.year';
  else query.year = i.year;
  const rate = rateOf(i.rate);
  if (rate === null) problems.rate = 'citReturn.problem.rate';
  else if (rate || present.includes('rate')) query.rate = rate;
  for (const field of ACCOUNT_LISTS) {
    const codes = [...new Set(i[field].map((c) => c.trim()).filter(Boolean))];
    if (codes.some((c) => c.includes(',') || c.length > 40))
      problems[field] = 'citReturn.problem.accounts';
    else if (codes.length || present.includes(field))
      query[field] = codes.join(',');
  }
  const prior = i.priorYearInQ1.trim();
  if (prior) {
    const d = wholeDong(prior, 18);
    if (d === null) problems.priorYearInQ1 = 'citQuarters.problem.amount';
    else query.priorYearInQ1 = d;
  }
  return Object.keys(problems).length ? { problems } : { query };
}

/** The inputs from the address (strings; '' or [] where not given). */
export function citReturnInputsOf(q: Record<string, unknown>): CitReturnInputs {
  const s = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
  const list = (k: string) =>
    s(k)
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
  return {
    year: s('year'),
    rate: s('rate'),
    nonDeductibleAccounts: list('nonDeductibleAccounts'),
    priorYearInQ1: s('priorYearInQ1'),
    interestAccounts: list('interestAccounts'),
    interestIncomeAccounts: list('interestIncomeAccounts'),
  };
}

/**
 * Task vn11 (issue 109): the rate the year before points to (the tool's
 * CIT_RATE_CHECK), in the session's words: why it's said, then what the tax
 * here is at. A reason this page doesn't know yet: the server's text.
 */
export function rateIssueWords(
  i: CitReturnIssue,
  year: number,
  t: (key: string, params?: Record<string, string | number>) => string,
  money: (v: string) => string
): string {
  const why =
    i.why === 'differs' && Number(i.months) < 12 ? 'differsSoFar' : i.why;
  if (
    ![
      'lower',
      'differs',
      'differsSoFar',
      'nothingBooked',
      'someMonths',
      'leftOut',
      'tt132',
    ].includes(String(why))
  )
    return i.message;
  const params = {
    year,
    prior: Number(i.priorYear),
    total: i.priorYearTotal == null ? '' : money(String(i.priorYearTotal)),
    months: Number(i.months),
    rate: Number(i.pointsTo),
    given: Number(i.stated),
  };
  return `${t(`citReturn.issue.rate.${String(why)}`, params)} ${t(
    `citReturn.issue.rate.${i.stated ? 'atGiven' : 'atGeneral'}`,
    params
  )}`;
}

/**
 * ui r148 (issue 110): the income statement 03/TNDN reads A1 and the net
 * revenue from: B02-DN for a company on Circular 99 (agent r187), B02-DNN
 * on Circular 133, B02-DNSN for a micro-enterprise (issue 116, line 03).
 * Taken from A1's own source ("B02-DN line 50"), else by the company's
 * organization type.
 */
export function incomeStatementOf(
  ret: Pick<CitReturn, 'indicators'>,
  organizationType: string | null | undefined
): 'B02-DN' | 'B02-DNN' | 'B02-DNSN' {
  const from = ret.indicators.find((i) => i.id === 'A1')?.from ?? '';
  const named = /\b(B02-DN(?:N|SN)?)\b/.exec(from)?.[1];
  if (named === 'B02-DN' || named === 'B02-DNN' || named === 'B02-DNSN')
    return named;
  if (organizationType === 'micro') return 'B02-DNSN';
  return organizationType === 'tt99' ? 'B02-DN' : 'B02-DNN';
}

/**
 * Issue 116 piece 5: the line A1 is read from: its own source ("B02-DNSN
 * line 03"), else 03 on B02-DNSN and 50 on the others.
 */
export function profitLineOf(
  ret: Pick<CitReturn, 'indicators'>,
  form: string
): string {
  const from = ret.indicators.find((i) => i.id === 'A1')?.from ?? '';
  return (
    /\bline\s+(\d+)/.exec(from)?.[1] ?? (form === 'B02-DNSN' ? '03' : '50')
  );
}

/**
 * Issue 116 piece 5: the hidden-chart type the CIT return isn't read for.
 * A micro-enterprise is read now (its own B02-DNSN; the server refuses the
 * years and groups it can't give, saying why); a household isn't.
 */
export const citReturnHiddenType = (
  organizationType: string | null | undefined
): string | null => {
  const hidden = hiddenChartTypeOf(organizationType);
  return hidden === 'micro' ? null : hidden;
};

/**
 * A refusal of the whole question in the session's words (an i18n key),
 * or null for another error: a year before 2026, a fiscal year not from
 * 1 January, a company outside Vietnam.
 */
export function citReturnRefusalKey(err: unknown, owner = true): string | null {
  const year = citYearRefusal(err);
  if (year) return citYearRefusedKey('citReturn', year, owner);
  const e = err as { code?: unknown; details?: { field?: unknown } } | null;
  if (e?.code === 'BUSINESS_RULE_VIOLATION' && e.details?.field === 'region')
    return 'citQuarters.refused.notVietnam';
  return null;
}

/** Issue 116 piece 5: the server's reasons a whole year has no figures. */
const YEAR_REASONS: Record<string, string> = {
  CIT_RETURN_FORM_NOT_VERIFIED: 'formNotVerified',
  CIT_RETURN_CALENDAR_YEAR_ONLY: 'calendarYearOnly',
  CIT_RETURN_TT132_YEAR: 'tt132Year',
  CIT_RETURN_TYPE_CHANGED: 'typeChanged',
  CIT_RETURN_NO_TAX_GROUP: 'noTaxGroup',
  CIT_RETURN_TAX_GROUP_CHANGED: 'taxGroupChanged',
  CIT_RETURN_CIT_ON_REVENUE: 'citOnRevenue',
  CIT_RETURN_FOREIGN_BOOKS: 'foreignBooks',
};

/**
 * Issue 116 piece 5 (Product/UX S2-2): why the whole year has no return
 * (or quarters), as a short key, or null: the page then shows only the
 * year and Show, with the note under them.
 */
export function citYearRefusal(err: unknown): string | null {
  const e = err as {
    code?: unknown;
    details?: { reason?: unknown };
  } | null;
  if (e?.code !== 'BUSINESS_RULE_VIOLATION') return null;
  return YEAR_REASONS[String(e.details?.reason)] ?? null;
}

/**
 * Issue 116 follow-up (Product/UX S3-2): the first year a CIT page lists:
 * `first`, or the year the books start (the first day anything posts) if
 * later, but never after this year.
 */
export function citFirstYear(
  first: number,
  booksStart: string | null | undefined,
  thisYear: string
): number {
  const b = /^\d{4}/.test(booksStart ?? '')
    ? Number((booksStart as string).slice(0, 4))
    : 0;
  return Math.max(first, Math.min(b, Number(thisYear)));
}

/**
 * Issue 116 follow-up (Product/UX S3-1): the words for a refused year. Only
 * the owner's sign-in sets the tax group, so anyone else is told the owner
 * sets it.
 */
export function citYearRefusedKey(
  page: 'citReturn' | 'citQuarters',
  reason: string,
  owner: boolean
): string {
  if (reason === 'noTaxGroup' && !owner)
    return `${page}.refused.noTaxGroupByOwner`;
  return `${page}.refused.${reason}`;
}

/**
 * Product/UX S2-1: a year the page can't give for the company's circular
 * or type: opened with no year in the address, the page goes on to this
 * year.
 */
export const CIT_YEAR_TRY_NEXT = ['tt132Year', 'typeChanged'];

/**
 * Product/UX Q1: the way on from a refused year: the tax group's card in
 * Settings, or the Tax on revenue page on the year's last quarter (this
 * year: none, so today's). Product/UX S4-3: a Circular 132 year's next
 * year on the same page, once that year has begun. Null for the rest.
 */
export function citYearLink(
  reason: string | null,
  year: string,
  thisYear: string,
  /**
   * Verifier v35 S3-2, Product/UX fu S3: whether this sign-in may follow
   * a link into a page (lib/credentials linkMayOpen): Settings' tax group
   * row is the owner's (issue 247: the page itself is everyone's, its
   * company rows aren't); Tax on revenue isn't a viewer's.
   */
  mayOpen: (page: string) => boolean = () => true
): {
  to: { name?: string; query: Record<string, string> };
  key: string;
  params?: Record<string, string>;
} | null {
  if (reason === 'tt132Year' && /^\d{4}$/.test(year)) {
    const next = String(Number(year) + 1);
    if (next > thisYear) return null;
    return {
      to: { query: { year: next } },
      key: 'citReturn.refused.nextYearLink',
      params: { year: next },
    };
  }
  if (reason === 'noTaxGroup')
    return mayOpen('settings')
      ? {
          to: { name: 'settings', query: { focus: 'tax-group' } },
          key: 'citReturn.refused.taxGroupLink',
        }
      : null;
  if (reason === 'citOnRevenue')
    return mayOpen('revenue-tax')
      ? {
          to: {
            name: 'revenue-tax',
            query: year < thisYear ? { quarter: `${year}-Q4` } : {},
          },
          key: 'citReturn.refused.revenueTaxLink',
        }
      : null;
  return null;
}

/** A named account the view refused as not of its kind, by list. */
const NOT_UNDER: Record<typeof ACCOUNT_LISTS[number], string> = {
  nonDeductibleAccounts: 'citReturn.problem.accountNotExpense',
  interestAccounts: 'citReturn.problem.notUnder635',
  interestIncomeAccounts: 'citReturn.problem.notUnder515',
};

/**
 * A refusal at a field (the rate; a non-deductible account by its place in
 * the list sent), as a problem key and the account's code, or null.
 */
export function citReturnFieldProblem(
  err: unknown,
  sent: Record<string, string>
): { field: keyof CitReturnInputs; key: string; code?: string } | null {
  const e = err as {
    code?: unknown;
    details?: { field?: unknown };
  } | null;
  const field = typeof e?.details?.field === 'string' ? e.details.field : '';
  if (field === 'rate') return { field: 'rate', key: 'citReturn.problem.rate' };
  // Product/UX r144 S3-1: an earlier year's tax above Q1's set-aside, in
  // the CIT quarters' words.
  if (field === 'priorYearInQ1')
    return { field: 'priorYearInQ1', key: 'citQuarters.problem.priorAboveQ1' };
  const m = /^(\w+)\[(\d+)\]$/.exec(field);
  const list = ACCOUNT_LISTS.find((l) => l === m?.[1]);
  if (!m || !list) return null;
  const code = (sent[list] ?? '').split(',')[Number(m[2])];
  return {
    field: list,
    key:
      e?.code === 'NOT_FOUND'
        ? 'citReturn.problem.accountMissing'
        : NOT_UNDER[list],
    code: code ?? '',
  };
}

/**
 * Why the books don't fill a line, grouped: each group's words are the
 * session's (`citReturn.why.<group>`); a line the page doesn't know keeps
 * the view's own words.
 */
export const NOT_FILLED_GROUPS: Record<string, string[]> = {
  adjustments: ['B2', 'B3', 'B7', 'B9', 'B10', 'B12', 'C2', 'C15', 'E5'],
  relatedParties: ['B6', 'B11'],
  abroad: ['B5', 'C16'],
  losses: ['C3'],
  fund: ['C5'],
  incentives: ['C10'],
  treaties: ['C14'],
  realEstate: ['B15', 'D', 'E2', 'G3', 'G4', 'G5'],
};
export function notFilledGroups(lines: CitReturn['notFilled']) {
  const out: {
    group: string | null;
    ids: string[];
    why: string;
    noted: boolean;
  }[] = [];
  const known = new Map<string, string>();
  for (const [g, ids] of Object.entries(NOT_FILLED_GROUPS))
    for (const id of ids) known.set(id, g);
  for (const l of lines) {
    const g = known.get(l.id) ?? null;
    // A line with a note of its own stands apart, so the note is beside it.
    const noted = !!l.note;
    const at =
      g && !noted ? out.find((x) => x.group === g && !x.noted) : undefined;
    if (at) at.ids.push(l.id);
    else out.push({ group: g, ids: [l.id], why: l.why, noted });
  }
  return out;
}

/**
 * ui r188 (issue 111 P3): the interest cap's block in the session's words.
 * Each row by its id (`citReturn.cap.row.<id>`; a row the page doesn't
 * know keeps the view's label), the accounts it read, and which closing
 * sentence applies: the prompt until a loan-interest account is ticked;
 * over the cap (with the base of 0 or below said first); or within it.
 * The view's English sentences are never shown.
 */
export const INTEREST_CAP_ROWS = [
  'profit',
  // Task fx111: shown only when Pacioli's own exchange differences are left
  // out of the ticked accounts.
  'interestAccountsTotal',
  'exchangeLosses',
  'interestExpense',
  'interestIncomeAccountsTotal',
  'exchangeGains',
  'interestIncome',
  'netInterest',
  'depreciation',
  'base',
  'cap',
  'over',
] as const;
/** Task fx111: each breakdown row, by the main row it explains. */
const SUB_ROWS: Record<string, string> = {
  interestAccountsTotal: 'interestExpense',
  exchangeLosses: 'interestExpense',
  interestIncomeAccountsTotal: 'interestIncome',
  exchangeGains: 'interestIncome',
};
export interface InterestCapView {
  prompt: boolean;
  rows: {
    id: string;
    key: string | null;
    label: string;
    value: string;
    accounts?: string[];
    /**
     * Task fx111 (Product/UX S3-1): a breakdown row, shown indented under
     * its main row (interestExpense or interestIncome).
     */
    sub?: true;
  }[];
  /** The amount over the cap, when there is one. */
  over: string | null;
  /** The base is 0 or below, so the cap is 0 (the lead's H-111-2 call). */
  baseNotPositive: boolean;
  /**
   * Task fx111: how many entries' exchange differences were left out
   * (Pacioli's own), or 0.
   */
  exchangeEntries: number;
  /** Task pw1: those entries (journal entries), by name, to link. */
  exchangeEntryNames: string[];
}
export function interestCapView(cap: CitReturnInterestCap): InterestCapView {
  const known = (id: string): id is typeof INTEREST_CAP_ROWS[number] =>
    (INTEREST_CAP_ROWS as readonly string[]).includes(id);
  const mapped = (cap.rows ?? []).map((r) => ({
    id: r.id,
    key: known(r.id) ? `citReturn.cap.row.${r.id}` : null,
    label: r.label,
    value: r.value,
    ...(r.accounts ? { accounts: r.accounts } : {}),
    ...(SUB_ROWS[r.id] ? { sub: true as const } : {}),
  }));
  // Task fx111 (Product/UX S3-1): each breakdown follows its main row, so
  // the main rows read as r188's subtraction.
  const rows = mapped.filter((r) => !r.sub);
  for (const r of mapped.filter((x) => x.sub)) {
    const main = SUB_ROWS[r.id];
    let at = rows.findIndex((x) => x.id === main);
    if (at < 0) {
      rows.push(r);
      continue;
    }
    while (rows[at + 1]?.sub && SUB_ROWS[rows[at + 1].id] === main) at++;
    rows.splice(at + 1, 0, r);
  }
  const positive = (v: string | undefined) => (toUnits(v) ?? 0n) > 0n;
  const base = cap.rows?.find((r) => r.id === 'base')?.value;
  return {
    prompt: !cap.rows,
    rows,
    over: cap.rows && positive(cap.over) ? cap.over ?? null : null,
    baseNotPositive: !!cap.rows && base !== undefined && !positive(base),
    exchangeEntries: cap.rows
      ? cap.exchangeDifferences?.entries.length ?? 0
      : 0,
    exchangeEntryNames: cap.rows ? cap.exchangeDifferences?.entries ?? [] : [],
  };
}

/** Task pw1: where a sentence's list goes, so the page can link each name. */
export const LIST_MARK = '\u0001list\u0001';
/**
 * Task pw1 (fx111 Product/UX S4-1): the left-out note around its list of
 * entries, as [before, after]; null when the words hold no list (an older
 * locale), so the page says them as they are.
 */
export function aroundList(words: string): [string, string] | null {
  const parts = words.split(LIST_MARK);
  return parts.length === 2 ? [parts[0], parts[1]] : null;
}

/** An appendix's code ("03-2", "03-3", …) from the view's form name. */
export function appendixCode(form: string): string | null {
  const m = /^(03-\d)/.exec(form.trim());
  return m ? m[1] : null;
}

/**
 * The return as a CSV: the year, the preview, then one row per indicator
 * (id, Vietnamese label, value, basis), the result, and the lines the
 * books don't fill. Plain values, as the view gives them.
 */
export function citReturnCsv(c: CitReturn): string {
  const rows: string[][] = [
    ['form', c.form],
    ['year', String(c.year)],
    ['from', c.period.from],
    ['to', c.period.to],
    ['currency', c.currency],
    ['preview', c.preview],
    [],
    ['indicator', 'label', 'value', 'basis'],
    ...c.indicators.map((i) => [
      i.id,
      i.label,
      i.value === null ? '' : String(i.value),
      i.basis ?? '',
    ]),
    ...c.indicators
      .filter((i) => i.notChecked)
      .map((i) => ['notChecked', i.id, i.notChecked as string]),
    [],
    ['result', c.result.kind, c.result.amount],
    ['loss', c.loss ?? ''],
    ...(c.earlierReturns?.lines.length
      ? [
          [],
          ['03-2', 'loss', 'before', 'now', 'left', 'lastYear'],
          ...c.earlierReturns.lines.map((l) => [
            ...[String(l.year), l.loss, l.before, l.now, l.left],
            String(l.lastYear),
          ]),
        ]
      : []),
    [],
    ['notFilled', 'label', 'why'],
    ...c.notFilled.map((n) => [n.id, n.label, n.why]),
    ...c.notFilled
      .filter((n) => n.note)
      .map((n) => ['note', n.id, n.note as string]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** "CIT-return-03-TNDN-2026.csv". */
export const citReturnFileName = (c: CitReturn) =>
  `CIT-return-03-TNDN-${c.year}.csv`;

/**
 * issue 130 (task set2): the choices the owner saves on this page. The
 * accounts are the company's; the rate and the Q1 amount are the year's.
 */
export const CIT_CHOICE_KEYS = [
  'nonDeductibleAccounts',
  'interestAccounts',
  'interestIncomeAccounts',
  'rate',
  'priorYearInQ1',
] as const;
export type CitChoiceKey = typeof CIT_CHOICE_KEYS[number];
type ListKey = typeof ACCOUNT_LISTS[number];
const isList = (k: CitChoiceKey): k is ListKey =>
  (ACCOUNT_LISTS as readonly string[]).includes(k);

interface SavedChoice<V> {
  value: V;
  name: string;
  actionId: string | null;
  savedOn: string | null;
}
/** `GET /api/view/cit-return-choices?year=`: null where nothing is saved. */
export interface SavedCitReturnChoices {
  nonDeductibleAccounts: SavedChoice<string[]> | null;
  interestAccounts: SavedChoice<string[]> | null;
  interestIncomeAccounts: SavedChoice<string[]> | null;
  rate: SavedChoice<string> | null;
  priorYearInQ1: SavedChoice<string> | null;
  /**
   * issue 235 round 4: the owner's 31 December true-up for the year; its
   * own block on the page, never sent to the return's view.
   */
  yearEndTrueUp?: SavedChoice<string> | null;
}

/** The choices the address names (a list may be named empty). */
export function citLinkKeys(q: Record<string, unknown>): CitChoiceKey[] {
  return CIT_CHOICE_KEYS.filter(
    (k) =>
      typeof q[k] === 'string' &&
      // issue 130: an empty rate is "the general 20%" over a saved one.
      (isList(k) || k === 'rate' || (q[k] as string) !== '')
  );
}

/** The page's form: the saved choices, with the address's laid over them. */
export function citReturnFormOf(
  year: string,
  saved: SavedCitReturnChoices | null,
  q: Record<string, unknown>
): CitReturnInputs {
  const link = citReturnInputsOf(q);
  const named = citLinkKeys(q);
  const out: CitReturnInputs = {
    year,
    rate: saved?.rate?.value ?? '',
    priorYearInQ1: saved?.priorYearInQ1?.value ?? '',
    nonDeductibleAccounts: [...(saved?.nonDeductibleAccounts?.value ?? [])],
    interestAccounts: [...(saved?.interestAccounts?.value ?? [])],
    interestIncomeAccounts: [...(saved?.interestIncomeAccounts?.value ?? [])],
  };
  for (const k of named)
    (out as unknown as Record<string, unknown>)[k] = link[k];
  return out;
}

/** One choice as compared: a sorted set of codes, or the value as sent. */
function norm(i: CitReturnInputs, k: CitChoiceKey): string {
  if (isList(k))
    return [...new Set(i[k].map((c) => c.trim()).filter(Boolean))]
      .sort()
      .join(',');
  if (k === 'rate') return rateOf(i.rate) ?? i.rate.trim();
  const p = i.priorYearInQ1.trim();
  return p ? wholeDong(p, 18) ?? p : '';
}

/**
 * Where a field's value on the page comes from, for its tag: changed and
 * not applied yet; from the link (not saved); saved; or nothing to say.
 */
export function citChoiceTag(
  k: CitChoiceKey,
  form: CitReturnInputs,
  applied: CitReturnInputs,
  saved: SavedCitReturnChoices | null,
  linkKeys: readonly CitChoiceKey[]
): 'edited' | 'link' | 'saved' | null {
  if (norm(form, k) !== norm(applied, k)) return 'edited';
  if (linkKeys.includes(k)) return 'link';
  return saved?.[k] ? 'saved' : null;
}

/** The saved choices as a form (no address), for comparing. */
const savedForm = (year: string, saved: SavedCitReturnChoices | null) =>
  citReturnFormOf(year, saved, {});

/**
 * What the owner's "Save and show" sends: only the choices that differ from
 * the saved ones (a cleared list [], a cleared rate or amount null), or
 * null when nothing differs.
 */
export function citChoicesToSave(
  form: CitReturnInputs,
  saved: SavedCitReturnChoices | null
): Record<string, unknown> | null {
  const was = savedForm(form.year, saved);
  const out: Record<string, unknown> = {};
  for (const k of CIT_CHOICE_KEYS) {
    const now = norm(form, k);
    if (now === norm(was, k)) continue;
    if (isList(k))
      out[k] = [...new Set(form[k].map((c) => c.trim()).filter(Boolean))];
    else out[k] = now || null;
  }
  return Object.keys(out).length ? { year: form.year, ...out } : null;
}

/**
 * A named approver's or a viewer's "Show": the year, and the choices that
 * differ from the saved ones, for this view only (a list cleared is sent
 * empty; a rate cleared is the general 20%; an amount cleared is 0).
 */
export function citViewOnlyQuery(
  form: CitReturnInputs,
  saved: SavedCitReturnChoices | null
): Record<string, string> {
  const was = savedForm(form.year, saved);
  const out: Record<string, string> = { year: form.year };
  for (const k of CIT_CHOICE_KEYS) {
    const now = norm(form, k);
    if (now === norm(was, k)) continue;
    if (isList(k))
      out[k] = [...new Set(form[k].map((c) => c.trim()).filter(Boolean))].join(
        ','
      );
    // An emptied rate stays empty: the general 20%, unstated (verifier
    // set2 v1 S3-1; '20' would be a stated rate and drop CIT_RATE_CHECK).
    else out[k] = now || (k === 'rate' ? '' : '0');
  }
  return out;
}

/** A save's refusal at a field: its place in the form, as the view's. */
export function citSaveFieldProblem(
  err: unknown,
  form: CitReturnInputs
): ReturnType<typeof citReturnFieldProblem> {
  const e = err as { code?: unknown; details?: { field?: unknown } } | null;
  const field =
    typeof e?.details?.field === 'string'
      ? e.details.field.replace(/^citReturnChoices\./, '')
      : '';
  if (field === 'priorYearInQ1')
    return { field: 'priorYearInQ1', key: 'citQuarters.problem.amount' };
  return citReturnFieldProblem(
    { code: e?.code, details: { field } },
    citReturnSentOf(form)
  );
}

/** The form's lists as the view reads them, to name a refused code. */
export function citReturnSentOf(form: CitReturnInputs): Record<string, string> {
  return Object.fromEntries(
    ACCOUNT_LISTS.map((k) => [
      k,
      [...new Set(form[k].map((c) => c.trim()).filter(Boolean))].join(','),
    ])
  );
}
