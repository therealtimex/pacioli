/**
 * Approver surface (see agent-tools/approverHttp.ts). Separate from
 * /api/agent-tools: it needs PACIOLI_APPROVER_TOKEN and refuses agent
 * credentials.
 */
import { handleApprovalsRequest } from '../../agent-tools/approverHttp';
import { fyoOrSetupRequired } from '../companySetup';
import { companyFyo } from '../companies';
import { RouteContext, Router, sendJson } from '../http';

// #25: while no company exists, say so (setupRequired), not just "not open".
const options = {
  getFyo: () => fyoOrSetupRequired(companyFyo),
};

async function respond(
  ctx: RouteContext,
  id?: string,
  action?:
    | 'decide'
    | 'withdraw'
    | 'money'
    | 'request'
    | 'post'
    | 'settings'
    | 'actions'
) {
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
  // #11: before /:id, which would read "settings" and "actions" as ids.
  router.get('/api/approvals/settings', (ctx) =>
    respond(ctx, undefined, 'settings')
  );
  router.post('/api/approvals/settings', (ctx) =>
    respond(ctx, undefined, 'settings')
  );
  router.get('/api/approvals/actions', (ctx) =>
    respond(ctx, undefined, 'actions')
  );
  router.post('/api/approvals/request', (ctx) =>
    respond(ctx, undefined, 'request')
  );
  router.get('/api/approvals/:id', (ctx) => respond(ctx, ctx.params.id));
  // Spike 08 r3 (#35): GET is /api/approvals/:id with id "period-lock".
  router.post('/api/approvals/period-lock', (ctx) =>
    respond(ctx, 'period-lock')
  );
  // #74 (agent r203c): the owner turns card clearing on.
  router.post('/api/approvals/card-clearing', (ctx) =>
    respond(ctx, 'card-clearing')
  );
  // #91: the Donors page's writes (no posting, no approval).
  // core2 r169 (#90): the restriction form, the owner's (approverHttp).
  router.post('/api/approvals/donor-restrictions', (ctx) =>
    respond(ctx, 'donor-restrictions')
  );
  // core r138 (#104 P6): an association's units and unit owners, the owner's.
  router.post('/api/approvals/property-units', (ctx) =>
    respond(ctx, 'property-units')
  );
  router.post('/api/approvals/contribution-value', (ctx) =>
    respond(ctx, 'contribution-value')
  );
  router.post('/api/approvals/donor-letter', (ctx) =>
    respond(ctx, 'donor-letter')
  );
  router.post('/api/approvals/donor-settlement-purpose', (ctx) =>
    respond(ctx, 'donor-settlement-purpose')
  );
  // Issue 138 (task vn9): is an entry the household owner's own money?
  router.post('/api/approvals/household-owner-answer', (ctx) =>
    respond(ctx, 'household-owner-answer')
  );
  // Issue 237 round 3: a person's answer on a control finding, and the
  // period's sign-off (agent-tools/controls/answers.ts).
  router.post('/api/approvals/control-finding-answer', (ctx) =>
    respond(ctx, 'control-finding-answer')
  );
  // Issue 308: a person's word on a recurring period that nobody billed.
  router.post('/api/approvals/recurring-period-answer', (ctx) =>
    respond(ctx, 'recurring-period-answer')
  );
  // Issue 293, part 2: when a purchase bill was due, or how it was paid.
  router.post('/api/approvals/purchase-payment-answer', (ctx) =>
    respond(ctx, 'purchase-payment-answer')
  );
  // Issue 309: a kept comparison with the old books, made again.
  router.post('/api/approvals/old-books-again', (ctx) =>
    respond(ctx, 'old-books-again')
  );
  router.post('/api/approvals/control-signoff', (ctx) =>
    respond(ctx, 'control-signoff')
  );
  // Task fa2 (#246 round 2): a person matches a posted entry to fixed
  // assets, or takes the match back (agent-tools/fixedAssetMatches.ts).
  router.post('/api/approvals/fixed-asset-match', (ctx) =>
    respond(ctx, 'fixed-asset-match')
  );
  // Issue 290: the owner corrects a foreign sale's loyalty points
  // (agent-tools/loyaltyCorrection.ts).
  router.post('/api/approvals/loyalty-points-correction', (ctx) =>
    respond(ctx, 'loyalty-points-correction')
  );
  // Issue 384: the owner puts posted invoices' lines back to what was
  // approved (agent-tools/linesPutBack.ts).
  router.post('/api/approvals/put-lines-back', (ctx) =>
    respond(ctx, 'put-lines-back')
  );
  router.post('/api/approvals/:id/decide', (ctx) =>
    respond(ctx, ctx.params.id, 'decide')
  );
  // Issue 268: a person takes an approval back, as long as nothing posted.
  router.post('/api/approvals/:id/withdraw', (ctx) =>
    respond(ctx, ctx.params.id, 'withdraw')
  );
  // And says later whether the money of a withdrawn payment was sent.
  router.post('/api/approvals/:id/money', (ctx) =>
    respond(ctx, ctx.params.id, 'money')
  );
  router.post('/api/approvals/:id/post', (ctx) =>
    respond(ctx, ctx.params.id, 'post')
  );
}
