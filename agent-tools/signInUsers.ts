/**
 * Issue 414: the users who sign in with a name and a password, and the
 * browsers they are signed in with, as the company file has them. Who may be
 * let in is decided here, and nothing here writes.
 *
 * A row counts only as the owner's key signed it, asked at every lookup, as a
 * named approver's does (personCredential.ts). A user or a browser has ended if
 * its row says so, or a recorded act does, or the list beside the file
 * (signInsBeside.ts): an older row put back has a good signature too.
 *
 * In a copy of a company nobody's password counts, and no browser's key.
 *
 * An approver's account counts for nothing before the owner said that it is
 * them (`waitingOf`): their browser's key opens one answer, whether it still
 * waits. Asked at every lookup from memory, and at deciding and posting from
 * the file (`waitingInFile`).
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { companyCopy } from './companyCopy';
import { passkeyMode } from './approvalRules';
import { AgentToolError } from './errors';
import { accountKey, confirmedByPasskey } from './peopleConfirmed';
import { lastRead, withTheQueue } from './lastRead';
import { principalKey } from './selfApproval';
import { rowSignature, sameSignature } from './signInRow';
import {
  BROWSER_LIVES,
  isKeptAsEnded,
  isKeptAsLapsing,
  lastSeen,
} from './signInsBeside';

/** The owner's own browser, signed in with a password. Never a stored key. */
export const OWNER_BROWSER_PREFIX = 'pacioli-owner-';
export const isOwnerBrowserShaped = (
  token: string | null | undefined
): token is string =>
  typeof token === 'string' && token.startsWith(OWNER_BROWSER_PREFIX);

/** `signIn` of the owner's account; everybody else's is their sign-in's id. */
export const OWNER_SIGN_IN = 'owner';

const USER_FIELDS = [
  'name',
  'signIn',
  'secretHash',
  'isTemporary',
  'setAt',
  'expiresAt',
  'madeAt',
  'madeBy',
  'checkNumber',
  'confirmedAt',
  'confirmedBy',
  'endedAt',
  'endedBy',
  'endReason',
  'keyId',
] as const;
const BROWSER_FIELDS = [
  'name',
  'user',
  'signIn',
  'tokenDigest',
  'madeAt',
  'endedAt',
  'endedBy',
  'endReason',
  'keyId',
] as const;
type RowOf<F extends string> = Record<F | 'signature', unknown>;
export type UserRow = RowOf<typeof USER_FIELDS[number]>;
export type BrowserRow = RowOf<typeof BROWSER_FIELDS[number]>;

const rowsOf = async (
  fyo: Fyo,
  table: string,
  fields: readonly string[],
  id?: string
) =>
  await fyo.db.getAllRaw(table, {
    fields: [...fields, 'signature'],
    ...(id ? { filters: { name: id } } : {}),
    orderBy: 'name',
    order: 'asc',
  });
export const userRows = async (fyo: Fyo, id?: string) =>
  (await rowsOf(fyo, ModelNameEnum.SignInUser, USER_FIELDS, id)) as UserRow[];
export const browserRows = async (fyo: Fyo, id?: string) =>
  (await rowsOf(
    fyo,
    ModelNameEnum.SignInBrowser,
    BROWSER_FIELDS,
    id
  )) as BrowserRow[];

export const userSignature = (key: string, row: UserRow): string =>
  rowSignature(key, 'sign-in-user-1', USER_FIELDS, row);
/**
 * Issue 414 (339177b3's S2-1): an approver's browser is signed under a tag of
 * its own. Versions 0.4.76 and 0.4.77 take a browser of any role and would let
 * one that waits for the owner's tap decide; with this tag they refuse it. The
 * owner's, a viewer's and a cashier's browsers keep the tag they had.
 */
export const browserSignature = (
  key: string,
  row: BrowserRow,
  isApprovers = false
): string =>
  rowSignature(
    key,
    isApprovers ? 'sign-in-approver-browser-1' : 'sign-in-browser-1',
    BROWSER_FIELDS,
    row
  );

/** The sign-ins (APC-…) of approvers, as the file says now. */
export async function approverSignIns(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: ['name'],
    filters: { credentialKind: 'approver' },
  })) as { name: unknown }[];
  return new Set(rows.map((r) => String(r.name)));
}

