/**
 * Pacioli (#95): who signed in, and the owner's named approvers and
 * viewers (server/credentials.ts). Registered before /api/approvals/:id,
 * which would read "whoami" and "credentials" as ids.
 *
 *   GET  /api/approvals/whoami                  any sign-in (a viewer too)
 *        → { kind: owner | approver | viewer, name, credential }
 *   GET  /api/approvals/credentials             owner only
 *        → { credentials: [...] } (never a digest or a token)
 *   POST /api/approvals/credentials             owner only
 *        { kind: approver | viewer, fullName, replaces?, approverId,
 *        approverKind?, reason }; `replaces` (issue 365): the same person's
 *        sign-in that is revoked in the same transaction
 *        → 201 { credential, token, lapsed? } (the token, once), and for the first
 *        live person while one company is open, agentTokenNowRequired +
 *        agentTokenNote (as #65)
 *   POST /api/approvals/credentials/:id/revoke  owner only
 *        { approverId, approverKind?, reason }
 *        → { credential, lapsed: [{ id, kind, schemaName, name }] }
 *   GET  /api/approvals/credentials/:id/reads?limit&offset  owner only
 *        → { credential, total, reads: [...] } newest first
 *
 * Errors are the approver surface's envelope: { success: false, error,
 * code, details }.
 */
import {
  authorizeCredential,
  authorizeOwner,
  credentialOf,
  recordReadBy,
} from '../../agent-tools/approverHttp';
import { ownerCanSign, passkeyMode } from '../../agent-tools/approvalRules';
import { listCredentialReads } from '../../agent-tools/credentialReads';
import {
  AgentToolError,
  httpStatusFor,
  toAgentToolError,
} from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import { signedRequest } from '../../agent-tools/signedRequest';
import { ownerApproverName } from '../../agent-tools/selfApproval';
import { fyoOrSetupRequired } from '../companySetup';
import { companyFyo } from '../companies';
import {
  getCredential,
  listCredentials,
  makeCredential,
  revokeCredential,
} from '../credentials';
import type { ApproverAct } from '../cashiers';
import { RouteContext, Router, sendJson } from '../http';

export async function fyoOf() {
  const fyo = await fyoOrSetupRequired(companyFyo);
  if (!fyo)
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      'No company database is open yet'
    );
  return fyo;
}

export function answer(
  handler: (ctx: RouteContext) => Promise<{ status?: number; body: object }>
) {
  return async (ctx: RouteContext) => {
    try {
      const out = await handler(ctx);
      sendJson(ctx.res, out.status ?? 200, { success: true, ...out.body });
    } catch (err) {
      const e = toAgentToolError(err);
      sendJson(ctx.res, httpStatusFor(e.code), {
        success: false,
        error: e.message,
        code: e.code,
        details: e.details ?? null,
      });
    }
  };
}

export const bodyOf = (ctx: RouteContext) =>
  ctx.body && typeof ctx.body === 'object'
    ? (ctx.body as Record<string, unknown>)
    : {};

export function fieldRefused(field: string, message: string): AgentToolError {
  return new AgentToolError('VALIDATION_ERROR', `${field}: ${message}`, {
    field,
    issues: [{ field, message }],
  });
}

/** Who acts (recorded): approverId and reason required, kind human or delegate. */
export function actOf(body: Record<string, unknown>): ApproverAct {
  const text = (k: string) =>
    typeof body[k] === 'string' ? (body[k] as string).trim() : '';
  const approverId = text('approverId');
  const reason = text('reason');
  if (!approverId)
    throw fieldRefused('approverId', "who acts (the owner's action is recorded)");
  if (!reason) throw fieldRefused('reason', 'why (recorded)');
  if (approverId.length > 200)
    throw fieldRefused('approverId', 'at most 200 characters');
  if (reason.length > 2000) throw fieldRefused('reason', 'at most 2000 characters');
  const kind = text('approverKind');
  if (kind && kind !== 'human' && kind !== 'delegate')
    throw fieldRefused('approverKind', 'human or delegate');
  return {
    approverId,
    approverKind: (kind || 'human') as 'human' | 'delegate',
    reason,
  };
}

