/**
 * Task 108b (issue 108, core2 r122): the accounting books (sổ kế toán) as
 * the views give them: `accounting-books` (list_accounting_books) and
 * `accounting-book` (get_accounting_book). A book's columns, letters and
 * fixed rows are the server's, in the circular's words; this file only
 * says which narrowing a book has, groups the header and finds each
 * column's words in the reader's language.
 */
import { amt } from './format';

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
  | { kind: 'fixedAssets' }
  // Issue 204: the debts in a foreign currency.
  | { kind: 'foreignDebts'; accounts: string[] };

export interface BookColumn {
  key: string;
  code: string;
  label: BookLabel;
  group: BookLabel | null;
  /** On a book (not the list): the column holds money. */
  amount?: boolean;
  /** Issue 204: money in the section's currency, not the company's. */
  foreign?: boolean;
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
   * agent r192: on a micro (DNSN) book, whether the company's tax group on
   * the day keeps it; core2 r131b: on a household (HKD) book, whether a tax
   * status in force in the fiscal year keeps it (absent on other books).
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
  | 'closing'
  // ui r149 (issue 116, issue 112): the micro and household books' fixed
  // rows, as agent-tools/books/engine.ts names them.
  | 'totalIn'
  | 'totalOut'
  | 'openingCarried'
  | 'openingPayable'
  | 'payable'
  | 'paid'
  | 'refunded'
  | 'closingCarried'
  | 'closingPayable'
  | 'groupTotal'
  | 'groupVat'
  | 'groupPit'
  // Task vn12 (issue 116, piece 4): TT58's revenue books.
  | 'groupCit'
  | 'taxWorkedOut'
  | 'taxWorkedOutPart'
  | 'taxNotCounted'
  | 'taxNotBooked'
  | 'payableVat'
  // Task vn12 (issue 188): the VAT is at the full rate.
  | 'payableVatCut'
  | 'payableVatCutBack'
  | 'payablePit'
  // issue 136 (task hh4): S2c-HKD's Decree 398/2026 30 % under line 4.
  | 'pitReduction'
  | 'priceDifference';

export interface BookRow {
  kind: BookRowKind;
  /** Which tax, where a book has both. */
  tax?: 'vat' | 'cit';
  cells: Record<string, string>;
  reference?: { referenceType: string; referenceName: string };
  /** Task vn10: the note's foreign amounts, an entry's with its sign. */
  foreign?: { currency: string; amount: string }[];
  /** Issue 204: where the row's foreign amount comes from. */
  foreignFrom?:
    | 'row'
    | 'invoice'
    | 'moneyLine'
    | 'setOff'
    | 'oldPayment'
    | 'revaluation'
    | 'none';
  foreignMissing?: string;
  /** Issue 204 follow-up: on an opening row, the named rows it folds in. */
  inside?: { referenceType: string; referenceName: string }[];
}

export interface BookSection {
  key: string;
  account: { name: string; code: string | null } | null;
  party: string | null;
  heading: string;
  /** Issue 204: the section's currency, for its foreign columns. */
  currency?: string;
  rows: BookRow[];
  /**
   * ui r149: documents a section reads beyond its rows (the server's
   * BookSection, agent-tools/books/engine.ts); not shown by the sheet.
   */
  alsoReads?: { referenceType: string; referenceName: string }[];
  /** Issue 263: too much on each side, from payments posted before it. */
  oldWriteOffs?: { amount: string };
  /** Issue 279: what a tax book showed too high until `updatedOn`. */
  correctedTax?: {
    kind: 'paid' | 'payable' | 'refunded';
    amount: string;
    updatedOn: string;
  }[];
  /** Issue 272: payments closed for less, inside a costs book's costs. */
  writeOffCosts?: {
    kind: 'notPaid' | 'letOff' | 'letOffIncome' | 'notPaidBack';
    amount: string;
  }[];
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
  /**
   * Issue 204: the check names rows to look at; the book still ties to the
   * ledger (a warning, not the error).
   */
  notice?: boolean;
  /**
   * Issue 204 follow-up (Product/UX S3-1, S3-2): what the check names, as
   * data, written by the page in its reader's words; `differences` says the
   * same in English.
   */
  items?: BookCheckItem[];
}

/** One row or section a check names (the server's BookCheckItem). */
export interface BookCheckItem {
  /** A row's ForeignMissing key; a section's `zeroForeign` or `zeroDong`. */
  reason: string;
  section: string;
  heading: string;
  reference?: { referenceType: string; referenceName: string };
  date?: string;
  inOpening?: boolean;
  /** What is left: zeroForeign in đồng, zeroDong in the section's currency. */
  amount?: string;
  currency?: string;
  side?: 'debit' | 'credit';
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
  /**
   * ui r149 (issue 116): a Circular 58 book's days, each with its regime
   * (a TT132 year's note: figures shown, Q-116-2), and a note when the
   * book is kept for part of the period only (agent-tools MicroBookScope).
   */
  micro?: {
    spans: {
      fromDate: string;
      toDate: string;
      groups: number[];
      regime: 'TT132' | 'TT58';
      regimeNote: { en: string; vi: string; pl: string } | null;
    }[];
    note: BookLabel | null;
    /**
     * ui r153 (tools r150b; Product/UX r150b S3): the period's days the
     * company was micro on in a fiscal year still on Circular 132, which
     * no Circular 58 book holds, and words saying so; null when none (an
     * older server gives nothing).
     */
    tt132?: {
      days: { fromDate: string; toDate: string }[];
      note: { en: string; vi: string; pl: string };
    } | null;
  };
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

/**
 * A book's amount in the reader's way; a total the server marks ("4480000.00
 * (incomplete: …)") keeps its words after the number. Words stay words.
 */
export function bookAmount(v: string, currency: string): string {
  const m = /^(-?\d+(?:\.\d+)?)( \(.+\))?$/.exec(v);
  return m ? `${amt(m[1], currency)}${m[2] ?? ''}` : v;
}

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
  /**
   * tools r147b: present on a day before the first a group may apply from
   * (a Circular 132 year, or before the books start): that day, and the
   * group set from it (null while none is).
   */
  earliestFrom?: string;
  next?: MicroNextGroup | null;
}

export interface MicroNextGroup {
  effectiveFrom: string;
  /** tools r147c: the day it was recorded from, if earlier. */
  recordedFrom?: string;
  group: number;
  words: { en: string; vi: string; pl: string };
  books: string[];
}

export interface MicroYearGroup {
  fromDate: string;
  toDate: string;
  group: number | null;
  words: { en: string; vi: string; pl: string } | null;
  books: string[];
}

/**
 * ui r149 (issue 116): a Circular 58 book's own notes, in the reader's
 * language: each TT132 span's (with its days), then the part-period note.
 */
export function microBookNotes(
  b: Pick<AccountingBook, 'micro'>,
  lang: string
): string[] {
  const m = b.micro;
  if (!m) return [];
  const out: string[] = [];
  for (const x of m.spans)
    if (x.regime === 'TT132' && x.regimeNote)
      out.push(
        `${x.fromDate} – ${x.toDate}: ${
          x.regimeNote[lang as 'en' | 'vi' | 'pl'] ?? x.regimeNote.en
        }`
      );
  if (m.note) out.push(lang === 'vi' ? localWords(m.note) : m.note.en);
  // ui r153 (Product/UX r150b S3): why the kept days skip the Circular 132
  // ones, under the group's line, so an owner doesn't hunt for a group.
  if (m.tt132?.note)
    out.push(m.tt132.note[lang as 'en' | 'vi' | 'pl'] ?? m.tt132.note.en);
  return out;
}

/**
 * tools r146 (Product/UX S4 on r144b): whether a group is missing for any
 * of the fiscal year's micro days, so the pages link to Settings' card.
 */
export function microNeedsGroup(
  m: MicroBooksToday | null | undefined
): boolean {
  if (!m) return false;
  // tools r147b: before the first day a group may apply, only while none
  // is set for it.
  if (waitsForGroups(m)) return !m.next;
  if (m.yearGroups?.length) return m.yearGroups.some((g) => g.group === null);
  return m.group === null;
}

/**
 * tools r148 (verifier-2 r108 / lead's r148 item 2): a group's words inside
 * a sentence, "nhóm 1 (nộp thuế …)": the server's vi words begin a
 * sentence ("Nộp thuế …"), so in Vietnamese the first letter is lowered.
 * en and pl begin with VAT, kept as is. tools r149 (verifier-2 r148 S4): a
 * first word in capitals is an acronym (GTGT, TNDN), kept as it is.
 */
export function groupWordsIn(
  w: Partial<Record<string, string>> | null | undefined,
  lang: string
): string {
  const s = w?.[lang] ?? w?.en ?? '';
  if (lang !== 'vi' || !s) return s;
  const first = s.split(/\s/)[0];
  const acronym =
    first.length > 1 &&
    first === first.toLocaleUpperCase('vi') &&
    first !== first.toLocaleLowerCase('vi');
  return acronym ? s : s.charAt(0).toLocaleLowerCase('vi') + s.slice(1);
}

/**
 * tools r148 (Product/UX S3 on r147c): every group may also keep S4a–S4d
 * (Art. 9(1)), and the list opens them once a group applies, so the intro
 * (and Forms') names them after the group's own books.
 */
function optionalLine(
  m: MicroBooksToday,
  t: (key: string, vars?: Record<string, string>) => string
): string[] {
  const o = m.optionalBooks ?? [];
  return o.length
    ? [t('books.micro.optional', { books: o.map(bookCode).join(', ') })]
    : [];
}

/** tools r147b: no group today, and none may apply before a later day. */
function waitsForGroups(m: MicroBooksToday): boolean {
  return m.group === null && !!m.earliestFrom && m.earliestFrom > m.asOf;
}

/**
 * The micro words for the books and forms pages, in the session's
 * language: the TT132 year when it is one, then the group's books or why
 * none is kept (no group set).
 */
export function microBooksLines(
  m: MicroBooksToday,
  t: (key: string, vars?: Record<string, string>) => string,
  lang: string,
  /**
   * ui r149 (Product/UX r149 recheck S3 1): the company's today. The pages
   * read the list on the period's last day, so a day that isn't today
   * reads "On {date}:", not "Today, {date}:". Left out: as before.
   */
  today?: string
): string[] {
  const lines: string[] = [];
  // tools r147b (Product/UX S2 on r147): a Circular 132 year (or before the
  // books start) has no group and no book; say from when, and the group
  // set for that day, instead of asking for one.
  if (waitsForGroups(m)) {
    lines.push(
      m.regime === 'TT132'
        ? t('books.micro.tt132Wait', {
            date: m.fiscalYearStart,
            first: m.earliestFrom!,
          })
        : t('books.micro.notYet', { first: m.earliestFrom! })
    );
    const n = m.next;
    lines.push(
      n
        ? t('books.micro.next', {
            date: n.effectiveFrom,
            group: String(n.group),
            words: groupWordsIn(n.words, lang),
            books: n.books.map(bookCode).join(', '),
          })
        : t('books.micro.noGroupFrom', { date: m.earliestFrom! })
    );
    return n ? [...lines, ...optionalLine(m, t)] : lines;
  }
  if (m.regime === 'TT132')
    lines.push(t('books.micro.tt132', { date: m.fiscalYearStart }));
  const words = (w: { en: string; vi: string; pl: string } | null) =>
    groupWordsIn(w, lang);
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
    return m.yearGroups!.some((g) => g.group !== null && g.books.length)
      ? [...lines, ...optionalLine(m, t)]
      : lines;
  }
  lines.push(
    m.group === null || !m.books.length
      ? t('books.micro.noGroup')
      : t(
          today && m.asOf !== today
            ? 'books.micro.groupOn'
            : 'books.micro.group',
          {
            // tools r145 (verifier-2 r144 S4 3): the day the line is about
            // (the pages read the list without asOf: today).
            date: m.asOf,
            group: String(m.group),
            words: groupWordsIn(m.groupWords, lang),
            books: m.books.map(bookCode).join(', '),
          }
        )
  );
  return m.group === null || !m.books.length
    ? lines
    : [...lines, ...optionalLine(m, t)];
}

