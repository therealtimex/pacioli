/**
 * Pacioli (issues #28 and #29): the live ledger rows the cash flow statement
 * and the statement of changes in equity are built from, selected as
 * get_general_ledger selects them (reports/GeneralLedger: live rows only,
 * reverted = false, so a cancelled document and its reversal both drop out;
 * dates are calendar days, both ends inclusive).
 */
import type { Fyo } from 'fyo';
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
