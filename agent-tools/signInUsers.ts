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
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { companyCopy } from './companyCopy';
import { withTheQueue } from './lastRead';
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
export const browserSignature = (key: string, row: BrowserRow): string =>
  rowSignature(key, 'sign-in-browser-1', BROWSER_FIELDS, row);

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

/** What the acts say ended, and of it what the owner ended (`lapsing`). */
async function recordedEnds(
  fyo: Fyo
): Promise<{ ended: Set<string>; lapsing: Set<string> }> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'detail'],
    filters: { action: ['in', ENDING_ACTS] },
  })) as { action: string; detail: unknown }[];
  const ended = new Set<string>();
  const lapsing = new Set<string>();
  for (const { action, detail } of acts)
    try {
      const its = JSON.parse(String(detail)) as {
        ended?: unknown;
        isOwnSignOut?: unknown;
        signedOut?: unknown;
      };
      // Signed out before the account was made anew: ended already.
      if (Array.isArray(its.signedOut))
        for (const id of its.signedOut) lapsing.add(String(id));
      if (!Array.isArray(its.ended)) continue;
      for (const id of its.ended) {
        ended.add(String(id));
        // Neither the person's own sign-out nor their own new password; nor a
        // forgotten one, for which the owner gave a new passphrase.
        if (!KEEPS_APPROVED.has(action) && its.isOwnSignOut !== true)
          lapsing.add(String(id));
      }
    } catch {
      // Damaged: the row itself, or the list beside the file, says it.
    }
  return { ended, lapsing };
}

interface Loaded {
  users: Map<string, UserRow>;
  browsers: Map<string, BrowserRow>;
  ended: Set<string>;
  lapsing: Set<string>;
  isCopy: boolean;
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
        isCopy: true,
      });
    });
  const state = await companyCopy(fyo);
  loaded.get(fyo)!.isCopy = !!state.mark || !!state.undecided;
}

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
      sameSignature(browserSignature(key, row), row.signature)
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
    sameSignature(browserSignature(key, row), row.signature) &&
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