/**
 * tools r147c (Product/UX S2 on r147b): whether the list opens a book: one
 * that applies, and a micro (DNSN) book only when the group on the day
 * keeps it (none in a Circular 132 year or before the books start).
 * core2 r131b: a household's HKD book no status of the year keeps still
 * opens (folded under the others, read by address).
 */
export const bookOpens = (b: BookSummary) =>
  b.applies && (b.kept !== false || b.id.endsWith('-HKD'));

/**
 * tools r147c: what the list says on a micro book it doesn't open: "From
 * {date}" for one the group set for the first day keeps, "No tax group
 * yet" while none is in force, else the group that doesn't keep it.
 */
export function bookKeptNote(
  b: BookSummary,
  m: MicroBooksToday | null | undefined,
  t: (key: string, vars?: Record<string, string>) => string
): string {
  if (!m || !b.applies || b.kept !== false) return '';
  const n = waitsForGroups(m) ? m.next : null;
  if (n && [...n.books, ...(m.optionalBooks ?? [])].includes(b.id))
    return t('books.micro.from', { date: n.effectiveFrom });
  if (m.group === null) return t('books.micro.noGroupYet');
  return t('books.micro.notKeptBy', { group: String(m.group) });
}

/**
 * tools r147c (Product/UX S2 on r147b): the server's refusal of a micro
 * book over a period no group keeping it is in force (BOOK_NOT_KEPT), in
 * words: the intro's while the company waits for groups and the period
 * ends before the first day; else one line. Null for any other error.
 */
