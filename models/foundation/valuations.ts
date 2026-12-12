/**
 * Pacioli (#105 piece 105-3a; plan-105 §3): a private foundation's
 * investment values at month ends (InvestmentValuation), recorded by the
 * approver from the custodian's statement. Each recording is a row; a
 * correction is a later row for the same account and month, and the
 * latest row is the one read. The agent reads them; it never writes one.
 *
 * The investment accounts are the leaves under 1400 - Investments, but
 * 1490 - Investments: fair value adjustment (the difference between cost
 * and value, no value of its own).
 */
import type { Fyo } from 'fyo';
import { storedCalendarDate } from 'utils/dates';
import { ModelNameEnum } from 'models/types';

export const INVESTMENT_VALUATION = 'InvestmentValuation';
export const INVESTMENTS_GROUP = '1400';
export const FAIR_VALUE_ADJUSTMENT = '1490';

export interface AccountRow {
  name: string;
  accountNumber: string | null;
  parentAccount: string | null;
  rootType: string;
  isGroup: boolean;
  disabled: boolean;
  accountType: string | null;
}

export async function accountRows(fyo: Fyo): Promise<AccountRow[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: [
      'name',
      'accountNumber',
      'parentAccount',
      'rootType',
      'isGroup',
      'disabled',
      'accountType',
    ],
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    name: String(r.name),
    accountNumber: (r.accountNumber as string) || null,
    parentAccount: (r.parentAccount as string) || null,
    rootType: String(r.rootType),
    isGroup: !!r.isGroup,
    disabled: !!r.disabled,
    accountType: (r.accountType as string) || null,
  }));
}

/** The account and its groups up to the root, nearest first. */
export function chainOf(rows: AccountRow[], name: string): AccountRow[] {
  const out: AccountRow[] = [];
  let at = rows.find((r) => r.name === name);
  for (let i = 0; at && i < 20; i++) {
    out.push(at);
    const parent = at.parentAccount;
    at = parent ? rows.find((r) => r.name === parent) : undefined;
  }
  return out;
}

export const isUnder = (rows: AccountRow[], name: string, code: string) =>
  chainOf(rows, name).some((r) => r.accountNumber === code);

/** The leaves under 1400 but 1490 (and anything under it), by number. */
export function investmentAccounts(rows: AccountRow[]): AccountRow[] {
  return rows
    .filter(
      (r) =>
        !r.isGroup &&
        isUnder(rows, r.name, INVESTMENTS_GROUP) &&
        !isUnder(rows, r.name, FAIR_VALUE_ADJUSTMENT)
    )
    .sort((a, b) =>
      (a.accountNumber ?? a.name).localeCompare(b.accountNumber ?? b.name)
    );
}

/** "2026-01-31" is a month's last day. */
export function isMonthEnd(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const d = new Date(`${day}T00:00:00Z`);
  if (d.toISOString().slice(0, 10) !== day) return false;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.getUTCDate() === 1;
}

/** The month's last day of `day`. */
export function monthEndOf(day: string): string {
  const d = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}

/** Every month end from `fromDate` to `toDate`, both inside. */
export function monthEnds(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  let at = monthEndOf(fromDate);
  for (let i = 0; at <= toDate && i < 40; i++) {
    out.push(at);
    const d = new Date(`${at}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    at = monthEndOf(d.toISOString().slice(0, 10));
  }
  return out;
}

export interface Valuation {
  /** The row's name (autoincrement): later rows are corrections. */
  name: string;
  account: string;
  asOf: string;
  /** Decimal string, dollars. */
  fairValue: string;
  source: string;
  approverId: string;
  actionId: string | null;
}

const day = (d: unknown) =>
  d instanceof Date
    ? storedCalendarDate(d) ?? ''
    : String(d ?? '').slice(0, 10);

/** Every recorded row, oldest first. */
export async function valuationRows(fyo: Fyo): Promise<Valuation[]> {
  const rows = (await fyo.db.getAllRaw(INVESTMENT_VALUATION, {
    fields: [
      'name',
      'account',
      'asOf',
      'fairValue',
      'source',
      'approverId',
      'actionId',
    ],
  })) as Record<string, unknown>[];
  return rows
    .map((r) => ({
      name: String(r.name),
      account: String(r.account),
      asOf: day(r.asOf),
      fairValue: fyo.pesa(r.fairValue as number).round(2),
      source: String(r.source ?? ''),
      approverId: String(r.approverId ?? ''),
      actionId: (r.actionId as string) || null,
    }))
    .sort((a, b) => Number(a.name) - Number(b.name));
}

/** The latest row for each account and month ("account\u0000asOf"). */
export function latestValues(rows: Valuation[]): Map<string, Valuation> {
  const m = new Map<string, Valuation>();
  for (const r of rows) m.set(`${r.account}\u0000${r.asOf}`, r);
  return m;
}
