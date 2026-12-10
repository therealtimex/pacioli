/**
 * Task 108b (issue 108, core2 r122): the accounting books (sổ kế toán) as
 * the views give them: `accounting-books` (list_accounting_books) and
 * `accounting-book` (get_accounting_book). A book's columns, letters and
 * fixed rows are the server's, in the circular's words; this file only
 * says which narrowing a book has, groups the header and finds each
 * column's words in the reader's language.
 */

export interface BookLabel {
  local: string;
  en: string;
}

export type BookReads =
  | { kind: 'journal' }
  | {
      kind: 'accounts';
      accounts: string[];
      exclude?: string[];
      sectionBy: 'level1' | 'account' | 'party';
    }
  | { kind: 'fixedAssets' };

export interface BookColumn {
  key: string;
  code: string;
  label: BookLabel;
  group: BookLabel | null;
  /** On a book (not the list): the column holds money. */
  amount?: boolean;
}

export interface BookSource {
  text: string;
  url: string;
  kind: 'primary' | 'secondary';
}

/** One book in `list_accounting_books`. */
export interface BookSummary {
  id: string;
  country: string;
  name: BookLabel;
  basis: string;
  source: BookSource;
  reads: BookReads;
  columns: BookColumn[];
  status: 'preview' | 'reviewed';
  statusNote: string;
  applies: boolean;
  /**
   * agent r192: a micro (DNSN) book kept by the tax group on the day;
   * core2 r131b: a household (HKD) book kept by a tax status in force in
   * the fiscal year.
   */
  kept?: boolean;
  /** core2 r131b: a household status book's days in the year (its status's). */
  days?: { from: string; to: string } | null;
}

export type BookRowKind =
  | 'opening'
  | 'movements'
  | 'entry'
  | 'monthTotal'
  | 'monthClosing'
  | 'quarterToDate'
  | 'total'
  | 'closing';

export interface BookRow {
  kind: BookRowKind;
  cells: Record<string, string>;
  reference?: { referenceType: string; referenceName: string };
}

export interface BookSection {
  key: string;
  account: { name: string; code: string | null } | null;
  party: string | null;
  heading: string;
  rows: BookRow[];
  opening: string;
  debit: string;
  credit: string;
  closing: string;
}

export interface BookCheck {
  id: string;
  label: BookLabel;
  ties: boolean;
  differences: string[];
}

/** `get_accounting_book` (json). */
export interface AccountingBook {
  book: {
    id: string;
    country: string;
    name: BookLabel;
    basis: string;
    source: BookSource;
    status: 'preview' | 'reviewed';
    statusNote: string;
  };
  fromDate: string;
  toDate: string;
  currency: string;
  columns: (BookColumn & { amount: boolean })[];
  filters: { account: string | null; party: string | null };
  sections: BookSection[];
  totals: { debit: string; credit: string };
  checks: BookCheck[];
}

/**
 * A label's Vietnamese (the circular's) words. Read by destructuring: the
 * gallery's published bundle may name no `….local` (check.cjs reads one as
 * a local host name).
 */
export const localWords = ({ local }: BookLabel) => local;

/** The form's own code: "VN-S03a-DNN" → "S03a-DNN". */
export const bookCode = (id: string) => id.replace(/^[A-Z]{2}-/, '');

/**
 * tools r144 (issue 116): a micro-enterprise's books today, as
 * `accounting-books` gives them (`micro`): the fiscal year's regime
 * (TT132 for one that began before 2026-07-01: Pacioli has no Circular 132
 * books), the tax group in force (null: none set) and its books.
 */
export interface MicroBooksToday {
  asOf: string;
  regime: 'TT132' | 'TT58';
  fiscalYearStart: string;
  group: number | null;
  /** tools r144b: what the group is, in words (absent from r144's server). */
  groupWords?: { en: string; vi: string; pl: string } | null;
  books: string[];
  optionalBooks?: string[];
  /**
   * tools r146: each tax group over the day's fiscal year, in order
   * (group null: micro with no group set); absent from older servers.
   */
  yearGroups?: MicroYearGroup[];
}

export interface MicroYearGroup {
  fromDate: string;
  toDate: string;
  group: number | null;
  words: { en: string; vi: string; pl: string } | null;
  books: string[];
}

/**
 * tools r146 (Product/UX S4 on r144b): whether a group is missing for any
 * of the fiscal year's micro days, so the pages link to Settings' card.
 */
export function microNeedsGroup(
  m: MicroBooksToday | null | undefined
): boolean {
  if (!m) return false;
  if (m.yearGroups?.length) return m.yearGroups.some((g) => g.group === null);
  return m.group === null;
}

/**
 * The micro words for the books and forms pages, in the session's
 * language: the TT132 year when it is one, then the group's books or why
 * none is kept (no group set).
 */
