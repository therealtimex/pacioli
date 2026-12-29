/**
 * Issue 414 U3.2a: the phone address takes an approver's name and password
 * (team plan U3.2-PLAN.md, A and B). Three things are asked here:
 *
 * 1. **Only the company's own page** (core-dev's strict rule, 8-0): a POST
 *    names the company's configured address as its `Origin`, exactly, and a
 *    `Sec-Fetch-Site`, if there, says `same-origin`. Without an `Origin` it is
 *    refused: no browser leaves it out. Asked before the body, the mark or any
 *    count. The computer's milder rule (server/ownPage.ts) never comes here.
 * 2. **Over https:** the browser's hop ends at the owner's web server, so the
 *    listener takes a password only when that server says the request came
 *    in over https: exactly one `X-Forwarded-Proto`, exactly `https`, and no
 *    `Forwarded` whose `proto` says otherwise. The trial address
 *    (`http://localhost`) takes none.
 * 3. **A known browser:** a mark that only the right password gives (8, 8-1 to
 *    8-6). It decides which count a try is put in, never whether a request
 *    comes in: SameSite doesn't keep it from a neighbour's page (8-2).
 */
import crypto from 'crypto';
import type http from 'http';
import type { CompanyContext } from '../agent-tools/companyContext';
import type { ApprovalAddress } from '../agent-tools/passkeyViewTypes';
import { HttpError } from './http';
import {
  strangersAtPhone,
  waitFor,
  waitForTogether,
} from '../agent-tools/signInsBeside';
import { Door, personNow, SignedIn } from './users';

export interface ByAddress {
  company: CompanyContext;
  address: ApprovalAddress;
}

/** The companies whose own web server and address this request came by. */
const cameBy = new WeakMap<http.IncomingMessage, CompanyContext[]>();
export const companiesCameBy = (req: http.IncomingMessage): CompanyContext[] =>
  cameBy.get(req) ?? [];

/**
 * The companies whose address this request reached, as the listener's own
 * check found them before the router (passkeyListener.ts whyNot). Kept apart
 * from `cameBy`, which says that the sign-in's rule ran. core-dev's S4: a
 * waiting browser's questions there read only these.
 */
const reached = new WeakMap<http.IncomingMessage, CompanyContext[]>();
export const noteReached = (
  req: http.IncomingMessage,
  companies: CompanyContext[]
): void => void reached.set(req, companies);
export const companiesReached = (req: http.IncomingMessage): CompanyContext[] =>
  reached.get(req) ?? [];

const FROM_ANOTHER_SITE_WORDS =
  'Refused: only Pacioli’s own page at this address may sign in here.';
export const PASSWORD_NEEDS_HTTPS_WORDS =
  'A password is taken only at an https address. This is the trial address: sign in with a passkey here, or ask the owner to set the https address.';
export const PASSWORD_NEEDS_LINE_WORDS =
  'The web server in front of Pacioli needs one more line before a password can be taken here: it has to set X-Forwarded-Proto to https. Whoever set up the web server can add it; the README says how. Passkeys and keys work as before.';
export const PASSWORD_NOT_HTTPS_WORDS =
  'This request didn’t come in over https, as the web server says it: no password is taken here.';

/** Every value of a header as it came, also when it came more than once. */
function rawValues(req: http.IncomingMessage, name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < req.rawHeaders.length; i += 2)
    if (req.rawHeaders[i].toLowerCase() === name)
      out.push(req.rawHeaders[i + 1]);
  return out;
}

/** The `proto=` values of every `Forwarded` header, in small letters. */
function forwardedProtos(req: http.IncomingMessage): string[] {
  const out: string[] = [];
  for (const value of rawValues(req, 'forwarded'))
    for (const part of value.split(/[;,]/)) {
      const m = /^\s*proto\s*=\s*"?([^"\s]*)"?\s*$/i.exec(part);
      if (m) out.push(m[1].toLowerCase());
    }
  return out;
}

/**
 * The sign-in's rule at the phone address, asked by the listener's router
 * before the body is read (server/http.ts `askSignInBy`).
 */
export async function assertPhoneSignIn(
  req: http.IncomingMessage,
  companiesBy: (req: http.IncomingMessage) => Promise<ByAddress[]>
): Promise<void> {
  const refused = () =>
    new HttpError(403, 'from_another_site', FROM_ANOTHER_SITE_WORDS);
  // 8-0: the Origin itself, compared with the configured address (comesBy,
  // in passkeyListener.ts, also asks the Host and the web server's
  // certificate); never the Host alone.
  if (req.headers.origin === undefined) throw refused();
  const by = await companiesBy(req);
  if (!by.length) throw refused();
  const site = req.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin') throw refused();
  // 2: over https, as the web server says.
  if (by.some(({ address }) => !address.origin?.startsWith('https://')))
    throw new HttpError(
      403,
      'PASSWORD_NEEDS_HTTPS',
      PASSWORD_NEEDS_HTTPS_WORDS
    );
  const protos = rawValues(req, 'x-forwarded-proto');
  const forwarded = forwardedProtos(req);
  if (
    protos.length > 1 ||
    (protos.length === 1 && protos[0] !== 'https') ||
    forwarded.some((p) => p !== 'https')
  )
    throw new HttpError(403, 'PASSWORD_NOT_HTTPS', PASSWORD_NOT_HTTPS_WORDS);
  if (protos.length === 0)
    throw new HttpError(403, 'PASSWORD_NEEDS_LINE', PASSWORD_NEEDS_LINE_WORDS);
  cameBy.set(
    req,
    by.map(({ company }) => company)
  );
}

