/**
 * Issue 414 U3.2b (core-dev's D4): a change that hands out a passphrase or a
 * long key makes it when the owner's device is asked, not when it is done.
 * The statement the passkey signs holds only the SHA-256 of what the company
 * file will keep of it (the passphrase's slow hash, or the key's digest): so
 * the device signed for that very secret, and nobody can work the secret out
 * of the statement. The secret itself stays here, in this process's memory,
 * until the finished change's own answer hands it to the device that signed,
 * once. A restart, a discard or a day forgets it, and the change can't be
 * finished any more: it is asked for again.
 */
import type { Fyo } from 'fyo';
import { sha256 } from './passkeyCheck';
import type { AsAsked } from './passkeyChanges';

export interface KeptSecret {
  /** What the answer hands out once: the passphrase, or the key. */
  secret: string;
  /** What the company file keeps of it. */
  stored: string;
  /** The row it was made for, if it is part of the hash (a passphrase). */
  row?: string;
  /** The SHA-256 of the key it was hashed with (a passphrase). */
  keyed?: string;
}

/** The three requests that hand a secret out (passkeyChanges' UNTRIED). */
export const KEY_ROUTE = /^\/api\/approvals\/credentials\/*$/;
const PASSPHRASE_ROUTE = /^\/api\/users(\/[^/]+\/passphrase)?\/*$/;
export const handsOut = ({ method, path }: AsAsked) =>
  method === 'POST' && (KEY_ROUTE.test(path) || PASSPHRASE_ROUTE.test(path));

/**
 * How the server makes one (server/secretsAhead.ts, set as its device routes
 * are registered). Without it such a change is refused: never the old way,
 * where the device signed nothing of what is handed out.
 */
type Make = (asked: AsAsked, fyo: Fyo) => Promise<KeptSecret>;
let maker: Make | null = null;
export function makeSecretsWith(make: Make): void {
  maker = make;
}
export function madeAhead(asked: AsAsked, fyo: Fyo): Promise<KeptSecret> {
  if (!maker)
    throw new Error('Nothing makes secrets ahead: server/secretsAhead.ts');
  return maker(asked, fyo);
}

/** What the statement says of it. */
export const signedDigest = (k: KeptSecret) => sha256(k.stored).toString('hex');

/**
 * Each change's, by the digest its statement signed; by company, as change
 * names are counted in each company file (CHG-000001 in two of them).
 */
type Kept = Map<string, { until: number; by: Map<string, KeptSecret> }>;
const keptBy = new WeakMap<Fyo, Kept>();
const keptOf = (fyo: Fyo): Kept => {
  const mine = keptBy.get(fyo) ?? (new Map() as Kept);
  keptBy.set(fyo, mine);
  return mine;
};
/** Ceremonies begun again for the same change: only the last few count. */
const AT_MOST = 3;

export function keep(
  fyo: Fyo,
  change: string,
  k: KeptSecret,
  until: number
): void {
  const kept = keptOf(fyo);
  const mine = kept.get(change) ?? { until, by: new Map() };
  mine.by.set(signedDigest(k), k);
  for (const old of mine.by.keys()) {
    if (mine.by.size <= AT_MOST) break;
    mine.by.delete(old);
  }
  kept.set(change, { ...mine, until });
}

export function keptFor(
  fyo: Fyo,
  change: string,
  digest: unknown,
  now: number
): KeptSecret | null {
  const kept = keptOf(fyo);
  const mine = kept.get(change);
  if (mine && !(now < mine.until)) kept.delete(change);
  if (!mine || !(now < mine.until) || typeof digest !== 'string') return null;
  return mine.by.get(digest) ?? null;
}

/** Done, discarded or ended: forgotten. */
export function forget(fyo: Fyo, change: string): void {
  keptOf(fyo).delete(change);
}