export function microBooksLines(
  m: MicroBooksToday,
  t: (key: string, vars?: Record<string, string>) => string,
  lang: string
): string[] {
  const lines: string[] = [];
  if (m.regime === 'TT132')
    lines.push(t('books.micro.tt132', { date: m.fiscalYearStart }));
  const words = (w: { en: string; vi: string; pl: string } | null) =>
    w?.[lang as 'en' | 'vi' | 'pl'] ?? w?.en ?? '';
  // tools r146 (Product/UX S3 5 on r144b): the group changes inside the
  // year: every group's books, each with its days.
  if ((m.yearGroups?.length ?? 0) > 1) {
    for (const g of m.yearGroups!)
      lines.push(
        g.group === null || !g.books.length
          ? t('books.micro.spanNoGroup', { from: g.fromDate, to: g.toDate })
          : t('books.micro.span', {
              from: g.fromDate,
              to: g.toDate,
              group: String(g.group),
              words: words(g.words),
              books: g.books.map(bookCode).join(', '),
            })
      );
    return lines;
  }
  lines.push(
    m.group === null || !m.books.length
      ? t('books.micro.noGroup')
      : t('books.micro.group', {
          // tools r145 (verifier-2 r144 S4 3): the day the line is about
          // (the pages read the list without asOf: today).
          date: m.asOf,
          group: String(m.group),
          words:
            m.groupWords?.[lang as 'en' | 'vi' | 'pl'] ??
            m.groupWords?.en ??
            '',
          books: m.books.map(bookCode).join(', '),
        })
  );
  return lines;
}

/**
 * The narrowing a book has: an account for a book of accounts (S03b,
 * S04a, S04b, S05, S12), a party for a book per party (S12).
 */
export function narrowing(reads: BookReads | null | undefined): {
  account: boolean;
  party: boolean;
} {
  if (!reads || reads.kind !== 'accounts')
    return { account: false, party: false };
  return { account: true, party: reads.sectionBy === 'party' };
}

/** The header's group row: each group over its columns (a gap: none). */
export function headerGroups(
  columns: readonly BookColumn[]
): { group: BookLabel | null; span: number; first: string }[] {
  const out: { group: BookLabel | null; span: number; first: string }[] = [];
  for (const c of columns) {
    const last = out[out.length - 1];
    if (
      last &&
      last.group &&
      c.group &&
      localWords(last.group) === localWords(c.group)
    )
      last.span++;
    else out.push({ group: c.group, span: 1, first: c.key });
  }
  return out;
}

/** Whether the book's header has a group row at all. */
export const hasGroups = (columns: readonly BookColumn[]) =>
  columns.some((c) => c.group);

/**
 * A column's or group's words in the reader's language, by its English
 * (the server's): the locale key, or null for words the books don't use
 * yet (the English is shown then).
 */
const WORD_KEYS: Record<string, string> = {
  'Posting date': 'books.col.postingDate',
  Number: 'books.col.number',
  Date: 'books.col.date',
  Description: 'books.col.description',
  'Posted to the ledger': 'books.col.postedToLedger',
  Line: 'books.col.journalLine',
  Page: 'books.col.journalPage',
  Account: 'books.col.account',
  'Contra account': 'books.col.contraAccount',
  'Discount term': 'books.col.discountTerm',
  Debit: 'books.col.debit',
  Credit: 'books.col.credit',
  'Voucher date': 'books.col.voucherDate',
  Receipt: 'books.col.receipt',
  Payment: 'books.col.payment',
  In: 'books.col.in',
  Out: 'books.col.out',
  'In (deposited)': 'books.col.deposited',
  'Out (withdrawn)': 'books.col.withdrawn',
  Balance: 'books.col.balance',
  Note: 'books.col.note',
  'No.': 'books.col.seq',
  Asset: 'books.col.assetName',
  'Country of manufacture': 'books.col.madeIn',
  'In use from': 'books.col.inServiceMonth',
  'Asset code': 'books.col.assetCode',
  Cost: 'books.col.cost',
  'Rate (%)': 'books.col.depreciationRate',
  'A year': 'books.col.annualDepreciation',
  'Depreciation to the decrease': 'books.col.depreciationToDecrease',
  Reason: 'books.col.decreaseReason',
  // Groups over columns.
  Voucher: 'books.group.voucher',
  'Voucher number': 'books.group.voucherNumber',
  Movements: 'books.group.movements',
  Amount: 'books.group.amount',
  'General journal': 'books.group.generalJournal',
  Depreciation: 'books.group.depreciation',
  'Increase: voucher': 'books.group.increase',
  'Decrease: voucher': 'books.group.decrease',
};
export const wordKey = (en: string): string | null => WORD_KEYS[en] ?? null;

/**
 * core2 r131b (Product/UX S2-2): Circular 99's seven books are read as
 * their Circular 133 counterparts (the same columns), so they say what they
 * are in the same words.
 */
