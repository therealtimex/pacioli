/**
 * Drafts started by a person in the approval UI (#11): the approver session
 * only. POST /api/ui/drafts/<kind> creates a DRAFT through the same agent
 * tool the agent would call (so validation, accounts, parties and balance
 * checks are the core's, word for word), and records who drafted it.
 *
 *   POST /api/ui/drafts/journal-entry     create_draft_journal_entry
 *   POST /api/ui/drafts/sales-invoice     create_draft_sales_invoice
 *   POST /api/ui/drafts/purchase-invoice  create_draft_purchase_invoice
 *   POST /api/ui/drafts/restriction-release  create_draft_restriction_release
 *   POST /api/ui/drafts/fund-transfer     draft_fund_transfer (#104 P6)
 *   POST /api/ui/drafts/journal-entry-links  set_journal_links, on a journal
 *        entry this person drafted here (issue 231, Product/UX S2-3)
 *
 * Body: the tool's own input, plus `draftedBy` (the signed-in name) and
 * `idempotencyKey` (one per Save; a retry replays instead of drafting twice).
 * The route sets the tool's `agentId` to "human:<draftedBy>" and its reason,
 * so the action log says a person drafted it in the UI; a body's own
 * `agentId` or `reason` is not accepted.
 *
 * Auth: authorizeApproverWho, the approver surface's own check (#95: a
 * viewer is refused; a named approver drafts under their sign-in's name). No token: 401;
 * the agent token: 403 (FORBIDDEN); any other token: 401. No route here
 * approves or posts anything: a draft only.
 *
 * Asking for approval is the approval core's one route, POST
 * /api/approvals/request { draftedBy, reason, schemaName, name } (agent-tools/
 * approverPost.ts), which stores `draftedBy` and signs it (v3); then
 * /decide and /post. "human:<name>" in the action log is a label, not
 * proof: self-approval is judged on the draftedBy the core stores, never on
 * an action log's agentId (an agent can write any agentId on its own calls).
 */
