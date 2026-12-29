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
 *   POST /api/my-sign-in/waiting/sign-out   {}  a browser that waits for the owner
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
import { passkeyMode } from '../../agent-tools/approvalRules';
import type { Fyo } from 'fyo';
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { requireApproverToken } from '../../agent-tools/approvals';
import { liveCashierOf } from '../../agent-tools/cashierCredential';
import { AgentToolError } from '../../agent-tools/errors';
import { bearerOf } from '../../agent-tools/http';
import { serialized } from '../../agent-tools/invoke';
import {
  documentsOfApprovals,
  openApprovalsByBrowser,
} from '../../agent-tools/openApprovals';
import {
  admittedOwnerBrowser,
  KEY_ITSELF_WORDS,
} from '../../agent-tools/ownerPassword';
import { signInOf } from '../../agent-tools/personCredential';
import { signedRequest } from '../../agent-tools/signedRequest';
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
import { companiesReached, phoneDoor } from '../phoneDoor';
import {
  confirmApprover,
  endOldKey,
  givePassphrase,
  listUsers,
  makeUser,
  confirmWithPasskey,
  noteSeenByOwner,
  notThem,
  passphraseLapses,
  removeUser,
  toConfirm,
} from '../people';
import {
  assertOwnPassword,
  changeOwnPassword,
  endBrowsers,
  myWait,
  prepareOwnerPassword,
  setOwnerAccount,
  signInWithPassword,
  signOutWaiting,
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
      const input = { name, password, company, newPassword };
      if (!ctx.device)
        return { body: await signInWithPassword(companies(), input) };
      // Issue 414 U3.2a: at the phone address, which asked its rule before
      // the body (server/phoneDoor.ts): approvers only, counted apart.
      const phone = phoneDoor(ctx.req);
      const signedIn = await signInWithPassword(
        phone.companies,
        input,
        Date.now(),
        phone.door
      );
      if ('token' in signedIn) {
        const cookie = await phone.markFor(signedIn);
        if (cookie) ctx.res.setHeader('set-cookie', cookie);
      }
      return { body: signedIn };
    }),
    // fromHere: before anything is counted, a page of another address may not.
    { ...SMALL, noCompany: true, concurrent: true, fromHere: true }
  );

  // Issue 414 U3: the one thing an approver's browser may ask before the
  // owner's tap. Not a company route: every other one refuses that browser.
  router.get(
    '/api/my-sign-in/waiting',
    answer(async (ctx) => ({
      body: await myWait(
        ctx.device ? companiesReached(ctx.req) : companies(),
        bearerOf(ctx.req.headers)
      ),
    })),
    { ...SMALL, noCompany: true, concurrent: true }
  );
  // Issue 414 (339177b3's S3-1): and signs out by itself; nothing else.
  router.post(
    '/api/my-sign-in/waiting/sign-out',
    answer(async (ctx) => {
      onlyKnown(bodyOf(ctx), []);
      return {
        body: await signOutWaiting(
          ctx.device ? companiesReached(ctx.req) : companies(),
          bearerOf(ctx.req.headers)
        ),
      };
    }),
    { ...SMALL, noCompany: true }
  );

  router.get(
    '/api/users',
    answer(async (ctx) => {
      const { fyo } = await here(ctx);
      return {
        body: await serialized(async () => {
          const users = await listUsers(fyo);
          // Issue 414 U3.2b (the Lead, 29 Dec 19:52Z): what a new passphrase
          // lapses, by the one function the act uses too.
          const passphraseLapsesBy: Record<string, string[]> = {};
          // 339177b3's ZA: all approvals read once, not once per person.
          const readOnce = await openApprovalsByBrowser(fyo);
          for (const u of users)
            if (u.kind !== 'cashier')
              passphraseLapsesBy[u.signIn] = (
                await passphraseLapses(fyo, u.signIn, '', readOnce)
              ).map((o) => o.id);
          // Issue 414 U3.2b (Product/UX): what lapses, by its documents.
          const ids = new Set(
            users.flatMap((u) => [
              ...u.openApprovals,
              ...u.browsers.flatMap((b) => b.openApprovals),
              ...(u.signedOut ?? []).flatMap((b) => b.openApprovals),
              ...(passphraseLapsesBy[u.signIn] ?? []),
            ])
          );
          return {
            users,
            passphraseLapses: passphraseLapsesBy,
            approvalDocuments: await documentsOfApprovals(fyo, [...ids]),
            isCopy: isCopyOfCompany(fyo),
            // 339177b3's N3: an approver gets no password while passkeys are
            // on, so the page offers none (and a long key instead).
            passkeysOn: await passkeyMode(fyo),
          };
        }),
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
          makeUser(
            fyo,
            { kind, fullName, replaces },
            who,
            signedRequest(ctx.req.headers)?.secret
          )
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
  router.post(
    '/api/users/:id/passphrase',
    answer(async (ctx) => {
      const { fyo, body } = await here(ctx);
      onlyKnown(body, [...ACT, 'isNotThem', 'lapses']);
      const who = actOf(body);
      const isNotThem = body.isNotThem === true;
      return {
        body: await serialized(() =>
          givePassphrase(fyo, ctx.params.id, who, {
            isNotThem,
            kept: signedRequest(ctx.req.headers)?.secret,
            lapses: body.lapses,
          })
        ),
      };
    }),
    SMALL
  );
  // Issue 414 U3: the owner's tap on an approver's first sign-in. The page
  // sends back the number it showed; nothing is typed.
  router.get(
    '/api/users/:id/tap',
    answer(async (ctx) => {
      const { fyo } = await here(ctx);
      return { body: await serialized(() => toConfirm(fyo, ctx.params.id)) };
    })
  );
  const TAPS: [
    string,
    (fyo: Fyo, id: string, shown: unknown, who: ApproverAct) => Promise<object>
  ][] = [
    ['tap-yes', confirmApprover],
    ['tap-no', notThem],
  ];
  for (const [what, does] of TAPS)
    router.post(
      `/api/users/:id/${what}`,
      answer(async (ctx) => {
        const { fyo, body } = await here(ctx);
        onlyKnown(body, [...ACT, 'number']);
        const who = actOf(body);
        return {
          body: await serialized(() =>
            does(fyo, ctx.params.id, body.number, who)
          ),
        };
      }),
      SMALL
    );
  act('confirm', noteSeenByOwner);
  // Issue 414 U3.2b: with passkeys on, through the owner's device only.
  act('passkey-confirm', confirmWithPasskey);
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
