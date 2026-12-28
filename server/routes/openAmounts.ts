/**
 * Issue 416: invoices from Frappe Books that showed another amount open than
 * was owed. The owner's only; the agent reads them with get_open_amounts.
 *
 *   GET  /api/open-amounts          { invoices }, with those answered already
 *   POST /api/open-amounts/answer   { invoices: [{ schemaName, name, state }],
 *                                   answer, approverId, reason }: the owner's
 *                                   word on them, or `open` to take it back
 *
 * Nothing is posted by it. The rules are in agent-tools/openAmountsOwner.ts.
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { validationError } from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import {
  OpenAmountOnList,
  openAmountsToLookAt,
} from '../../agent-tools/openAmountsList';
import { answerOpenAmounts } from '../../agent-tools/openAmountsOwner';
import { RouteContext, Router, sendJson } from '../http';
import { refusalOf } from '../passkeyGuard';
import { approverAct } from './cashiers';

const owners =
  (run: (ctx: RouteContext) => Promise<OpenAmountOnList[]>) =>
  async (ctx: RouteContext) => {
    try {
      authorizeOwner(ctx.req.headers, 'open-amounts');
      sendJson(ctx.res, 200, { success: true, invoices: await run(ctx) });
    } catch (error) {
      const { status, payload } = refusalOf(error);
      sendJson(ctx.res, status, payload);
    }
  };

export function register(router: Router) {
  router.get(
    '/api/open-amounts',
    owners((ctx) =>
      serialized(() => openAmountsToLookAt(ctx.fyo, { answered: true }))
    )
  );
  router.post(
    '/api/open-amounts/answer',
    owners((ctx) => {
      const body = (ctx.body ?? {}) as Record<string, unknown>;
      const by = approverAct(body);
      if (by.approverKind !== 'human')
        throw validationError([
          { field: 'approverKind', message: 'human: only the owner says this' },
        ]);
      return serialized(() => answerOpenAmounts(ctx.fyo, body, by));
    })
  );
}
