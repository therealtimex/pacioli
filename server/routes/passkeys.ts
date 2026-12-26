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
import {
  currentCompanyId,
  runInCompany,
} from '../../agent-tools/companyContext';
import { serialized } from '../../agent-tools/invoke';
import {
  Answer,
  changesWaiting,
  discardChanges,
} from '../../agent-tools/passkeyChanges';
import { readPasskeys } from '../../agent-tools/passkeys';
import { passkeyState } from '../../agent-tools/passkeyState';
import type { PasskeysPageView } from '../../agent-tools/passkeyViewTypes';
import { companies } from '../companies';
import { Router, sendJson } from '../http';
import { refusalOf } from '../passkeyGuard';
import { approvalListener } from '../passkeyListener';
import { actOf, bodyOf, fieldRefused, onlyKnown } from './credentials';

/**
 * Whether another company open here has the same passkeys, so one of the two
 * is a copy: a passkey counts in both until one gets passkeys of its own.
 */
async function sameElsewhere(own: string | null): Promise<boolean> {
  if (!own) return false;
  const here = currentCompanyId();
  for (const company of companies()) {
    if (company.id === here) continue;
    // Read past its write queue: its own page may be asking this company now,
    // and each would wait for the other (issue 401).
    const its = await runInCompany(company, async () => {
      const fyo = company.fyo();
      return fyo && (await readPasskeys(fyo)).id;
    });
    if (its === own) return true;
  }
  return false;
}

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
      const { chain, ...state } = await serialized(async () => ({
        ...(await passkeyState(ctx.fyo)),
        changes: await changesWaiting(ctx.fyo, credentialOf(who)),
        chain: (await readPasskeys(ctx.fyo)).id,
      }));
      const listener = approvalListener();
      const page: PasskeysPageView = {
        ...state,
        sameElsewhere: await sameElsewhere(chain),
        listener: listener && {
          host: listener.host,
          port: listener.port,
          problem: listener.problem,
          why: listener.why,
          certificate: listener.certificate,
          fingerprint: listener.fingerprint,
        },
      };
      out = { status: 200, payload: { success: true, ...page } };
    } catch (error) {
      out = refusalOf(error);
    }
    sendJson(ctx.res, out.status, out.payload);
  });
}
