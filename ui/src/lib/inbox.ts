/**
 * Task 70 (#70 S2-1, lead's decisions): the approvals inbox.
 *
 * - **Two tabs:** Waiting for you (the default, oldest first) and Decided
 *   (newest first), with one filter: Approved, Not used, Rejected,
 *   Superseded, Self-approved.
 * - **One address word, `status`:** none or `pending` is Waiting;
 *   `decided` is Decided with no filter; a filter's own word (the old tabs'
 *   addresses: `?status=self-approved`, `?status=approved` …) is Decided
 *   with that filter.
 * - **Each row** says what (a single: its document; a batch: "5 sales
 *   invoices"), its total and currency, who, the dates, then the agent's
 *   note. All of it is read from the server's `overview`, which comes from
 *   the signed snapshots (agent-tools/approvalOverview.ts), never from the
 *   live drafts.
 *
 * Pure: no Vue, no DOM. The page passes its `t` and `tn`.
 */
import type {
  InboxAnswer,
  InboxRow,
  Overview,
  OverviewType,
} from '../../../agent-tools/viewTypes';
import { documentTypeKey, documentTypeName } from './docTypes';
import { paymentText } from './paymentMoney';
import { shownStatus } from './statusShown';
import { allPosted, approvalRow, batchRow } from './view';
import type { Approval, Batch, ListRow } from './view';

export type { InboxAnswer };

export type InboxTab = 'waiting' | 'decided';
/**
 * `decided`: the Decided tab, no filter. Task 70 v2 (Product/UX S3 1 on
 * v1): then every word a decided row's badge can show (lib/statusShown.ts;
 * the server's shownStatusOf), so each filter finds the rows that say it,
 * then Self-approved.
 */
export const DECIDED_FILTERS = [
  'decided',
  'approved',
  'posted',
  'partly-posted',
  'unused',
  'stale',
  // ui r169 (core r128; Product/UX r167 S4): stale only through a year-end
  // close (the server's outOfDateOnly); "Changed since request" no longer
  // finds those.
  'out-of-date',
  'unverifiable',
  'asked-again',
  'lapsed',
  'superseded',
  'rejected',
  'invalid',
  'self-approved',
] as const;
export type DecidedFilter = typeof DECIDED_FILTERS[number];

/** A filter's words: the badge's own (Asked again's key is camel-cased). */
export function filterKey(f: DecidedFilter): string {
  if (f === 'decided') return 'inbox.filter.all';
  if (f === 'self-approved') return 'filter.selfApproved';
  if (f === 'asked-again') return 'status.askedAgain';
  if (f === 'out-of-date') return 'status.outOfDate';
  return `status.${f}`;
}

/** The tab and filter an address's `status` opens (old addresses too). */
export function inboxPlace(status: unknown): {
  tab: InboxTab;
  filter: DecidedFilter;
} {
  return (DECIDED_FILTERS as readonly unknown[]).includes(status)
    ? { tab: 'decided', filter: status as DecidedFilter }
    : { tab: 'waiting', filter: 'decided' };
}

/** The address's `status` for a tab and filter (Waiting: none). */
export function statusWord(
  tab: InboxTab,
  filter: DecidedFilter
): string | undefined {
  return tab === 'waiting' ? undefined : filter;
}

/** The first page and each "Show more": 100 rows (lead's decisions). */
export const INBOX_PAGE = 100;

export interface InboxQuery {
  waiting: boolean;
  order: 'asc' | 'desc';
  /** The badge's word (task 70 v2), never `decided` or `self-approved`. */
  status?: string;
  selfApproved?: boolean;
  action?: string;
  /** Task ls1 (issue 148): part of a number, a party or the request's id. */
  search?: string;
  limit: number;
  offset: number;
}

/**
 * What the server is asked for (GET /api/approvals?kind=all): Waiting is
 * what waits, oldest first; Decided is everything else, newest first, with
 * its filter. The action filter (#53) is the server's, so paging is right.
 */
export function inboxQuery(
  tab: InboxTab,
  filter: DecidedFilter,
  action: string,
  offset = 0,
  limit = INBOX_PAGE,
  search = ''
): InboxQuery {
  const waiting = tab === 'waiting';
  return {
    ...(search.trim() ? { search: search.trim() } : {}),
    waiting,
    order: waiting ? 'asc' : 'desc',
    ...(!waiting && filter === 'self-approved' ? { selfApproved: true } : {}),
    ...(!waiting && filter !== 'decided' && filter !== 'self-approved'
      ? { status: filter }
      : {}),
    ...(action !== 'all' ? { action } : {}),
    limit,
    offset,
  };
}

