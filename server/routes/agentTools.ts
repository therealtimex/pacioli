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
  router.get('/api/agent-tools', (ctx) => respond(ctx, ''), { concurrent: true });
  // Tool calls stay in the server's request queue (one at a time).
  router.post('/api/agent-tools/:tool', (ctx) => respond(ctx, ctx.params.tool));
}
