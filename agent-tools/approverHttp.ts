/**
 * Approver surface: the only place an approval can be decided.
 *
 *   GET  /api/approvals                 list (filters: status, schemaName, name, limit)
 *   GET  /api/approvals/:id             one approval with its content snapshot
 *   POST /api/approvals/:id/decide      { decision: approve|reject, approverId,
 *                                         approverKind: human|delegate, reason }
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
import { bearerOf } from './http';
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

const listSpec = s.object({
  status: s.optional(s.enum(['pending', 'approved', 'rejected', 'superseded'] as const)),
  schemaName: s.optional(s.enum(POSTABLE_SCHEMAS)),
  name: s.optional(s.string({ max: 200 })),
  limit: s.optional(s.int({ min: 1, max: 1000 })),
});

function authorizeApprover(headers: IncomingMessage['headers']): string {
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