/** Whether this key signed the row as it stands. */
export const isUserSigned = (key: string, row: UserRow): boolean =>
  sameSignature(userSignature(key, row), row.signature);

export const sha256 = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

/** A name as it is counted beside the file: what was typed can't be read. */
export const nameCode = (key: string, name: string): string =>
  createHmac('sha256', key)
    .update(`pacioli-sign-in-name-1\n${principalKey(name)}`)
    .digest('hex');

/** The acts whose detail lists what they ended, by the ids of the rows. */
export const ENDING_ACTS = [
  'owner_account_set',
  'user_password_set',
  'user_passphrase',
  'user_end',
  'browser_end',
];

const KEEPS_APPROVED = new Set(['user_password_set', 'user_passphrase']);

const actsOf = async (fyo: Fyo, actions: string[]) =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'detail'],
    filters: { action: ['in', actions] },
  })) as { action: string; detail: unknown }[];

/** What the acts say ended, and of it what the owner ended (`lapsing`). */
async function recordedEnds(
  fyo: Fyo
): Promise<{ ended: Set<string>; lapsing: Set<string> }> {
  const acts = await actsOf(fyo, ENDING_ACTS);
  const ended = new Set<string>();
  const lapsing = new Set<string>();
  for (const { action, detail } of acts)
    try {
      const its = JSON.parse(String(detail)) as {
        ended?: unknown;
        isOwnSignOut?: unknown;
        isNotThem?: unknown;
        signedOut?: unknown;
      };
      // Signed out before the account was made anew: ended already.
      if (Array.isArray(its.signedOut))
        for (const id of its.signedOut) lapsing.add(String(id));
      if (!Array.isArray(its.ended)) continue;
      for (const id of its.ended) {
        ended.add(String(id));
        // Neither the person's own sign-out nor their own new password; nor a
        // forgotten one, for which the owner gave a new passphrase: unless
        // somebody else had that sign-in.
        if (
          its.isNotThem === true ||
          (!KEEPS_APPROVED.has(action) && its.isOwnSignOut !== true)
        )
          lapsing.add(String(id));
      }
    } catch {
      // Damaged: the row itself, or the list beside the file, says it.
    }
  return { ended, lapsing };
}

/** Once the owner has seen the number on that person's screen. */
export const USER_CONFIRM = 'user_confirm';
/** How long an approver's first sign-in waits for the owner. */
export const TAP_LIVES = 24 * 3_600_000;

/** What binds the owner's "Yes" to an account; a new passphrase makes another. */
const confirmKey = (of: { name: unknown; signIn: unknown; keyId: unknown }) =>
  [of.name, of.signIn, of.keyId].map(String).join('\n');

/**
 * The accounts that these acts confirm as an approver's. That the owner has
 * seen a viewer's or cashier's first sign-in (`seen`) confirms nobody.
 */
function confirmsIn(acts: { detail: unknown }[]): Set<string> {
  const out = new Set<string>();
  for (const { detail } of acts)
    try {
      const recorded = JSON.parse(String(detail)) as Record<string, unknown>;
      if (recorded.role !== 'approver' || recorded.seen !== undefined) continue;
      const { user, signIn, keyId } = recorded;
      if (user && signIn && keyId)
        out.add(confirmKey({ name: user, signIn, keyId }));
    } catch {
      // Damaged: it confirms nobody.
    }
  return out;
}

/** The sign-ins whose long key an act ended, whoever recorded it. */
function keyEndsIn(acts: { detail: unknown }[]): Set<string> {
  const out = new Set<string>();
  for (const { detail } of acts)
    try {
      const { signIn } = JSON.parse(String(detail)) as { signIn?: unknown };
      if (typeof signIn === 'string') out.add(signIn);
    } catch {
      // Damaged: the list beside the file still ends it.
    }
  return out;
}

interface Loaded {
  users: Map<string, UserRow>;
  browsers: Map<string, BrowserRow>;
  ended: Set<string>;
  lapsing: Set<string>;
  confirmed: Set<string>;
  keyEnds: Set<string>;
  isCopy: boolean;
  /** Asked each time, as `isCopy`: before a passkey of the owner's nobody's. */
  passkeysOn: boolean;
  /** Asked each time too: whose browsers are signed as an approver's. */
  approverSignIns: Set<string>;
  /**
   * Issue 414 U3.2b, asked each time too: whom the owner's passkey confirmed
   * as they are now (`personKey` → kind).
   */
  byPasskey: Map<string, string>;
}
const loaded = new WeakMap<Fyo, Loaded>();

