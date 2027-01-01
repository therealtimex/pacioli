/**
 * Approval events (lead's discard rule, after #19): an append-only log on
 * an approval (APR-…) or a batch (APB-…). A decision is never rewritten;
 * what happened after it is appended here.
 *
 * - `submitRefused`: a submit under the approval or batch (it covered the
 *   draft's current content) was refused by a core or tool rule, not by the
 *   approval itself. Its code and message are kept.
 *   On the approval of a cancel it is a refused cancel (its `action` says so).
 * - `lapsed`: the draft was discarded after such a refusal. The approval or
 *   batch can then never post anything: a lapsed batch's other drafts need a
 *   new batch.
 *
 * - `pricesPaid` (issue 325): a till session's sales go on at the price the
 *   customers paid, though a rule, coupon or program changed since. Its message
 *   is what the page said, as JSON: code `APPROVED` when it was approved,
 *   `POSTED` for the sales each posting posted so.
 * - `customerExemption` (issue 407): the marks as exempt from sales tax that
 *   the customers of its sales had when it was asked for (exemptionMoved.ts).
 *
 * Derived, never stored on the approval: `lapsed` in get_approval /
 * get_batch_approval. A lapse is not a decision: the status, the approver,
 * the signature and the #11 self-approval fields stay as they were.
 *
 * No imports from approvals.ts or batches.ts, which use this.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';

export const AGENT_APPROVAL_EVENT = 'AgentApprovalEvent';

export type ApprovalEventKind =
  | 'submitRefused'
  | 'lapsed'
  | 'pricesPaid'
  | 'customerExemption'
  /** Issue 407: the default taxes that a request's exempt sales leave out. */
  | 'taxLeftOut';

/**
 * The refusals at submit that make an approved draft discardable: a core or
 * tool rule, recorded only while an approval or batch covers the draft's
 * current content (lapse.ts), so the approval itself was not the reason.
 * APPROVAL_STALE counts: with the content hash still equal, it is #15's
 * pricing check at submit (a rule or coupon changed since the draft); a
 * stale hash never reaches the record, as nothing covers the draft then.
 * Not counted: APPROVAL_INVALID, SELF_APPROVAL_REFUSED and
 * SECOND_APPROVER_REQUIRED (the approval itself can't be used), CONFLICT
 * (already posted or cancelled), EXECUTION_ERROR (not a rule).
 */
export const SUBMIT_REFUSAL_CODES: readonly string[] = [
  'BUSINESS_RULE_VIOLATION',
  'VALIDATION_ERROR',
  'PERIOD_LOCKED',
  'POSTING_REFUSED',
  'APPROVAL_STALE',
  // agent-dev's review of 8220d3d2: an approved draft that posts to an
  // account disabled since is refused at posting; recorded, so a discard
  // lapses its approval or batch (lead's discard rule).
  'ACCOUNT_DISABLED',
];

/**
 * The same at cancel_document. CONFLICT counts there: it is what stands in the
 * way of the cancel (a posted payment, an invoice made from the goods), the
 * commonest refusal. One that is already cancelled isn't recorded at all
 * (recordCancelRefusal).
 */
export const CANCEL_REFUSAL_CODES: readonly string[] = [
  ...SUBMIT_REFUSAL_CODES,
  'CONFLICT',
];

export interface ApprovalEvent {
  id: string;
  approval: string;
  kind: ApprovalEventKind;
  schemaName: string;
  name: string;
  code: string | null;
  message: string | null;
  agentId: string | null;
  callKey: string | null;
  at: string | null;
}

async function nextEventId(fyo: Fyo): Promise<string> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_EVENT, {
    fields: ['name'],
  })) as { name: string }[];
  const max = rows.reduce(
    (m, r) => Math.max(m, Number(/^APE-(\d+)$/.exec(r.name)?.[1] ?? 0)),
    0
  );
  return `APE-${String(max + 1).padStart(4, '0')}`;
}

export async function recordApprovalEvent(
  fyo: Fyo,
  e: Omit<ApprovalEvent, 'id' | 'at'>
): Promise<string> {
  const id = await nextEventId(fyo);
  await fyo.doc
    .getNewDoc(
      AGENT_APPROVAL_EVENT,
      {
        name: id,
        approval: e.approval,
        kind: e.kind,
        referenceType: e.schemaName,
        referenceName: e.name,
        code: e.code ?? '',
        message: e.message ?? '',
        agentId: e.agentId ?? '',
        callKey: e.callKey ?? '',
      } as DocValueMap,
      false
    )
    .sync();
  return id;
}

