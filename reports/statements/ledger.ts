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
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** A period: both ends inclusive. */
export interface Span {
  fromDate: string;
  toDate: string;
}
