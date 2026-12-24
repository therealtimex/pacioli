/**
 * Pacioli (#68, lead r84/r85; Product/UX S1-1, S3-8, S3-11): the agent's
 * refused calls, for the owner, and the agent's key, to hand over.
 *
 *   GET  /api/agent-access           the company's record of the agent's
 *                                    refused calls; with main's approver
 *                                    token (the owner) also the
 *                                    installation's (server/agentRefusals.ts)
 *   POST /api/agent-access/dismiss   { scope: "company" | "installation",
 *                                    approverId, approverKind?, reason }
 *                                    (the installation's: the owner only)
 *   POST /api/agent-token            { confirm: "show", approverId,
 *                                    approverKind?, reason } → the request's
 *                                    company's agent token
 *   POST /api/agent-access/always    { always: true | false, approverId,
 *                                    approverKind?, reason } (issue 363):
 *                                    the company's agents always need
 *                                    their key, or only when they did
 *                                    before the setting
 *
 * GET's `company.key` (issue 363) is whether the key is needed now and why
 * (`because`), what the company file says (`stored`), whether Pacioli kept
 * it on after an older file was put back (`keptOn`), and whether there is a
 * key at all (`exists`).
 *
 * The company's approver token only: an agent's, a cashier's or another
 * company's is refused, as on every approver route. Dismissing and showing
 * are recorded in the company's approver log (`agent_refusals_dismissed`,
 * `agent_token_shown`), never with the token.
 */
import {
  agentKeyNeed,
  AgentKeyNeed,
  setAgentKeyAlways,
} from '../../agent-tools/agentKeyAlways';
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { agentToken } from '../../agent-tools/approvals';
import { currentCompany, MAIN_COMPANY } from '../../agent-tools/companyContext';
import { AgentToolError, httpStatusFor } from '../../agent-tools/errors';
import { recordApproverAction } from '../../agent-tools/selfApproval';
import {
  agentRefusalsView,
  dismissAgentRefusals,
  INSTALLATION,
  RefusalView,
} from '../agentRefusals';
import { mainCompany } from '../companies';
import { archivedCompanies, brokenCompanies } from '../companyFolders';
import { HttpError, RouteContext, Router } from '../http';
import { bindingOf } from '../workspaceBinding';
import { approverAct } from './cashiers';

function approverOnly(ctx: RouteContext): void {
  try {
    // #95: the owner's (a named approver: OWNER_ONLY; a viewer: 403).
    authorizeOwner(ctx.req.headers, 'agent-access');
  } catch (e) {
    if (e instanceof AgentToolError)
      throw new HttpError(httpStatusFor(e.code), e.code, e.message);
    throw e;
  }
}

const company = () => currentCompany() ?? mainCompany();
const bodyOf = (ctx: RouteContext) =>
  (ctx.body ?? {}) as Record<string, unknown>;

/** The refused folders the installation's record names, for the owner. */
function refusedCompanies(ids: (string | null)[]) {
  const archived = new Map(archivedCompanies().map((a) => [a.id, a]));
  const broken = new Map(brokenCompanies().map((b) => [b.id, b]));
  return [...new Set(ids.filter((x): x is string => !!x))].sort().map((id) =>
    archived.has(id)
      ? { id, name: archived.get(id)?.name ?? null, state: 'archived' }
      : {
          id,
          name: null,
          state: broken.has(id) ? 'unopened' : 'unknown',
        }
  );
}

/**
 * A further company's approver need not be the owner: like the Companies
 * list (P1), its record names no workspace and no other company (verifier
 * r78 R1). The reason and the count stay; the slug and the holder are the
 * owner's.
 */
function withoutWorkspaces(v: RefusalView): RefusalView {
  return {
    ...v,
    last: v.last ? { ...v.last, workspaceSlug: null, heldBy: null } : null,
    byReason: v.byReason.map((b) => ({
      ...b,
      lastWorkspaceSlug: null,
      lastHeldBy: null,
    })),
    recent: v.recent.map((e) => ({ ...e, workspaceSlug: null, heldBy: null })),
  };
}

