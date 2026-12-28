/**
 * Pacioli (#95, plan-95, lead core-task r93): a named approver's or a
 * viewer's own sign-in, made by the owner (the company's approver key).
 *
 * As a cashier's (#65, cashierCredential.ts), each token has a fixed shape,
 * so every surface tells it apart without reading a file:
 * - `pacioli-approver-` + 64 hex: decides, posts and drafts in the approval
 *   UI and reads what an approver reads; never the owner's routes.
 * - `pacioli-viewer-` + 64 hex: reads an allow-list of views only
 *   (VIEWER_VIEWS, approverHttp.ts).
 * A token of either shape is a live credential of one open company, or
 * refused: never "one company, so main's", never the agent tools.
 *
 * Only the SHA-256 digest is kept (ApproverCredential.tokenDigest). Each
 * company file's credentials are read once into memory (keyed by the Fyo,
 * so a reopened file is read again) and kept current by the routes that
 * make and revoke them. A lookup compares the digest with every credential
 * of the file (timingSafeEqual), whichever matches.
 *
 * Issue 365: the company file can be changed past Pacioli. So a row counts
 * only if the company's own approver key signed it as it is (signInRow.ts),
 * asked at every lookup: with another key, nobody gets in with an old one.
 * A row changed in the file while it is open isn't seen here before the file
 * is opened again; deciding and posting read it from the file (signInEnd.ts).
 *
 * Issue 414: a person's browser, signed in with a name and a password, holds a
 * key of the same shape. It counts with the person's row, read as here: whoever
 * is revoked is out in every way. Lookups ask what is kept beside the file, so
 * they run as a request of the company (`runInCompany`).
 */
