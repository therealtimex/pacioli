/**
 * issue 111 A (task vn11; Product/UX ask 12): the year's transactions with
 * related parties, for Appendix I of Decree 255/2026. The view is
 * `GET /api/view/related-party-year?year` (agent-tools
 * get_related_party_transactions); no figure is worked out here.
 */
import { ApiError } from './api';
import { formTypeRefusal } from './organizationType';
import { csvCell } from './vatReturn';

/** The first year of the decree (agent-tools CIT_RETURN_FROM_YEAR). */
export const RELATED_FIRST_YEAR = 2026;

export interface TwoSums {
  sold: string;
  bought: string;
}
export interface YearDoc extends TwoSums {
  schemaName: string;
  name: string;
  date: string;
}
export interface YearLine extends YearDoc {
  party: string;
  item: string | null;
}
export interface YearRow extends TwoSums {
  id: 'II' | '1' | '1.1' | '1.2' | '2' | '2.4.2';
  parties: (TwoSums & { party: string; documents: YearDoc[] })[];
}
export interface RelatedYear {
  year: number;
  from: string;
  to: string;
  currency: string;
  preview: string;
  parties: {
    party: string;
    country: string | null;
    taxId: string | null;
    letters: string[];
    since: string | null;
    until: string | null;
    missing: string[];
    hasTransactions: boolean;
  }[];
  rows: YearRow[];
  toPlace: TwoSums;
  servicesToSort: TwoSums & { lines: YearLine[] };
  accountantRows: string[];
  notPlaced: TwoSums & { lines: (YearLine & { why: string })[] };
  notOnForm: {
    loans: {
      party: string;
      borrowed: string;
      repaid: string;
      lent: string;
      collected: string;
      documents: {
        schemaName: string;
        name: string;
        date: string;
        kind: 'borrowed' | 'repaid' | 'lent' | 'collected';
        amount: string;
      }[];
    }[];
    capital: {
      party: string;
      account: string;
      debit: string;
      credit: string;
      documents: {
        schemaName: string;
        name: string;
        date: string;
        debit: string;
        credit: string;
      }[];
    }[];
  };
  likelyServices: (TwoSums & { item: string; lines: YearLine[] })[];
  /** Invoice lines on 335: maybe in the total with their accrual too. */
  onAccruals: YearLine[];
  interestAccounts: { ticked: { paid: boolean; earned: boolean } };
  /** Entries with several parties: what no line of theirs shows. */
  severalParties: (YearDoc & {
    parties: string[];
    interestPaid: string;
    interestEarned: string;
    loans: {
      kind: 'borrowed' | 'repaid' | 'lent' | 'collected';
      amount: string;
    }[];
    capital: { account: string; debit: string; credit: string }[];
  })[];
  interestNoParty: {
    paid: string;
    earned: string;
    documents: {
      schemaName: string;
      name: string;
      date: string;
      paid: string;
      earned: string;
    }[];
  };
  sectionII: {
    revenue: { total: string };
    revenueLimit: string;
    related: string;
    relatedLimit: string;
  };
}

/** Why an amount has no row: a reason this page has words for, or "entry". */
const WHYS = [
  'otherIncome',
  'discount',
  'invoiceRest',
  'entry',
  'financial',
  'severalParties',
];
export const whyKey = (why: string) =>
  `relYear.why.${WHYS.includes(why) ? why : 'entry'}`;

/**
 * The year it opens on (Product/UX ask 12, S3-2): the one whose return is
 * due next, so last year until the end of March.
 */
export function relatedDefaultYear(today: string): string {
  const y = Number(today.slice(0, 4));
  const due = today.slice(5) <= '03-31' ? y - 1 : y;
  return String(Math.max(RELATED_FIRST_YEAR, due));
}
/** The years to pick from, the latest first. */
export function relatedYears(today: string): string[] {
  const out: string[] = [];
  const last = Math.max(RELATED_FIRST_YEAR, Number(today.slice(0, 4)));
  for (let y = last; y >= RELATED_FIRST_YEAR; y--) out.push(String(y));
  return out;
}
/** A year in the address the page offers, else null. */
export const askedYear = (v: unknown, today: string): string | null =>
  relatedYears(today).includes(String(v ?? '')) ? String(v) : null;
/** The year hasn't ended: its figures are so far. */
export const yearRuns = (year: string | number, today: string) =>
  today <= `${year}-12-31`;

/* ---- the links ---- */

/** To the page: from Related parties, or the CIT return on its year. */
export const relatedYearLink = (year?: string, from?: 'cit-return') => ({
  path: '/related-parties/year',
  query: { ...(year ? { year } : {}), ...(from ? { from } : {}) },
});
/**
 * To one party's row on Related parties, with its full relationships, and
 * back to this year from there (Product/UX, as built, S4-1). `via`: the
 * year itself was opened from the CIT return.
 */