const KNOWN = {
  make: ['kind', 'fullName', 'replaces', 'approverId', 'approverKind', 'reason'],
  revoke: ['approverId', 'approverKind', 'reason'],
};

export function onlyKnown(body: Record<string, unknown>, known: string[]): void {
  const extra = Object.keys(body).filter((k) => !known.includes(k));
  if (extra.length)
    throw fieldRefused(extra[0], `unknown field (known: ${known.join(', ')})`);
}

export function register(router: Router) {
  router.get(
    '/api/approvals/whoami',
    answer(async (ctx) => {
      const { who } = authorizeCredential(ctx.req.headers);
      const fyo = await fyoOf();
      await recordReadBy(fyo, who, {
        route: 'whoami',
        path: ctx.path,
        query: null,
      });
      return {
        body: {
          kind: who.kind,
          name:
            who.kind === 'owner'
              ? await serialized(() => ownerApproverName(fyo))
              : who.fullName,
          credential: credentialOf(who),
        },
      };
    })
  );

  router.get(
    '/api/approvals/credentials',
    answer(async (ctx) => {
      authorizeOwner(ctx.req.headers, 'approvals/credentials');
      const fyo = await fyoOf();
      return {
        body: await serialized(async () => ({
          credentials: await listCredentials(fyo),
          // Issue 365: said before the owner revokes one they can't replace.
          ...((await passkeyMode(fyo)) && !(await ownerCanSign(fyo))
            ? { cannotMake: true }
            : {}),
        })),
      };
    })
  );

  router.post(
    '/api/approvals/credentials',
    answer(async (ctx) => {
      authorizeOwner(ctx.req.headers, 'approvals/credentials');
      const body = bodyOf(ctx);
      onlyKnown(body, KNOWN.make);
      if (body.kind !== 'approver' && body.kind !== 'viewer')
        throw fieldRefused('kind', 'approver or viewer');
      const kind = body.kind;
      const who = actOf(body);
      const fyo = await fyoOf();
      const out = await serialized(() =>
        makeCredential(
          fyo,
          {
            kind,
            fullName: body.fullName,
            replaces: body.replaces,
            kept: signedRequest(ctx.req.headers)?.secret,
          },
          who
        )
      );
      return { status: 201, body: out };
    })
  );

  router.post(
    '/api/approvals/credentials/:id/revoke',
    answer(async (ctx) => {
      authorizeOwner(ctx.req.headers, 'approvals/credentials/:id/revoke');
      const body = bodyOf(ctx);
      onlyKnown(body, KNOWN.revoke);
      const who = actOf(body);
      const fyo = await fyoOf();
      return {
        body: await serialized(() =>
          revokeCredential(fyo, ctx.params.id, who)
        ),
      };
    })
  );

  router.get(
    '/api/approvals/credentials/:id/reads',
    answer(async (ctx) => {
      authorizeOwner(ctx.req.headers, 'approvals/credentials/:id/reads');
      const fyo = await fyoOf();
      const num = (k: string, d: number, max: number) => {
        const v = ctx.query.get(k);
        if (v === null) return d;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > max)
          throw fieldRefused(k, `a whole number from 0 to ${max}`);
        return n;
      };
      const limit = num('limit', 100, 1000);
      const offset = num('offset', 0, 1_000_000);
      // #95 r94 (contract-r94-r139-95 B): `hide` leaves the app's own
      // reads out (count polls, session, whoami); `show`, the default, is
      // the whole record.
      const background = ctx.query.get('background') ?? 'show';
      if (background !== 'show' && background !== 'hide')
        throw fieldRefused('background', 'show or hide');
      return {
        body: await serialized(async () => {
          const credential = await getCredential(fyo, ctx.params.id);
          if (!credential)
            throw new AgentToolError(
              'NOT_FOUND',
              `No approver or viewer sign-in ${ctx.params.id}`,
              { field: 'id' }
            );
          return {
            credential,
            ...(await listCredentialReads(fyo, credential.id, {
              limit,
              offset,
              background,
            })),
          };
        }),
      };
    })
  );
}