import { createHash, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { withTheQueue } from './lastRead';
import { isKeptAsEnded } from './signInsBeside';
import { AgentToolError } from './errors';
import {
  accountOf,
  isKeyEndNoted,
  isTapLate,
  personBrowserOf,
  AccountWaiting,
  Waiting,
  waitingOf,
} from './signInUsers';
import {
  SignInRow,
  recordedRevokes,
  signInRows,
  signInVerifies,
} from './signInRow';

export const APPROVER_TOKEN_PREFIX = 'pacioli-approver-';
export const VIEWER_TOKEN_PREFIX = 'pacioli-viewer-';

export type PersonKind = 'approver' | 'viewer';

/** The kind a bearer's shape claims (well-formed or not), or null. */
export function personShapeOf(
  token: string | null | undefined
): PersonKind | null {
  if (typeof token !== 'string') return null;
  if (token.startsWith(APPROVER_TOKEN_PREFIX)) return 'approver';
  if (token.startsWith(VIEWER_TOKEN_PREFIX)) return 'viewer';
  return null;
}

export function personDigestHex(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface PersonIdentity {
  id: string;
  kind: PersonKind;
  fullName: string;
}

interface Entry extends PersonIdentity {
  digest: Buffer;
  revoked: boolean;
  /** As it was read: what the key has to have signed. */
  row: SignInRow;
}

const loaded = new WeakMap<Fyo, Entry[]>();

const entryOf = (row: SignInRow, isRevoked = false): Entry => ({
  id: String(row.name),
  kind: row.credentialKind === 'approver' ? 'approver' : 'viewer',
  fullName: String(row.fullName ?? ''),
  digest: Buffer.from(String(row.tokenDigest ?? ''), 'hex'),
  revoked: isRevoked || !!row.revokedAt,
  row,
});

/**
 * Reads a company file's credentials once (again after the file reopens). Then
 * only an act changes the list, never what the file says later: somebody could
 * have put a revoked one back into it.
 */
export async function loadPersonCredentials(fyo: Fyo): Promise<void> {
  if (loaded.has(fyo)) return;
  await withTheQueue(fyo, async () => {
    if (!loaded.has(fyo)) await readPersons(fyo);
  });
}

async function readPersons(fyo: Fyo): Promise<void> {
  const revokes = await recordedRevokes(fyo);
  const rows = await signInRows(fyo);
  loaded.set(
    fyo,
    rows.map((r) => entryOf(r, revokes.has(String(r.name))))
  );
}

/** A credential made, as its row is stored: the list in memory follows. */
export function notePersonCredential(fyo: Fyo, row: SignInRow): void {
  const list = loaded.get(fyo);
  if (!list) return; // read from the file at its first use
  const entry = entryOf(row);
  const at = list.findIndex((e) => e.id === entry.id);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
}

/** A credential being revoked; or not, when the write failed. */
export function noteRevoked(fyo: Fyo, id: string, revoked: boolean): void {
  const entry = loaded.get(fyo)?.find((e) => e.id === id);
  if (entry) entry.revoked = revoked;
}

/**
 * The credential of this company file holding `bearer` that nobody revoked,
 * and whether `key`, the company's own approver key, signed its row. Null: not
 * of either shape, revoked, unknown, of the other kind than its shape says, or
 * the file's credentials not read yet. Every credential of the file is
 * compared, whichever matches.
 */
export function signInOf(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined,
  key: string | null | undefined
): FoundSignIn | null {
  const found = foundSignIn(fyo, bearer, key);
  if (found?.waiting)
    throw new AgentToolError(
      'APPROVER_NOT_CONFIRMED',
      notConfirmedWords(found.waiting)
    );
  return found;
}

export interface FoundSignIn {
  person: PersonIdentity;
  isSigned: boolean;
  /** Issue 414: signed in with a password, in this browser (SIB-…). */
  browser?: string;
}

export const notConfirmedWords = ({ why }: Pick<Waiting, 'why'>): string =>
  why === 'tap'
    ? "The owner hasn't confirmed yet that this sign-in is yours: they compare the number on your screen with the one on their Home. Until then nothing opens here."
    : "Passkeys are on in this company, and the owner's passkey hasn't confirmed who approves with a password. Until then nothing opens here. A key of your own goes on, if you have one.";

/**
 * Issue 414: the same, telling also of an approver's browser that waits for the
 * owner. Only for the one answer that such a browser gets, and for telling
 * whose company it is of: every other caller asks `signInOf`, which refuses it.
 */
export function foundSignIn(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined,
  key: string | null | undefined
): (FoundSignIn & { waiting?: AccountWaiting }) | null {
  const shape = personShapeOf(bearer);
  if (!fyo || !bearer || !shape) return null;
  const list = loaded.get(fyo);
  if (!list) return null;
  const digest = createHash('sha256').update(bearer).digest();
  const hex = digest.toString('hex');
  let found: Entry | null = null;
  let isSigned = false;
  for (const e of list) {
    const same =
      e.digest.length === digest.length && timingSafeEqual(e.digest, digest);
    if (!same || e.revoked || e.kind !== shape || isSigned) continue;
    // Issue 414: the owner ended this key; an older file doesn't bring it back.
    if (isKeptAsEnded(hex) || isKeyEndNoted(fyo, e.id)) continue;
    // Of two with one digest, the one the owner made: nobody can shut a
    // person out by adding a row like theirs.
    const signed = !!key && signInVerifies(key, e.row);
    if (!found || signed) [found, isSigned] = [e, signed];
  }
  const browser = found ? null : personBrowserOf(fyo, bearer, key);
  if (browser) {
    const id = browser.signIn;
    found =
      list.find((e) => e.id === id && !e.revoked && e.kind === shape) ?? null;
    isSigned = !!found && !!key && signInVerifies(key, found.row);
  }
  // A viewer waits for nobody; the kind is the person's own signed row's.
  const account =
    browser && isSigned && found?.kind === 'approver'
      ? accountOf(fyo, key, browser.signIn)
      : null;
  const waiting = account && waitingOf(fyo, account);
  if (isTapLate(waiting)) return null;
  return found
    ? {
        person: { id: found.id, kind: found.kind, fullName: found.fullName },
        isSigned,
        ...(browser ? { browser: browser.id } : {}),
        ...(waiting ? { waiting } : {}),
      }
    : null;
}

/** For whoever holds a sign-in that the owner's key didn't sign. */
export const SIGN_IN_UNVERIFIED_WORDS =
  "This sign-in doesn't count any more: the owner's key hasn't signed it. That is so for one made before version 0.4.55, after the owner's key was replaced, or after the company file was changed. Nothing was read or decided. Ask the owner for a new sign-in.";

/**
 * Whether this company file has a live named approver or viewer, from the
 * credentials read into memory (`loadPersonCredentials` first). With one,
 * the agent tools need the agent's token on loopback too, as with a live
 * cashier (#65, lead r77): another person works on this machine.
 */
export function companyHasLivePersons(fyo: Fyo): boolean {
  return (loaded.get(fyo) ?? []).some((e) => !e.revoked);
}

/** Issue 359: the digest that lets `id` in, as read into memory; or null. */
export function loadedDigestOf(fyo: Fyo, id: string): string | null {
  return loadedSignInOf(fyo, id)?.digest ?? null;
}

/** Issue 359: the same, and whether it was read as revoked; or null. */
export function loadedSignInOf(
  fyo: Fyo,
  id: string
): { digest: string; revoked: boolean } | null {
  const entry = loaded.get(fyo)?.find((e) => e.id === id);
  return entry
    ? { digest: entry.digest.toString('hex'), revoked: entry.revoked }
    : null;
}

/** The live approvers' names (for the one-name-per-person rule). */
export function livePersonNames(
  fyo: Fyo,
  kind: PersonKind,
  /** Issue 365: not this one, which ends as a new one is made. */
  without?: string
): string[] {
  return livePersons(fyo, kind, without).map((p) => p.fullName);
}

/** Those that nobody revoked and whose row today's key signed. */
export const signedPersons = (
  fyo: Fyo,
  key: string | null | undefined
): PersonIdentity[] =>
  (loaded.get(fyo) ?? [])
    .filter((e) => !e.revoked && !!key && signInVerifies(key, e.row))
    .map(({ id, kind, fullName }) => ({ id, kind, fullName }));

/** The same, each with its id. */
export function livePersons(
  fyo: Fyo,
  kind: PersonKind,
  without?: string
): { id: string; fullName: string }[] {
  return (loaded.get(fyo) ?? []).filter(
    (e) => !e.revoked && e.kind === kind && e.id !== without
  );
}

/**
 * #95 r94 (Product/UX S4 3, contract-r94-r139-95 A): a named approver's
 * sign-in by its id: the name on it (kept after a revoke) and when it was
 * revoked. Null for `owner`, none, or no such sign-in. One read gives both
 * (agent-dev's reread S4: no second read for the name).
 */
export async function credentialRecordOf(
  fyo: Fyo,
  credential: string | null
): Promise<{ fullName: string | null; revokedAt: string | null } | null> {
  if (!credential || credential === 'owner') return null;
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: ['fullName', 'revokedAt'],
    filters: { name: credential },
  })) as { fullName?: unknown; revokedAt?: unknown }[];
  if (!row) return null;
  return {
    fullName: row.fullName ? String(row.fullName) : null,
    revokedAt: row.revokedAt
      ? new Date(row.revokedAt as string).toISOString()
      : null,
  };
}

/** #95 r94: the name on a named approver's sign-in, or null (see above). */
export async function credentialNameOf(
  fyo: Fyo,
  credential: string | null
): Promise<string | null> {
  return (await credentialRecordOf(fyo, credential))?.fullName ?? null;
}