/**
 * Reads a company file's users once; then only an act changes the list, never
 * what the file says later. Whether the file is a copy is asked each time. As a
 * request of its company (`runInCompany`), before any lookup.
 */
export async function loadUsers(fyo: Fyo): Promise<void> {
  if (!loaded.has(fyo))
    await withTheQueue(fyo, async () => {
      if (loaded.has(fyo)) return;
      const byId = <R extends { name: unknown }>(rows: R[]) =>
        new Map(rows.map((r) => [String(r.name), r]));
      loaded.set(fyo, {
        users: byId(await userRows(fyo)),
        browsers: byId(await browserRows(fyo)),
        ...(await recordedEnds(fyo)),
        confirmed: confirmsIn(await actsOf(fyo, [USER_CONFIRM])),
        keyEnds: keyEndsIn(await actsOf(fyo, ['own_key_end'])),
        isCopy: true,
        passkeysOn: true,
        approverSignIns: new Set(),
        byPasskey: new Map(),
      });
    });
  const state = await companyCopy(fyo);
  const l = loaded.get(fyo)!;
  l.isCopy = !!state.mark || !!state.undecided;
  // Only an approver's password asks for it: without one, no reading.
  const hasApprover =
    l.confirmed.size > 0 || [...l.users.values()].some((r) => r.checkNumber);
  // From the queue, or as read last (refreshed after every write): a sign-in
  // runs beside the queue.
  l.passkeysOn =
    hasApprover && (await lastRead(fyo, 'passkeyMode', () => passkeyMode(fyo)));
  l.approverSignIns = await lastRead(fyo, 'approverSignIns', () =>
    approverSignIns(fyo)
  );
  l.byPasskey = l.passkeysOn
    ? await lastRead(fyo, 'confirmedByPasskey', () => confirmedByPasskey(fyo))
    : new Map<string, string>();
}

/** Signed by this key as it stands, under the tag of its person's role. */
const isBrowserSigned = (l: Loaded, key: string, row: BrowserRow): boolean =>
  sameSignature(
    browserSignature(key, row, l.approverSignIns.has(String(row.signIn))),
    row.signature
  );

/** As they are stored now, after an act of this program. */
export function noteUser(fyo: Fyo, row: UserRow): void {
  loaded.get(fyo)?.users.set(String(row.name), row);
}
export function noteBrowser(fyo: Fyo, row: BrowserRow): void {
  loaded.get(fyo)?.browsers.set(String(row.name), row);
}
/** Refused from now on; `isEnded` false puts it back when the write failed. */
export function noteEnded(fyo: Fyo, ids: string[], isEnded = true): void {
  const list = loaded.get(fyo)?.ended;
  for (const id of ids)
    if (isEnded) list?.add(id);
    else list?.delete(id);
}
/** Of these, those that hadn't ended yet: what a failed write puts back. */
export const notEndedYet = (fyo: Fyo, ids: string[]): string[] =>
  ids.filter((id) => !loaded.get(fyo)?.ended.has(id));

/** The owner said that it is them, as it is written now. */
export function noteConfirmed(fyo: Fyo, row: UserRow): void {
  loaded.get(fyo)?.confirmed.add(confirmKey(row));
}
/** The long key of this sign-in ends; `isEnded` false: the write failed. */
export function noteKeyEnd(fyo: Fyo, signIn: string, isEnded = true): void {
  const list = loaded.get(fyo)?.keyEnds;
  if (isEnded) list?.add(signIn);
  else list?.delete(signIn);
}
/** Whether an act ended this sign-in's long key, from memory. */
export const isKeyEndNoted = (fyo: Fyo, signIn: string): boolean =>
  !!loaded.get(fyo)?.keyEnds.has(signIn);
/** The same as the file says it now, or said it when it was read. */
export const isKeyEndRecorded = async (
  fyo: Fyo,
  signIn: string
): Promise<boolean> =>
  isKeyEndNoted(fyo, signIn) ||
  keyEndsIn(await actsOf(fyo, ['own_key_end'])).has(signIn);

