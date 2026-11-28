/**
 * Drafts started by a person in the approval UI (#11): the approver session
 * only. POST /api/ui/drafts/<kind> creates a DRAFT through the same agent
 * tool the agent would call (so validation, accounts, parties and balance
 * checks are the core's, word for word), and records who drafted it.
 *
 *   POST /api/ui/drafts/journal-entry     create_draft_journal_entry
 *   POST /api/ui/drafts/sales-invoice     create_draft_sales_invoice
 *   POST /api/ui/drafts/purchase-invoice  create_draft_purchase_invoice
 *
 * Body: the tool's own input, plus `createdBy` (the signed-in name) and
 * `idempotencyKey` (one per Save; a retry replays instead of drafting twice).
 * The route sets the tool's `agentId` to "human:<createdBy>" and its reason,
 * so the action log says a person drafted it in the UI; a body's own
 * `agentId` or `reason` is not accepted.
 *
 * Auth: authorizeApprover, the approver surface's own check. No token: 401;
 * the agent token: 403 (FORBIDDEN); any other token: 401. No route here
 * approves or posts anything: a draft only. Approving your own draft and
 * posting it are the approval core's (agent-dev, #11), on the approver
 * surface.
 *
 * Note: "human:<name>" in the action log is a label, not proof. The
 * self-approval check must use the createdBy the approval core stores from
 * the approver surface, never an action log's agentId (an agent can write
 * any agentId it likes on its own calls).
 */
import { authorizeApprover } from '../../agent-tools/approverHttp';
import {
  AgentToolError,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from '../../agent-tools/errors';
import { invokeAgentTool } from '../../agent-tools/invoke';
import { getFyo, isCoreReady } from '../core';
import { RouteContext, Router, sendJson } from '../http';

export const UI_DRAFT_TOOLS = {
  'journal-entry': 'create_draft_journal_entry',
  'sales-invoice': 'create_draft_sales_invoice',
  'purchase-invoice': 'create_draft_purchase_invoice',
} as const;
export type UiDraftKind = keyof typeof UI_DRAFT_TOOLS;

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:\-/]*$/;

/** The tool input for a UI draft: the form's fields, who drafted, the key. */
export function uiDraftInput(body: unknown): {
  input: Record<string, unknown>;
  createdBy: string;
} {
  const b =
    body && typeof body === 'object' && !Array.isArray(body)
      ? { ...(body as Record<string, unknown>) }
      : null;
  if (!b)
    throw validationError([
      { field: 'body', message: 'must be a JSON object' },
    ]);
  const issues: { field: string; message: string }[] = [];
  const createdBy = typeof b.createdBy === 'string' ? b.createdBy.trim() : '';
  if (!createdBy || createdBy.length > 200)
    issues.push({
      field: 'createdBy',
      message: 'the signed-in name, 1 to 200 characters',
    });
  const key =
    typeof b.idempotencyKey === 'string' ? b.idempotencyKey.trim() : '';
  if (key.length < 8 || key.length > 190 || !KEY.test(key))
    issues.push({
      field: 'idempotencyKey',
      message:
        'one per Save: 8 to 190 characters, letters, digits and . _ : - /',
    });
  for (const own of ['agentId', 'reason'])
    if (own in b)
      issues.push({ field: own, message: 'set by the server for a UI draft' });
  if (issues.length) throw validationError(issues);
  delete b.createdBy;
  delete b.idempotencyKey;
  return {
    createdBy,
    input: {
      ...b,
      // Apart from the agent's keys, so the two can never replay each other.
      idempotencyKey: `ui:${key}`,
      agentId: `human:${createdBy}`,
      reason: `Drafted in the approval UI by ${createdBy}`,
    },
  };
}

function draftRoute(kind: UiDraftKind) {
  return async (ctx: RouteContext) => {
    try {
      authorizeApprover(ctx.req.headers);
      if (!isCoreReady())
        throw new AgentToolError(
          'SERVICE_UNAVAILABLE',
          'No company database is open yet'
        );
      const { input, createdBy } = uiDraftInput(ctx.body);
      const out = await invokeAgentTool(getFyo(), UI_DRAFT_TOOLS[kind], input);
      sendJson(ctx.res, 200, {
        success: true,
        kind,
        createdBy,
        draft: out.result,
        replayed: Boolean(out.idempotency?.replayed),
      });
    } catch (err) {
      const e = toAgentToolError(err);
      sendJson(ctx.res, httpStatusFor(e.code), {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      });
    }
  };
}

export function register(router: Router) {
  for (const kind of Object.keys(UI_DRAFT_TOOLS) as UiDraftKind[])
    router.post(`/api/ui/drafts/${kind}`, draftRoute(kind));
}
