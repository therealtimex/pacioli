/**
 * Agent tools: GET /api/agent-tools, POST /api/agent-tools/<tool>,
 * POST /api/agent-tools/invoke. Contract and guarantees: agent-tools/README.md.
 *
 * Responses use the agent-tools envelope ({ success, tool, result | error,
 * code, details }), so the handler writes the response itself.
 */
import { bearerOf, handleAgentToolsRequest } from '../../agent-tools/http';
import { agentToken, tokensEqual } from '../../agent-tools/approvals';
import { currentCompany } from '../../agent-tools/companyContext';
import {
  isPersonKey,
  recordAgentRefusal,
  recordCallWithoutKey,
  recordAgentSuccess,
  RefusalReason,
} from '../agentRefusals';
import { companySetupPending, throwIfCompanyRefused } from '../companySetup';
import { companyFyo } from '../companies';
import { setupState } from './setup';
import { RouteContext, Router, sendJson } from '../http';
import { MAX_SOURCE_BYTES } from '../../agent-tools/sources/store';

/** A 10 MB file in base64 (4/3) plus the rest of the call. */
const ATTACH_SOURCE_MAX_BODY =
  Math.ceil((MAX_SOURCE_BYTES * 4) / 3) + 64 * 1024;

const options = {
  getFyo: () => {
    // Issue 234: main's file was refused (a what-if copy): its reason and
    // way out, never "not open yet".
    throwIfCompanyRefused();
    return companyFyo();
  },
  // #25: with no company yet, get_setup_status answers from the setup state.
  setupStatus: () =>
    companySetupPending()
      ? { claimDone: setupState()?.firstRun !== 'pending' }
      : null,
};

async function respond(ctx: RouteContext, subpath: string) {
  const out = await handleAgentToolsRequest(
    {
      method: ctx.method,
      subpath,
      body: ctx.body,
      headers: ctx.req.headers,
      // A closed socket has none either: '' is refused (the Lead's S4).
      remoteAddress: ctx.req.socket.remoteAddress ?? '',
    },
    options
  );
  try {
    noteForOwner(ctx, subpath, out.status, out.payload);
  } catch {
    // the record never reaches the answer
  }
  sendJson(ctx.res, out.status, out.payload);
}

/** Refused before a tool ran, or no company to run it on. */
const NOT_LET_IN = new Set([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'CASHIER_NOT_ALLOWED',
  'VIEWER_NOT_ALLOWED',
  'SERVICE_UNAVAILABLE',
]);

/**
 * #68 (lead r84/r85): the owner's record of the agent's calls. A refusal
 * that stops the agent (cashier sign-ins, the approver key sent here, a
 * remote agent's missing or wrong key) goes in the company's record; an
 * answered call that sent the company's agent key resolves it. Pacioli's
 * own codes only; the answer is already decided and doesn't change.
 * Not recorded: the tool list read without a key (issue 363), as with
 * several companies (server/http.ts, keylessManifestRead). It asks for no
 * company's data, and a check after a restart sends it.
 */
function noteForOwner(
  ctx: RouteContext,
  subpath: string,
  status: number,
  payload: unknown
): void {
  const company = currentCompany();
  if (!company) return;
  const p = (payload ?? {}) as {
    success?: unknown;
    code?: unknown;
    details?: { reason?: unknown } | null;
  };
  const bearer = bearerOf(ctx.req.headers);
  const key = agentToken();
  const keyed = !!bearer && !!key && tokensEqual(bearer, key);
  const keylessList =
    !subpath && !String(ctx.req.headers.authorization ?? '').trim();
  const answered = status === 200 && p.success === true;
  // Issue 372: let in without the key, also when the tool then refused it.
  if (key && !keyed && !keylessList && !NOT_LET_IN.has(String(p.code)))
    recordCallWithoutKey(company.id, true);
  if (answered) {
    recordAgentSuccess(company.id, keyed);
    return;
  }
  const why = p.details?.reason;
  let reason: RefusalReason | null = null;
  if (p.code === 'UNAUTHORIZED')
    reason =
      why === 'cashier_sign_ins' ||
      why === 'person_sign_ins' ||
      why === 'agent_key_always'
        ? why
        : 'remote_bad_key';
  else if (NOT_LET_IN.has(String(p.code)) && isPersonKey(why)) reason = why;
  if (!reason) return;
  if (keylessList) return;
  if (!isPersonKey(reason)) recordCallWithoutKey(company.id, false);
  recordAgentRefusal(company.id, {
    reason,
    // '' is the manifest; 'invoke' names its tool in the body, unread here.
    tool: subpath || null,
    keySent: !!bearer,
  });
}

export function register(router: Router) {
  // Manifest only; touches no fyo state.
  router.get('/api/agent-tools', (ctx) => respond(ctx, ''), {
    concurrent: true,
    agentSurface: true,
  });
  // Tool calls stay in the server's request queue (one at a time).
  // #36: a source file comes base64 in the body (10 MB decoded at most);
  // registered first, so it wins over the general route.
  router.post(
    '/api/agent-tools/attach_source',
    (ctx) => respond(ctx, 'attach_source'),
    { maxBodyBytes: ATTACH_SOURCE_MAX_BODY, agentSurface: true }
  );
  // #44: a claim may carry its receipts' files (10 MB decoded in all).
  router.post(
    '/api/agent-tools/create_draft_expense_claim',
    (ctx) => respond(ctx, 'create_draft_expense_claim'),
    { maxBodyBytes: ATTACH_SOURCE_MAX_BODY, agentSurface: true }
  );
  // Issue 232: the FP&A tools under the issue's /finance/ path too; the
  // same tools, the same keys.
  router.post(
    '/api/agent-tools/finance/kpis',
    (ctx) => respond(ctx, 'get_finance_kpis'),
    { agentSurface: true }
  );
  router.post(
    '/api/agent-tools/finance/cash-forecast',
    (ctx) => respond(ctx, 'get_cash_forecast'),
    { agentSurface: true }
  );
  // Issue 236: how customers pay, and whom to chase, under the same path.
  router.post(
    '/api/agent-tools/finance/payment-behaviour',
    (ctx) => respond(ctx, 'get_payment_behaviour'),
    { agentSurface: true }
  );
  router.post(
    '/api/agent-tools/finance/chase-list',
    (ctx) => respond(ctx, 'get_chase_list'),
    { agentSurface: true }
  );
  // Issue 235: the tax calendar under the same path.
  router.post(
    '/api/agent-tools/finance/tax-calendar',
    (ctx) => respond(ctx, 'get_tax_calendar'),
    { agentSurface: true }
  );
  // Issue 239: from profit to the change in cash under the same path.
  router.post(
    '/api/agent-tools/finance/cash-bridge',
    (ctx) => respond(ctx, 'get_cash_bridge'),
    { agentSurface: true }
  );
  // Issue 239 round 2: explain a change under the same path.
  router.post(
    '/api/agent-tools/finance/explain-change',
    (ctx) => respond(ctx, 'explain_change'),
    { agentSurface: true }
  );
  // Issue 233: budget against actual under the same path.
  router.post(
    '/api/agent-tools/finance/budget-variance',
    (ctx) => respond(ctx, 'get_budget_variance'),
    { agentSurface: true }
  );
  router.post(
    '/api/agent-tools/:tool',
    (ctx) => respond(ctx, ctx.params.tool),
    {
      agentSurface: true,
    }
  );
}
