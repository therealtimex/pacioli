/**
 * Pacioli (#65): the company's cashiers, on its approver token (a cashier's
 * own sign-in is refused, as on every approver route).
 *
 *   GET  /api/till/cashiers               the cashiers, never a digest
 *   POST /api/till/cashiers               { fullName, approverId, approverKind?, reason,
 *                                           replaces? }
 *                                         → { cashier, token } (the token, once),
 *                                         and for the first live cashier
 *                                         while one company is open,
 *                                         agentTokenNowRequired +
 *                                         agentTokenNote (lead r78/r80)
 *   POST /api/till/cashiers/:id/revoke    { approverId, approverKind?, reason }
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { OLD_CASHIERS_UNTIL } from '../../agent-tools/cashierRow';
import { AgentToolError, httpStatusFor } from '../../agent-tools/errors';
import {
  ApproverAct,
  cashierName,
  listCashiers,
  makeCashier,
  revokeCashier,
} from '../cashiers';
import { HttpError, RouteContext, Router } from '../http';

function asHttp(e: unknown): unknown {
  if (e instanceof AgentToolError)
    return new HttpError(httpStatusFor(e.code), e.code, e.message);
  return e;
}

/** Who acts: approverId and reason are required (recorded). */
export function approverAct(body: Record<string, unknown>): ApproverAct {
  const text = (k: string) =>
    typeof body[k] === 'string' ? (body[k] as string).trim() : '';
  const approverId = text('approverId');
  const reason = text('reason');
  if (!approverId || !reason)
    throw new HttpError(
      400,
      'approver_fields',
      "approverId and reason are required (the approver's action is recorded)"
    );
  const kind = text('approverKind');
  if (kind && kind !== 'human' && kind !== 'delegate')
    throw new HttpError(
      400,
      'approver_fields',
      'approverKind: human or delegate'
    );
  return {
    approverId,
    approverKind: (kind || 'human') as 'human' | 'delegate',
    reason,
  };
}

const bodyOf = (ctx: RouteContext) =>
  (ctx.body ?? {}) as Record<string, unknown>;

function approverOnly(ctx: RouteContext): void {
  try {
    // #95: the owner's (a named approver: OWNER_ONLY; a viewer: 403).
    authorizeOwner(ctx.req.headers, 'till/cashiers');
  } catch (e) {
    throw asHttp(e);
  }
}

export function register(router: Router) {
  router.get('/api/till/cashiers', async (ctx) => {
    approverOnly(ctx);
    return {
      cashiers: await listCashiers(ctx.fyo),
      // Issue 398: before this day no version refuses an old sign-in.
      oldUntil: OLD_CASHIERS_UNTIL,
    };
  });
  router.post('/api/till/cashiers', async (ctx) => {
    approverOnly(ctx);
    const body = bodyOf(ctx);
    const fullName = cashierName(body.fullName);
    const who = approverAct(body);
    return await makeCashier(ctx.fyo, fullName, who, body.replaces);
  });
  router.post('/api/till/cashiers/:id/revoke', async (ctx) => {
    approverOnly(ctx);
    const who = approverAct(bodyOf(ctx));
    return { cashier: await revokeCashier(ctx.fyo, ctx.params.id, who) };
  });
}
