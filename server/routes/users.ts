/**
 * Issue 414: signing in with a name and a password, and the owner's account.
 *
 *   POST /api/sign-in                       { name, password, company?, newPassword? }
 *   GET  /api/users                         viewers, cashiers, approvers; the owner's
 *   POST /api/users                         { kind, fullName, replaces?, approverId, reason }
 *                                           → the temporary passphrase, once
 *   POST /api/users/:id/passphrase          a new one (forgotten, or in a long key's place)
 *   POST /api/users/:id/confirm             the owner has seen the first sign-in
 *   POST /api/users/:id/end-old-key
 *   POST /api/users/:id/remove
 *   POST /api/my-sign-in/change-password    { present, password }  a viewer or cashier
 *   POST /api/my-sign-in/sign-out           {}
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
import type { Fyo } from 'fyo';
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { requireApproverToken } from '../../agent-tools/approvals';
import { liveCashierOf } from '../../agent-tools/cashierCredential';
import { AgentToolError } from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import {
  admittedOwnerBrowser,
  KEY_ITSELF_WORDS,
} from '../../agent-tools/ownerPassword';
import { signInOf } from '../../agent-tools/personCredential';
import type { OwnerBrowser } from '../../agent-tools/signInUsers';
import {
  browserRows,
  browsersOf,
  isCopyOfCompany,
  loadUsers,
  nameCode,
  ownerAccount,
} from '../../agent-tools/signInUsers';
import { triesFor, unknownNamesTried } from '../../agent-tools/signInsBeside';
import { companies, companiesOpening, companyFyo } from '../companies';
import { HttpError, RouteContext, Router } from '../http';
import { companyCard, ownerName } from '../lastRead';
import type { ApproverAct } from '../cashiers';
import { bearerIn, notePasswordGiven } from '../ownerPasswordMay';
import {
  endOldKey,
  givePassphrase,
  listUsers,
  makeUser,
  noteSeenByOwner,
  removeUser,
} from '../people';
import {
  assertOwnPassword,
  changeOwnPassword,
  endBrowsers,
  prepareOwnerPassword,
  setOwnerAccount,
  signInWithPassword,
} from '../users';
import { wouldLapse } from '../userRows';
import { actOf, answer, bodyOf, fieldRefused, onlyKnown } from './credentials';

const ACT = ['approverId', 'approverKind', 'reason'];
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
    name: await ownerName(fyo),
  };
}

/**
 * A viewer or a cashier in a browser signed in with their password: for their
 * own sign-in alone. Nobody else reaches it, a long key neither.
 */
function mySignIn(ctx: RouteContext) {
  const fyo = companyFyo();
  const key = requireApproverToken(fyo ?? undefined);
  const bearer = bearerIn(ctx.req);
  const cashier = liveCashierOf(fyo, bearer, key);
  const person = cashier ? null : signInOf(fyo, bearer, key);
  const signIn = cashier?.id ?? (person?.isSigned ? person.person.id : null);
  const name = cashier?.fullName ?? person?.person.fullName;
  const browser = cashier?.browser ?? person?.browser;
  if (!fyo || !signIn || !name || !browser) {
    // Whoever comes with a long key is refused in the words of every route.
    authorizeOwner(ctx.req.headers, ctx.path);
    throw new AgentToolError(
      'FORBIDDEN',
      'This is for a viewer or a cashier who signed in with a name and a password.'
    );
  }
  return { fyo, key, self: { signIn, name }, browser, body: bodyOf(ctx) };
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
      onlyKnown(body, ['name', 'password', 'company', 'newPassword']);
      const { name, password, company, newPassword } = body;
      return {
        body: await signInWithPassword(companies(), {
          name,
          password,
          company,
          newPassword,
        }),
      };
    }),
    { ...SMALL, noCompany: true, concurrent: true }
  );

  router.get(
    '/api/users',
    answer(async (ctx) => {
      const { fyo } = await here(ctx);
      return {
        body: await serialized(async () => ({
          users: await listUsers(fyo),
          isCopy: isCopyOfCompany(fyo),
        })),
      };
    })
  );
  router.post(
    '/api/users',
    answer(async (ctx) => {
      const { fyo, body } = await here(ctx);
      onlyKnown(body, ['kind', 'fullName', 'replaces', ...ACT]);
      const { kind, fullName, replaces } = body;
      const who = actOf(body);
      return {
        status: 201,
        body: await serialized(() =>
          makeUser(fyo, { kind, fullName, replaces }, who)
        ),
      };
    }),
    SMALL
  );
  /** What the owner does with one person: who and why, and nothing else. */
  const act = (
    what: string,
    does: (fyo: Fyo, id: string, who: ApproverAct) => Promise<object>
  ) =>
    router.post(
      `/api/users/:id/${what}`,
      answer(async (ctx) => {
        const { fyo, body } = await here(ctx);
        onlyKnown(body, ACT);
        const who = actOf(body);
        return { body: await serialized(() => does(fyo, ctx.params.id, who)) };
      }),
      SMALL
    );
  act('passphrase', givePassphrase);
  act('confirm', noteSeenByOwner);
  act('end-old-key', endOldKey);
  act('remove', removeUser);

  router.post(
    '/api/my-sign-in/change-password',
    answer(async (ctx) => {
      const { fyo, key, self, browser, body } = mySignIn(ctx);
      onlyKnown(body, ['present', 'password']);
      const { present, password } = body;
      return {
        body: await changeOwnPassword(
          fyo,
          key,
          {
            present,
            password,
            names: [self.name, (await companyCard(fyo)).name],
            browser,
          },
          self
        ),
      };
    }),
    SMALL
  );
  router.post(
    '/api/my-sign-in/sign-out',
    answer(async (ctx) => {
      const { fyo, key, self, browser } = mySignIn(ctx);
      return {
        body: await serialized(() =>
          endBrowsers(
            fyo,
            key,
            [browser],
            {
              approverId: self.name,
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

  router.get(
    '/api/owner-account',
    answer(async (ctx) => {
      const { fyo, key, browser, name } = await here(ctx);
      const account = ownerAccount(fyo, key);
      const lapsing = await serialized(() => wouldLapse(fyo));
      const signedIn = account
        ? browsersOf(fyo, key, String(account.name))
        : [];
      const isIn = new Set(signedIn.map(({ row }) => String(row.name)));
      const signedOut = (await browserRows(fyo)).filter((row) => {
        const id = String(row.name);
        return lapsing.has(id) && !isIn.has(id);
      });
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
          browsers: signedIn.map(({ row, seenAt }) => ({
            id: String(row.name),
            madeAt: row.madeAt,
            seenAt: new Date(seenAt).toISOString(),
            isThis: row.name === browser?.id,
            // Said before it is ended: approved there, and not posted yet.
            openApprovals: lapsing.get(String(row.name)) ?? [],
          })),
          // Signed out since, and what was approved there still posts: the
          // owner can take it back (POST …/browsers/end, as for the others).
          signedOut: signedOut.map((row) => ({
            id: String(row.name),
            madeAt: row.madeAt,
            endedAt: row.endedAt ?? null,
            openApprovals: lapsing.get(String(row.name)),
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
