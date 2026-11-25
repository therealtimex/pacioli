/**
 * Approver surface (see agent-tools/approverHttp.ts). Separate from
 * /api/agent-tools: it needs PACIOLI_APPROVER_TOKEN and refuses agent
 * credentials.
 */
import { handleApprovalsRequest } from '../../agent-tools/approverHttp';
import { getFyo, isCoreReady } from '../core';
import { RouteContext, Router, sendJson } from '../http';

const options = { getFyo: () => (isCoreReady() ? getFyo() : null) };

async function respond(ctx: RouteContext, id?: string, action?: 'decide') {
  const out = await handleApprovalsRequest(
    {
      method: ctx.method,
      id,
      action,
      query: Object.fromEntries(ctx.query.entries()),
      body: ctx.body,
      headers: ctx.req.headers,
    },
    options
  );
  sendJson(ctx.res, out.status, out.payload);
}

export function register(router: Router) {
  router.get('/api/approvals', (ctx) => respond(ctx));
  router.get('/api/approvals/:id', (ctx) => respond(ctx, ctx.params.id));
  router.post('/api/approvals/:id/decide', (ctx) => respond(ctx, ctx.params.id, 'decide'));
}
