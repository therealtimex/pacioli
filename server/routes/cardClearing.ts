/**
 * #74 (agent r203c, the lead's decisions in team/ui-dev/api-request-74-u1.md):
 * "Draft the payout" from a bank line on the approver surface.
 *
 *   POST /api/card-clearing/payout
 *   { method, bankLine, fees?, feeAccount?, remark?, draftedBy, idempotencyKey }
 *
 * It drafts through draft_card_payout, the agent's own tool (its checks and
 * refusals word for word: PAYOUT_ABOVE_CLEARING with balance, lowest and
 * lowestOn; BANK_LINE_NOT_OPEN), as a UI draft does (server/routes/
 * uiDrafts.ts: agentId "human:<draftedBy>", the key apart from the
 * agent's), then requests its approval through the approval core's UI path
 * (requestFromUi), which stores `draftedBy`. It **never posts**: deciding
 * and posting are /api/approvals/:id/decide and /post, as for every draft.
 *
 * No gate change: whether the person who drafted it may approve it is #11's
 * self-approval rule as it stands for a person's UI draft (recorded as
 * selfApproved; refused for everyone with requireSecondApprover on, and for
 * a Delegate), pinned in agent-tools/tests/testSelfApproval.spec.ts.
 *
 * Auth: authorizeApproverWho, as the UI drafts: the owner or a named
 * approver (drafting under their sign-in's name). A viewer is refused; the
 * agent token is 403; no token is 401.
 */
import { authorizeApproverWho } from '../../agent-tools/approverHttp';
import { requestFromUi } from '../../agent-tools/approverPost';
import {
  AgentToolError,
  httpStatusFor,
  toAgentToolError,
  validationError,
} from '../../agent-tools/errors';
import { invokeAgentTool, serialized } from '../../agent-tools/invoke';
import {
  companySetupPending,
  setupRequiredError,
  throwIfCompanyRefused,
} from '../companySetup';
import { companyFyo } from '../companies';
import { RouteContext, Router, sendJson } from '../http';
import { ownDraftedBy, uiDraftInput } from './uiDrafts';

const FIELDS = ['method', 'bankLine', 'fees', 'feeAccount', 'remark'];

async function payout(ctx: RouteContext) {
  try {
    const { who } = authorizeApproverWho(
      ctx.req.headers,
      'card-clearing/payout'
    );
    if (companySetupPending()) throw setupRequiredError();
    throwIfCompanyRefused();
    const fyo = companyFyo();
    if (!fyo)
      throw new AgentToolError(
        'SERVICE_UNAVAILABLE',
        'No company database is open yet'
      );
    const { input, draftedBy } = uiDraftInput(
      who.kind === 'approver' ? ownDraftedBy(ctx.body, who.fullName) : ctx.body
    );
    const extra = Object.keys(input).filter(
      (k) =>
        !FIELDS.includes(k) &&
        !['idempotencyKey', 'agentId', 'reason'].includes(k)
    );
    const issues = extra.map((field) => ({
      field,
      message: `not a field of a card payout (${FIELDS.join(', ')})`,
    }));
    if (typeof input.method !== 'string' || !input.method.trim())
      issues.push({ field: 'method', message: 'the card method, e.g. "Card"' });
    if (typeof input.bankLine !== 'string' || !input.bankLine.trim())
      issues.push({
        field: 'bankLine',
        message: 'the bank statement line the payout came in on',
      });
    if (issues.length) throw validationError(issues);
    const { remark, ...rest } = input;
    const out = await invokeAgentTool(fyo, 'draft_card_payout', {
      ...rest,
      ...(typeof remark === 'string' && remark.trim()
        ? { userRemark: remark }
        : {}),
    });
    const draft = out.result as Record<string, unknown> & {
      name?: string;
      payout?: { clearingAccount?: string };
    };
    const name = draft.name;
    if (!name)
      throw new AgentToolError(
        'EXECUTION_ERROR',
        'The payout was drafted, but its name was not returned'
      );
    const approval = await serialized(() =>
      requestFromUi(fyo, {
        draftedBy,
        reason: `Card payout from ${
          draft.payout?.clearingAccount ?? String(input.method)
        }`,
        schemaName: 'JournalEntry',
        name,
      })
    );
    sendJson(ctx.res, out.idempotency?.replayed ? 200 : 201, {
      success: true,
      draftedBy,
      payout: draft,
      approval,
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
  router.post('/api/card-clearing/payout', payout);
}
