/**
 * Issue 414: what the owner's password opens. The approver key opens all that
 * is the owner's; a browser signed in with the password only what stands here,
 * each with why. **Closed unless listed:** a route added later refuses it
 * (KEY_ITSELF) until somebody decides, and a test reads the router itself.
 *
 * What stays the key's alone: whatever shows or makes a key, the owner's
 * account itself, passkeys, and going on with an older company file. A password
 * can be read where it is typed; it mustn't lead to the key.
 *
 * The passkeys' own guard stands after this one, as for the key.
 */
import type { Fyo } from 'fyo';
import type http from 'http';
import { isCashierShaped } from '../agent-tools/cashierCredential';
import { currentCompany } from '../agent-tools/companyContext';
import { AgentToolError, httpStatusFor } from '../agent-tools/errors';
import {
  admitOwnerBrowser,
  KEY_ITSELF_WORDS,
  OWNER_SIGN_IN_ENDED_WORDS,
} from '../agent-tools/ownerPassword';
import { personShapeOf } from '../agent-tools/personCredential';
import { samePrincipal } from '../agent-tools/selfApproval';
import { noteSeen } from '../agent-tools/signInsBeside';
import {
  isOwnerBrowserShaped,
  OwnerBrowser,
  ownerBrowserOf,
  personBrowserOf,
} from '../agent-tools/signInUsers';
import { HttpError, RouteContext } from './http';
import { ownerName } from './lastRead';

interface May {
  why: string;
  /** It lasts longer than the sign-in: the password was given just now. */
  recent?: true;
  /** The page asks by itself: that doesn't keep a sign-in from lapsing. */
  quiet?: true;
}
const may = (why: string): May => ({ why });
const recent = (why: string): May => ({ why, recent: true });

const DECIDES = 'The owner decides and posts, as a person under their name.';
const BOOKS = 'The owner’s own work on the books; the gate stands after it.';
const RULES = 'The owner’s settings. With passkeys on each waits for one.';
const LESS = 'It only takes away.';
const TILL = 'As with the key: the owner may open a session and sell.';
const COMPANY = 'A name, a place, or out of use: no key is shown.';
const AGENT_KEY =
  'The agent’s key drafts and never approves. It stays after the sign-in.';
/** As main's key: main's password opens every company's, another only its own. */
const ANY_AGENT_KEY = `${AGENT_KEY} Main’s opens every company’s.`;
const OWN = 'The owner’s own sign-in.';
const PEOPLE =
  'Somebody who reads or sells, never decides. It stays after the sign-in.';

