/**
 * Agent tools: GET /api/agent-tools, POST /api/agent-tools/<tool>,
 * POST /api/agent-tools/invoke. Contract and guarantees: agent-tools/README.md.
 *
 * Responses use the agent-tools envelope ({ success, tool, result | error,
 * code, details }), so the handler writes the response itself.
 */
import { handleAgentToolsRequest } from '../../agent-tools/http';
import { companySetupPending } from '../companySetup';
import { getFyo, isCoreReady } from '../core';
import { setupState } from './setup';
import { RouteContext, Router, sendJson } from '../http';
import { MAX_SOURCE_BYTES } from '../../agent-tools/sources/store';

/** A 10 MB file in base64 (4/3) plus the rest of the call. */
const ATTACH_SOURCE_MAX_BODY =
  Math.ceil((MAX_SOURCE_BYTES * 4) / 3) + 64 * 1024;

const options = {
  getFyo: () => (isCoreReady() ? getFyo() : null),
  // #25: with no company yet, get_setup_status answers from the setup state.
  setupStatus: () =>
    companySetupPending()
      ? { claimDone: setupState()?.firstRun !== 'pending' }
      : null,
};

async function respond(ctx: RouteContext, subpath: string) {
  const out = await handleAgentToolsRequest(
    { method: ctx.method, subpath, body: ctx.body, headers: ctx.req.headers },
    options
  );
  sendJson(ctx.res, out.status, out.payload);
}

export function register(router: Router) {
  // Manifest only; touches no fyo state.
  router.get('/api/agent-tools', (ctx) => respond(ctx, ''), {
    concurrent: true,
  });
  // Tool calls stay in the server's request queue (one at a time).
  // #36: a source file comes base64 in the body (10 MB decoded at most);
  // registered first, so it wins over the general route.
  router.post(
    '/api/agent-tools/attach_source',
    (ctx) => respond(ctx, 'attach_source'),
    { maxBodyBytes: ATTACH_SOURCE_MAX_BODY }
  );
  // #44: a claim may carry its receipts' files (10 MB decoded in all).
  router.post(
    '/api/agent-tools/create_draft_expense_claim',
    (ctx) => respond(ctx, 'create_draft_expense_claim'),
    { maxBodyBytes: ATTACH_SOURCE_MAX_BODY }
  );
  router.post('/api/agent-tools/:tool', (ctx) => respond(ctx, ctx.params.tool));
}
