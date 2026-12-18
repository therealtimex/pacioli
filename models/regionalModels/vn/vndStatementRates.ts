/**
 * Pacioli (#111 C, task vn11): the rates a fiscal year's statements in VND
 * (B01-DN, B02-DN, B03-DN, Circular 99 Art. 6.3) are presented at, as the
 * owner saved them (lead LEAD-OK-C-D: per fiscal year, one approver action
 * per save, a change a new row and the old one kept).
 *
 * Append-only (VndStatementRate): one row per rate, the latest per year,
 * input and key (a movement's day, an equity account's number) is in force;
 * the earlier rows stay as the history. An empty value clears one. An
 * equity account's VND at the year's start keeps the books' amount it was
 * saved against (`books`), so a later change there is seen (Product/UX
 * PRODUCTUX-18 S3-5). Nothing here is signed, posted or read by the
 * approval gate.
 */
import type { Fyo } from 'fyo';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';

export const VND_STATEMENT_RATE = 'VndStatementRate';

/** The year's single rates, as get_statutory_form's `translation` names them. */
export const STATEMENT_YEAR_RATES = [
  'closingRate',
  'openingRate',
  'averageRate',
  'comparativeAverageRate',
  'comparativeOpeningRate',
] as const;
export type StatementYearRate = typeof STATEMENT_YEAR_RATES[number];
export const STATEMENT_RATE_INPUTS = [
  ...STATEMENT_YEAR_RATES,
  'spotRate',
  'equityAtStart',
] as const;
export type StatementRateInput = typeof STATEMENT_RATE_INPUTS[number];

export interface SavedStatementRate {
  input: StatementRateInput;
  /** A movement's day (spotRate), an equity account's number, or ''. */
  key: string;
  value: string;
  /** equityAtStart: the books' amount at the year's start it was saved against. */
  books: string | null;
  name: string;
  actionId: string | null;
  approverId: string;
  /** The day it was saved, in the company's time zone. */
  savedOn: string | null;
}

export interface SavedStatementRates {
  fiscalYear: string;
  /** In force: the latest per input and key, not cleared. */
  current: SavedStatementRate[];
  /** Values replaced since (or cleared), oldest first. */
  earlier: SavedStatementRate[];
}

export const statementRateKey = (r: { input: string; key: string }) =>
  `${r.input}|${r.key}`;

const dayOf = (v: unknown, timeZone: string): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : dateIn(d, timeZone);
};

/** The rates saved for the fiscal year starting on `fiscalYear` (YYYY-MM-DD). */
export async function savedStatementRates(
  fyo: Fyo,
  fiscalYear: string
): Promise<SavedStatementRates> {
  const out: SavedStatementRates = { fiscalYear, current: [], earlier: [] };
  if (!fyo.schemaMap[VND_STATEMENT_RATE]) return out;
  const rows = (await fyo.db.getAllRaw(VND_STATEMENT_RATE, {
    fields: [
      'name',
      'input',
      'key',
      'value',
      'books',
      'approverId',
      'actionId',
      'created',
    ],
    filters: { fiscalYear },
  })) as Record<string, unknown>[];
  // autoincrement names: the order they were saved in.
  rows.sort((a, b) => Number(a.name) - Number(b.name));
  const zone = rows.length ? (await companyTimeZone(fyo)).timeZone : 'UTC';
  const latest = new Map<string, SavedStatementRate>();
  for (const r of rows) {
    const input = String(r.input) as StatementRateInput;
    if (!STATEMENT_RATE_INPUTS.includes(input)) continue;
    const row: SavedStatementRate = {
      input,
      key: String(r.key ?? ''),
      value: String(r.value ?? '').trim(),
      books: r.books ? String(r.books) : null,
      name: String(r.name),
      actionId: r.actionId ? String(r.actionId) : null,
      approverId: String(r.approverId ?? ''),
      savedOn: dayOf(r.created, zone),
    };
    const k = statementRateKey(row);
    const before = latest.get(k);
    if (before) out.earlier.push(before);
    latest.set(k, row);
  }
  for (const row of latest.values()) if (row.value) out.current.push(row);
  out.earlier = out.earlier.filter((r) => r.value);
  return out;
}
