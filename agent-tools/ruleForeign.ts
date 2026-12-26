/**
 * Issue 378, A.2: what an approval rule counts of a document in another
 * currency. The rate is the agent's to write, so each foreign amount is set
 * against the books' rate for that rule (booksRate.ts): if the document gives
 * more than 5 percent less, the books' amount counts. Without such a rate it
 * can't be compared, and counts as above every limit (A.3).
 *
 * - **An invoice, a note, an order's confirm:** the grand total.
 * - **A journal entry, for the rules on payments:** what it moves on each
 *   foreign bank or cash account, at the higher of the line's own rate and the
 *   books'. Money taken out posts at the account's average, which an earlier
 *   entry at a false rate can have made small. Money on an account in the
 *   company's currency that settles or buys a foreign amount: that amount, beside
 *   what else it paid for.
 * - **A journal entry by its debits:** either side with its foreign lines at
 *   those rates, if that is more than the debits.
 * - **A cancel** as the document it cancels.
 * - **Others added up with it** (`together`) at the judged document's rates.
 */
import type { Fyo } from 'fyo';
import {
  companyCurrency,
  currencyDecimals,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { ModelNameEnum } from 'models/types';
import { documentContentOf } from './approvals';
import type { RateRule } from './booksRate';
import { belowBooks, booksRateOf, lineRate } from './booksRate';
import type { Units } from './decimal';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  WHOLE,
  ZERO,
} from './decimal';
import type { Judged } from './ruleCounted';
import { INVOICES } from './ruleCounted';
import type { Moved } from './ruleMoney';
import type { BooksRate, Counted } from './viewTypes';

type Raw = Record<string, unknown>;
type Side = 'debit' | 'credit';

/** A line of an entry with an amount in another currency. */
export interface ForeignLine {
  account: string;
  currency: string;
  side: Side;
  amount: Units;
  /** Its own rate, or what its amounts give; null: neither. */
  rate: Units | null;
  /** In the company's currency. */
  posted: Units;
}

/** Of an entry with foreign lines, beside what it moves. */
export interface ForeignMoves {
  lines: ForeignLine[];
  banks: ReadonlySet<string>;
  /** What posts on each bank or cash account. */
  posted: Map<string, { debit: Units; credit: Units }>;
}

const text = (v: unknown) =>
  v === null || v === undefined ? null : parseUnits(String(v));

const linesIn = (content: Raw): Raw[] =>
  Array.isArray(content.accounts) ? (content.accounts as Raw[]) : [];

/**
 * An entry's foreign lines, from its signed content; null when an amount
 * can't be read. What the core adds for exchange differences has no foreign
 * amount, so it is none; a line that has one is, however it is marked.
 */
export function foreignLinesIn(fyo: Fyo, content: Raw): ForeignLine[] | null {
  const own = companyCurrency(fyo);
  const decimals = currencyDecimals(own);
  const out: ForeignLine[] = [];
  for (const row of linesIn(content)) {
    if (!row.currency || row.currency === own) continue;
    for (const side of ['debit', 'credit'] as const) {
      const amount = text(
        (side === 'debit' ? row.foreignDebit : row.foreignCredit) ?? '0'
      );
      const posted = text(row[side] ?? '0');
      if (amount === null || posted === null) return null;
      if (amount === ZERO) continue;
      out.push({
        account: String(row.account ?? ''),
        currency: String(row.currency),
        side,
        amount,
        rate: lineRate(row, decimals),
        posted,
      });
    }
  }
  return out;
}

/** With what an entry moves: its foreign lines, if it has any. */
export function foreignMoves(
  fyo: Fyo,
  content: Raw,
  posting: readonly { account: unknown; debit?: unknown; credit?: unknown }[],
  banks: ReadonlySet<string>
): ForeignMoves | null {
  const lines = foreignLinesIn(fyo, content);
  if (!lines?.length) return null;
  const posted: ForeignMoves['posted'] = new Map();
  for (const r of posting) {
    const account = String(r.account ?? '');
    if (!banks.has(account)) continue;
    const had = posted.get(account) ?? { debit: ZERO, credit: ZERO };
    posted.set(account, {
      debit: had.debit + (text(r.debit ?? '0') ?? ZERO),
      credit: had.credit + (text(r.credit ?? '0') ?? ZERO),
    });
  }
  return { lines, banks, posted };
}

/** A document's content if any of it is in another currency, else null. */
export function foreignOnly(
  fyo: Fyo,
  schemaName: string,
  content: Raw
): Raw | null {
  const own = companyCurrency(fyo);
  const is = (c: unknown) => !!c && c !== own;
  if (schemaName === ModelNameEnum.JournalEntry)
    return Array.isArray(content.accounts) &&
      (content.accounts as Raw[]).some((r) => is(r.currency))
      ? content
      : null;
  return hasCurrency(schemaName) && is(content.currency) ? content : null;
}
/** Of the documents with one total. A function: the files load in a cycle. */
export const hasCurrency = (schemaName: string) =>
  INVOICES.includes(schemaName) || schemaName === ModelNameEnum.PurchaseOrder;

