/**
 * Issue 414: signing in with a name and a password, and the owner's account.
 *
 *   POST /api/sign-in                       { name, password, company? }
 *   GET  /api/owner-account                 whether there is one, its browsers
 *   POST /api/owner-account/prepare         { password, fullName? }  the key itself
 *   POST /api/owner-account                 { ticket, fullName?, approverId, reason }  the key itself
 *   POST /api/owner-account/confirm         { password }
 *   POST /api/owner-account/change-password { present, password }
 *   POST /api/owner-account/browsers/end    { ids, approverId, reason }
 *   POST /api/owner-account/sign-out        {}
 *
 * A password is only ever in a request's body, and in no answer, act, stored
 * request or log.
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { requireApproverToken } from '../../agent-tools/approvals';
import { AgentToolError } from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import { lastRead } from '../../agent-tools/lastRead';
import {
  admittedOwnerBrowser,
  KEY_ITSELF_WORDS,
} from '../../agent-tools/ownerPassword';
import type { OwnerBrowser } from '../../agent-tools/signInUsers';
import {
  browsersOf,
  isCopyOfCompany,
  loadUsers,
  nameCode,
  ownerAccount,
} from '../../agent-tools/signInUsers';
import { triesFor, unknownNamesTried } from '../../agent-tools/signInsBeside';
import { ownerApproverName } from '../../agent-tools/selfApproval';
import { companies, companiesOpening, companyFyo } from '../companies';
import { HttpError, RouteContext, Router } from '../http';
import { notePasswordGiven } from '../ownerPasswordMay';
import {
  assertOwnPassword,
  changeOwnPassword,
  endBrowsers,
  prepareOwnerPassword,
  setOwnerAccount,
  signInWithPassword,
  wouldLapse,
} from '../users';
import { actOf, answer, bodyOf, fieldRefused, onlyKnown } from './credentials';

/** A name and a password; nobody sends more here. */
const SMALL = { maxBodyBytes: 4096 };

async function here(ctx: RouteContext) {
  authorizeOwner(ctx.req.headers, 'owner-account');
  const fyo = companyFyo();
  if (!fyo)
    throw new AgentToolError(
      'SERVICE_UNAVAILABLE',
      'No company database is open yet'
    );
  await loadUsers(fyo);
  return {
    fyo,
    key: requireApproverToken(fyo),
    body: bodyOf(ctx),
    /** Undefined: it is the approver key itself. */
    browser: admittedOwnerBrowser(ctx.req.headers),
    name: await lastRead(fyo, 'ownerName', () => ownerApproverName(fyo)),
  };
}

/** The router refuses a password here already; asked once more. */
function theKeyItself(browser: OwnerBrowser | undefined): void {
  if (browser) throw new AgentToolError('KEY_ITSELF', KEY_ITSELF_WORDS);
}
function theBrowser(browser: OwnerBrowser | undefined): OwnerBrowser {
  if (browser) return browser;
  throw new AgentToolError(
    'BAD_REQUEST',
    'You are signed in with the approver key, not with your name and password.'
  );
}

export function register(router: Router) {
  router.post(
    '/api/sign-in',
    answer(async (ctx) => {
      if (companiesOpening())
        throw new HttpError(
          503,
          'core_not_ready',
          'The companies are still opening; retry shortly'
        );
      const body = bodyOf(ctx);
      onlyKnown(body, ['name', 'password', 'company']);
      const { name, password, company } = body;
      return {
        body: await signInWithPassword(companies(), {
          name,
          password,
          company,
        }),
      };
    }),
    { ...SMALL, noCompany: true, concurrent: true }
  );

  router.get(
    '/api/owner-account',
    answer(async (ctx) => {
      const { fyo, key, browser, name } = await here(ctx);
      const account = ownerAccount(fyo, key);
      const lapsing = await serialized(() => wouldLapse(fyo));
      return {
        body: {
          exists: account !== null,
          isCopy: isCopyOfCompany(fyo),
          name,
          setAt: account?.setAt ?? null,
          wrongTries: triesFor(nameCode(key, name ?? '')),
          unknownNamesTried: unknownNamesTried(),
          // The same, before the account is made anew.
          openApprovals: [...lapsing.values()].flat().sort(),
          browsers: (account
            ? browsersOf(fyo, key, String(account.name))
            : []
          ).map(({ row, seenAt }) => ({
            id: String(row.name),
            madeAt: row.madeAt,
            seenAt: new Date(seenAt).toISOString(),
            isThis: row.name === browser?.id,
            // Said before it is ended: approved there, and not posted yet.
            openApprovals: lapsing.get(String(row.name)) ?? [],
          })),
        },
      };
    })
  );

  router.post(
    '/api/owner-account/prepare',
    answer(async (ctx) => {
      const { fyo, key, body, browser, name } = await here(ctx);
      theKeyItself(browser);
      onlyKnown(body, ['password', 'fullName']);
      const names = [name, body.fullName].filter(
        (n): n is string => typeof n === 'string'
      );
      return {
        body: await prepareOwnerPassword(fyo, key, {
          password: body.password,
          names,
        }),
      };
    }),
    SMALL
  );

  router.post(
    '/api/owner-account',
    answer(async (ctx) => {
      const { fyo, key, body, browser } = await here(ctx);
      theKeyItself(browser);
      onlyKnown(body, [
        'ticket',
        'fullName',
        'approverId',
        'approverKind',
        'reason',
      ]);
      const { ticket, fullName } = body;
      const who = actOf(body);
      const { name, lapsed } = await serialized(() =>
        setOwnerAccount(fyo, key, { ticket, fullName }, who)
      );
      return { status: 201, body: { name, lapsed } };
    }),
    SMALL
  );

  router.post(
    '/api/owner-account/confirm',
    answer(async (ctx) => {
      const { fyo, key, body, browser } = await here(ctx);
      const { id } = theBrowser(browser);
      onlyKnown(body, ['password']);
      await assertOwnPassword(fyo, key, body.password);
      notePasswordGiven(id);
      return { body: { confirmed: true } };
    }),
    SMALL
  );

  router.post(
    '/api/owner-account/change-password',
    answer(async (ctx) => {
      const { fyo, key, body, browser, name } = await here(ctx);
      const { id } = theBrowser(browser);
      onlyKnown(body, ['present', 'password']);
      const { present, password } = body;
      return {
        body: await changeOwnPassword(fyo, key, {
          present,
          password,
          names: [name],
          browser: id,
        }),
      };
    }),
    SMALL
  );

  router.post(
    '/api/owner-account/browsers/end',
    answer(async (ctx) => {
      const { fyo, key, body } = await here(ctx);
      onlyKnown(body, ['ids', 'approverId', 'approverKind', 'reason']);
      const { ids } = body;
      if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
        throw fieldRefused('ids', 'the browsers to end');
      const who = actOf(body);
      return {
        body: await serialized(() =>
          endBrowsers(fyo, key, ids as string[], who)
        ),
      };
    })
  );

  router.post(
    '/api/owner-account/sign-out',
    answer(async (ctx) => {
      const { fyo, key, browser, name } = await here(ctx);
      const { id } = theBrowser(browser);
      return {
        body: await serialized(() =>
          endBrowsers(
            fyo,
            key,
            [id],
            {
              approverId: name ?? 'owner',
              approverKind: 'human',
              reason: 'Signed out',
            },
            { isOwnSignOut: true }
          )
        ),
      };
    }),
    SMALL
  );
}
