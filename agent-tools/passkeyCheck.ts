/**
 * Issue 360, part 1: whether a passkey on a person's own device signed
 * exactly this statement. Nothing asks it yet.
 *
 * A statement (passkeyStatements.ts) is what the person agrees to. The
 * browser is given a challenge made of 32 random bytes and the statement's
 * SHA-256, and the device signs that challenge together with the page's
 * origin and name. So the check needs the public key, the stored random bytes
 * and the statement rebuilt from the company file, and no secret.
 *
 * Only `node:crypto`: no package. WebAuthn Level 2, sections 6.1, 7.1, 7.2.
 */
import {
  createHash,
  createPublicKey,
  KeyObject,
  timingSafeEqual,
  verify,
} from 'crypto';
import { canonical } from './store';

/** COSE numbers: ES256, EdDSA (Ed25519), RS256. */
export const PASSKEY_ALGORITHMS = [-7, -8, -257] as const;
export type PasskeyAlgorithm = typeof PASSKEY_ALGORITHMS[number];

const RANDOM_BYTES = 32;
const MIN_RSA_BITS = 2048;

/** What the browser hands over, each part base64url without padding. */
export interface PasskeyAssertion {
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
}

export interface PasskeyKey {
  credentialId: string;
  /** SubjectPublicKeyInfo (DER), base64url. */
  publicKey: string;
  algorithm: number;
}

/** Why an assertion doesn't count; the words are the caller's. */
export type PasskeyRefusal =
  /** Not in the form a browser gives. */
  | 'MALFORMED'
  /** Signed with another passkey. */
  | 'OTHER_PASSKEY'
  /** The stored key isn't one that can be checked. */
  | 'BAD_KEY'
  /** Made for something else: another act, another challenge. */
  | 'OTHER_STATEMENT'
  | 'OTHER_ORIGIN'
  | 'OTHER_NAME'
  /** The device didn't check who was holding it. */
  | 'NOT_VERIFIED_BY_DEVICE'
  /** The passkey can be copied to other devices, and here it may not. */
  | 'NOT_DEVICE_BOUND'
  | 'BAD_SIGNATURE';

export type PasskeyResult =
  | {
      ok: true;
      signCount: number;
      /** It may be kept on, and is kept on, more than one device. */
      backupEligible: boolean;
      backupState: boolean;
    }
  | { ok: false; why: PasskeyRefusal };

const no = (why: PasskeyRefusal): PasskeyResult => ({ ok: false, why });

export const sha256 = (data: Buffer | string) =>
  createHash('sha256').update(data).digest();

/** The bytes, or null unless `text` is exactly how they are written. */
export function fromBase64url(text: unknown): Buffer | null {
  if (typeof text !== 'string') return null;
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : null;
}

export const statementHash = (statement: object) =>
  sha256(canonical(statement));

/** The challenge for the browser: the stored random bytes, then the hash. */
export function challengeFor(random: Buffer, statement: object): Buffer {
  if (random.length !== RANDOM_BYTES)
    throw new Error(`a challenge has ${RANDOM_BYTES} random bytes`);
  return Buffer.concat([random, statementHash(statement)]);
}

export const same = (a: Buffer, b: Buffer) =>
  a.length === b.length && timingSafeEqual(a, b);

interface AuthenticatorData {
  rpIdHash: Buffer;
  userPresent: boolean;
  userVerified: boolean;
  backupEligible: boolean;
  backupState: boolean;
  signCount: number;
}

/** Section 6.1: 32 bytes of the name's hash, the flags, the count, the rest. */
export function readAuthenticatorData(data: Buffer): AuthenticatorData | null {
  if (data.length < 37) return null;
  const flags = data[32];
  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const [hasKey, hasExtensions] = [has(6), has(7)];
  // Whatever follows is announced by a flag.
  if (data.length > 37 !== (hasKey || hasExtensions)) return null;
  const [backupEligible, backupState] = [has(3), has(4)];
  if (backupState && !backupEligible) return null;
  return {
    rpIdHash: data.subarray(0, 32),
    userPresent: has(0),
    userVerified: has(2),
    backupEligible,
    backupState,
    signCount: data.readUInt32BE(33),
  };
}

interface ClientData {
  type: string;
  challenge: string;
  origin: string;
}

export function readClientData(data: Buffer): ClientData | null {
  try {
    const c = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(data)
    ) as Record<string, unknown> | null;
    if (!c || typeof c !== 'object') return null;
    const { type, challenge, origin, crossOrigin, topOrigin } = c;
    // Never from a page inside another page.
    if (crossOrigin === true || topOrigin !== undefined) return null;
    return typeof type === 'string' &&
      typeof challenge === 'string' &&
      typeof origin === 'string'
      ? { type, challenge, origin }
      : null;
  } catch {
    return null;
  }
}

