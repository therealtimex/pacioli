/**
 * Pacioli (#65, plan-65, lead tools-task r75/r76): a cashier's draft-only
 * sign-in for the till.
 *
 * A cashier's token has a fixed shape, `pacioli-cashier-` + 64 hex
 * characters, so every surface can tell it apart without reading any file:
 * a token of that shape is either a live cashier of the request's company,
 * or refused (plan-65 findings A and B). It never falls into "one company,
 * so main's", and never reaches the agent tools.
 *
 * Only the SHA-256 digest is kept (TillCashier.tokenDigest). Each company
 * file's cashiers are read once into memory (`loadCashiers`, keyed by the
 * Fyo, so a reopened file is read again) and kept current by the routes
 * that make and revoke them (`noteCashier`). A lookup compares the digest
 * with every cashier of the file (timingSafeEqual), whichever matches.
 *
 * Issue 398: a revoke that the owner's acts record counts, whatever the row
 * says. A change to the file is seen when the file is opened again.
 *
 * Issue 414: a cashier's browser, signed in with a name and a password, holds a
 * key of the same shape. For it the cashier's row has to be signed by today's
 * key, as the list here has it. An old sign-in without a signature still opens
 * the till with its own key. Lookups run as a request of the company.
 */
import { createHash, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import {
  StoredCashier,
  cashierRows,
  cashierSigning,
  recordedCashierRevokes,
} from './cashierRow';
import { withTheQueue } from './lastRead';
import { isKeptAsEnded } from './signInsBeside';
import { personBrowserOf } from './signInUsers';

export const CASHIER_TOKEN_PREFIX = 'pacioli-cashier-';

/** A bearer of the cashier shape: anything with the prefix, well-formed or not. */
export function isCashierShaped(token: string | null | undefined): boolean {
  return typeof token === 'string' && token.startsWith(CASHIER_TOKEN_PREFIX);
}

export function cashierDigestHex(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface CashierIdentity {
  id: string;
  fullName: string;
}

interface Entry extends CashierIdentity {
  digest: Buffer;
  revoked: boolean;
  /** As it was read or written: what the key has to have signed. */
  row: StoredCashier;
}

const loaded = new WeakMap<Fyo, Entry[]>();

const entryOf = (row: StoredCashier, isRevoked = false): Entry => ({
  id: String(row.name),
  fullName: String(row.fullName ?? ''),
  digest: Buffer.from(String(row.tokenDigest ?? ''), 'hex'),
  revoked: isRevoked || !!row.revokedAt,
  row,
});

/**
 * Reads a company file's cashiers once (again after the file reopens). Then
 * only an act changes the list, never what the file says later: somebody could
 * have put a revoked one back into it.
 */
export async function loadCashiers(fyo: Fyo): Promise<void> {
  if (loaded.has(fyo)) return;
  await withTheQueue(fyo, async () => {
    if (!loaded.has(fyo)) await readCashiers(fyo);
  });
}

async function readCashiers(fyo: Fyo): Promise<void> {
  const revokes = await recordedCashierRevokes(fyo);
  const rows = await cashierRows(fyo);
  loaded.set(
    fyo,
    rows.map((r) => entryOf(r, revokes.has(String(r.name))))
  );
}

/** A cashier made or changed, as the row is stored: the list follows. */
export function noteCashier(fyo: Fyo, row: StoredCashier): void {
  const list = loaded.get(fyo);
  if (!list) return; // read from the file at its first use
  const entry = entryOf(row);
  const at = list.findIndex((e) => e.id === entry.id);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
}

/** A cashier being revoked; or not, when the write failed. */
export function noteCashierRevoked(
  fyo: Fyo,
  id: string,
  revoked: boolean
): void {
  const entry = loaded.get(fyo)?.find((e) => e.id === id);
  if (entry) entry.revoked = revoked;
}

/** The live cashiers, each with whether today's key signed their row. */
export function liveCashiers(
  fyo: Fyo,
  key: string | null | undefined
): (CashierIdentity & { isSigned: boolean })[] {
  return (loaded.get(fyo) ?? [])
    .filter((e) => !e.revoked)
    .map((e) => ({
      id: e.id,
      fullName: e.fullName,
      isSigned: isSignedRow(e.row, key),
    }));
}
const isSignedRow = (row: StoredCashier, key: string | null | undefined) =>
  !!key && cashierSigning({ token: key, id: '' }, row) === 'signed';

/**
 * #65 (lead r77): whether this company file has a live cashier, from the
 * cashiers read into memory (`loadCashiers` first). With one, the agent
 * tools need the agent's token on loopback too.
 */
export function companyHasLiveCashiers(fyo: Fyo): boolean {
  return (loaded.get(fyo) ?? []).some((e) => !e.revoked);
}

/**
 * The live cashier of this company file holding `bearer`, or null (not of
 * the shape, revoked, unknown, or the file's cashiers not read yet). Every
 * cashier of the file is compared, whichever matches.
 */
export function liveCashierOf(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined,
  /** The company's own approver key: a browser counts only with it. */
  key?: string | null
): (CashierIdentity & { browser?: string }) | null {
  if (!fyo || !bearer || !isCashierShaped(bearer)) return null;
  const list = loaded.get(fyo);
  if (!list) return null;
  const digest = createHash('sha256').update(bearer).digest();
  let found: Entry | null = null;
  for (const e of list) {
    const same =
      e.digest.length === digest.length && timingSafeEqual(e.digest, digest);
    if (same && !e.revoked && !found) found = e;
  }
  // The owner ended this key; an older company file doesn't bring it back.
  if (found && isKeptAsEnded(digest.toString('hex'))) found = null;
  const browser = found ? null : personBrowserOf(fyo, bearer, key);
  if (browser)
    found =
      list.find(
        (e) => e.id === browser.signIn && !e.revoked && isSignedRow(e.row, key)
      ) ?? null;
  return found
    ? {
        id: found.id,
        fullName: found.fullName,
        ...(browser ? { browser: browser.id } : {}),
      }
    : null;
}