/** One rule's books' rates on one document's date. */
export interface RatesFor {
  rule: RateRule;
  date: string;
}

/**
 * The books' rates of one judgement, each worked out once. `all`: everything
 * judged in it, none of which lends a rate to another.
 */
export class BooksRates {
  private had = new Map<string, Promise<BooksRate | null>>();

  constructor(
    private fyo: Fyo,
    private all: readonly Pick<Judged, 'schemaName' | 'name'>[]
  ) {}

  for({ rule, date }: RatesFor) {
    const { approvers, passkey, deviceBound, anyPosted } = rule;
    return new Rates((currency) => {
      const key = JSON.stringify([
        ...[approvers, passkey, deviceBound, anyPosted],
        ...[date, currency],
      ]);
      let rate = this.had.get(key);
      if (!rate)
        this.had.set(
          key,
          (rate = booksRateOf(this.fyo, currency, date, rule, this.all))
        );
      return rate;
    });
  }
}

export class Rates {
  constructor(readonly read: (currency: string) => Promise<BooksRate | null>) {}

  /** `NoRate` when no document gives one. */
  async of(currency: string): Promise<{ books: BooksRate; rate: Units }> {
    const books = await this.read(currency);
    if (!books) throw new NoRate(currency);
    return { books, rate: parseUnits(books.rate)! };
  }

  /** Foreign lines at the higher of their own rate and the books'. */
  async worth(lines: readonly ForeignLine[]) {
    let sum = ZERO;
    let books: BooksRate | null = null;
    for (const l of lines) {
      const at = await this.of(l.currency);
      books ??= at.books;
      sum += atRate(l.amount, higher(l.rate, at.rate));
    }
    return { sum, books };
  }
}

class NoRate extends Error {
  constructor(readonly currency: string) {
    super(`no books' rate of ${currency}`);
  }

  /** Why it counts as above every limit. */
  get why(): Pick<Counted, 'why' | 'currency'> {
    return { why: 'NO_BOOKS_RATE', currency: this.currency };
  }
}

/** What `work` gives; where it needs a rate there is none of, `without`. */
async function orWithout<T>(
  work: () => Promise<T>,
  without: (no: NoRate) => T
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof NoRate)) throw error;
    return without(error);
  }
}

const higher = (own: Units | null, books: Units) =>
  own !== null && own > books ? own : books;
/** Rounded as the company's currency is kept. */
const inCents = (fyo: Fyo, amount: Units) =>
  roundHalfAwayFromZero(amount, currencyDecimals(companyCurrency(fyo)));
const atRate = (amount: Units, rate: Units) => (amount * rate) / WHOLE;
/** `worked` where `posted` is more than 5 percent below it, else null. */
const tooLow = (posted: Units, worked: Units) =>
  belowBooks(posted, worked, WHOLE);

/**
 * What a document's one total is in another currency: an invoice's, a note's
 * or an order's, also when that is cancelled. Null for one in the company's
 * currency, and for the kinds that are counted by their lines.
 */
function foreignTotal(
  fyo: Fyo,
  d: Pick<Judged, 'schemaName' | 'content'>
): { currency: string; amount: Units | null } | null {
  if (!hasCurrency(d.schemaName)) return null;
  const { currency, grandTotal } = documentContentOf(d.content);
  if (!currency || currency === companyCurrency(fyo)) return null;
  return { currency: String(currency), amount: text(grandTotal) };
}

/** What a rule counts, at its `rates`, of a document that counts `own`. */
export async function countedAtBooks(
  fyo: Fyo,
  d: Pick<Judged, 'schemaName' | 'content'>,
  own: Counted,
  rates: Rates
): Promise<Counted> {
  const mine = text(own.amount);
  if (mine === null) return own;
  return orWithout(
    async () => {
      const total = foreignTotal(fyo, d);
      const at = total
        ? await totalAtBooks(total, mine, rates)
        : d.schemaName === ModelNameEnum.JournalEntry
        ? await debitsAtBooks(fyo, d, mine, rates)
        : null;
      return at
        ? {
            ...own,
            amount: formatUnits(inCents(fyo, at.amount)),
            why: 'BOOKS_RATE',
            booksRate: at.books,
          }
        : own;
    },
    (no) => ({ ...own, amount: null, ...no.why })
  );
}

type AtBooks = { amount: Units; books: BooksRate } | null;

async function totalAtBooks(
  { currency, amount }: { currency: string; amount: Units | null },
  mine: Units,
  rates: Rates
): Promise<AtBooks> {
  if (amount === ZERO) return null;
  if (amount === null) throw new NoRate(currency);
  const { books, rate } = await rates.of(currency);
  const more = belowBooks(mine, amount, rate);
  return more === null ? null : { amount: more, books };
}