import { authorizeApproverWho } from '../../agent-tools/approverHttp';
import { samePrincipal } from '../../agent-tools/selfApproval';
import {
  AgentToolError,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from '../../agent-tools/errors';
import { invokeAgentTool } from '../../agent-tools/invoke';
import { companySetupPending, setupRequiredError } from '../companySetup';
import { companyFyo } from '../companies';
import type { Fyo } from 'fyo';
import { AGENT_TOOL_CALL } from '../../agent-tools/store';
import { RouteContext, Router, sendJson } from '../http';

export const UI_DRAFT_TOOLS = {
  'journal-entry': 'create_draft_journal_entry',
  'sales-invoice': 'create_draft_sales_invoice',
  'purchase-invoice': 'create_draft_purchase_invoice',
  // #90: a release from a donor restriction (a journal entry on 4800).
  'restriction-release': 'create_draft_restriction_release',
  // core2 r182 (#104 P6, ui-dev): the owner moves money between an
  // association's funds (draft_fund_transfer: a 4-line journal entry).
  'fund-transfer': 'draft_fund_transfer',
} as const;
export type UiDraftKind = keyof typeof UI_DRAFT_TOOLS;

const KEY = /^[A-Za-z0-9][A-Za-z0-9._:\-/]*$/;

/** The tool input for a UI draft: the form's fields, who drafted, the key. */
export function uiDraftInput(body: unknown): {
  input: Record<string, unknown>;
  draftedBy: string;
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
  const draftedBy = typeof b.draftedBy === 'string' ? b.draftedBy.trim() : '';
  if (!draftedBy || draftedBy.length > 200)
    issues.push({
      field: 'draftedBy',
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
  delete b.draftedBy;
  delete b.idempotencyKey;
  return {
    draftedBy,
    input: {
      ...b,
      // Apart from the agent's keys, so the two can never replay each other.
      idempotencyKey: `ui:${key}`,
      agentId: `human:${draftedBy}`,
      reason: `Drafted in the approval UI by ${draftedBy}`,
    },
  };
}

/**
 * #95 (plan-95 §5): a named approver drafts as the person on their sign-in:
 * `draftedBy` is that name, or left out; any other name is refused.
 */
export function ownDraftedBy(body: unknown, fullName: string): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const b = { ...(body as Record<string, unknown>) };
  const given = b.draftedBy;
  if (
    given !== undefined &&
    given !== null &&
    given !== '' &&
    (typeof given !== 'string' || !samePrincipal(given, fullName))
  )
    throw validationError([
      {
        field: 'draftedBy',
        message: `must be ${fullName} (your sign-in's name), or left out`,
      },
    ]);
  b.draftedBy = fullName;
  return b;
}

function draftRoute(kind: UiDraftKind) {
  return async (ctx: RouteContext) => {
    try {
      const { who } = authorizeApproverWho(ctx.req.headers, `ui/drafts/${kind}`);
      if (companySetupPending()) throw setupRequiredError();
      const fyo = companyFyo();
      if (!fyo)
        throw new AgentToolError(
          'SERVICE_UNAVAILABLE',
          'No company database is open yet'
        );
      const { input, draftedBy } = uiDraftInput(
        who.kind === 'approver' ? ownDraftedBy(ctx.body, who.fullName) : ctx.body
      );
      const out = await invokeAgentTool(fyo, UI_DRAFT_TOOLS[kind], input);
      sendJson(ctx.res, 200, {
        success: true,
        kind,
        draftedBy,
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

/**
 * Issue 231 (Product/UX S2-3): who drafted a document, by the first call
 * that completed on it ("human:<name>" for a draft made here).
 */
export async function draftedByOf(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string | null> {
  const [call] = (await fyo.db.getAllRaw(AGENT_TOOL_CALL, {
    fields: ['agentId'],
    filters: { referenceType: schemaName, referenceName: name, status: 'completed' },
    orderBy: 'created',
    order: 'asc',
    limit: 1,
  })) as { agentId?: string }[];
  return call?.agentId ? String(call.agentId) : null;
}

/**
 * Issue 231: a person changes the linked records of a journal entry they
 * drafted here (set_journal_links, as the agent would: a draft only; a
 * change after the request makes it stale). An agent's draft is the
 * agent's to link: FORBIDDEN (reason NOT_YOUR_DRAFT).
 */
async function journalLinksRoute(ctx: RouteContext) {
  try {
    const { who } = authorizeApproverWho(ctx.req.headers, 'ui/drafts/journal-entry-links');
    if (companySetupPending()) throw setupRequiredError();
    const fyo = companyFyo();
    if (!fyo)
      throw new AgentToolError('SERVICE_UNAVAILABLE', 'No company database is open yet');
    const { input, draftedBy } = uiDraftInput(
      who.kind === 'approver' ? ownDraftedBy(ctx.body, who.fullName) : ctx.body
    );
    const name = typeof input.name === 'string' ? input.name : '';
    if (name) {
      const by = await draftedByOf(fyo, 'JournalEntry', name);
      // Verdict v34 S4-1: a draft with no known drafter is nobody's here.
      if (!(by !== null && by.startsWith('human:') && samePrincipal(by.slice(6), draftedBy)))
        throw new AgentToolError(
          'FORBIDDEN',
          by === null
            ? `${name}: who drafted it isn't known, so its records are linked by the agent (set_journal_links), not here.`
            : `${name} was drafted by ${by.startsWith('human:') ? by.slice(6) : by}: only who drafted it links its records here.`,
          { reason: 'NOT_YOUR_DRAFT', draftedBy: by }
        );
    }
    const out = await invokeAgentTool(fyo, 'set_journal_links', input);
    sendJson(ctx.res, 200, {
      success: true,
      draftedBy,
      result: out.result,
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
}

export function register(router: Router) {
  for (const kind of Object.keys(UI_DRAFT_TOOLS) as UiDraftKind[])
    router.post(`/api/ui/drafts/${kind}`, draftRoute(kind));
  router.post('/api/ui/drafts/journal-entry-links', journalLinksRoute);
}
