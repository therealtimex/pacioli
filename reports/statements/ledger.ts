/**
 * Pacioli (issues #28 and #29): the live ledger rows the cash flow statement
 * and the statement of changes in equity are built from, selected as
 * get_general_ledger selects them (reports/GeneralLedger: live rows only,
 * reverted = false, so a cancelled document and its reversal both drop out;
 * dates are calendar days, both ends inclusive).
 */
import type { Fyo } from 'fyo';
import { accountOrder, READER_ROOT_ORDER } from 'reports/AccountReport';
import { GeneralLedger } from 'reports/GeneralLedger/GeneralLedger';
import type { Money } from 'pesa';

export interface StatementRow {
  account: string;
  /** YYYY-MM-DD */
  date: string;
  debit: Money;
  credit: Money;
  referenceType: string;
  referenceName: string;
  /** #90: the row's donor restriction, when it names one. */
  donorRestriction?: string | null;
}

/**
 * #89 S4-2 (lead core2-task r117): each account's place in the chart's
 * order, as the balance sheet and the P&L list them since task 89 v2: the
 * chart walked depth first, each group's children by insertion (setup
 * makes a chart in its file's order) then accountOrder (numbered accounts
 * in number order, before unnumbered ones). An account added later sits
 * under its parent, as on the balance sheet. The trial balance, the cash
 * flow's accounts and changes in equity's sort by it, so every statement
 * reads in one order (a Standard company's unnumbered chart included, no
 * longer by name). The roots go by READER_ROOT_ORDER (lead r119): assets,
 * liabilities, equity, income, expenses, whatever order the chart file
 * lists them in (the US Standard chart's put expenses second).
 */
export async function chartOrderIndex(fyo: Fyo): Promise<Map<string, number>> {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount', 'rootType'],
    orderBy: 'rowid',
    order: 'asc',
  })) as {
    name: string;
    accountNumber: string | null;
    parentAccount: string | null;
    rootType: string | null;
  }[];
  const names = new Set(rows.map((a) => a.name));
  const children = new Map<string | null, typeof rows>();
  for (const a of accountOrder(rows)) {
    const parent =
      a.parentAccount && names.has(a.parentAccount) ? a.parentAccount : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(a);
  }
  const rank = (a: { rootType: string | null }) => {
    const i = READER_ROOT_ORDER.indexOf(a.rootType as never);
    return i < 0 ? READER_ROOT_ORDER.length : i;
  };
  children.get(null)?.sort((a, b) => rank(a) - rank(b));
  const index = new Map<string, number>();
  const walk = (parent: string | null) => {
    for (const a of children.get(parent) ?? []) {
      if (index.has(a.name)) continue; // a parent cycle: placed once
      index.set(a.name, index.size);
      walk(a.name);
    }
  };
  walk(null);
  return index;
}

/** Compares two account names by `index` (chartOrderIndex), then by name. */
export function byChartOrder(index: Map<string, number>) {
  const at = (a: string) => index.get(a) ?? Number.MAX_SAFE_INTEGER;
  return (a: string, b: string) => at(a) - at(b) || a.localeCompare(b);
}

/** Every live row up to and including toDate, oldest first. */
export async function liveRowsUpTo(
  fyo: Fyo,
  toDate: string
): Promise<StatementRow[]> {
  const report = new GeneralLedger(fyo);
  report.ascending = true;
  report.reverted = false;
  report.referenceType = 'All';
  report.toDate = toDate;
  report.fromDate = undefined;
  await report._setRawData();
  return report._rawData
    .map((e) => ({
      account: e.account,
      date: e.date!.toISOString().slice(0, 10),
      debit: e.debit ?? fyo.pesa(0),
      credit: e.credit ?? fyo.pesa(0),
      referenceType: e.referenceType,
      referenceName: e.referenceName,
      ...(e.donorRestriction ? { donorRestriction: e.donorRestriction } : {}),
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** A period: both ends inclusive. */
export interface Span {
  fromDate: string;
  toDate: string;
}

/**
 * #85: the opening entries (journal entries of entryType "Opening Entry"),
 * by name with their date. An opening entry dated a period's first day
 * holds the balances the books start from that day: the cash flow and the
 * statement of changes in equity count its rows in the period's opening,
 * not as its movements (rows dated before the first day already are). So
 * does one where the books start, wherever it falls (lead r111: opensSpan);
 * from lead r112 only those: one after earlier rows is a movement.
 */
export const OPENING_ENTRY_TYPE = 'Opening Entry';

export async function openingEntriesOf(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['name'],
    filters: { entryType: OPENING_ENTRY_TYPE },
  })) as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

/**
 * #85 (lead core2 r111, decision 1): the opening entries where the books
 * start: those dated the earliest live row's date, so no posted row is
 * dated before them. `rows` are live rows, oldest first (liveRowsUpTo).
 */
export function bookStartOpenings(
  rows: StatementRow[],
  opening: Set<string>
): Set<string> {
  const first = rows[0]?.date;
  return new Set(
    rows
      .filter(
        (r) =>
          r.date === first &&
          r.referenceType === 'JournalEntry' &&
          opening.has(r.referenceName)
      )
      .map((r) => r.referenceName)
  );
}

/**
 * core2 r124/r125: the day the books start, the date of the earliest live
 * (not reverted) ledger row; null with none. A cancelled entry's rows are
 * reverted, so they never start the books.
 */
export async function booksStartDate(fyo: Fyo): Promise<string | null> {
  const first = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date'],
    filters: { reverted: false },
    orderBy: 'date',
    order: 'asc',
    limit: 1,
  })) as { date: string }[];
  return first[0]?.date ? String(first[0].date).slice(0, 10) : null;
}