export const OWNER_PASSWORD_MAY: Record<string, May> = {
  'POST /api/approvals/:id/decide': may(DECIDES),
  'POST /api/approvals/:id/withdraw': may(DECIDES),
  'POST /api/approvals/:id/money': may(DECIDES),
  'POST /api/approvals/:id/post': may(DECIDES),
  'POST /api/approvals/request': may(DECIDES),
  'POST /api/approvals/changes/discard': may(LESS),
  'POST /api/device/approvals/:id/start': may(DECIDES),
  'POST /api/device/approvals/signed/:ceremony': may(DECIDES),
  'POST /api/device/withdrawals/:id/start': may(DECIDES),
  'POST /api/device/withdrawals/signed/:ceremony': may(DECIDES),
  'POST /api/device/withdrawn-money/:id/start': may(DECIDES),
  'POST /api/device/withdrawn-money/signed/:ceremony': may(DECIDES),
  'POST /api/device/changes/:id/start': may(RULES),
  'POST /api/device/changes/signed/:ceremony': may(RULES),

  'POST /api/approvals/settings': may(RULES),
  'POST /api/approvals/period-lock': may(RULES),
  'POST /api/approvals/rules': may(RULES),
  'POST /api/approvals/rules/confirm': may(RULES),
  'POST /api/approvals/rules/preview': may('Nothing of it is kept.'),
  'POST /api/asking/enter': may(RULES),
  'POST /api/asking/approve': may(RULES),
  'POST /api/asking/limits': may(RULES),
  'POST /api/asking/start': may(RULES),
  'POST /api/asking/go-on': may(RULES),
  'POST /api/asking/settle': may(RULES),
  'POST /api/asking/answer': may(RULES),
  'POST /api/asking/no-reminder': may(LESS),
  'POST /api/asking/remove': may(LESS),
  'POST /api/asking/remove-answer': may(LESS),
  'POST /api/asking/stop': may(LESS),
  'POST /api/books-check/run': may(RULES),
  'POST /api/books-check/on': may(RULES),
  'POST /api/books-check/documents': may(RULES),
  'POST /api/books-check/off': may(RULES),
  'POST /api/books-check/again': may(RULES),
  'POST /api/books-check/accept': may(RULES),
  'POST /api/einvoices/:invoice/retry': may(BOOKS),
  'POST /api/company-copy/mark': may(
    'A marked file only refuses more, this password too.'
  ),

  'POST /api/approvals/card-clearing': may(BOOKS),
  'POST /api/approvals/contribution-value': may(BOOKS),
  'POST /api/approvals/control-finding-answer': may(BOOKS),
  'POST /api/approvals/control-signoff': may(BOOKS),
  'POST /api/approvals/donor-letter': may(BOOKS),
  'POST /api/approvals/donor-restrictions': may(BOOKS),
  'POST /api/approvals/donor-settlement-purpose': may(BOOKS),
  'POST /api/approvals/fixed-asset-match': may(BOOKS),
  'POST /api/approvals/household-owner-answer': may(BOOKS),
  'POST /api/approvals/loyalty-points-correction': may(BOOKS),
  'POST /api/approvals/property-units': may(BOOKS),
  'POST /api/approvals/purchase-payment-answer': may(BOOKS),
  'POST /api/approvals/put-lines-back': may(BOOKS),
  'POST /api/approvals/recurring-period-answer': may(BOOKS),
  'POST /api/approvals/old-books-again': may(BOOKS),
  'POST /api/card-clearing/payout': may(BOOKS),
  'POST /api/note-totals/answer': may(BOOKS),
  'POST /api/open-amounts/answer': may(BOOKS),
  'POST /api/ui/drafts/fund-transfer': may(BOOKS),
  'POST /api/ui/drafts/journal-entry': may(BOOKS),
  'POST /api/ui/drafts/journal-entry-links': may(BOOKS),
  'POST /api/ui/drafts/payment': may(BOOKS),
  'POST /api/ui/drafts/purchase-invoice': may(BOOKS),
  'POST /api/ui/drafts/restriction-release': may(BOOKS),
  'POST /api/ui/drafts/sales-invoice': may(BOOKS),
  'POST /api/ui/drafts/source-attach': may(BOOKS),
  'POST /api/ui/drafts/source-detach': may(BOOKS),
  'POST /api/ui/drafts/source-put-back': may(BOOKS),
  'POST /api/ui/records/source-put-back': may(BOOKS),
  'POST /api/view/fct-return': may('It only reads.'),
  'POST /api/view/pit-finalisation': may('It only reads.'),
  'POST /api/view/pit-return': may('It only reads.'),

  'POST /api/till/sessions': may(TILL),
  'POST /api/till/sessions/:name/:what': may(TILL),
  'POST /api/till/sessions/:name/sales/:invoice/discard': may(TILL),

  'POST /api/approvals/credentials/:id/revoke': may(LESS),
  'POST /api/till/cashiers/:id/revoke': may(LESS),
  'POST /api/users': recent(PEOPLE),
  'POST /api/users/:id/passphrase': recent(PEOPLE),
  'POST /api/users/:id/confirm': may('It lets nobody in.'),
  // Issue 414 U3: Yes lets an approver in, as making them did.
  'POST /api/users/:id/tap-yes': recent(
    'Somebody who approves: the owner compared the number with their screen.'
  ),
  'POST /api/users/:id/tap-no': may(LESS),
  'POST /api/users/:id/end-old-key': may(LESS),
  'POST /api/users/:id/remove': may(LESS),
  // Issue 414 U3.2b (the Lead, 29 Dec): the press only asks; the owner's
  // passkey decides, on their device, and names the person and the role.
  'POST /api/users/:id/passkey-confirm': recent(
    'It only asks: the owner’s passkey decides, on their own device.'
  ),

  'POST /api/agent-token': recent(AGENT_KEY),
  'POST /api/companies/:id/agent-token': recent(ANY_AGENT_KEY),
  'POST /api/companies/:id/agent-token/replace': recent(ANY_AGENT_KEY),
  'POST /api/agent-access/always': may(RULES),
  'POST /api/agent-access/dismiss': may(LESS),
  'PATCH /api/companies/:id': may(COMPANY),
  'POST /api/companies/:id/archive': may(COMPANY),
  'POST /api/companies/:id/unarchive': may(COMPANY),
  'POST /api/companies/:id/workspace': may(COMPANY),
  'POST /api/companies/:id/workspace/unbind': may(COMPANY),

  'POST /api/owner-account/confirm': may(OWN),
  'POST /api/owner-account/change-password': may(OWN),
  'POST /api/owner-account/browsers/end': may(OWN),
  'POST /api/owner-account/sign-out': may(OWN),
};