/** The query as the address after `?kind=all&`. */
export function inboxSearch(q: InboxQuery): string {
  const p = new URLSearchParams();
  p.set('waiting', q.waiting ? '1' : '0');
  p.set('order', q.order);
  if (q.status) p.set('status', q.status);
  if (q.selfApproved !== undefined)
    p.set('selfApproved', q.selfApproved ? '1' : '0');
  if (q.action) p.set('action', q.action);
  if (q.search) p.set('search', q.search);
  p.set('limit', String(q.limit));
  p.set('offset', String(q.offset));
  return p.toString();
}

/** An inbox row: the list's row (flags, decision, lapse…) and what it's about. */
export interface InboxListRow extends ListRow {
  overview: Overview;
  /** A batch another replaced (the till's asked again). */
  supersededBy: string | null;
  /** A batch's documents posted, of `documents`. */
  posted: number;
  /** The word its badge shows (lib/statusShown.ts). */
  shown: string;
  /**
   * Issue 233 round 2 (Product/UX answer 4): a budget's size, never an
   * amount: how many accounts a revision changes, or a new budget has.
   */
  budgetAccounts: { count: number; revision: boolean } | null;
}

export function inboxRow(r: InboxRow): InboxListRow {
  const base =
    r.kind === 'batch'
      ? batchRow(r as unknown as Batch)
      : approvalRow(r as unknown as Approval);
  return {
    ...base,
    overview: r.overview,
    supersededBy: (r.kind === 'batch' && r.supersededBy) || null,
    posted: r.kind === 'batch' ? allPosted(r) : r.overview.postedCount,
    shown: shownStatus(base),
    budgetAccounts:
      r.kind === 'single' && r.budget
        ? {
            count: r.budget.accountsChanging,
            revision: Boolean(r.budget.revises),
          }
        : null,
  };
}

/**
 * Task 70 v2 (Product/UX S2 on v1): who decided, by the decision, never by
 * the badge (which says where the request stands now): "Approved by …",
 * "Rejected by …", and the Delegate's forms. Every key ends with {name}.
 */
export function decidedByKey(d: {
  decision: string;
  approverKind: string;
}): string {
  const verb = d.decision === 'reject' ? 'rejectedBy' : 'approvedBy';
  return `inbox.${verb}${d.approverKind === 'delegate' ? 'Delegate' : ''}`;
}

/**
 * Task 70 v2 (S3 5): "Posted x of y" on a batch whose badge says it posted
 * (all or part), never on one approved and not posted yet, or superseded.
 */
export const showsPosted = (r: InboxListRow) =>
  r.kind === 'batch' &&
  (r.shown === 'posted' || r.shown === 'partly-posted') &&
  r.documents > 0;

/** S3 5: a superseded request's replacement, when the row names it. */
export const replacedBy = (r: InboxListRow): string | null =>
  r.shown === 'superseded'
    ? r.supersededBy ?? r.askedAgainAs ?? null
    : // v3 (Product/UX S4 on v2): an Asked again row names the new request too.
    r.shown === 'askedAgain'
    ? r.askedAgainAs ?? null
    : null;

/**
 * The count words' keys: `inbox.n.<type>` with its plural forms, one per
 * type a batch can hold (the posting types, their returns, a payment's
 * direction). The words test checks each has every form in every language.
 */
export const COUNTED_TYPES = [
  'SalesInvoice',
  'SalesInvoice.return',
  'PurchaseInvoice',
  'PurchaseInvoice.return',
  'Payment',
  'Payment.Receive',
  'Payment.Pay',
  'JournalEntry',
  'Shipment',
  'Shipment.return',
  'PurchaseReceipt',
  'PurchaseReceipt.return',
  'StockMovement',
] as const;

type Tr = (key: string, params?: Record<string, string | number>) => string;
type Tn = (
  key: string,
  count: number,
  params?: Record<string, string | number>
) => string;