/** The owner ended these: what was approved there and hasn't posted lapses. */
export function noteLapsing(fyo: Fyo, browsers: string[]): void {
  for (const id of browsers) loaded.get(fyo)?.lapsing.add(id);
}
export async function isEndedByOwner(
  fyo: Fyo,
  browser: string
): Promise<boolean> {
  if (isKeptAsLapsing(browser)) return true;
  // The first request after a start may be the agent's: not read yet.
  await loadUsers(fyo);
  return !!loaded.get(fyo)?.lapsing.has(browser);
}

/** Of a decision, what tells whether an older Pacioli dropped its browser. */
export interface MaybeDropped {
  id: string;
  approverDevice: string | null;
  approverCredential: string | null;
  decidedAt: string | null;
}
/** The browser found for a decision: tried first the next time. */
const foundFor = new WeakMap<Fyo, Map<string, string>>();

/**
 * Issue 414: a Pacioli from before the passwords drops `approverDevice` from
 * every decision when it opens the company file. The signature still covers it:
 * the one browser with which it verifies is where it was decided. Only browsers
 * whose own row the approver key signed, of the same sign-in, made before the
 * decision. Asked only where the signature fails without one.
 */
export async function droppedBrowser(
  fyo: Fyo,
  key: string,
  a: MaybeDropped,
  verifiesWith: (browser: string) => boolean
): Promise<string | null> {
  if (a.approverDevice || !a.decidedAt) return null;
  await loadUsers(fyo);
  const l = loaded.get(fyo);
  if (!l?.browsers.size) return null;
  const known = foundFor.get(fyo)?.get(a.id);
  if (known && verifiesWith(known)) return known;
  const decidedAt = Date.parse(a.decidedAt);
  const fits = [...l.browsers.values()].filter(
    (row) =>
      row.signIn === (a.approverCredential ?? OWNER_SIGN_IN) &&
      madeTime(row) <= decidedAt &&
      verifiesWith(String(row.name)) &&
      isBrowserSigned(l, key, row)
  );
  if (fits.length !== 1) return null;
  const found = String(fits[0].name);
  if (!foundFor.has(fyo)) foundFor.set(fyo, new Map());
  foundFor.get(fyo)!.set(a.id, found);
  return found;
}

export const isCopyOfCompany = (fyo: Fyo): boolean =>
  loaded.get(fyo)?.isCopy !== false;

/** Signed as it stands, and nothing says that it ended. */
const userStands = (l: Loaded, key: string, row: UserRow): boolean =>
  !row.endedAt &&
  !l.ended.has(String(row.name)) &&
  isUserSigned(key, row) &&
  !isKeptAsEnded(sha256(String(row.secretHash ?? '')));

/** The owner's account that counts in this company, or null. */
export const ownerAccount = (
  fyo: Fyo,
  key: string | null | undefined
): UserRow | null => accountOf(fyo, key, OWNER_SIGN_IN);

/**
 * The account of this sign-in (`owner`, APC-…, CSH-…) that counts, its password
 * temporary or their own. Whether the person's own row counts is asked by
 * whoever asks this (personCredential.ts, cashierCredential.ts).
 */
export function accountOf(
  fyo: Fyo,
  key: string | null | undefined,
  signIn: string
): UserRow | null {
  const l = loaded.get(fyo);
  if (!l || !key || l.isCopy) return null;
  const all = [...l.users.values()].filter(
    (r) => r.signIn === signIn && userStands(l, key, r)
  );
  // Two can't be made. If a file has two all the same, neither counts.
  return all.length === 1 ? all[0] : null;
}

/**
 * Why an approver who signs in with a password still waits for the owner:
 * - `tap`: nobody has said yet that it is them.
 * - `peopleConfirmed`: with passkeys on, the owner's passkey has to stand
 *   behind each person.
 */
