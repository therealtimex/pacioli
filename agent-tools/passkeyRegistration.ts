/**
 * Issue 360, part 3: a passkey that a person's device just made (WebAuthn,
 * section 7.1). Nothing is asked about the device's maker: the attestation
 * is not requested, and not read. The key is taken from the device's own
 * data, never from what the page says about it.
 *
 * A registration alone lets nobody in. What makes the passkey count is the
 * signature beside it (passkeyChain.ts).
 */
import { createPublicKey } from 'crypto';
import {
  challengeFor,
  Expected,
  fromBase64url,
  PasskeyKey,
  PasskeyRefusal,
  readAuthenticatorData,
  readClientData,
  readPublicKey,
  same,
  sha256,
} from './passkeyCheck';

/** What the browser hands over, each part base64url without padding. */
export interface PasskeyRegistration {
  credentialId: string;
  /** From `getAuthenticatorData()`. */
  authenticatorData: string;
  clientDataJSON: string;
}

export type RegistrationResult =
  | {
      ok: true;
      key: PasskeyKey;
      signCount: number;
      backupEligible: boolean;
      backupState: boolean;
    }
  | { ok: false; why: PasskeyRefusal };

const no = (why: PasskeyRefusal): RegistrationResult => ({ ok: false, why });
/** The longest id that section 4 allows. */
const MAX_ID_BYTES = 1023;

type Cose = Map<number, number | Buffer>;

/**
 * The public key at the start of `data`, as RFC 9052 writes it: one map of
 * small whole numbers to a whole number or to bytes. This reads that much of
 * CBOR and nothing else, so anything unusual is refused.
 */
function readCoseKey(data: Buffer): Cose | null {
  let at = 0;
  const head = (): [number, number] | null => {
    if (at >= data.length) return null;
    const [major, info] = [data[at] >> 5, data[at] & 31];
    at++;
    if (info < 24) return [major, info];
    const size = { 24: 1, 25: 2 }[info];
    if (!size || at + size > data.length) return null;
    const n = data.readUIntBE(at, size);
    at += size;
    return [major, n];
  };
  const whole = ([major, n]: [number, number]) =>
    major === 0 ? n : major === 1 ? -1 - n : null;

  const map = head();
  if (!map || map[0] !== 5 || map[1] > 8) return null;
  const out: Cose = new Map();
  for (let i = 0; i < map[1]; i++) {
    const k = head();
    const label = k && whole(k);
    const v = head();
    if (label === null || !v || out.has(label)) return null;
    if (v[0] === 2) {
      if (at + v[1] > data.length) return null;
      out.set(label, data.subarray(at, (at += v[1])));
    } else {
      const n = whole(v);
      if (n === null) return null;
      out.set(label, n);
    }
  }
  return out;
}

/** The key as it is stored (SubjectPublicKeyInfo), or null. */
function publicKeyOf(cose: Cose): Omit<PasskeyKey, 'credentialId'> | null {
  const text = (label: number) => {
    const v = cose.get(label);
    return Buffer.isBuffer(v) ? v.toString('base64url') : '';
  };
  const [kind, algorithm, curve] = [1, 3, -1].map((l) => cose.get(l));
  const jwk =
    kind === 2 && algorithm === -7 && curve === 1
      ? { kty: 'EC', crv: 'P-256', x: text(-2), y: text(-3) }
      : kind === 1 && algorithm === -8 && curve === 6
      ? { kty: 'OKP', crv: 'Ed25519', x: text(-2) }
      : kind === 3 && algorithm === -257
      ? { kty: 'RSA', n: text(-1), e: text(-2) }
      : null;
  if (!jwk) return null;
  try {
    const publicKey = createPublicKey({ key: jwk, format: 'jwk' })
      .export({ format: 'der', type: 'spki' })
      .toString('base64url');
    return readPublicKey(publicKey, algorithm as number)
      ? { publicKey, algorithm: algorithm as number }
      : null;
  } catch {
    return null;
  }
}

/** Whether this passkey was made now, for this statement and on our page. */
export function checkRegistration(
  made: PasskeyRegistration,
  expected: Omit<Expected, 'key'>
): RegistrationResult {
  const data = fromBase64url(made.authenticatorData);
  const client = fromBase64url(made.clientDataJSON);
  const device = data && readAuthenticatorData(data);
  const page = client && readClientData(client);
  if (!data || !device || !page) return no('MALFORMED');
  const challenge = fromBase64url(page.challenge);
  if (
    page.type !== 'webauthn.create' ||
    !challenge ||
    !same(challenge, challengeFor(expected.random, expected.statement))
  )
    return no('OTHER_STATEMENT');
  if (page.origin !== expected.origin) return no('OTHER_ORIGIN');
  if (!same(device.rpIdHash, sha256(expected.rpId))) return no('OTHER_NAME');
  if (!device.userPresent || !device.userVerified)
    return no('NOT_VERIFIED_BY_DEVICE');
  if (expected.deviceBound && device.backupEligible)
    return no('NOT_DEVICE_BOUND');

  // Section 6.5.1: the maker's id (16 bytes), the length and the id, the key.
  if (!(data[32] & 64) || data.length < 55) return no('MALFORMED');
  const length = data.readUInt16BE(53);
  const id = data.subarray(55, 55 + length);
  if (
    !length ||
    length > MAX_ID_BYTES ||
    id.length !== length ||
    id.toString('base64url') !== made.credentialId
  )
    return no('MALFORMED');
  const cose = readCoseKey(data.subarray(55 + length));
  const key = cose && publicKeyOf(cose);
  if (!key) return no('BAD_KEY');
  return {
    ok: true,
    key: { credentialId: made.credentialId, ...key },
    signCount: device.signCount,
    backupEligible: device.backupEligible,
    backupState: device.backupState,
  };
}