export const partyRowLink = (party: string, year: string, via = '') => ({
  path: '/related-parties',
  query: { party, from: 'related-year', year, ...(via ? { via } : {}) },
});
export const relatedYearBack = (query: Record<string, unknown>) =>
  query.from === 'related-year'
    ? relatedYearLink(
        /^\d{4}$/.test(String(query.year)) ? String(query.year) : undefined,
        query.via === 'cit-return' ? 'cit-return' : undefined
      )
    : null;

/** Why the year isn't read for a type with a hidden chart, in its words. */
export const typeNotReadKey = (type: string) =>
  type === 'micro' ? 'relYear.refused.micro' : `cit.hiddenChart.${type}`;

/** The refusal shown as a note, or null. */
export function relatedYearRefusal(err: unknown): string | null {
  if (!(err instanceof ApiError) || err.code !== 'BUSINESS_RULE_VIOLATION')
    return null;
  // A type whose CIT return isn't read: a micro-enterprise (not yet), or one
  // that files none.
  const type = formTypeRefusal(err);
  if (type && type !== 'another') return typeNotReadKey(type);
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return reason === 'RELATED_YEAR_CALENDAR_YEAR_ONLY'
    ? 'relYear.refused.calendar'
    : reason === 'RELATED_YEAR_FORM_NOT_VERIFIED'
    ? 'relYear.refused.early'
    : 'relYear.refused.company';
}

export const relatedYearFileName = (year: number) =>
  `related-parties-${year}.csv`;

/**
 * The CSV: one line for each row of the form and party, then each amount to
 * place by hand with its document, then what isn't counted,
 * then loans and capital. Plain values, as the view gives them.
 */
export function relatedYearCsv(r: RelatedYear): string {
  type Loan = { kind: string; amount: string };
  type Capital = { account: string; debit: string; credit: string };
  const loan = (l: Loan) => ({
    why: `loan ${l.kind}`,
    account: '',
    debit: ['repaid', 'lent'].includes(l.kind) ? l.amount : '0.00',
    credit: ['borrowed', 'collected'].includes(l.kind) ? l.amount : '0.00',
  });
  const cap = (c: Capital) => ({ why: 'capital', ...c });
  const notOnForm = [
    ...r.notOnForm.loans.flatMap((l) =>
      l.documents.map((d) => ({ ...d, party: l.party, ...loan(d) }))
    ),
    ...r.notOnForm.capital.flatMap((c) =>
      c.documents.map((d) => ({
        ...d,
        party: c.party,
        ...cap({ ...d, account: c.account }),
      }))
    ),
    ...r.severalParties.flatMap((d) =>
      [...d.loans.map(loan), ...d.capital.map(cap)].map((x) => ({
        ...d,
        ...x,
        party: d.parties.join('; '),
        why: `severalParties: ${x.why}`,
      }))
    ),
  ];
  const rows: string[][] = [
    ['form', 'Appendix I, Decree 255/2026/ND-CP'],
    ['year', String(r.year)],
    ['currency', r.currency],
    ['preview', r.preview],
    [],
    ['party', 'country', 'taxId', 'relationships', 'since', 'until'],
    ...r.parties.map((p) => [
      p.party,
      p.country ?? '',
      p.taxId ?? '',
      p.letters.join(' '),
      p.since ?? '',
      p.until ?? '',
    ]),
    [],
    ['row', 'party', 'sold (3)', 'bought (7)'],
    ...r.rows.flatMap((x) => [
      [x.id, '', x.sold, x.bought],
      ...x.parties.map((p) => [x.id, p.party, p.sold, p.bought]),
    ]),
    [],
    ['to place', 'party', 'document', 'date', 'item', 'sold', 'bought'],
    ...[
      ...r.servicesToSort.lines.map((l) => ({ ...l, why: 'service' })),
      ...r.notPlaced.lines,
      ...r.likelyServices.flatMap((i) =>
        i.lines.map((l) => ({ ...l, why: 'checkRow1.2' }))
      ),
      ...r.onAccruals.map((l) => ({ ...l, why: 'checkAccrual335' })),
    ].map((l) => [
      l.why,
      l.party,
      l.name,
      l.date,
      l.item ?? '',
      l.sold,
      l.bought,
    ]),
    [],
    ['not counted', 'party', 'document', 'date', 'item', 'sold', 'bought'],
    ...[
      ...r.severalParties.flatMap((d) => [
        {
          ...d,
          why: 'severalParties: interest',
          sold: d.interestEarned,
          bought: d.interestPaid,
        },
        { ...d, why: 'severalParties: other' },
      ]),
      ...r.interestNoParty.documents.map((d) => ({
        ...d,
        parties: [] as string[],
        why: 'interestNoParty',
        sold: d.earned,
        bought: d.paid,
      })),
    ]
      .filter((l) => /[1-9]/.test(l.sold + l.bought))
      .map((l) => [
        l.why,
        l.parties.join('; '),
        l.name,
        l.date,
        '',
        l.sold,
        l.bought,
      ]),
    [],
    [
      'not on the form',
      'party',
      'document',
      'date',
      'account',
      'debit',
      'credit',
    ],
    ...notOnForm.map((l) => [
      l.why,
      l.party,
      l.name,
      l.date,
      l.account,
      l.debit,
      l.credit,
    ]),
  ];
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
