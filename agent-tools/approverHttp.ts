/**
 * Approver surface: the only place an approval can be decided.
 *
 *   GET  /api/approvals                 list (filters: status, schemaName, name, limit)
 *   GET  /api/approvals/:id             one approval with its content snapshot
 *   POST /api/approvals/:id/decide      { decision: approve|reject, approverId,
 *                                         approverKind: human|delegate, reason }
 *
 * Batches (Spike 04) use the same routes with a batch id (APB-…):
 *   GET  /api/approvals?kind=batch      list batches (filters: status, limit)
 *   GET  /api/approvals/APB-0001        summary, batch hash, decision
 *                                       (?items=1 lists the documents, ?snapshots=1 their content)
 *   POST /api/approvals/APB-0001/decide approve or reject the whole batch
 *
 * The period lock (Spike 08 r3, #35), the approver's alone:
 *   GET  /api/approvals/period-lock     the lock in force and its history
 *   POST /api/approvals/period-lock     { lockDate: YYYY-MM-DD | null, reopen?,
 *                                         approverId, approverKind, reason }
 *                                       move it forward (close), or back with
 *                                       reopen: true and a reason (reopen)
 *
 * Every request needs `Authorization: Bearer <PACIOLI_APPROVER_TOKEN>`.
 * There is no loopback exemption, the agent token is refused, and the
 * agent-tools surface refuses the approver token (see agent-tools/http.ts).
 */