/** Reads: none of these shows a key. The statements and lists by their way. */
export const OWNER_PASSWORD_READS: ReadonlySet<string> = new Set([
  '/api/session',
  '/api/agent-access',
  '/api/approvals',
  '/api/approvals/:id',
  '/api/approvals/actions',
  '/api/approvals/credentials',
  '/api/approvals/credentials/:id/reads',
  '/api/approvals/passkeys',
  '/api/approvals/rules',
  '/api/approvals/settings',
  '/api/approvals/whoami',
  '/api/asking',
  '/api/asking/entered/:id',
  '/api/asking/switch',
  '/api/books-check',
  '/api/books-mark',
  '/api/companies',
  '/api/company-copy',
  '/api/note-totals',
  '/api/open-amounts',
  '/api/owner-account',
  '/api/till/cashiers',
  '/api/users',
  // Issue 414 U3: the number of an approver who waits, for the owner's tap.
  '/api/users/:id/tap',
]);
/** Asked without anybody doing something (issue 284). */
const QUIET: ReadonlySet<string> = new Set(['/api/books-mark']);
const VIEWS = /^\/api\/(view|till|device|ui)\//;

export function ownerPasswordMay(method: string, pattern: string): May | null {
  if (method === 'GET' || method === 'HEAD')
    return OWNER_PASSWORD_READS.has(pattern) || VIEWS.test(pattern)
      ? {
          why: 'It only reads.',
          ...(QUIET.has(pattern) ? { quiet: true } : {}),
        }
      : null;
  return OWNER_PASSWORD_MAY[`${method} ${pattern}`] ?? null;
}

const refuse = (
  code: 'KEY_ITSELF' | 'OWNER_SIGN_IN_ENDED' | 'PASSWORD_AGAIN' | 'FORBIDDEN',
  message: string
) => new HttpError(httpStatusFor(code), code, message);

/** Its browsers that gave the password again, and when. In memory only. */
const confirmed = new Map<string, number>();
export const PASSWORD_LASTS = 15 * 60_000;
export function notePasswordGiven(browser: string, now = Date.now()): void {
  for (const [id, at] of confirmed)
    if (now - at > PASSWORD_LASTS) confirmed.delete(id);
  confirmed.set(browser, now);
}
const isRecent = (b: OwnerBrowser, now: number) =>
  now - Math.max(b.signedInAt, confirmed.get(b.id) ?? 0) < PASSWORD_LASTS;

