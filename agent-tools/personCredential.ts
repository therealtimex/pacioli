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
 */
import { createHash, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';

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
}

const loaded = new WeakMap<Fyo, Entry[]>();
const loading = new WeakMap<Fyo, Promise<void>>();

const entryOf = (row: {
  name: unknown;
  credentialKind: unknown;
  fullName: unknown;
  tokenDigest: unknown;
  revokedAt: unknown;
}): Entry => ({
  id: String(row.name),
  kind: row.credentialKind === 'approver' ? 'approver' : 'viewer',
  fullName: String(row.fullName ?? ''),
  digest: Buffer.from(String(row.tokenDigest ?? ''), 'hex'),
  revoked: !!row.revokedAt,
});

/** Reads a company file's credentials once (again after the file reopens). */
export function loadPersonCredentials(fyo: Fyo): Promise<void> {
  if (loaded.has(fyo)) return Promise.resolve();
  let p = loading.get(fyo);
  if (!p) {
    p = (async () => {
      const rows = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
        fields: [
          'name',
          'credentialKind',
          'fullName',
          'tokenDigest',
          'revokedAt',
        ],
      })) as Parameters<typeof entryOf>[0][];
      loaded.set(fyo, rows.map(entryOf));
    })().finally(() => loading.delete(fyo));
    loading.set(fyo, p);
  }
  return p;
}

/** A credential made or revoked: the file's list in memory follows. */
export function notePersonCredential(
  fyo: Fyo,
  row: {
    id: string;
    kind: PersonKind;
    fullName: string;
    tokenDigest: string;
    revoked: boolean;
  }
): void {
  const list = loaded.get(fyo);
  if (!list) return; // read from the file at its first use
  const entry = entryOf({
    name: row.id,
    credentialKind: row.kind,
    fullName: row.fullName,
    tokenDigest: row.tokenDigest,
    revokedAt: row.revoked ? 'yes' : null,
  });
  const at = list.findIndex((e) => e.id === row.id);
  if (at >= 0) list[at] = entry;
  else list.push(entry);
}

/**
 * The live credential of this company file holding `bearer`, or null (not
 * of either shape, revoked, unknown, of the other kind than its shape
 * says, or the file's credentials not read yet). Every credential of the
 * file is compared, whichever matches.
 */
export function livePersonOf(
  fyo: Fyo | null | undefined,
  bearer: string | null | undefined
): PersonIdentity | null {
  const shape = personShapeOf(bearer);
  if (!fyo || !bearer || !shape) return null;
  const list = loaded.get(fyo);
  if (!list) return null;
  const digest = createHash('sha256').update(bearer).digest();
  let found: Entry | null = null;
  for (const e of list) {
    const same =
      e.digest.length === digest.length && timingSafeEqual(e.digest, digest);
    if (same && !e.revoked && e.kind === shape && !found) found = e;
  }
  return found
    ? { id: found.id, kind: found.kind, fullName: found.fullName }
    : null;
}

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
export function livePersonNames(fyo: Fyo, kind: PersonKind): string[] {
  return (loaded.get(fyo) ?? [])
    .filter((e) => !e.revoked && e.kind === kind)
    .map((e) => e.fullName);
}

/**
 * #95: when a named approver's credential was revoked (ISO), or null: not
 * revoked, `owner`, none recorded, or no such credential.
 */
export async function credentialRevokedAt(
  fyo: Fyo,
  credential: string | null
): Promise<string | null> {
  if (!credential || credential === 'owner') return null;
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: ['revokedAt'],
    filters: { name: credential },
  })) as { revokedAt?: unknown }[];
  return row?.revokedAt
    ? new Date(row.revokedAt as string).toISOString()
    : null;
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

/**
 * #95 (agent-dev's reading S3-1, lead): checked again inside the company's
 * queue, where a decide or a post runs: a sign-in revoked while the request
 * waited behind the revoke is refused (APPROVER_TOKEN_INVALID), so nothing
 * is decided or posted under it. The owner key always passes.
 */
export async function assertCredentialLive(
  fyo: Fyo,
  credential: string | null | undefined
): Promise<void> {
  const revokedAt = await credentialRevokedAt(fyo, credential ?? null);
  if (revokedAt)
    throw new AgentToolError(
      'APPROVER_TOKEN_INVALID',
      `This approver sign-in was revoked (${revokedAt}) while the request waited: nothing was decided or posted. Ask the owner for a new one.`,
      { credential, revokedAt }
    );
}