import { IncomingMessage } from 'http';
import { Fyo } from 'fyo';
import {
  ApprovalStatus,
  POSTABLE_SCHEMAS,
  agentToken,
  decideApproval,
  describeApproval,
  getApproval,
  listApprovalRecords,
  requireApproverToken,
  tokensEqual,
} from './approvals';
import {
  AgentToolError,
  FieldIssue,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from './errors';
import { BATCH_ID, BatchStatus, decideBatch, describeBatch, getBatch, listBatches } from './batches';
import { bearerOf } from './http';
import {
  getPeriodLock,
  periodLockHistory,
  setPeriodLock,
} from 'models/closing/periodLock';
import { serialized } from './invoke';
import { InferShape, s } from './spec';

export interface ApprovalsRequest {
  method: string;
  id?: string;
  action?: 'decide';
  query?: Record<string, string | undefined>;
  body: unknown;
  headers: IncomingMessage['headers'];
}

const decideSpec = s.object({
  decision: s.enum(['approve', 'reject'] as const, 'approve posts become possible; reject is final for this content.'),
  approverId: s.string({ max: 200, description: 'Who decides (a person, or a Delegate id).' }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({ max: 2000, description: 'Why; stored with the decision.' }),
});

export const PERIOD_LOCK_ID = 'period-lock';

const periodLockSpec = s.object({
  lockDate: s.nullable(
    s.date('The last closed day: nothing dated on or before it posts. null removes the lock (a reopening).')
  ),
  reopen: s.optional(
    s.boolean('Required (true) to move the lock back or remove it: that reopens a closed period.')
  ),
  approverId: s.string({ max: 200, description: 'Who closes or reopens (a person, or a Delegate id).' }),
  approverKind: s.enum(['human', 'delegate'] as const),
  reason: s.string({ max: 2000, description: 'Why; recorded in the audit log. At least 10 characters to reopen.' }),
});

async function handlePeriodLock(
  fyo: Fyo,
  request: ApprovalsRequest
): Promise<{ status: number; payload: unknown }> {
  if (request.method === 'GET') {
    const out = await serialized(async () => ({
      ...(await getPeriodLock(fyo)),
      history: await periodLockHistory(fyo),
    }));
    return { status: 200, payload: { success: true, periodLock: out } };
  }
  if (request.method !== 'POST') {
    throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to read the period lock, POST to change it');
  }
  const input = parse<InferShape<typeof periodLockSpec.shape>>(periodLockSpec, request.body);
  const out = await serialized(async () => {
    const result = await setPeriodLock(fyo, {
      lockDate: input.lockDate,
      reopen: input.reopen,
      approverId: input.approverId,
      approverKind: input.approverKind,
      reason: input.reason,
    });
    return { result, lock: await getPeriodLock(fyo) };
  });
  return {
    status: 200,
    payload: { success: true, ...out.result, periodLock: out.lock },
  };
}

const listSpec = s.object({
  status: s.optional(s.enum(['pending', 'approved', 'rejected', 'superseded'] as const)),
  schemaName: s.optional(s.enum(POSTABLE_SCHEMAS)),
  name: s.optional(s.string({ max: 200 })),
  limit: s.optional(s.int({ min: 1, max: 1000 })),
});

export function authorizeApprover(headers: IncomingMessage['headers']): string {
  const token = requireApproverToken();
  const bearer = bearerOf(headers);
  if (!bearer) {
    throw new AgentToolError(
      'UNAUTHORIZED',
      'The approver surface needs Authorization: Bearer <PACIOLI_APPROVER_TOKEN>.'
    );
  }

  const agent = agentToken();
  if (agent && tokensEqual(bearer, agent)) {
    throw new AgentToolError(
      'FORBIDDEN',
      'Agent credentials cannot decide approvals. Only the approver token is accepted here.'
    );
  }

  if (!tokensEqual(bearer, token)) {
    throw new AgentToolError('UNAUTHORIZED', 'Invalid approver token.');
  }

  return token;
}

function parse<T>(spec: { parse: (v: unknown, p: string, i: FieldIssue[]) => unknown }, value: unknown): T {
  const issues: FieldIssue[] = [];
  const out = spec.parse(value ?? {}, '', issues);
  if (!out || issues.length) {
    throw validationError(issues);
  }
  return out as T;
}

export async function handleApprovalsRequest(
  request: ApprovalsRequest,
  options: { getFyo: () => Fyo | null | Promise<Fyo | null> }
): Promise<{ status: number; payload: unknown }> {
  try {
    const token = authorizeApprover(request.headers);
    const fyo = await options.getFyo();
    if (!fyo) {
      throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
    }

    if (request.id && BATCH_ID.test(request.id)) {
      return await handleBatch(fyo, request, token);
    }

    if (request.id === PERIOD_LOCK_ID) {
      return await handlePeriodLock(fyo, request);
    }

    if (request.method === 'GET' && !request.id && request.query?.kind === 'batch') {
      const status = request.query.status;
      if (status && !['pending', 'approved', 'rejected'].includes(status)) {
        throw validationError([{ field: 'status', message: 'must be one of pending, approved, rejected' }]);
      }
      const batches = await serialized(async () => {
        const out = [];
        for (const b of await listBatches(fyo, {
          status: status as BatchStatus | undefined,
          limit: Number(request.query?.limit) || 100,
        })) {
          // A pending batch says whether its drafts are still what was
          // requested (`notCurrent`, `effectiveStatus: 'stale'`), as the
          // detail does, with the cheap check.
          out.push(
            await describeBatch(fyo, b, {
              checkCurrent: b.status === 'pending' ? 'quick' : false,
            })
          );
        }
        return out;
      });
      return { status: 200, payload: { success: true, count: batches.length, batches } };
    }

    if (request.action === 'decide') {
      if (request.method !== 'POST') {
        throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use POST to decide an approval');
      }
      const input = parse<InferShape<typeof decideSpec.shape>>(decideSpec, request.body);
      const id = request.id!;
      const out = await serialized(() => decideApproval(fyo, id, input, token));
      return {
        status: 200,
        payload: {
          success: true,
          replayed: out.replayed,
          approval: await serialized(() => describeApproval(fyo, out.record)),
        },
      };
    }

    if (request.method !== 'GET') {
      throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to read approvals');
    }

    if (request.id) {
      const id = request.id;
      const record = await serialized(() => getApproval(fyo, id));
      if (!record) {
        throw new AgentToolError('NOT_FOUND', `Approval "${id}" does not exist`, { field: 'id' });
      }
      return {
        status: 200,
        payload: { success: true, approval: await serialized(() => describeApproval(fyo, record)) },
      };
    }

    const q = request.query ?? {};
    const filters = parse<InferShape<typeof listSpec.shape>>(listSpec, {
      ...(q.status ? { status: q.status } : {}),
      ...(q.schemaName ? { schemaName: q.schemaName } : {}),
      ...(q.name ? { name: q.name } : {}),
      ...(q.limit ? { limit: Number(q.limit) } : {}),
    });
    const approvals = await serialized(async () => {
      const records = await listApprovalRecords(fyo, {
        status: filters.status as ApprovalStatus | undefined,
        schemaName: filters.schemaName,
        name: filters.name,
        limit: filters.limit ?? 100,
      });
      const out = [];
      for (const r of records) out.push(await describeApproval(fyo, r));
      return out;
    });
    return { status: 200, payload: { success: true, count: approvals.length, approvals } };
  } catch (err) {
    const e = toAgentToolError(err);
    return {
      status: httpStatusFor(e.code),
      payload: { success: false, error: e.message, code: e.code, details: e.details ?? null },
    };
  }
}

async function handleBatch(
  fyo: Fyo,
  request: ApprovalsRequest,
  token: string
): Promise<{ status: number; payload: unknown }> {
  const id = request.id!;
  if (request.action === 'decide') {
    if (request.method !== 'POST') {
      throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use POST to decide an approval batch');
    }
    const input = parse<InferShape<typeof decideSpec.shape>>(decideSpec, request.body);
    const out = await serialized(() => decideBatch(fyo, id, input, token));
    return {
      status: 200,
      payload: { success: true, replayed: out.replayed, batch: await serialized(() => describeBatch(fyo, out.batch)) },
    };
  }

  if (request.method !== 'GET') {
    throw new AgentToolError('METHOD_NOT_ALLOWED', 'Use GET to read an approval batch');
  }
  const batch = await serialized(() => getBatch(fyo, id));
  if (!batch) throw new AgentToolError('NOT_FOUND', `Approval batch "${id}" does not exist`, { field: 'id' });
  const flag = (v: string | undefined) => v === '1' || v === 'true';
  const snapshots = flag(request.query?.snapshots);
  return {
    status: 200,
    payload: {
      success: true,
      batch: await serialized(() =>
        describeBatch(fyo, batch, {
          items: snapshots || flag(request.query?.items),
          snapshots,
          checkCurrent: batch.status === 'pending',
        })
      ),
    },
  };
}