/** "5 sales invoices"; a type without count words: "Sales order × 5". */
export function countedType(t: Tr, tn: Tn, x: OverviewType): string {
  const key = documentTypeKey(x.schemaName, {
    isReturn: x.isReturn,
    paymentType: x.paymentType,
  });
  const type = key?.slice('docType.'.length);
  if (type && (COUNTED_TYPES as readonly string[]).includes(type))
    return tn(`inbox.n.${type}`, x.count);
  return `${documentTypeName(t, x.schemaName, {
    isReturn: x.isReturn,
    paymentType: x.paymentType,
  })} × ${x.count}`;
}

/**
 * What a row is about, in words.
 * - A single: its document ("Sales invoice SINV-1007"; a credit note by its
 *   snapshot).
 * - A batch: its documents counted by type ("5 sales invoices, 5 payments
 *   received"). When they have no one total (mixed types or currencies),
 *   each type's own total follows it, from the server's `byType`.
 */
export function inboxWhat(
  t: Tr,
  tn: Tn,
  r: InboxListRow,
  money: (amount: string, currency: string) => string,
  /** Task ac1: a figure without its currency (a payment's second, third). */
  num: (amount: string, currency: string) => string = money
): string {
  if (r.kind === 'single') {
    const w = r.what[0];
    const size = r.budgetAccounts
      ? ` · ${tn(
          r.budgetAccounts.revision
            ? 'budgets.accountsChange'
            : 'budgets.accounts',
          r.budgetAccounts.count
        )}`
      : '';
    return w?.name
      ? `${documentTypeName(t, w.schemaName, w.content)} ${w.name}${size}`
      : '';
  }
  const types = r.overview.byType;
  const each = (!r.overview.total && types.length > 1) || tillWithoutSales(r);
  return types
    .map((x) => {
      const words = countedType(t, tn, x);
      return each && x.total !== null
        ? `${words} (${
            x.payment
              ? paymentText(
                  t,
                  x.payment,
                  (a) => money(a, x.currency),
                  (a) => num(a, x.currency)
                )
              : money(x.total, x.currency)
          })`
        : words;
    })
    .join(', ');
}

/** "Blue Door Café and 4 more"; one party: its name; none: ''. */
export function inboxWho(t: Tr, o: Overview): string {
  const first = o.parties.first;
  if (!first) return '';
  return o.parties.more > 0
    ? t('inbox.partiesMore', { first, count: o.parties.more })
    : first;
}

/**
 * Task 70 v2 (Product/UX S3 4 on v1): a till closing with no sales (only
 * its cash-out entry, say): its takings total would read as the entry's
 * amount, so each type's own total shows instead, as a mixed batch's.
 */
export const tillWithoutSales = (r: { overview: Overview }) =>
  r.overview.kind === 'tillSession' &&
  !r.overview.byType.some((x) => x.schemaName === 'SalesInvoice');

/**
 * Task 70 v2 (S4): a person's draft names its drafter once. The request's
 * stored reason starts "Drafted in the approval UI by <drafter>"
 * (lib/ownDraft.ts requestReason); the row names the drafter already, so
 * the note keeps only what follows. Any other note is as it is.
 */
export function noteText(reason: string, draftedBy: string | null): string {
  if (!draftedBy) return reason;
  const lead = `Drafted in the approval UI by ${draftedBy.trim()}`;
  if (!reason.startsWith(lead)) return reason;
  return reason
    .slice(lead.length)
    .replace(/^[:;]\s*/, '')
    .trim();
}

/**
 * Task 70 v2 (S4: Back after Show more): the rows shown and the place when
 * the inbox was left, so Back to the same address shows them again.
 */
export const inboxKept: { path: string; count: number; y: number } = {
  path: '',
  count: 0,
  y: 0,
};

/**
 * The Decided list's line for a lapsed approval: what ended it (customer check
 * of v0.4.75, CG). Only a refused submit discards the draft; an ended browser,
 * key or approver lapses the approval and leaves the draft as it is.
 */
const LAPSED_SHORT: Record<string, string> = {
  APPROVER_BROWSER_ENDED: 'lapsed.short.browser',
  APPROVER_CONFIRMATION_ENDED: 'lapsed.short.confirmation',
  APPROVER_KEY_ENDED: 'lapsed.short.key',
  APPROVED_WITHOUT_BROWSER: 'lapsed.short.oldVersion',
  APPROVER_REVOKED: 'lapsed.short.revoked',
  APPROVER_SIGN_IN_UNVERIFIED: 'lapsed.short.unverified',
};
export const lapsedShortKey = (code: string | null | undefined): string =>
  (code && LAPSED_SHORT[code]) || 'lapsed.short';
