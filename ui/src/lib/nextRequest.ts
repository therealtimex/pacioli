/**
 * Task 70b (#70 S2-3): the way on after a decision: the oldest request
 * still waiting other than this one (the inbox's own query, oldest first),
 * as "Next: <what> · <total>"; false when nothing else waits; null when it
 * couldn't be read (no way on shown then).
 */
import { t, tn } from './session';
import { api, token } from './useApi';
import { inboxRow, inboxWhat, tillWithoutSales } from './inbox';
import { money, nextWaiting } from './review';

export type NextRequest = { id: string; words: string } | false | null;

export async function fetchNextRequest(current: string): Promise<NextRequest> {
  try {
    const answer = await api.listInbox(token(), {
      waiting: true,
      order: 'asc',
      limit: 2,
      offset: 0,
    });
    const row = nextWaiting(answer.requests ?? [], current);
    if (!row) return false;
    const r = inboxRow(row);
    const what = inboxWhat(t, tn, r, money);
    const total =
      r.overview.total && !tillWithoutSales(r)
        ? money(r.overview.total.amount, r.overview.total.currency)
        : '';
    return {
      id: r.id,
      // v2 (Product/UX S4 5): a cancel request is named as one.
      words: t(r.action === 'cancel' ? 'after.nextCancel' : 'after.next', {
        what: total ? `${what} · ${total}` : what,
      }),
    };
  } catch {
    return null;
  }
}
