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
import { approvalRow, batchRow } from './view';
import type { Approval, Batch, ListRow } from './view';

export type { InboxAnswer };

export type InboxTab = 'waiting' | 'decided';
/** `decided`: the Decided tab, no filter. */
export const DECIDED_FILTERS = [
  'decided',
  'approved',
  'unused',
  'rejected',
  'superseded',
  'self-approved',
] as const;
export type DecidedFilter = typeof DECIDED_FILTERS[number];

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
  status?: 'approved' | 'unused' | 'rejected' | 'superseded';
  selfApproved?: boolean;
  action?: string;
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
  limit = INBOX_PAGE
): InboxQuery {
  const waiting = tab === 'waiting';
  return {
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
    posted: r.kind === 'batch' ? r.posted : r.overview.postedCount,
  };
}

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
  money: (amount: string, currency: string) => string
): string {
  if (r.kind === 'single') {
    const w = r.what[0];
    return w?.name
      ? `${documentTypeName(t, w.schemaName, w.content)} ${w.name}`
      : '';
  }
  const types = r.overview.byType;
  const each = !r.overview.total && types.length > 1;
  return types
    .map((x) => {
      const words = countedType(t, tn, x);
      return each && x.total !== null
        ? `${words} (${money(x.total, x.currency)})`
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
