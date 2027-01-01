/**
 * Issue 268: the approvals withdrawn for documents of a period, and what became
 * of each, for Month end. It informs and stops nothing.
 *
 * A row belongs to the period of the date that was **approved**, not of the
 * draft of today: a cost moved to January stays on December's list. Where
 * somebody still has to find out about the money, it stands in every later
 * period too, until that is answered (withdrawalAnswers.ts).
 */
import type { Fyo } from 'fyo';
import { inOneRequest } from 'models/requestReads';
import {
  approvalContent,
  contentHashOf,
  contentMatches,
  describeApproval,
  documentContentOf,
  getApproval,
  listApprovalRecords,
} from './approvals';
import { AGENT_APPROVAL_BATCH_ITEM, describeBatch, getBatch } from './batches';
import { isCustomsPaper } from './vat/customsApproval';
import type { WithdrawnAtClose, WithdrawnRow } from './viewTypes';
import type { Withdrawal } from './withdrawals';
import { isBefore, numberOf, placeOf } from './withdrawals';
import type { One, Row } from './withdrawnMoney';
import {
  ACCOUNTS,
  dayOf,
  isOpenNow,
  keyOf,
  rowOf,
  sinceOf,
  text,
  timeOf,
  totalOf,
  withdrawnMoney,
} from './withdrawnMoney';
import { mayDecide } from './withdrawnViews';

interface Named {
  schemaName: string;
  name: string;
}

/** The request made since that counts now: one that waits, else the last. */
export async function requestSince(
  fyo: Fyo,
  w: Withdrawal,
  d: Named
): Promise<{ id: string; is: string; by: string | null } | null> {
  const all: {
    id: string;
    isBatch: boolean;
    is: string;
    by: string | null;
    at: number;
  }[] = [];
  for (const a of await listApprovalRecords(fyo, {
    ...{ schemaName: d.schemaName, name: d.name, action: w.action },
  })) {
    if (a.status === 'superseded' || isBefore(w, { id: a.id, isBatch: false }))
      continue;
    const { effectiveStatus: is } = await describeApproval(fyo, a, {
      checkPosting: false,
    });
    const at = timeOf(a.requestedAt);
    all.push({ id: a.id, isBatch: false, is, by: a.approverId, at });
  }
  if (w.action === 'submit')
    for (const { batch } of (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
      fields: ['batch'],
      filters: { referenceType: d.schemaName, referenceName: d.name },
    })) as { batch: string }[]) {
      if (isBefore(w, { id: batch, isBatch: true })) continue;
      const b = await getBatch(fyo, batch);
      if (!b || b.supersededBy) continue;
      const { effectiveStatus } = await describeBatch(fyo, b);
      // Of one that has begun, this document still waits to post.
      const is =
        effectiveStatus === 'partly-posted' ? 'approved' : effectiveStatus;
      const at = timeOf(b.requestedAt);
      all.push({ id: b.id, isBatch: true, is, by: b.approverId, at });
    }
  const waits = (x: { is: string }) => Number(x.is === 'pending');
  // The last of each kind by its number, as the clock can go back; only between
  // the two the time has to tell.
  const lastOf = (isBatch: boolean) =>
    all
      .filter((x) => x.isBatch === isBatch)
      .sort((a, b) => waits(b) - waits(a) || placeOf(b.id) - placeOf(a.id))
      .slice(0, 1);
  const [last] = [...lastOf(false), ...lastOf(true)].sort(
    (a, b) => waits(b) - waits(a) || b.at - a.at
  );
  return last ?? null;
}

const REQUEST: Record<string, WithdrawnRow['state']> = {
  pending: 'waits',
  approved: 'approvedAgain',
  rejected: 'rejected',
};

/** When the withdrawn approval was asked for; NaN: not in the file any more. */
async function askedAt(fyo: Fyo, w: Withdrawal): Promise<number> {
  const of = await (w.isBatch ? getBatch : getApproval)(fyo, w.approval);
  return timeOf(of?.requestedAt ?? NaN);
}

/** `last`: the last withdrawal of this document and action. */
async function stateOf(
  fyo: Fyo,
  last: Withdrawal,
  d: Named,
  row: Row | undefined
): Promise<Pick<WithdrawnRow, 'state' | 'request' | 'by'>> {
  if (!row) return { state: 'gone' };
  // A backup put back gives numbers out again. Not the one that was there when
  // the approval was asked for: the clock can have gone back since.
  const made = timeOf(row.created);
  if (
    last.at &&
    made > timeOf(last.at) &&
    !(made <= (await askedAt(fyo, last)))
  )
    return { state: 'otherDocument' };
  const isOrder =
    last.action === 'confirm' && !isCustomsPaper(d.schemaName) && row.status;
  if (isOrder ? row.status === 'cancelled' : Number(row.cancelled ?? 0))
    return { state: 'cancelled' };
  if (last.action !== 'cancel') {
    if (isOrder ? row.status !== 'draft' : Number(row.submitted ?? 0))
      return { state: last.action === 'confirm' ? 'confirmed' : 'posted' };
  }
  const since = await requestSince(fyo, last, d);
  if (!since) return { state: last.action === 'cancel' ? 'stands' : 'draft' };
  const state = REQUEST[since.is] ?? 'blocked';
  return {
    state,
    request: since.id,
    ...(since.by && (state === 'approvedAgain' || state === 'rejected')
      ? { by: since.by }
      : {}),
  };
}

