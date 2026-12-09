/**
 * Pacioli (#114): the owner's retry of an e-invoice the provider refused, or
 * whose outcome is unknown.
 *
 *   POST /api/einvoices/:invoice/retry   { approverId, approverKind?, reason }
 *                                        → { issue } (queued again)
 *
 * The owner's key only (a named approver: OWNER_ONLY; a viewer: 403; the
 * agent key: 403; none: 401). The retry is recorded (ApproverAction
 * `einvoice_retry`, with the record's own event) and wakes the company's
 * worker; the next send looks the invoice up with the provider first, so
 * an invoice issued but not heard back about is never issued twice.
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { currentCompany } from '../../agent-tools/companyContext';
import { retryIssue, RetryRefused } from '../../agent-tools/einvoice/issues';
import { AgentToolError, httpStatusFor } from '../../agent-tools/errors';
import { recordApproverAction } from '../../agent-tools/selfApproval';
import { withDbTransaction } from 'models/dbTransaction';
import { wakeCompany } from '../einvoice';
import { HttpError, RouteContext, Router } from '../http';
import { approverAct } from './cashiers';

export function register(router: Router) {
  router.post('/api/einvoices/:invoice/retry', async (ctx: RouteContext) => {
    try {
      authorizeOwner(ctx.req.headers, 'einvoices/retry');
    } catch (e) {
      if (e instanceof AgentToolError)
        throw new HttpError(httpStatusFor(e.code), e.code, e.message);
      throw e;
    }
    const who = approverAct((ctx.body ?? {}) as Record<string, unknown>);
    const invoice = ctx.params.invoice;
    const fyo = ctx.fyo;
    let issue;
    try {
      issue = await withDbTransaction(fyo, async () => {
        const out = await retryIssue(fyo, invoice, who);
        await recordApproverAction(fyo, {
          action: 'einvoice_retry',
          approverId: who.approverId,
          approverKind: who.approverKind,
          reason: who.reason,
          detail: { invoice, issue: out.name, was: out.events.at(-2)?.event },
        });
        return out;
      });
    } catch (e) {
      if (e instanceof RetryRefused)
        throw new HttpError(
          e.code === 'NOT_FOUND' ? 404 : 409,
          e.code,
          e.message
        );
      throw e;
    }
    const company = currentCompany();
    // After this request's queue slot: the worker's steps queue behind it.
    if (company) setImmediate(() => void wakeCompany(company.id));
    return { issue };
  });
}
