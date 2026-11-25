/**
 * Agent-side approval tools. Agents can ask for an approval and read
 * approvals; they cannot decide one. Decisions are made only on the approver
 * surface (/api/approvals/:id/decide with PACIOLI_APPROVER_TOKEN).
 */
import {
  POSTABLE_SCHEMAS,
  PostableSchema,
  describeApproval,
  getApproval,
  listApprovalRecords,
  requestApproval as requestApprovalRecord,
} from '../approvals';
import { fieldError } from '../errors';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const requestInput = s.object({
  ...writeFields,
  schemaName: s.enum(POSTABLE_SCHEMAS, 'Type of the draft to be posted.'),
  name: s.string({ max: 200, description: 'Draft name, e.g. "SINV-1001", "PINV-1001", "PAY-1001".' }),
});

export const requestApproval: WriteTool = {
  name: 'request_approval',
  kind: 'write',
  description:
    'Ask an approver to approve posting a draft exactly as it is now. Creates a pending approval bound to the hash of the draft\'s posting content (its `reason` is shown to the approver). If an open approval for the same content exists it is returned instead (alreadyRequested: true). Agents cannot approve; poll get_approval until it is approved, then call submit_document.',
  input: requestInput,
  async run(ctx, input: InferShape<typeof requestInput.shape>, call) {
    const { fyo } = ctx;
    const out = await requestApprovalRecord(fyo, {
      schemaName: input.schemaName as PostableSchema,
      name: input.name,
      agentId: input.agentId,
      reason: input.reason,
      key: call.key,
    });

    await call.attach('AgentApproval', out.record.id);
    return {
      result: {
        approval: await describeApproval(fyo, out.record),
        alreadyRequested: !out.created,
        superseded: out.superseded,
      },
      reference: { schemaName: 'AgentApproval', name: out.record.id },
    };
  },
};

const getInput = s.object({
  id: s.string({ max: 50, description: 'Approval id, e.g. "APR-0001".' }),
});

export const getApprovalTool: ReadTool = {
  name: 'get_approval',
  kind: 'read',
  description:
    'One approval: status (pending, approved, rejected, superseded), effectiveStatus (adds stale, posted and invalid), whether it still matches the document (current), the decision with approver and reason, and the approved content snapshot.',
  input: getInput,
  async run(ctx, input: InferShape<typeof getInput.shape>) {
    const record = await getApproval(ctx.fyo, input.id);
    if (!record) {
      throw fieldError('id', `Approval "${input.id}" does not exist`, 'NOT_FOUND');
    }
    return describeApproval(ctx.fyo, record);
  },
};

const listInput = s.object({
  schemaName: s.optional(s.enum(POSTABLE_SCHEMAS)),
  name: s.optional(s.string({ max: 200, description: 'Document name.' })),
  status: s.optional(s.enum(['pending', 'approved', 'rejected', 'superseded'] as const)),
  includeSnapshot: s.optional(s.boolean('Include the approved content snapshot (default false).')),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 100.' })),
});

export const listApprovals: ReadTool = {
  name: 'list_approvals',
  kind: 'read',
  description:
    'Approvals and their decisions, newest first: who requested (agent, reason), who decided (approverId, approverKind human|delegate, reason), whether still current, and whether posted. Filter by document type, name or status.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const records = await listApprovalRecords(ctx.fyo, {
      schemaName: input.schemaName,
      name: input.name,
      status: input.status,
      limit: input.limit ?? 100,
    });

    const approvals = [];
    for (const r of records) {
      const d = await describeApproval(ctx.fyo, r);
      if (input.includeSnapshot) {
        approvals.push(d);
      } else {
        const { snapshot, ...rest } = d;
        void snapshot;
        approvals.push(rest);
      }
    }
    return { count: approvals.length, approvals };
  },
};