// ---------------------------------------------------------------------------
// The known browser's mark (8, 8-1, 8-3, 8-6; core-dev's (a) and (c)).

/** `__Host-`: a neighbour can't put a cookie of that name beside ours. */
const MARK = '__Host-pm-';
/** So many are read, with the same work whatever the name (core-dev's c). */
export const MARKS_READ = 4;
/** 180 days. */
const MARK_LIVES_S = 180 * 24 * 60 * 60;
const ID = /^[0-9a-f]{32}$/;

export interface Person {
  /** APC-…, as the account names it. */
  signIn: string;
  /** The present password's digest: a new one ends every mark. */
  digest: string;
}

/**
 * A key of its own for the marks, made from the approver key for this one
 * use (339177b3's S4, as passwords.ts does for passwords): nothing that
 * leaves the computer is made with the approver key itself.
 */
const MARK_LABEL = 'pacioli phone mark 1';
const markKey = (approverKey: string): Buffer =>
  crypto.createHmac('sha256', approverKey).update(MARK_LABEL).digest();
const hmac = (key: string, text: string) =>
  crypto.createHmac('sha256', markKey(key)).update(text).digest('hex');

/** One for each person; it doesn't say whose. */
const markName = (key: string, of: string) =>
  `${MARK}${hmac(key, `mark-name\0${of}`).slice(0, 16)}`;

const macOf = (key: string, id: string, person: Person | null) =>
  hmac(key, `mark\0${id}\0${person?.signIn ?? ''}\0${person?.digest ?? ''}`);

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Every cookie of the request as it came, also two of one name. */
function cookiesOf(req: http.IncomingMessage): [string, string][] {
  const out: [string, string][] = [];
  for (const header of rawValues(req, 'cookie'))
    for (const part of header.split(';')) {
      const at = part.indexOf('=');
      if (at > 0)
        out.push([part.slice(0, at).trim(), part.slice(at + 1).trim()]);
    }
  return out;
}

/**
 * The id of this person's mark in this browser, if one verifies; null: a
 * stranger. `nameCode` stands in for a name nobody has, so the work is the
 * same. Two that verify: the smaller id, always.
 */
export function knownBrowser(
  req: http.IncomingMessage,
  key: string,
  person: Person | null,
  nameCode: string
): string | null {
  const name = markName(key, person ? person.signIn : `unknown\0${nameCode}`);
  const mine = cookiesOf(req)
    .filter(([n]) => n === name)
    .map(([, v]) => v);
  let found: string | null = null;
  for (let i = 0; i < MARKS_READ; i++) {
    const [id = '', mac = ''] = (mine[i] ?? '.').split('.');
    const fits = sameText(mac, macOf(key, id, person));
    if (fits && person && ID.test(id) && (found === null || id < found))
      found = id;
  }
  return found;
}

/**
 * The mark given at a right sign-in: the one this browser had, or a new one.
 * Set again at every right sign-in, it puts back one that a page at another
 * port of the same name replaced (core-dev's a), and it replaces this
 * person's marks that no longer verify.
 */
export function markCookie(key: string, person: Person, id: string | null) {
  const its = id && ID.test(id) ? id : crypto.randomBytes(16).toString('hex');
  return `${markName(key, person.signIn)}=${its}.${macOf(
    key,
    its,
    person
  )}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${MARK_LIVES_S}`;
}

// ---------------------------------------------------------------------------
// The counts (B, point 7): the computer's stay its own.

/**
 * The phone address's door for this request: the companies it came by, and
 * its counts. A known browser counts under its mark; any other try under the
 * strangers' count, whose wait reads the computer's tries too.
 */
export function phoneDoor(req: http.IncomingMessage): {
  companies: CompanyContext[];
  door: Door;
  markFor: (signedIn: SignedIn) => Promise<string | null>;
} {
  const companies = companiesCameBy(req);
  if (!companies.length)
    throw new HttpError(403, 'from_another_site', FROM_ANOTHER_SITE_WORDS);
  /** Which mark of a person verified, to give the same one back. */
  const known = new Map<string, string>();
  const door: Door = {
    kinds: ['approver'],
    apart: true,
    triesOf: ({ key, code, person }) => {
      const mark = knownBrowser(req, key, person, code);
      if (mark && person) {
        known.set(person.signIn, mark);
        const its = `m:${mark}:${code}`;
        return { key: its, wait: (now) => waitFor(its, now) };
      }
      const strangers = strangersAtPhone(code);
      return {
        key: strangers,
        wait: (now) => waitForTogether([strangers, code], now),
      };
    },
  };
  const markFor = async (signedIn: SignedIn) => {
    const company = companies.find((c) => c.id === signedIn.company);
    const now = company ? await personNow(company, signedIn.name) : null;
    if (!now?.person) return null;
    return markCookie(
      now.key,
      now.person,
      known.get(now.person.signIn) ?? null
    );
  };
  return { companies, door, markFor };
}
