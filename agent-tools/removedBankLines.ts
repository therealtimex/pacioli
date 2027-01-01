/**
 * Bank statement lines that were taken out again (remove_bank_line, issue
 * 497), read from their audit records: nothing else is kept of them. One that
 * was imported again is a line like any other, and isn't told here.
 */
import { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { companyCurrency } from './helpers';
import { moneyToString } from './money';
import type { RemovedBankLine } from './removedBankLineTypes';

export const BANK_LINE_REMOVED = 'BankLineRemoved';
const BANK_LINE = ModelNameEnum.BankStatementLine;
type Row = Record<string, unknown>;

/** What a record keeps: both rows whole, so that they can be entered again. */
export interface RemovedBefore {
  line: Row;
  statement: Row | null;
}
export interface RemovedAfter {
  removedBy: string;
  reason: string;
}

function toRemoved(fyo: Fyo, r: Row): RemovedBankLine {
  const { line } = JSON.parse(String(r.before)) as RemovedBefore;
  const { removedBy, reason } = JSON.parse(String(r.after)) as RemovedAfter;
  const money = (v: unknown) => moneyToString(fyo.pesa(String(v ?? 0) || '0'));
  return {
    name: String(r.targetName),
    account: String(line.account),
    date: calendarDateString(line.date) ?? '',
    amount: money(line.amount),
    currency: (line.currency as string) || companyCurrency(fyo),
    foreignAmount: line.currency ? money(line.foreignAmount) : null,
    description: (line.description as string) || null,
    removedAt:
      r.created instanceof Date
        ? r.created.toISOString()
        : r.created
        ? String(r.created)
        : null,
    removedBy,
    reason,
    auditRecord: String(r.name),
  };
}

const byDay = (a: RemovedBankLine, b: RemovedBankLine) =>
  a.date.localeCompare(b.date) || a.name.localeCompare(b.name);

async function recordsOf(fyo: Fyo, filters: Row): Promise<Row[]> {
  return (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'targetName', 'before', 'after', 'created'],
    filters: { kind: BANK_LINE_REMOVED, ...filters } as never,
    orderBy: ['created', 'name'],
    order: 'asc',
  })) as Row[];
}

/** What one call took out, also if it was imported again since. */
export async function removedByCall(
  fyo: Fyo,
  key: string
): Promise<RemovedBankLine[]> {
  const rows = await recordsOf(fyo, { run: `agent-tool:${key}` });
  return rows.map((r) => toRemoved(fyo, r)).sort(byDay);
}

/** The same as they were stored, each with its import. */
export async function removedRowsByCall(
  fyo: Fyo,
  key: string
): Promise<RemovedBefore[]> {
  const rows = await recordsOf(fyo, { run: `agent-tool:${key}` });
  return rows.map((r) => JSON.parse(String(r.before)) as RemovedBefore);
}

/** A line taken out twice has two records: the newest counts. */
export async function removedBankLines(
  fyo: Fyo,
  names?: string[]
): Promise<RemovedBankLine[]> {
  if (names && !names.length) return [];
  const rows = await recordsOf(fyo, {});
  const only = names && new Set(names);
  const newest = new Map<string, Row>();
  for (const r of rows)
    if (!only || only.has(String(r.targetName)))
      newest.set(String(r.targetName), r);

  const out: RemovedBankLine[] = [];
  for (const [name, r] of newest)
    if (!(await fyo.db.exists(BANK_LINE, name))) out.push(toRemoved(fyo, r));
  return out.sort(byDay);
}

export interface RemovedInPeriod {
  /** Those that keep the period from being ready. */
  count: number;
  /** `closed`: the books are closed up to its date; it is only named then. */
  lines: (RemovedBankLine & { closed: boolean })[];
  /** Dated before the period, in months that aren't closed yet. */
  earlier: RemovedBankLine[];
}

/**
 * For the close check. A person may close with a reason while a line is taken
 * out; after that it is named, and holds nothing up. The lock can go over a
 * month that nobody looked at, so a later month names those before it.
 */
export async function removedInPeriod(
  fyo: Fyo,
  from: string,
  to: string,
  lockDate: string | null
): Promise<RemovedInPeriod | null> {
  const all = await removedBankLines(fyo);
  const isClosed = (r: RemovedBankLine) => !!lockDate && r.date <= lockDate;
  const lines = all
    .filter((r) => r.date >= from && r.date <= to)
    .map((r) => ({ ...r, closed: isClosed(r) }));
  const earlier = all.filter((r) => r.date < from && !isClosed(r));
  if (!lines.length && !earlier.length) return null;
  return { count: lines.filter((r) => !r.closed).length, lines, earlier };
}
