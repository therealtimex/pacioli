/**
 * #21, the till's write routes (agent-tools/till/tillHttp.ts), on the
 * approver token. The views are under /api/view (view.ts).
 */
import { handleTillRequest } from '../../agent-tools/till/tillHttp';
import { fyoOrSetupRequired } from '../companySetup';
import { getFyo, isCoreReady } from '../core';
import { RouteContext, Router, sendJson } from '../http';

const options = {
  getFyo: () => fyoOrSetupRequired(() => (isCoreReady() ? getFyo() : null)),
};

async function respond(ctx: RouteContext, parts: string[]) {
  const out = await handleTillRequest(
    { method: ctx.method, parts, body: ctx.body, headers: ctx.req.headers },
    options
  );
  sendJson(ctx.res, out.status, out.payload);
}

export function register(router: Router) {
  router.post('/api/till/sessions', (ctx) => respond(ctx, []));
  router.post('/api/till/sessions/:name/:what', (ctx) =>
    respond(ctx, [ctx.params.name, ctx.params.what])
  );
  router.post('/api/till/sessions/:name/sales/:invoice/discard', (ctx) =>
    respond(ctx, [ctx.params.name, 'sales', ctx.params.invoice, 'discard'])
  );
}
