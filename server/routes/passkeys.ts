/**
 * Issue 360: what the owner's pages show of the passkeys and of the way to
 * them, on the main port. Passkeys are made, used and revoked on the approval
 * listener alone (server/routes/device.ts). Here a person only looks, and
 * discards a change that waits.
 */
import {
  authorizeApproverWho,
  credentialOf,
} from '../../agent-tools/approverHttp';
import { serialized } from '../../agent-tools/invoke';
import {
  Answer,
  changesWaiting,
  discardChanges,
} from '../../agent-tools/passkeyChanges';
import { passkeyState } from '../../agent-tools/passkeyState';
import { Router, sendJson } from '../http';
import { refusalOf } from '../passkeyGuard';
import { approvalListener } from '../passkeyListener';
import { actOf, bodyOf, fieldRefused, onlyKnown } from './credentials';

export function register(router: Router) {
  // Changes that wait, taken back: { changes: ['CHG-…'] | 'all', … }.
  router.post('/api/approvals/changes/discard', async (ctx) => {
    let out: Answer;
    try {
      const { who } = authorizeApproverWho(
        ctx.req.headers,
        'approvals/changes/discard'
      );
      const body = bodyOf(ctx);
      onlyKnown(body, ['changes', 'approverId', 'approverKind', 'reason']);
      const { changes } = body;
      const isList =
        Array.isArray(changes) &&
        changes.length > 0 &&
        changes.every((c): c is string => typeof c === 'string');
      if (changes !== 'all' && !isList)
        throw fieldRefused(
          'changes',
          "a list such as ['CHG-000001'], or 'all'"
        );
      const act = actOf(body);
      if (who.kind !== 'owner') act.approverId = who.fullName;
      const done = await discardChanges(
        ctx.fyo,
        changes,
        credentialOf(who),
        act
      );
      out = { status: 200, payload: { success: true, ...done } };
    } catch (error) {
      out = refusalOf(error);
    }
    sendJson(ctx.res, out.status, out.payload);
  });

  router.get('/api/approvals/passkeys', async (ctx) => {
    let out: Answer;
    try {
      const { who } = authorizeApproverWho(
        ctx.req.headers,
        'approvals/passkeys'
      );
      const state = await serialized(async () => ({
        ...(await passkeyState(ctx.fyo)),
        changes: await changesWaiting(ctx.fyo, credentialOf(who)),
      }));
      const listener = approvalListener();
      out = {
        status: 200,
        payload: {
          success: true,
          ...state,
          // Null: the System admin hasn't turned it on.
          listener: listener && {
            host: listener.host,
            port: listener.port,
            problem: listener.problem,
            why: listener.why,
            // For the web server, which has to trust exactly this one.
            certificate: listener.certificate,
            fingerprint: listener.fingerprint,
          },
        },
      };
    } catch (error) {
      out = refusalOf(error);
    }
    sendJson(ctx.res, out.status, out.payload);
  });
}