/** What differs from what was withdrawn: named, or that something else does. */
async function changesOf(
  fyo: Fyo,
  { w, d, stored }: One
): Promise<WithdrawnRow['changed']> {
  if (!stored || w.action === 'cancel') return undefined;
  const now = approvalContent(
    await fyo.doc.getDoc(d.schemaName, d.name, { skipDocumentCache: true }),
    w.action
  );
  if (contentMatches(stored, now)) return undefined;
  const [was, is] = [stored.snapshot, now].map(
    (c) => documentContentOf(c) as Row
  );
  const out: NonNullable<WithdrawnRow['changed']> = {};
  const compare = (
    key: 'date' | 'amount' | 'party' | 'account',
    from: string | null,
    to: string | null
  ) => {
    if (from !== to) out[key] = { from, to };
  };
  compare('date', dayOf(was.date), dayOf(is.date));
  compare('amount', totalOf(was), totalOf(is));
  compare('party', text(was.party), text(is.party));
  for (const f of ACCOUNTS)
    if (!out.account) compare('account', text(was[f]), text(is[f]));
  if (out.amount) {
    const currency = [was.currency, is.currency].map(text).find(Boolean);
    if (currency) out.currency = currency;
    // Its lines and taxes went with it.
    return out;
  }
  const rest = (c: Row) =>
    contentHashOf(
      Object.fromEntries(
        Object.keys(was)
          .filter((k) => !['date', 'party', ...ACCOUNTS].includes(k))
          .map((k) => [k, c[k] ?? null])
      )
    );
  if (rest(was) !== rest(is) || !Object.keys(out).length) out.other = true;
  return out;
}

/** So many are named of what may stand for one. */
const INSTEAD = 5;

/** Undefined: nothing to say, as in a company where nothing was withdrawn. */
export function withdrawnAtClose(
  ...args: Parameters<typeof readRows>
): Promise<WithdrawnAtClose | undefined> {
  return inOneRequest(args[0], () => readRows(...args));
}

async function readRows(
  fyo: Fyo,
  from: string,
  to: string,
  limit: number
): Promise<WithdrawnAtClose | undefined> {
  const now = await withdrawnMoney(fyo);
  const { all, said, otherDay, wrongDay } = now;

  const taken = new Set<string>();
  const chosen: { x: One; open: boolean }[] = [];
  for (const x of all) {
    // Money that left before the document's own date is missing from then on.
    const left = said.get(x)?.answer?.on ?? x.date;
    if (x.date > to && left > to) continue;
    // What left later isn't missing from this period yet.
    const open = left <= to && (await isOpenNow(fyo, now, x));
    const isIn = (day: string) => day >= from && day <= to;
    // Named, but its day is wrong: said where it is, and where it belongs.
    const wrongDays = [left, ...(wrongDay.get(x) ?? []).map((p) => p.date)];
    const isLast =
      x.date >= from && x.date <= to && !taken.has(keyOf(x.w, x.d));
    if (isLast) taken.add(keyOf(x.w, x.d));
    // One that can't be answered would stand in every month for good.
    if (
      (open && numberOf(x.w)) ||
      isLast ||
      (wrongDay.has(x) && wrongDays.some(isIn))
    )
      chosen.push({ x, open });
  }
  if (!chosen.length) return undefined;
  chosen.sort(
    (a, b) =>
      Number(b.open) - Number(a.open) || a.x.date.localeCompare(b.x.date)
  );

  const rows: WithdrawnRow[] = [];
  for (const { x, open } of chosen.slice(0, limit)) {
    const { w, d, date } = x;
    const last = all.find((y) => keyOf(y.w, y.d) === keyOf(w, d))!;
    const state = await stateOf(fyo, last.w, d, await rowOf(fyo, d));
    const isThere = !['gone', 'otherDocument'].includes(state.state);
    const changed = isThere ? await changesOf(fyo, x) : undefined;
    const money = said.get(x);
    const wrong = wrongDay.get(x);
    const posted = open ? otherDay.get(x) : undefined;
    const instead = isThere
      ? []
      : (await sinceOf(fyo, x))
          .filter((d) => !posted?.some((p) => p.name === d.name))
          .slice(0, INSTEAD)
          .map(({ schemaName, name }) => ({ schemaName, name }));
    rows.push({
      ...{ approval: w.approval, isBatch: w.isBatch, action: w.action },
      ...{ schemaName: d.schemaName, name: d.name, date },
      withdrawn: {
        ...{ by: w.approverId, at: w.at },
        ...(money && mayDecide(w) ? { mayAnswer: w.approverId } : {}),
      },
      ...state,
      ...(changed ? { changed } : {}),
      ...(instead.length ? { instead } : {}),
      ...(money
        ? {
            money: {
              said: money.money,
              ...(money.answer?.on ? { on: money.answer.on } : {}),
              ...(posted ? { otherDay: posted } : {}),
              ...(wrong ? { wrongDay: wrong } : {}),
              ...(open ? { isOpen: true as const } : {}),
              ...(open && !numberOf(w) ? { noAnswer: true as const } : {}),
            },
          }
        : {}),
    });
  }
  return {
    count: chosen.length,
    open: chosen.filter((c) => c.open).length,
    rows,
  };
}
