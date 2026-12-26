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
 */
import { createHash, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { cashierRows, recordedCashierRevokes } from './cashierRow';
import { withTheQueue } from './lastRead';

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
}

const loaded = new WeakMap<Fyo, Entry[]>();

const entryOf = (row: {
  name: unknown;
  fullName: unknown;
  tokenDigest: unknown;
  revokedAt: unknown;
}): Entry => ({
  id: String(row.name),
  fullName: String(row.fullName ?? ''),
  digest: Buffer.from(String(row.tokenDigest ?? ''), 'hex'),
  revoked: !!row.revokedAt,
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
    rows.map((r) =>
      entryOf({
        ...r,
        revokedAt: r.revokedAt || revokes.has(String(r.name)),
      })
    )
  );
}

/** A cashier made or revoked: the file's list in memory follows. */
export function noteCashier(
  fyo: Fyo,
  row: { id: string; fullName: string; tokenDigest: string; revoked: boolean }
): void {
  const list = loaded.get(fyo);
  if (!list) return; // read from the file at its first use
  const entry = entryOf({
    name: row.id,
    fullName: row.fullName,
    tokenDigest: row.tokenDigest,
    revokedAt: row.revoked ? 'yes' : null,
  });
  const at = list.findIndex((e) => e.id === row.id);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
}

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
  bearer: string | null | undefined
): CashierIdentity | null {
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
  return found ? { id: found.id, fullName: found.fullName } : null;
}
