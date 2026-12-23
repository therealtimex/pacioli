/**
 * #35 month end: the pre-close check (`/api/view/period-close`) and the
 * period lock (`/api/approvals/period-lock`, approver only). No Vue, no
 * DOM (tested in ui/tests/testApprovalUi.spec.ts).
 *
 * The core decides: nothing dated on or before the lock date posts or is
 * cancelled (PERIOD_LOCKED), moving the lock back reopens and needs
 * `reopen: true` and a reason of 10 characters or more. The page says what
 * a change will do before it is sent.
 */
import type { DistributionStale } from '../../../agent-tools/viewTypes';
import type { LateBill, WrongAmountList } from './view';

export interface PeriodLockChange {
  auditRecord: string;
  action: 'lock' | 'reopen' | string;
  before: string | null;
  after: string | null;
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
  at: string;
}

export interface PeriodLock {
  lockDate: string | null;
  lastChange: PeriodLockChange | null;
  /** Oldest first, as the core returns it. */
  history: PeriodLockChange[];
}

export interface PeriodCloseCheck {
  fromDate: string;
  toDate: string;
  currency: string;
  /** Nothing open, and the trial balance balances. */
  ready: boolean;
  /**
   * Issue 237: the period's open control findings, per rule, when there are
   * any; a reminder that never changes `ready`.
   */
  openControlFindings?: { count: number; rules: Record<string, number> };
  drafts: {
    count: number;
    documents: {
      schemaName: string;
      name: string;
      date: string;
      party: string | null;
    }[];
  };
  openApprovals: {
    count: number;
    approvals: {
      id: string;
      action: string;
      status: string;
      schemaName: string;
      name: string;
      date: string;
    }[];
    batches: {
      id: string;
      status: string;
      openItems: number;
      inPeriod: number;
      documents: { schemaName: string; name: string; date: string }[];
    }[];
  };
  /**
   * Issue 265: the approved income distributions among them that posting
   * would refuse now, with why; absent when none.
   */
  distributionsNotPosting?: {
    approvalId: string;
    name: string;
    date: string;
    stale: DistributionStale & {
      fiscalYear: string;
      replacedBy?: { entry: string; approvalId: string | null };
    };
  }[];
  unreconciledBankLines: {
    count: number;
    lines: {
      name: string;
      account: string;
      date: string;
      status: string;
      amount: string;
      currency: string;
      foreignAmount: string | null;
      description: string | null;
    }[];
  };
  trialBalance: {
    balanced: boolean;
    totals: Record<string, string>;
    /**
     * core2 r133: the Opening Entries that start the books on fromDate,
     * in the totals' opening (as Trial balance shows them).
     */
    openingEntries?: { name: string; date: string }[];
  } | null;
  lock: {
    lockDate: string | null;
    lastChange: PeriodLockChange | null;
    periodLocked: boolean;
  };
  yearEnd: {
    /** core2 r164: the year's first day (every year). */
    fiscalYearStart?: string;
    fiscalYearEnd: string;
    /**
     * core2 r164: present only on a first fiscal year that isn't 12 months;
     * the page never counts the months (ui r164 W2).
     */
    otherLength?: true;
    closingEntries: unknown[];
    closingDrafts: unknown[];
    /** Open invoices in another currency no revaluation that day covers. */
    foreignInvoicesNotRevalued?: {
      schemaName: string;
      name: string;
      party: string;
      currency: string;
      owed: string;
    }[];
    /** Issue 186: the accounts; changedSince names the revaluation. */
    foreignAccountsNotRevalued?: {
      account: string;
      currency: string;
      foreignBalance: string;
      bookBalance: string;
      /** A loan or a payable: its credit balance is what is owed. */
      liability?: boolean;
      changedSince: string | null;
    }[];
  } | null;
  /**
   * v121 (issue 124): a company in Vietnam: what the period's statements
   * leave out (B02 over the period, B01 at its end). Apart from `ready`.
   */
  statementCompleteness?: StatementCompleteness;
  /**
   * Issue 243: equity kept under Liabilities or Assets with a balance at
   * toDate, a reminder (ready is unchanged); absent when none.
   */
  equityOutsideEquity?: {
    count: number;
    equityGroup: boolean;
    accounts: { account: string; rootType: string; balance: string }[];
  };
  /**
   * Issue 255: balances in advance no schedule covers at toDate, a reminder
   * (ready is unchanged); absent when none.
   */
  balancesWithoutSchedule?: { count: number; accounts: unknown[] };
  /** Issue 301: bills with a part in another year's costs; a reminder. */
  lateBills?: { count: number; bills: LateBill[] };
  /** Receipts with a bill's part in the wrong place; a reminder. */
  wrongAmounts?: WrongAmountList;
  /**
   * Task vn12 (issue 116): opening stock counted twice, until the entry that
   * takes it out (`entries`, its drafts) posts. Apart from ready.
   */
  openingStock?: {
    state: 'twice' | 'waiting' | 'changed';
    /** The day the correcting entry is dated. */
    date: string;
    /** Null when changed: the entries took out another amount. */
    amount: string | null;
    entries: string[];
  };
}

