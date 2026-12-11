/**
 * Pacioli (#114, tools r169; verifier r83 S4-2, a release condition before a
 * provider goes live): the e-invoices whose approval signed a symbol that
 * today's series checks refuse. Read-only: nothing is written, sent or held.
 *
 * - **Why:** from core r113 on, an approval signs the symbol it saw and the
 *   sweep trusts it (`heldIssuesOf`): an invoice approved before core r116c's
 *   letter checks (the first letter C or K, the letter after the year a kind,
 *   the last two letters) can carry 1X26TAA and would be sent as approved.
 * - **Listed:** a posted (not cancelled) sales invoice or credit note whose
 *   signed pair today's checks refuse and that the sweep doesn't hold, so it
 *   would be sent (none since core r118 holds them, tools r169b), or has a
 *   record not yet issued (queued, sending, refused, unknown; not when the
 *   invoice is cancelled in the books); and an issued one (issued, awaiting the code) judged by the
 *   series the provider issued it under (the record's `series`; Product/UX
 *   words-r169 Q3): one issued under a passing series isn't listed, whatever
 *   the approval signed. Not listed: one held as no-symbol (never sent; it
 *   says so already), drafts, and one cancelled in the books with no record.
 * - **Faults:** core's own checks, codes and words (models/einvoice/symbol:
 *   `einvoiceSymbolOf`, `SYMBOL_ISSUE_CODE`, `symbolIssueSentences`); none
 *   is copied here.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import {
  einvoiceSymbolOf,
  SYMBOL_ISSUE_CODE,
  SymbolIssue,
  symbolIssueSentences,
} from 'models/einvoice/symbol';
import { signedPairOf } from './adjusting';
import {
  byDateThenName,
  heldIssuesOf,
  IssueStatus,
  listIssues,
} from './issues';

export interface SignedSeriesFault {
  invoice: string;
  kind: 'original' | 'adjusting';
  date: string | null;
  /** The record's state, or `not-sent` while the invoice has none. */
  state: IssueStatus | 'not-sent';
  /**
   * The symbol sent or to be sent: an issued one's from the provider's
   * series; otherwise the one the approval signed.
   */
  symbol: string;
  issues: SymbolIssue[];
  codes: string[];
  /** core's sentences for the faults, the series quoted. */
  faultText: string;
}

const FIELDS = [
  'name',
  'date',
  'submitted',
  'cancelled',
  'returnAgainst',
  'einvoiceSnapshot',
];

/**
 * The symbol as printed: the one the approval signed, else the template then
 * the series (a seven-character series carries its template already).
 */
function symbolOf(
  template: string | null,
  series: string,
  signed: string | null | undefined
): string {
  if (signed) return signed;
  const s = series.trim().toUpperCase();
  return /^[1-9]/.test(s) ? s : `${template ?? ''}${s}`;
}

/** Every invoice listed, by date then name; empty outside Vietnam. */
export async function signedSeriesFaults(
  fyo: Fyo
): Promise<SignedSeriesFault[]> {
  if (String(fyo.singles.AccountingSettings?.country ?? '') !== 'Vietnam')
    return [];
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: FIELDS,
    })) as Record<string, unknown>[]
  )
    .filter((r) => r.einvoiceSnapshot)
    .sort(byDateThenName);
  if (!rows.length) return [];
  // Oldest first: the newest record of an invoice wins.
  const records = new Map(
    (await listIssues(fyo)).map((r) => [`${r.invoice}|${r.kind}`, r])
  );
  const out: SignedSeriesFault[] = [];
  for (const row of rows) {
    const pair = signedPairOf(row.einvoiceSnapshot);
    if (!pair?.series) continue;
    const kind = row.returnAgainst ? 'adjusting' : 'original';
    const record = records.get(`${String(row.name)}|${kind}`) ?? null;
    const issued =
      (record?.status === 'issued' || record?.status === 'awaiting-code') &&
      record.series
        ? record.series
        : null;
    // What was sent (issued) or will be: the provider's series, else the
    // signed one.
    const series = issued ?? pair.series;
    const issues = einvoiceSymbolOf(pair.template, series).issues;
    if (!issues.length) continue;
    const wouldSend =
      Boolean(row.submitted) &&
      !row.cancelled &&
      !heldIssuesOf(row.einvoiceSnapshot, row.date).length;
    if (!record && !wouldSend) continue;
    // tools r169b: a record not issued whose invoice is cancelled in the
    // books is never sent (the send re-reads it) and needs nothing more.
    if (record && !issued && row.cancelled) continue;
    out.push({
      invoice: String(row.name),
      kind,
      date: storedCalendarDate(row.date as string) ?? null,
      state: record?.status ?? 'not-sent',
      symbol: symbolOf(pair.template, series, issued ? null : pair.symbol),
      issues,
      codes: issues.map((i) => SYMBOL_ISSUE_CODE[i]),
      faultText: symbolIssueSentences(issues, series),
    });
  }
  return out;
}
