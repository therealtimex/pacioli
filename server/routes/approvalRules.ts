/**
 * Pacioli (issue 359): the owner's approval rules (agent-tools/approvalRules.ts).
 * Registered before /api/approvals/:id, which would read "rules" as an id.
 *
 *   GET  /api/approvals/rules               → { rules: RulesPageView }
 *   POST /api/approvals/rules/preview       { rules, from? }
 *        → { preview: RulesPreview }: what saving would do; nothing is kept
 *   POST /api/approvals/rules               { rules, from, stopAsking?, … }
 *        → { changed, actionId }; `stopAsking`: the version ends the asking
 *          for passkeys, also with the same rules or none (issue 360)
 *   POST /api/approvals/rules/confirm       { choice, seen, approverId, … }
 *        → { actionId }: which rules apply, when Pacioli can't trust them
 *   POST /api/approvals/rules/older-file    { seen, approverId, … }
 *        → { actionId }: go on with an older file as it is, without rules
 *   POST /api/approvals/rules/confirm-here  { shown, approverId, … }
 *        → { actionId }: once, on a computer that hasn't run with them
 *
 * All of them are the owner's alone, as a Human: a named approver gets
 * OWNER_ONLY, the agent's key nothing, and a Delegate FORBIDDEN. `from`,
 * `shown` and `seen` are what the owner was shown; if the file has changed
 * since, nothing is saved. Errors are the approver surface's envelope.
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import {
  confirmRulesHere,
  goOnWithOlderFile,
  saveApprovalRules,
} from '../../agent-tools/approvalRules';
import type { RulesChoice } from '../../agent-tools/approvalRules';
import { OWNER } from '../../agent-tools/approvalRuleShape';
import { serialized } from '../../agent-tools/invoke';
import { previewRules, rulesPage } from '../../agent-tools/ruleSettings';
import type { VersionRef } from '../../agent-tools/ruleViewTypes';
import { signedRequest } from '../../agent-tools/signedRequest';
import { confirmRules } from '../credentials';
import { RouteContext, Router } from '../http';
import {
  actOf,
  answer,
  bodyOf,
  fieldRefused,
  fyoOf,
  onlyKnown,
} from './credentials';

const PATH = '/api/approvals/rules';
const WHO = ['approverId', 'approverKind', 'reason'];

function versionIn(v: unknown, field: string): VersionRef {
  const { version, hash } = (v ?? {}) as Record<string, unknown>;
  if (!Number.isInteger(version) || typeof hash !== 'string')
    throw fieldRefused(field, 'a version as it was shown: { version, hash }');
  return { version: version as number, hash };
}
const fromIn = (body: Record<string, unknown>) =>
  body.from === null ? null : versionIn(body.from, 'from');

function choiceIn(v: unknown): RulesChoice {
  const choice = (v ?? {}) as Record<string, unknown>;
  return 'rules' in choice
    ? { rules: choice.rules }
    : versionIn(choice, 'choice');
}

const actIn = (ctx: RouteContext, known: string[]) => {
  const body = bodyOf(ctx);
  onlyKnown(body, [...known, ...WHO]);
  // Issue 360: once the owner's passkey confirmed it, and only then.
  const passkey = signedRequest(ctx.req.headers)?.passkey;
  return { body, act: { ...actOf(body), credential: OWNER, passkey } };
};

export function register(router: Router) {
  const owner = (ctx: RouteContext) =>
    authorizeOwner(ctx.req.headers, 'approvals/rules');

  router.get(
    PATH,
    answer(async (ctx) => {
      owner(ctx);
      const fyo = await fyoOf();
      return { body: { rules: await serialized(() => rulesPage(fyo)) } };
    })
  );

  router.post(
    `${PATH}/preview`,
    answer(async (ctx) => {
      owner(ctx);
      const body = bodyOf(ctx);
      onlyKnown(body, ['rules', 'from']);
      const from = fromIn(body);
      const fyo = await fyoOf();
      return {
        body: {
          preview: await serialized(() =>
            previewRules(fyo, { rules: body.rules, from })
          ),
        },
      };
    })
  );

  router.post(
    PATH,
    answer(async (ctx) => {
      owner(ctx);
      const { body, act } = actIn(ctx, ['rules', 'from', 'stopAsking']);
      const from = fromIn(body);
      const stopAsking = body.stopAsking ?? false;
      if (typeof stopAsking !== 'boolean')
        throw fieldRefused('stopAsking', 'true or false');
      const fyo = await fyoOf();
      return {
        body: await serialized(() =>
          saveApprovalRules(fyo, {
            ...act,
            rules: body.rules,
            from,
            stopAsking,
          })
        ),
      };
    })
  );

  router.post(
    `${PATH}/confirm`,
    answer(async (ctx) => {
      owner(ctx);
      const { body, act } = actIn(ctx, ['choice', 'seen']);
      const choice = choiceIn(body.choice);
      const seen = String(body.seen ?? '');
      const fyo = await fyoOf();
      return {
        body: await serialized(() =>
          confirmRules(fyo, { ...act, choice, seen })
        ),
      };
    })
  );

  router.post(
    `${PATH}/older-file`,
    answer(async (ctx) => {
      owner(ctx);
      const { body, act } = actIn(ctx, ['seen']);
      const seen = String(body.seen ?? '');
      const fyo = await fyoOf();
      return {
        body: await serialized(() => goOnWithOlderFile(fyo, { ...act, seen })),
      };
    })
  );

  router.post(
    `${PATH}/confirm-here`,
    answer(async (ctx) => {
      owner(ctx);
      const { body, act } = actIn(ctx, ['shown']);
      const shown = versionIn(body.shown, 'shown');
      const fyo = await fyoOf();
      return {
        body: await serialized(() => confirmRulesHere(fyo, { ...act, shown })),
      };
    })
  );
}