export interface StatementWarning {
  form: string;
  account: string;
  accountNumber: string | null;
  label: string;
  /** Debit positive. */
  amount: string;
  /** B02 only: how much higher (positive) its profit is than the books'. */
  profitEffect?: string;
  words: { local: string; en: string };
}

export interface StatementCompleteness {
  forms: { form: string; fromDate?: string; toDate?: string; asOf?: string }[];
  complete: boolean;
  warnings: StatementWarning[];
  unread?: { form: string; reason: string; message: string }[];
}

/** The account named once: a stored name already starts with its number. */
export function warningAccount(w: StatementWarning): string {
  return w.label === w.account || w.label.startsWith(`${w.account} `)
    ? w.label
    : `${w.account} (${w.label})`;
}

/** The B01 form named beside a B02 warning (the pair the check read). */
export function positionForm(c: StatementCompleteness): string {
  return c.forms.find((f) => f.asOf)?.form ?? '';
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar date `n` days later (UTC arithmetic, no time zone). */
export function addDays(date: string, n: number): string {
  const m = ISO.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.toISOString().slice(0, 10);
}

/** The last day of the date's month. */
export function monthEnd(date: string): string {
  const m = ISO.exec(date);
  if (!m) return date;
  return new Date(Date.UTC(+m[1], +m[2], 0)).toISOString().slice(0, 10);
}

/**
 * The period month end starts on: the month after the lock (from the day
 * after it, to that month's end), or with no lock the month before today's.
 */
export function closeDefault(
  lockDate: string | null,
  today: string
): { from: string; to: string } {
  if (lockDate && ISO.test(lockDate)) {
    const from = addDays(lockDate, 1);
    return { from, to: monthEnd(from) };
  }
  const m = ISO.exec(today);
  if (!m) return { from: today, to: today };
  const first = `${m[1]}-${m[2]}-01`;
  const lastOfPrevious = addDays(first, -1);
  return { from: `${lastOfPrevious.slice(0, 8)}01`, to: lastOfPrevious };
}

/**
 * What setting the lock to `target` does, from `current`: close (forward,
 * or a first lock), reopen (back, or removed), or nothing.
 */
export type LockChangeKind = 'close' | 'reopen' | 'same';

export function lockChange(
  current: string | null,
  target: string | null
): LockChangeKind {
  if (target === current) return 'same';
  if (target === null) return 'reopen';
  if (current === null || target > current) return 'close';
  return 'reopen';
}

/** The core's minimum for a reopening's reason. */
export const REOPEN_REASON_MIN = 10;

/** The i18n key of what is wrong with the reason, or null. */
export function lockReasonIssue(
  kind: LockChangeKind,
  reason: string
): string | null {
  const r = reason.trim();
  if (!r) return 'close.issue.reason';
  if (kind === 'reopen' && r.length < REOPEN_REASON_MIN)
    return 'close.issue.reopenReason';
  return null;
}

/** The body of `POST /api/approvals/period-lock`, as the Human. */
export function lockBody(
  current: string | null,
  target: string | null,
  approverId: string,
  reason: string
): {
  lockDate: string | null;
  reopen?: true;
  approverId: string;
  approverKind: 'human';
  reason: string;
} {
  return {
    lockDate: target,
    ...(lockChange(current, target) === 'reopen' ? { reopen: true } : {}),
    approverId,
    approverKind: 'human',
    reason: reason.trim(),
  };
}

/** The check's items, in the order to clear them, with how many are open. */
export function checkItems(c: PeriodCloseCheck): {
  key: string;
  count: number;
  ok: boolean;
}[] {
  return [
    { key: 'drafts', count: c.drafts.count, ok: c.drafts.count === 0 },
    {
      key: 'approvals',
      count: c.openApprovals.count,
      ok: c.openApprovals.count === 0,
    },
    {
      key: 'bank',
      count: c.unreconciledBankLines.count,
      ok: c.unreconciledBankLines.count === 0,
    },
    {
      key: 'trialBalance',
      count: c.trialBalance?.balanced ? 0 : 1,
      ok: !!c.trialBalance?.balanced,
    },
  ];
}

/** The lock history newest first, a page at a time (`shown` entries). */
export function historyPage<T>(
  history: T[],
  shown: number
): { rows: T[]; more: boolean } {
  const newest = [...history].reverse();
  return { rows: newest.slice(0, shown), more: newest.length > shown };
}