export function bookNotKeptLines(
  err: unknown,
  m: MicroBooksToday | null | undefined,
  period: { from: string; to: string },
  t: (key: string, vars?: Record<string, string>) => string,
  lang: string
): string[] | null {
  const e = err as { code?: unknown; details?: unknown } | null;
  const d = (e?.details ?? null) as {
    reason?: unknown;
    book?: unknown;
    groups?: unknown;
  } | null;
  if (e?.code !== 'BUSINESS_RULE_VIOLATION' || d?.reason !== 'BOOK_NOT_KEPT')
    return null;
  if (m && waitsForGroups(m) && period.to < m.earliestFrom!)
    return microBooksLines(m, t, lang);
  return [
    t('books.micro.notKeptPeriod', {
      book: bookCode(String(d.book ?? '')),
      groups: (Array.isArray(d.groups) ? d.groups : []).join(' / '),
      from: period.from,
      to: period.to,
    }),
  ];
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

/** A column on screen; a foreign amount carries its đồng (`pair`). */
export interface ScreenColumn extends BookColumn {
  pair?: BookColumn;
}

/** Issue 204: each foreign amount's column in đồng. */
const DONG_OF: Record<string, string> = {
  foreignDebit: 'debit',
  foreignCredit: 'credit',
  foreignBalanceDebit: 'balanceDebit',
  foreignBalanceCredit: 'balanceCredit',
};

/**
 * Issue 204 (Product/UX S2-1): on screen, a foreign amount and its đồng in
 * one cell, the đồng on a second line, so the book is a table beside the
 * sidebar at 1280. The PDF and CSV keep the form's columns.
 */
export function screenColumns(columns: readonly BookColumn[]): ScreenColumn[] {
  const byKey = new Map(columns.map((c) => [c.key, c] as const));
  const pairOf = new Map<string, BookColumn>();
  for (const c of columns) {
    const dong = DONG_OF[c.key] ? byKey.get(DONG_OF[c.key]) : undefined;
    if (c.foreign && dong) pairOf.set(c.key, dong);
  }
  const taken = new Set([...pairOf.values()].map((c) => c.key));
  return columns
    .filter((c) => !taken.has(c.key))
    .map((c) => (pairOf.has(c.key) ? { ...c, pair: pairOf.get(c.key) } : c));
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
  // Issue 204.
  'Exchange rate': 'books.col.exchangeRate',
  'Foreign currency': 'books.col.foreignCurrency',
  'In đồng': 'books.col.inDong',
  // Groups over columns.
  Voucher: 'books.group.voucher',
  'Voucher number': 'books.group.voucherNumber',
  Movements: 'books.group.movements',
  Amount: 'books.group.amount',
  'General journal': 'books.group.generalJournal',
  Depreciation: 'books.group.depreciation',
  'Increase: voucher': 'books.group.increase',
  'Decrease: voucher': 'books.group.decrease',
  'Movements, debit': 'books.group.movementsDebit',
  'Movements, credit': 'books.group.movementsCredit',
  'Balance, debit': 'books.group.balanceDebit',
  'Balance, credit': 'books.group.balanceCredit',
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
  // Issue 204.
  'VN-S32-DN': 'VN-S13-DNN',
  'VN-S33-DN': 'VN-S14-DNN',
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