/** Issue 325: keeps what a till session's batch said of prices changed since. */
export async function recordPricesPaid(
  fyo: Fyo,
  batch: { id: string; till?: { session: string } | null },
  code: 'APPROVED' | 'POSTED',
  rows: unknown[],
  by: { agentId: string; key: string } | null = null
): Promise<void> {
  await recordApprovalEvent(fyo, {
    approval: batch.id,
    kind: 'pricesPaid',
    schemaName: 'TillSession',
    name: batch.till?.session ?? '',
    code,
    message: JSON.stringify(rows),
    agentId: by?.agentId ?? null,
    callKey: by?.key ?? null,
  });
}

function pricesPosted(events: ApprovalEvent[]): unknown[] {
  return events
    .filter((e) => e.kind === 'pricesPaid' && e.code === 'POSTED')
    .flatMap((e) => {
      try {
        const rows = JSON.parse(e.message ?? '') as unknown;
        return Array.isArray(rows) ? (rows as unknown[]) : [];
      } catch {
        return []; // A note only: the page goes without it.
      }
    });
}

/** The events of an approval or batch, oldest first. */
export async function eventsOf(
  fyo: Fyo,
  approval: string
): Promise<ApprovalEvent[]> {
  const rows = (await fyo.db.getAllRaw(AGENT_APPROVAL_EVENT, {
    fields: [
      'name',
      'approval',
      'kind',
      'referenceType',
      'referenceName',
      'code',
      'message',
      'agentId',
      'callKey',
      'created',
    ],
    filters: { approval },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.name as string,
    approval: r.approval as string,
    kind: r.kind as ApprovalEventKind,
    schemaName: r.referenceType as string,
    name: r.referenceName as string,
    code: (r.code as string) || null,
    message: (r.message as string) || null,
    agentId: (r.agentId as string) || null,
    callKey: (r.callKey as string) || null,
    at: r.created ? new Date(r.created as string).toISOString() : null,
  }));
}

/** The lapse of an approval or batch, if any. */
export async function lapseOf(
  fyo: Fyo,
  approval: string
): Promise<ApprovalEvent | null> {
  return (
    (await eventsOf(fyo, approval)).find((e) => e.kind === 'lapsed') ?? null
  );
}

/** The latest refused submit of `schemaName name` under it, if any. */
export async function refusalOf(
  fyo: Fyo,
  approval: string,
  schemaName: string,
  name: string
): Promise<ApprovalEvent | null> {
  return (
    (await eventsOf(fyo, approval))
      .filter(
        (e) =>
          e.kind === 'submitRefused' &&
          e.schemaName === schemaName &&
          e.name === name
      )
      .at(-1) ?? null
  );
}

/** The last refusal of each document, the newest first. */
export function lastRefusals<T extends { schemaName: string; name: string }>(
  refusals: T[]
): T[] {
  const last = new Map<string, T>();
  for (const r of refusals) {
    const key = `${r.schemaName}\u0000${r.name}`;
    last.delete(key);
    last.set(key, r);
  }
  return [...last.values()].reverse();
}

/** What get_approval / get_batch_approval show of the events. */
export async function eventsView(
  fyo: Fyo,
  approval: string,
  /** Issue 365: `lapseNow` (signInEnd.ts), also when nothing is recorded. */
  now:
    | (Omit<ApprovalEvent, 'id' | 'approval' | 'kind' | 'callKey'> & {
        keyReplacedAt?: string;
      })
    | null
) {
  const events = await eventsOf(fyo, approval);
  // Issue 408: `now` is the recorded one with more said (`keyReplacedAt`).
  const lapse = now?.keyReplacedAt
    ? now
    : events.find((e) => e.kind === 'lapsed') ?? now;
  return {
    /** Issue 325: as each posting kept it. */
    pricesPaid: pricesPosted(events),
    lapsed: lapse
      ? {
          at: lapse.at,
          code: lapse.code,
          discarded: { schemaName: lapse.schemaName, name: lapse.name },
          by: lapse.agentId,
          message: lapse.message,
          ...(now?.keyReplacedAt ? { keyReplacedAt: now.keyReplacedAt } : {}),
        }
      : null,
    submitRefusals: events
      .filter((e) => e.kind === 'submitRefused')
      .map((e) => ({
        at: e.at,
        schemaName: e.schemaName,
        name: e.name,
        code: e.code,
        message: e.message,
      })),
  };
}