export interface Waiting {
  /**
   * `tap`: the owner's Yes to their sign-in (or a new password not chosen
   * yet); `noPassword`: they have none now (after the owner's No, or in a copy
   * of the company), so nothing can be confirmed until they get a new one;
   * `peopleConfirmed`: passkeys are on: the owner's passkey confirms them.
   */
  why: 'tap' | 'peopleConfirmed' | 'noPassword';
  /**
   * 339177b3's S4 of U3.1: the account is a passphrase the owner gave that
   * nobody has signed in with yet (a forgotten password, or "it wasn't them"),
   * so nobody "signed in with a new password" yet.
   */
  unused?: true;
  user: string;
  /** Four digits, on their screen and on the owner's page; nowhere else. */
  number: string | null;
  since: string | null;
  /** Then it ends by itself. */
  until: string | null;
}

const isConfirmed = (row: UserRow, confirms: Set<string>): boolean =>
  !row.isTemporary && !!row.confirmedAt && confirms.has(confirmKey(row));

/** What an account waits for: it has a password, so never `noPassword`. */
export type AccountWaiting = Waiting & {
  why: Exclude<Waiting['why'], 'noPassword'>;
};
function waitingBy(
  row: UserRow,
  confirms: Set<string>,
  passkeysOn: boolean,
  byPasskey: Map<string, string> = new Map()
): AccountWaiting | null {
  const isTapped = isConfirmed(row, confirms);
  if (isTapped && !passkeysOn) return null;
  // Issue 414 U3.2b: with passkeys on, the owner's passkey behind them as they
  // are now takes the place of the tap. A passphrase nobody chose counts never.
  if (
    passkeysOn &&
    !row.isTemporary &&
    byPasskey.get(accountKey(row)) === 'approver'
  )
    return null;
  const at = new Date(String(row.setAt)).getTime();
  const isRead = !Number.isNaN(at);
  return {
    why: passkeysOn ? 'peopleConfirmed' : 'tap',
    ...(row.isTemporary ? { unused: true as const } : {}),
    user: String(row.name),
    number: !passkeysOn && row.checkNumber ? String(row.checkNumber) : null,
    since: isRead ? new Date(at).toISOString() : null,
    // A time that can't be read has passed. Issue 414 U3.2b (the Lead, 29
    // Dec): with passkeys on, a password they chose waits without an end,
    // as the server refuses all they ask meanwhile; the 24 hours are for the
    // number on the screen, and a passphrase nobody has chosen from.
    until:
      isTapped || (passkeysOn && !row.isTemporary)
        ? null
        : new Date((isRead ? at : 0) + TAP_LIVES).toISOString(),
  };
}

/** Whether this approver's account waits, from memory. `loadUsers` first. */
export function waitingOf(fyo: Fyo, account: UserRow): AccountWaiting | null {
  const l = loaded.get(fyo);
  // Not read: then nobody has said anything.
  return waitingBy(
    account,
    l?.confirmed ?? new Set(),
    l?.passkeysOn ?? true,
    l?.byPasskey
  );
}
/** Nobody answered in its 24 hours: it ends, and a new passphrase is needed. */
export const isTapLate = (w: Waiting | null, now = Date.now()): boolean =>
  !!w?.until && !(Date.parse(w.until) > now);

/**
 * The same, from the file as it is now, for deciding and posting. Without one
 * account that counts they wait too: for a new one, and its tap.
 */
export async function waitingInFile(
  fyo: Fyo,
  key: string,
  signIn: string
): Promise<Waiting | null> {
  const rows = (await userRows(fyo)).filter(
    (r) => r.signIn === signIn && !r.endedAt && isUserSigned(key, r)
  );
  // 339177b3's S3-6: no password now, after a No or in a copy: no number
  // can come for it, so it isn't `tap`.
  if (rows.length !== 1)
    return {
      why: (await passkeyMode(fyo)) ? 'peopleConfirmed' : 'noPassword',
      user: '',
      number: null,
      since: null,
      until: null,
    };
  const passkeysOn = await passkeyMode(fyo);
  return waitingBy(
    rows[0],
    confirmsIn(await actsOf(fyo, [USER_CONFIRM])),
    passkeysOn,
    // As the file has it now, for deciding and posting.
    passkeysOn ? await confirmedByPasskey(fyo) : new Map<string, string>()
  );
}

/** The browsers in which this user is signed in now, the newest first. */
export function browsersOf(
  fyo: Fyo,
  key: string,
  user: string,
  now = Date.now()
): { row: BrowserRow; seenAt: number }[] {
  const l = loaded.get(fyo);
  if (!l) return [];
  return [...l.browsers.values()]
    .filter((r) => r.user === user && browserStands(l, key, r, now))
    .map((row) => ({ row, seenAt: seenAt(row, now) }))
    .sort((a, b) => b.seenAt - a.seenAt);
}