const DN_AS_DNN: Record<string, string> = {
  'VN-S03a-DN': 'VN-S03a-DNN',
  'VN-S03b-DN': 'VN-S03b-DNN',
  'VN-S07-DN': 'VN-S04a-DNN',
  'VN-S07a-DN': 'VN-S04b-DNN',
  'VN-S08-DN': 'VN-S05-DNN',
  'VN-S21-DN': 'VN-S09-DNN',
  'VN-S31-DN': 'VN-S12-DNN',
};
/** The keys of the books the page has its own line for (what it is). */
export const aboutKey = (id: string) => `books.about.${DN_AS_DNN[id] ?? id}`;

/**
 * core2 r131b (Product/UX S2-1, S2-2): the company's own books first, the
 * others folded under one line. A type that keeps Circular 133's chart
 * hidden (household, micro) isn't offered the books that don't apply to it
 * at all (task 112b); a household's own are those a tax status of the year
 * keeps, the other HKD books folded (still opened by address). Another
 * company's own are those that apply; the rest folded, not opened.
 */
export function ownAndOtherBooks(
  all: readonly BookSummary[],
  hidden: string | null
): { own: BookSummary[]; others: BookSummary[] } {
  if (hidden === 'household') {
    const applying = all.filter((b) => b.applies);
    return {
      own: applying.filter((b) => b.kept !== false),
      others: applying.filter((b) => b.kept === false),
    };
  }
  if (hidden) return { own: all.filter((b) => b.applies), others: [] };
  return {
    own: all.filter((b) => b.applies),
    others: all.filter((b) => !b.applies),
  };
}

/**
 * core2 r131b (Product/UX S2-1): the query a book in the list opens with:
 * the period the address has; without one, a household status book's own
 * days (its status's, in the year), so S2c-HKD's line 3 isn't a year's.
 */
export function openQuery(
  b: Pick<BookSummary, 'id' | 'days'>,
  query: Record<string, string>
): Record<string, string> {
  const out: Record<string, string> = { ...query, book: b.id };
  if (b.days && !query.from && !query.to) {
    out.from = b.days.from;
    out.to = b.days.to;
  }
  return out;
}
/** A check's words, by its id (the server's label when unknown). */
export const checkKey = (id: string) => `books.check.${id}`;

/** The view's query for a book (empty narrowing left out). */
export function bookParams(q: {
  book: string;
  from: string;
  to: string;
  account?: string | null;
  party?: string | null;
}): Record<string, string> {
  const out: Record<string, string> = {
    book: q.book,
    from: q.from,
    to: q.to,
  };
  if (q.account) out.account = q.account;
  if (q.party) out.party = q.party;
  return out;
}

/**
 * ui r147 (Product/UX 108b S4-3): a book's name in the reader's language,
 * for the choice and the header: the page's own words, else the server's
 * English; none in Vietnamese (the local name is the book's own).
 */
export function readerBookName(
  b: { id: string; name: BookLabel },
  lang: string,
  t: (key: string) => string
): string {
  if (lang === 'vi') return '';
  const key = `books.name.${b.id}`;
  const w = t(key);
  return w && w !== key ? w : b.name.en;
}

/**
 * ui r147 (Product/UX 108b S3-4): the accounts a book of accounts keeps
 * (S12: 131 and 331); none for a book that takes any (S03b) or none.
 */
export const bookAccounts = (reads: BookReads | null | undefined) =>
  reads && reads.kind === 'accounts' ? reads.accounts : [];

/**
 * An account typed for a book that keeps only some: one given by its code
 * ("511", "511 - Doanh thu") that is none of them nor under one. A name
 * without a code is the server's to find.
 */
export function accountOutside(
  value: string,
  accounts: readonly string[]
): boolean {
  const code = /^(\d+)/.exec(value.trim())?.[1];
  if (!code || !accounts.length) return false;
  return !accounts.some((a) => code.startsWith(a));
}

/**
 * ui r147 (Product/UX 108b S3-2): the server's refusal of the narrowing,
 * by its field: an account or a party that doesn't exist (NOT_FOUND), or
 * a code several accounts share (VALIDATION_ERROR with `matches`); null for
 * any other error (said as before).
 */
export function bookFieldRefusal(
  err: unknown
): { field: 'account' | 'party'; kind: 'notFound' | 'matches' } | null {
  const e = err as { code?: unknown; details?: unknown } | null;
  const d = (e?.details ?? null) as { field?: unknown; matches?: unknown };
  const field = d?.field;
  if (field !== 'account' && field !== 'party') return null;
  if (e?.code === 'NOT_FOUND') return { field, kind: 'notFound' };
  if (e?.code === 'VALIDATION_ERROR' && Array.isArray(d.matches))
    return { field, kind: 'matches' };
  return null;
}

/** The parties a book of parties shows, in its own order (S12's choices). */
export const sectionParties = (book: AccountingBook | null | undefined) => [
  ...new Set(
    (book?.sections ?? []).map((s) => s.party).filter((p): p is string => !!p)
  ),
];
/** The accounts a book's sections are for, by code (the account box's choices). */
export const sectionAccounts = (book: AccountingBook | null | undefined) => [
  ...new Set(
    (book?.sections ?? [])
      .map((s) => s.account?.code)
      .filter((c): c is string => !!c)
  ),
];