export const bearerIn = (req: http.IncomingMessage) =>
  /^Bearer\s+(.+)$/i.exec(req.headers.authorization?.trim() ?? '')?.[1].trim();

/**
 * Before the handler of every route that belongs to a company, reads too:
 * whoever isn't the owner's browser goes on as always; the owner's browser only
 * where the table says so.
 */
export async function admitOwnersPassword(
  { method, pattern }: { method: string; pattern: string },
  ctx: RouteContext
): Promise<void> {
  const bearer = bearerIn(ctx.req);
  const company = currentCompany();
  const fyo = company?.fyo() ?? null;
  const now = Date.now();
  if (!isOwnerBrowserShaped(bearer)) {
    // A viewer or a cashier: each route asks who it is, as for their long key.
    if (isCashierShaped(bearer) || personShapeOf(bearer)) {
      const key = company?.approverToken()?.trim();
      const theirs = personBrowserOf(fyo, bearer, key, now);
      if (!theirs) return;
      if (personShapeOf(bearer) === 'approver') assertNoDelegate(ctx.body);
      noteSeen(theirs.id, now);
    }
    return;
  }
  const browser = ownerBrowserOf(
    fyo,
    bearer,
    company?.approverToken()?.trim(),
    now
  );
  if (!fyo || !browser)
    throw refuse('OWNER_SIGN_IN_ENDED', OWNER_SIGN_IN_ENDED_WORDS);
  const listed = ownerPasswordMay(method, pattern);
  if (!listed) throw refuse('KEY_ITSELF', KEY_ITSELF_WORDS);
  if (listed.recent && !isRecent(browser, now))
    throw refuse(
      'PASSWORD_AGAIN',
      'Type your password again for this: it lasts longer than your sign-in. Nothing was changed.'
    );
  await assertAsOwner(fyo, ctx.body);
  if (!listed.quiet) noteSeen(browser.id, now);
  admitOwnerBrowser(ctx.req.headers, browser);
}

/**
 * What a request's body calls who does it. testOwnerPasswordNames414 looks for
 * such fields in the program and fails for one that isn't here.
 */
export const WHO = [
  'approverId',
  'postedBy',
  'draftedBy',
  'askedBy',
  'putBackBy',
  'openedBy',
  'closedBy',
  'discardedBy',
];
/** Kept on a till session as it is sent: there as Settings has it. */
const KEPT_AT_TILL = ['openedBy', 'closedBy', 'discardedBy'];

/** Whoever types a password is a person: the owner's and an approver's. */
function assertNoDelegate(body: unknown): void {
  if (!body || typeof body !== 'object') return;
  const { approverKind } = body as Record<string, unknown>;
  if (approverKind !== undefined && approverKind !== 'human')
    throw refuse(
      'FORBIDDEN',
      "A password is a person's sign-in: nobody acts as a Delegate with it. Nothing was changed."
    );
}

/** Who acts is the owner in person: no Delegate, and nobody else's name. */
async function assertAsOwner(fyo: Fyo, body: unknown): Promise<void> {
  if (!body || typeof body !== 'object') return;
  assertNoDelegate(body);
  const its = body as Record<string, unknown>;
  const given = WHO.map((field) => its[field]).filter(
    (v) => v !== undefined && v !== null && v !== ''
  );
  if (!given.length) return;
  const name = await ownerName(fyo);
  if (given.every((v) => typeof v === 'string' && samePrincipal(name, v))) {
    for (const field of KEPT_AT_TILL) if (its[field]) its[field] = name;
    return;
  }
  const error = new AgentToolError(
    'APPROVER_NAME_MISMATCH',
    `This browser is signed in as ${
      name ?? 'the owner'
    }, and only that name can stand on what is done here. Nothing was changed.`
  );
  throw new HttpError(httpStatusFor(error.code), error.code, error.message);
}