/** The key, or null unless it is of the kind its algorithm says. */
export function readPublicKey(
  publicKey: string,
  algorithm: number
): KeyObject | null {
  const der = fromBase64url(publicKey);
  if (!der) return null;
  let key: KeyObject;
  try {
    key = createPublicKey({ key: der, format: 'der', type: 'spki' });
  } catch {
    return null;
  }
  const { namedCurve, modulusLength } = key.asymmetricKeyDetails ?? {};
  const fits =
    algorithm === -7
      ? key.asymmetricKeyType === 'ec' && namedCurve === 'prime256v1'
      : algorithm === -8
      ? key.asymmetricKeyType === 'ed25519'
      : algorithm === -257
      ? key.asymmetricKeyType === 'rsa' && (modulusLength ?? 0) >= MIN_RSA_BITS
      : false;
  return fits ? key : null;
}

export interface Expected {
  key: PasskeyKey;
  /** The stored random bytes of the challenge. */
  random: Buffer;
  statement: object;
  /** Exactly as the browser says it: `https://books.example`. */
  origin: string;
  /** The passkeys' name, a domain: `books.example`. */
  rpId: string;
  deviceBound?: boolean;
}

/** Whether `assertion` is the passkey's signature on this statement. */
export function checkAssertion(
  assertion: PasskeyAssertion,
  expected: Expected
): PasskeyResult {
  const { key } = expected;
  if (assertion.credentialId !== key.credentialId) return no('OTHER_PASSKEY');
  const data = fromBase64url(assertion.authenticatorData);
  const client = fromBase64url(assertion.clientDataJSON);
  const signature = fromBase64url(assertion.signature);
  const authenticator = data && readAuthenticatorData(data);
  const page = client && readClientData(client);
  if (!data || !client || !signature || !authenticator || !page)
    return no('MALFORMED');
  const publicKey = readPublicKey(key.publicKey, key.algorithm);
  if (!publicKey) return no('BAD_KEY');
  // Only the answer to a registration has a key in it.
  if (data[32] & 64) return no('MALFORMED');

  const challenge = fromBase64url(page.challenge);
  if (
    page.type !== 'webauthn.get' ||
    !challenge ||
    !same(challenge, challengeFor(expected.random, expected.statement))
  )
    return no('OTHER_STATEMENT');
  if (page.origin !== expected.origin) return no('OTHER_ORIGIN');
  if (!same(authenticator.rpIdHash, sha256(expected.rpId)))
    return no('OTHER_NAME');
  if (!authenticator.userPresent || !authenticator.userVerified)
    return no('NOT_VERIFIED_BY_DEVICE');
  if (expected.deviceBound && authenticator.backupEligible)
    return no('NOT_DEVICE_BOUND');

  let holds = false;
  try {
    holds = verify(
      key.algorithm === -8 ? null : 'sha256',
      Buffer.concat([data, sha256(client)]),
      publicKey,
      signature
    );
  } catch {
    // A signature that can't be read is none.
  }
  if (!holds) return no('BAD_SIGNATURE');
  const { signCount, backupEligible, backupState } = authenticator;
  return { ok: true, signCount, backupEligible, backupState };
}

/** A page of the passkeys' name: that domain itself, or one below it. */
function pageOf(origin: string, rpId: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    return (
      (protocol === 'https:' || hostname === 'localhost') &&
      (hostname === rpId || hostname.endsWith(`.${rpId}`))
    );
  } catch {
    return false;
  }
}

/**
 * The same for a signature from the company file, long after. The random
 * bytes are used up by then and the address may be another one, so both are
 * taken from what was signed. That it was asked for then, and only once, was
 * checked when it came in.
 */
export function checkStoredAssertion(
  assertion: unknown,
  { key, statement, rpId }: Pick<Expected, 'key' | 'statement' | 'rpId'>
): PasskeyResult {
  const a = (assertion ?? {}) as PasskeyAssertion;
  const client = fromBase64url(a.clientDataJSON);
  const page = client && readClientData(client);
  const challenge = page && fromBase64url(page.challenge);
  if (!page || !challenge) return no('MALFORMED');
  if (challenge.length !== 2 * RANDOM_BYTES) return no('OTHER_STATEMENT');
  if (!pageOf(page.origin, rpId)) return no('OTHER_ORIGIN');
  return checkAssertion(a, {
    key,
    statement,
    rpId,
    origin: page.origin,
    random: challenge.subarray(0, RANDOM_BYTES),
  });
}

/**
 * A passkey that counts its signatures has to count up; one that doesn't
 * says 0 each time (most that are kept on several devices). A count that
 * stands still or goes back means that there are two of it.
 */
export const countsUp = (before: number, now: number) =>
  before === 0 && now === 0 ? true : now > before;