/** The larger side of an entry, with its foreign lines at those rates. */
async function debitsAtBooks(
  fyo: Fyo,
  d: Pick<Judged, 'content'>,
  mine: Units,
  rates: Rates
): Promise<AtBooks> {
  const content = documentContentOf(d.content);
  const lines = foreignLinesIn(fyo, content);
  if (!lines?.length) return null;
  let most: AtBooks = null;
  for (const side of ['debit', 'credit'] as const) {
    // As posted, without what the core adds for an exchange difference.
    let sum = ZERO;
    for (const row of linesIn(content))
      if (!row.isExchangeDifference) sum += text(row[side] ?? '0') ?? ZERO;
    let from: BooksRate | null = null;
    for (const line of lines.filter((l) => l.side === side)) {
      const { sum: worked, books } = await rates.worth([line]);
      if (tooLow(line.posted, worked) === null) continue;
      sum += worked - line.posted;
      from ??= books;
    }
    if (from && sum > (most?.amount ?? mine))
      most = { amount: sum, books: from };
  }
  return most;
}

/** What an entry moves, as a rule counts it at its `rates`. */
export async function movedAtBooks(
  fyo: Fyo,
  moved: Moved,
  rates: Rates
): Promise<Moved> {
  const { foreign } = moved;
  if (!foreign) return moved;
  const why: NonNullable<Moved['why']> = { ...moved.why };
  const one = async (way: 'out' | 'in') => {
    const posted = moved[way];
    if (posted === null) return null;
    return orWithout<Units | null>(
      async () => {
        const at = await wayAtBooks(foreign, way, posted, rates);
        if (at) why[way] = { why: 'BOOKS_RATE', booksRate: at.books };
        return at ? inCents(fyo, at.amount) : posted;
      },
      (no) => {
        why[way] = no.why;
        return null;
      }
    );
  };
  return { ...moved, out: await one('out'), in: await one('in'), why };
}

async function wayAtBooks(
  { lines, banks, posted }: ForeignMoves,
  way: 'out' | 'in',
  all: Units,
  rates: Rates
): Promise<AtBooks> {
  const side: Side = way === 'out' ? 'credit' : 'debit';
  let sum = all;
  /** What it moves on the accounts in the company's currency. */
  let own = all;
  let from: BooksRate | null = null;
  const accounts = new Set(
    lines.filter((l) => banks.has(l.account)).map((l) => l.account)
  );
  for (const account of accounts) {
    const onIt = posted.get(account)?.[side] ?? ZERO;
    own -= onIt;
    const mine = lines.filter((l) => l.account === account && l.side === side);
    if (!mine.length) continue;
    const { sum: worked, books } = await rates.worth(mine);
    if (tooLow(onIt, worked) === null) continue;
    sum += worked - onIt;
    from ??= books;
  }
  if (own > ZERO) {
    const at = await ownAtBooks(lines, side, own, rates);
    if (at) {
      sum += at.amount - own;
      from ??= at.books;
    }
  }
  return from ? { amount: sum, books: from } : null;
}

/**
 * The `own` money of an entry, in the company's currency, by what it settled
 * or bought of each currency, net in the entry. Null when that isn't more.
 * - **The whole** is worth at least all of those together.
 * - **Each by itself:** what the entry's rates make of it is in that money, so
 *   where they give more than 5 percent less, the books' takes its place. Other
 *   money in the entry can't hide it.
 */
async function ownAtBooks(
  lines: readonly ForeignLine[],
  side: Side,
  own: Units,
  rates: Rates
): Promise<AtBooks> {
  let whole = ZERO;
  let parts = own;
  let first: BooksRate | null = null;
  let low: BooksRate | null = null;
  for (const currency of new Set(lines.map((l) => l.currency))) {
    const ofIt = lines.filter((l) => l.currency === currency);
    const net = (of: (l: ForeignLine) => Units) =>
      ofIt.reduce((n, l) => (l.side === side ? n - of(l) : n + of(l)), ZERO);
    const amount = net((l) => l.amount);
    if (amount <= ZERO) continue;
    const { books, rate } = await rates.of(currency);
    first ??= books;
    const worked = atRate(
      amount,
      ofIt.reduce((r, l) => (l.side === side ? r : higher(l.rate, r)), rate)
    );
    whole += worked;
    // By the lines' rates, not by what posts: money taken out posts at the
    // account's average, and the difference is on a line of its own.
    const said = net((l) =>
      l.rate === null ? l.posted : atRate(l.amount, l.rate)
    );
    if (said > ZERO && tooLow(said, worked) === null) continue;
    parts += worked - said;
    low ??= books;
  }
  const more = tooLow(own, whole) === null ? ZERO : whole;
  if (low && parts >= more) return { amount: parts, books: low };
  return first && more > ZERO ? { amount: more, books: first } : null;
}