/** A ledger row of an opening entry, with its party (core2 r124). */
export interface OpeningEntryRow {
  account: string;
  party: string | null;
  debit: Money;
  credit: Money;
  referenceName: string;
}

/**
 * core2 r124 (lead; verifier-2 r123b S3 1): the rows of the opening entries
 * dated `day` that start the books (no live row dated before `day`; #85,
 * lead r112), with their parties. A position form's opening column, dated
 * the day before the fiscal year, counts them: a company brought onto
 * Pacioli opens on the year's first day (agent r186's TT200 opening can't be
 * dated earlier), and its *Số đầu năm* are those balances. Any other row
 * dated `day` is the year's, not its opening. Empty when the books start
 * on another day.
 */
export async function bookStartOpeningRowsOn(
  fyo: Fyo,
  day: string
): Promise<OpeningEntryRow[]> {
  if ((await booksStartDate(fyo)) !== day) return [];
  const opening = await openingEntriesOf(fyo);
  if (!opening.size) return [];
  const next = new Date(`${day}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'party', 'debit', 'credit', 'referenceName'],
    filters: {
      reverted: false,
      referenceType: 'JournalEntry',
      referenceName: ['in', [...opening]],
      date: ['>=', day, '<', next.toISOString().slice(0, 10)],
    },
  })) as {
    account: string;
    party: string | null;
    debit: string;
    credit: string;
    referenceName: string;
  }[];
  return rows.map((r) => ({
    account: r.account,
    party: r.party || null,
    debit: fyo.pesa(r.debit ?? 0).abs(),
    credit: fyo.pesa(r.credit ?? 0).abs(),
    referenceName: r.referenceName,
  }));
}

/**
 * core2 r125 (lead r125 item 2, agreed with core-dev): F01-DNN and the
 * accounting books follow B01. For a period starting on `fromDate`, the
 * book-start opening rows dated that day (bookStartOpeningRowsOn) are its
 * opening, not its movements: this moves them in a trial balance's rows
 * (get_trial_balance's shape), by account, or by account and party.
 * Closing is unchanged.
 */
export async function moveBookStartOpening<
  T extends {
    account: string;
    party?: string | null;
    openingDebit: string;
    openingCredit: string;
    debit?: string;
    credit?: string;
  }
>(fyo: Fyo, fromDate: string, rows: T[], byParty: boolean): Promise<T[]> {
  const openers = await bookStartOpeningRowsOn(fyo, fromDate);
  if (!openers.length) return rows;
  const key = (account: string, party?: string | null) =>
    byParty ? `${account}\u0000${party ?? ''}` : account;
  const byKey = new Map(rows.map((r) => [key(r.account, r.party), r]));
  const minor = (v: Money) => v.round(2);
  for (const o of openers) {
    const r = byKey.get(key(o.account, o.party));
    if (!r) continue;
    const net = fyo
      .pesa(r.openingDebit)
      .sub(r.openingCredit)
      .add(o.debit)
      .sub(o.credit);
    r.openingDebit = minor(net.isPositive() ? net : fyo.pesa(0));
    r.openingCredit = minor(net.isNegative() ? net.neg() : fyo.pesa(0));
    if (r.debit !== undefined) r.debit = minor(fyo.pesa(r.debit).sub(o.debit));
    if (r.credit !== undefined)
      r.credit = minor(fyo.pesa(r.credit).sub(o.credit));
  }
  return rows;
}

/**
 * #85: whether row `r` is an opening balance in `span`, not a movement of
 * it: a row in the span of an opening entry that starts the books
 * (`starts`, bookStartOpenings), wherever it falls in the span. Lead r112
 * (option B): an opening entry dated after earlier rows is always a
 * movement, its date in the span (first day or not) aside, so how an entry
 * reads never depends on the periodicity or the range.
 */
export const opensSpan = (
  r: Pick<StatementRow, 'date' | 'referenceType' | 'referenceName'>,
  span: Span,
  opening: Set<string>,
  starts: Set<string>
) =>
  r.date >= span.fromDate &&
  r.date <= span.toDate &&
  r.referenceType === 'JournalEntry' &&
  opening.has(r.referenceName) &&
  starts.has(r.referenceName);