/**
 * tools r116 (Product/UX's new S3 on 99fbc137): when the company was linked
 * as the only company left set to a workspace (its tie ended), and since
 * when, so a tied refusal from before reads in the past. No slug: a further
 * company's approver reads it too.
 */
function settledAt(id: string): string | null {
  const b = bindingOf(id);
  return b?.settled === true && b.boundAt ? b.boundAt : null;
}

interface KeyView extends AgentKeyNeed {
  exists: boolean;
}
async function keyView(ctx: RouteContext): Promise<KeyView> {
  return { ...(await agentKeyNeed(ctx.fyo)), exists: !!agentToken() };
}

async function view(ctx: RouteContext) {
  approverOnly(ctx);
  const c = company();
  const key = await keyView(ctx);
  if (c.id !== MAIN_COMPANY)
    return {
      owner: false,
      company: {
        id: c.id,
        ...withoutWorkspaces(agentRefusalsView(c.id)),
        settledAt: settledAt(c.id),
        key,
      },
    };
  const own = {
    id: c.id,
    ...agentRefusalsView(c.id),
    settledAt: settledAt(c.id),
    key,
  };
  const installation = agentRefusalsView(INSTALLATION);
  return {
    owner: true,
    company: own,
    installation: {
      ...installation,
      companies: refusedCompanies([
        ...installation.byReason.map((b) => b.companyId),
        ...installation.recent.map((e) => e.companyId),
      ]),
    },
  };
}

async function dismiss(ctx: RouteContext) {
  approverOnly(ctx);
  const body = bodyOf(ctx);
  const scope = body.scope;
  if (scope !== 'company' && scope !== 'installation')
    throw new HttpError(
      400,
      'agent_access_fields',
      'scope: "company" or "installation"'
    );
  const c = company();
  if (scope === 'installation' && c.id !== MAIN_COMPANY)
    throw new HttpError(
      403,
      'owner_only',
      "Only the installation owner (main's approver token) sees the installation's refused calls"
    );
  const who = approverAct(body);
  await recordApproverAction(ctx.fyo, {
    action: 'agent_refusals_dismissed',
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    detail: { scope, company: c.id },
  });
  const dismissedAt = dismissAgentRefusals(
    scope === 'installation' ? INSTALLATION : c.id
  );
  return { scope, dismissedAt };
}

/** Issue 363: the owner turns "agents always need their key" on or off. */
async function always(ctx: RouteContext) {
  approverOnly(ctx);
  const body = bodyOf(ctx);
  if (typeof body.always !== 'boolean')
    throw new HttpError(400, 'agent_access_fields', 'always: true or false');
  const who = approverAct(body);
  try {
    const { changed, actionId, ...need } = await setAgentKeyAlways(
      ctx.fyo,
      body.always,
      who
    );
    return {
      company: company().id,
      changed,
      actionId,
      key: { ...need, exists: !!agentToken() },
    };
  } catch (e) {
    if (e instanceof AgentToolError)
      throw new HttpError(
        httpStatusFor(e.code),
        (e.details as { reason?: string } | undefined)?.reason ?? e.code,
        e.message
      );
    throw e;
  }
}

async function showAgentToken(ctx: RouteContext) {
  approverOnly(ctx);
  const body = bodyOf(ctx);
  if (body.confirm !== 'show')
    throw new HttpError(400, 'confirm_required', 'Send { "confirm": "show" }');
  const who = approverAct(body);
  const c = company();
  const token = agentToken();
  if (!token)
    throw new HttpError(
      409,
      'no_agent_token',
      'This company has no agent token (PACIOLI_AGENT_TOOL_TOKEN or agent.token)'
    );
  await recordApproverAction(ctx.fyo, {
    action: 'agent_token_shown',
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    detail: { company: c.id },
  });
  return { company: c.id, agentToken: token };
}

export function register(router: Router) {
  router.get('/api/agent-access', view, { concurrent: true });
  router.post('/api/agent-access/dismiss', dismiss);
  router.post('/api/agent-access/always', always);
  router.post('/api/agent-token', showAgentToken);
}