const madeTime = (row: BrowserRow) => new Date(String(row.madeAt)).getTime();
const seenAt = (row: BrowserRow, now: number) =>
  lastSeen(String(row.name), madeTime(row), now);

function browserStands(
  l: Loaded,
  key: string,
  row: BrowserRow,
  now: number
): boolean {
  return (
    !row.endedAt &&
    !l.ended.has(String(row.name)) &&
    isBrowserSigned(l, key, row) &&
    !isKeptAsEnded(String(row.tokenDigest)) &&
    // A time that can't be read compares as false: it doesn't count.
    now - seenAt(row, now) < BROWSER_LIVES
  );
}

/** Whether this browser (SIB-…) is still signed in, whoever's it is. */
export function isBrowserIn(
  fyo: Fyo,
  key: string,
  id: string,
  now = Date.now()
): boolean {
  const l = loaded.get(fyo);
  const row = l?.browsers.get(id);
  return !!l && !!row && !l.isCopy && browserStands(l, key, row, now);
}

/** Every account that counts here, the owner's too. */
export function accountsOf(
  fyo: Fyo,
  key: string | null | undefined
): UserRow[] {
  const l = loaded.get(fyo);
  if (!l) return [];
  const signIns = new Set([...l.users.values()].map((r) => String(r.signIn)));
  return [...signIns]
    .map((signIn) => accountOf(fyo, key, signIn))
    .filter((r): r is UserRow => r !== null);
}

export interface OwnerBrowser {
  /** SIB-…: what a decision names. */
  id: string;
  user: string;
  /** When the password was given, in ms. */
  signedInAt: number;
}

/**
 * The owner's browser that holds this key, if the company's own approver key
 * stands behind it and behind the owner's account. Every browser of the file is
 * compared, whichever matches.
 */
export function ownerBrowserOf(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined,
  key: string | null | undefined,
  now = Date.now()
): OwnerBrowser | null {
  if (!isOwnerBrowserShaped(bearer)) return null;
  const found = browserWith(fyo, bearer, key, now);
  return found?.signIn === OWNER_SIGN_IN ? found : null;
}

/** The same of anybody: whose sign-in it is, too. */
export interface UserBrowser extends OwnerBrowser {
  signIn: string;
}

/**
 * The browser of a viewer or a cashier that holds this key. Its shape and the
 * person's own row are asked by whoever asks this. A temporary passphrase lets
 * no browser in.
 */
export function personBrowserOf(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined,
  key: string | null | undefined,
  now = Date.now()
): UserBrowser | null {
  const found = bearer ? browserWith(fyo, bearer, key, now) : null;
  return found && found.signIn !== OWNER_SIGN_IN ? found : null;
}

/**
 * Whether a browser of this file held this key once, whatever became of it:
 * its person signs in again, where a long key would have to be made new.
 */
export function wasBrowserKey(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined
): boolean {
  const l = fyo && loaded.get(fyo);
  if (!l || !bearer) return false;
  const digest = sha256(bearer);
  return [...l.browsers.values()].some((r) => r.tokenDigest === digest);
}

function browserWith(
  fyo: Fyo | null | undefined,
  bearer: string,
  key: string | null | undefined,
  now: number
): UserBrowser | null {
  const l = fyo && loaded.get(fyo);
  if (!l || !key) return null;
  const digest = createHash('sha256').update(bearer).digest();
  let found: BrowserRow | null = null;
  for (const row of l.browsers.values()) {
    const its = Buffer.from(String(row.tokenDigest ?? ''), 'hex');
    if (its.length !== digest.length || !timingSafeEqual(its, digest)) continue;
    // Of two with one digest, the one that stands: a row added to the file
    // shuts nobody out.
    if (browserStands(l, key, row, now)) found = row;
  }
  if (!found) return null;
  const signIn = String(found.signIn);
  const account = accountOf(fyo, key, signIn);
  if (!account || account.isTemporary || found.user !== account.name)
    return null;
  return {
    id: String(found.name),
    user: String(account.name),
    signIn,
    signedInAt: madeTime(found),
  };
}
