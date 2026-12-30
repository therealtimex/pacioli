/**
 * Issue 376: this company file is a copy, or the books. The owner's only
 * (agent-tools/companyCopy.ts has the rules).
 *
 *   GET  /api/company-copy            what holds, and what making it the
 *                                     books would leave
 *   POST /api/company-copy/mark       { name, documents: "read" | "try" }
 *   POST /api/company-copy/change     { name?, documents? }
 *   POST /api/company-copy/keep       a file in another one's place: a copy
 *   POST /api/company-copy/books      a mark goes, or this file is the books
 *   POST /api/company-copy/new-keys   → { approverToken, agentToken }, once;
 *                                     only in a marked file
 *
 * Every POST has { approverId, approverKind?, reason } too, and is recorded
 * in the company's approver log, never with a key.
 */
import {
  booksNeedNewKeys,
  changeCompanyCopy,
  companyCopy,
  CopyAct,
  CopyState,
  copyView,
  keepAsCopy,
  keysOfCopy,
  makeTheBooks,
  markCompanyCopy,
  postedAsCopy,
  shortId,
} from '../../agent-tools/companyCopy';
import { currentCompany } from '../../agent-tools/companyContext';
import { authorizeOwner } from '../../agent-tools/approverHttp';
import {
  releaseCopy,
  whatCopyLeaves,
} from '../../agent-tools/einvoice/copyRelease';
import { AgentToolError } from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import { anyPasskeyIn } from '../../agent-tools/passkeys';
import { noteCompanyApproverKey } from '../approverKeys';
import { CompanyError, mainCompany } from '../companies';
import { replaceBothTokens } from '../companyFolders';
import { RouteContext, Router, sendJson } from '../http';
import {
  assertNotThroughWebServer,
  KEYS_THROUGH_WEB_SERVER,
  spendRelease,
} from '../ownPage';
import type { KeyGate } from '../ownPage';
import { releaseNotShown } from '../keyRelease';
import { refusalOf } from '../passkeyGuard';
import { approverAct } from './cashiers';
import type { Fyo } from 'fyo';

type Body = Record<string, unknown>;
const bodyOf = (ctx: RouteContext): Body => (ctx.body ?? {}) as Body;

/** For the owner's page; the ids of the keys stay in the file. */
async function shown(fyo: Fyo, s: CopyState) {
  const { mark } = s;
  return {
    companyCopy: copyView(s),
    mark: mark && {
      id: shortId(mark.id),
      name: mark.name,
      reason: mark.reason,
      by: mark.by,
      at: mark.at,
      documents: mark.documents,
    },
    passkeys: await anyPasskeyIn(fyo),
    leaves:
      mark || s.undecided === 'booksInCopyPlace'
        ? await whatCopyLeaves(fyo, mark)
        : null,
    /** Posted while it was a copy, and in the books now. */
    wasCopy: mark ? null : await postedAsCopy(fyo),
    /** Making it the books replaces both keys. */
    booksNeedNewKeys: booksNeedNewKeys(s),
  };
}

type Act = (fyo: Fyo, body: Body, by: CopyAct) => Promise<CopyState>;
const ACTS: Record<string, Act> = {
  mark: (fyo, body, by) => markCompanyCopy(fyo, body, by),
  change: (fyo, body, by) => changeCompanyCopy(fyo, body, by),
  keep: (fyo, _, by) => keepAsCopy(fyo, by),
};

/** The owner's own answer or refusal, in the shape of the approver's routes. */
const owners =
  (run: (ctx: RouteContext) => Promise<object>) =>
  async (ctx: RouteContext) => {
    try {
      authorizeOwner(ctx.req.headers, 'company-copy');
      sendJson(ctx.res, 200, { success: true, ...(await run(ctx)) });
    } catch (error) {
      const said =
        error instanceof CompanyError
          ? new AgentToolError('CONFLICT', error.message, {
              reason: error.code,
            })
          : error;
      const { status, payload } = refusalOf(said);
      sendJson(ctx.res, status, payload);
    }
  };

/**
 * Both keys anew; the owner reads them here, this once. Not in a company with
 * passkeys: marking asks for none, so whoever got hold of the owner's key
 * could mark the books, change the keys and shut the owner out. Its copy can
 * only be read, so new keys would bring it nothing.
 */
async function newKeys(ctx: RouteContext) {
  const { fyo } = ctx;
  // After the owner's sign-in (`owners`): only the owner learns whether a
  // release is open (D3).
  const gate = assertNotThroughWebServer(ctx.req, KEYS_THROUGH_WEB_SERVER);
  const by = approverAct(bodyOf(ctx));
  const passkeys = await anyPasskeyIn(fyo);
  const now = await companyCopy(fyo);
  if (!now.mark || now.undecided)
    throw new AgentToolError(
      'CONFLICT',
      "This company file isn't marked as a copy, or it is still to be decided. Nothing was changed.",
      { reason: now.undecided ? 'UNDECIDED' : 'NOT_MARKED' }
    );
  if (passkeys)
    throw new AgentToolError(
      'CONFLICT',
      'This company has passkeys, so its copy can only be read and keeps the keys it came with. Nothing was changed.',
      { reason: 'PASSKEYS' }
    );
  const company = currentCompany() ?? mainCompany();
  // Every check is done: a release is used up only now.
  const through = spendRelease(gate, company.id);
  try {
    const keys = replaceBothTokens(company.id);
    const { id } = now.mark;
    await serialized(() => keysOfCopy(fyo, id, keys, by, through));
    await noteCompanyApproverKey(company);
    return { ...(await shown(fyo, await companyCopy(fyo))), ...keys };
  } catch (e) {
    releaseNotShown(gate);
    throw e;
  }
}

/** The books. Where a copy knows the keys: both anew, read here this once. */
async function books(ctx: RouteContext) {
  const { fyo } = ctx;
  const by = approverAct(bodyOf(ctx));
  const company = currentCompany() ?? mainCompany();
  const made: ReturnType<typeof replaceBothTokens>[] = [];
  let gate: KeyGate = null;
  try {
    const now = await serialized(async () =>
      shown(
        fyo,
        await makeTheBooks(
          fyo,
          by,
          (m) => releaseCopy(fyo, m),
          () => {
            // New keys are shown: only to this computer, or with a release.
            gate = assertNotThroughWebServer(ctx.req, KEYS_THROUGH_WEB_SERVER);
            const through = spendRelease(gate, company.id);
            made.push(replaceBothTokens(company.id));
            return through;
          }
        )
      )
    );
    if (made.length) await noteCompanyApproverKey(company);
    return { ...now, ...made[0] };
  } catch (e) {
    releaseNotShown(gate);
    throw e;
  }
}

export function register(router: Router) {
  router.get(
    '/api/company-copy',
    owners((ctx) =>
      serialized(async () => shown(ctx.fyo, await companyCopy(ctx.fyo)))
    )
  );
  for (const [name, act] of Object.entries(ACTS))
    router.post(
      `/api/company-copy/${name}`,
      owners((ctx) =>
        serialized(async () => {
          const body = bodyOf(ctx);
          const s = await act(ctx.fyo, body, approverAct(body));
          return shown(ctx.fyo, s);
        })
      )
    );
  router.post(
    '/api/company-copy/books',
    owners((ctx) => books(ctx))
  );
  router.post(
    '/api/company-copy/new-keys',
    owners((ctx) => newKeys(ctx))
  );
}
