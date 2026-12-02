/**
 * Agent-side approval tools. Agents can ask for an approval and read
 * approvals; they cannot decide one. Decisions are made only on the approver
 * surface (/api/approvals/:id/decide with PACIOLI_APPROVER_TOKEN).
 */
import {
  APPROVAL_ACTIONS,
  POSTABLE_SCHEMAS,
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
  name: s.string({ max: 200, description: 'Document name, e.g. "SINV-1001", "PINV-1001", "PAY-1001".' }),
  action: s.optional(
    s.enum(APPROVAL_ACTIONS, '"submit" (default): post a draft. "cancel": reverse a posted document.')
  ),
});

export const requestApproval: WriteTool = {
  name: 'request_approval',
  kind: 'write',
  description:
    'Ask an approver to approve posting a draft exactly as it is now (action "submit", the default), or cancelling a posted document (action "cancel"). Creates a pending approval bound to the hash of the content and the action (its `reason` is shown to the approver). A submit approval also stores what the draft posts (`posting`: debit and credit per account and party), signed with the decision; if something outside the draft (master data such as the write-off account) changes what it posts, the approval is stale and you request again. If an open approval for the same content that still posts the same exists it is returned instead (alreadyRequested: true). A stock draft that valuation would refuse at posting (#63: an outflow dated before later outflows that already took its stock, under FIFO) is refused here, BUSINESS_RULE_VIOLATION in the core\'s words with the date it can take, and nothing is requested; its draft says so in `warnings` (NOT_POSTABLE). Agents cannot approve; poll get_approval until it is approved, then call submit_document (or cancel_document).',
  input: requestInput,
  async run(ctx, input: InferShape<typeof requestInput.shape>, call) {
    const { fyo } = ctx;
    const out = await requestApprovalRecord(fyo, {
      schemaName: input.schemaName,
      name: input.name,
      action: input.action,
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
    'One approval: status (pending, approved, rejected, superseded), effectiveStatus (adds stale, posted, invalid, lapsed and unused: approved but never used, its document posted under another approval, cancelled or discarded; `unused` says which and names the approval used), whether it still matches the document (current), the decision with approver and reason, the approved content snapshot, `posting` (what a submit approval posts, per account and party; null for a cancel and for approvals stored before), `postsDifferently` (the first line where the draft now posts differently: the approval is then stale), `submitRefusals` (submits under it refused by a core or tool rule, with their codes) `lapsed` (its draft was discarded after such a refusal: it posts nothing; the decision itself is unchanged), and `postsToDisabled` [{ schemaName, name, accounts }] when the current draft of a pending or approved submit would post to a disabled account (Post would be refused until it is enabled again or the line moved; the approval is not stale).',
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
  action: s.optional(s.enum(APPROVAL_ACTIONS)),
  includeSnapshot: s.optional(s.boolean('Include the approved content snapshot (default false).')),
  limit: s.optional(s.int({ min: 1, max: 1000, description: 'Default 100.' })),
});

export const listApprovals: ReadTool = {
  name: 'list_approvals',
  kind: 'read',
  description:
    'Approvals and their decisions, newest first: who requested (agent, reason), who decided (approverId, approverKind human|delegate, reason), whether still current, and whether posted. Filter by document type, name or status. The list does not re-check what each draft posts (`postingChecked: false`, `postsDifferently: null`); get_approval does.',
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    const records = await listApprovalRecords(ctx.fyo, {
      schemaName: input.schemaName,
      name: input.name,
      status: input.status,
      action: input.action,
      limit: input.limit ?? 100,
    });

    const approvals = [];
    for (const r of records) {
      // agent-dev r13 note 1: the list skips the posting check (get_approval does it).
      const d = await describeApproval(ctx.fyo, r, { checkPosting: false });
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
