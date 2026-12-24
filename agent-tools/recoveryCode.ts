/**
 * Issue 360, part 1: the recovery code, for an owner who lost every passkey.
 * It registers a new passkey and confirms nothing else. Nothing asks it yet.
 *
 * A code is 128 random bits. A signing key (Ed25519) is made from it, and
 * the company file has only that key's public half. So the signature that
 * registers a passkey with the code can be checked for good, and whoever
 * reads the file learns neither the code nor the key.
 *
 * The code and the key are never written, logged or answered, but for the
 * one time that the code is shown on the person's device.
 */
import {
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  KeyObject,
  randomBytes,
  sign,
  verify,
} from 'crypto';
import { fromBase64url, readPublicKey, sha256 } from './passkeyCheck';
import { canonical } from './store';

const CODE_BYTES = 16;
const LABEL = 'pacioli recovery code 1';
/** PKCS #8 around an Ed25519 seed (RFC 8410, section 7). */
const SEED_WRAPPER = Buffer.from('302e020100300506032b657004220420', 'hex');
/** Crockford's: no I, L, O or U, which are misread on paper. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 128 bits and 2 bits of a check, in groups of five and a last one. */
const LENGTH = 26;

const checkBits = (code: Buffer) => sha256(code)[0] >> 6;

/** As it is shown: "7ZKQ4-9M2XA-…", 26 letters and digits. */
export function writeCode(code: Buffer): string {
  if (code.length !== CODE_BYTES)
    throw new Error(`a recovery code has ${CODE_BYTES} bytes`);
  let bits =
    (BigInt(`0x${code.toString('hex')}`) << 2n) | BigInt(checkBits(code));
  let text = '';
  for (let i = 0; i < LENGTH; i++) {
    text = LETTERS[Number(bits & 31n)] + text;
    bits >>= 5n;
  }
  return text.replace(/.{5}(?=.)/g, '$&-');
}

/** What somebody typed, or null when it can't be a code. */
export function readCode(typed: unknown): Buffer | null {
  if (typeof typed !== 'string' || typed.length > 100) return null;
  const text = typed
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (text.length !== LENGTH) return null;
  let bits = 0n;
  for (const c of text) {
    const at = LETTERS.indexOf(c);
    if (at < 0) return null;
    bits = (bits << 5n) | BigInt(at);
  }
  const hex = (bits >> 2n).toString(16).padStart(CODE_BYTES * 2, '0');
  const code = Buffer.from(hex, 'hex');
  return Number(bits & 3n) === checkBits(code) ? code : null;
}

export const newCode = () => randomBytes(CODE_BYTES);

/** The same code gives another key in a company with another chain. */
function keyOf(code: Buffer, chain: string): KeyObject {
  const seed = Buffer.from(hkdfSync('sha256', code, chain, LABEL, 32));
  return createPrivateKey({
    key: Buffer.concat([SEED_WRAPPER, seed]),
    format: 'der',
    type: 'pkcs8',
  });
}

/** What the company file keeps of a code (SubjectPublicKeyInfo, base64url). */
export const recoveryPublicKey = (code: Buffer, chain: string): string =>
  createPublicKey(keyOf(code, chain))
    .export({ format: 'der', type: 'spki' })
    .toString('base64url');

export const signWithCode = (
  code: Buffer,
  chain: string,
  statement: object
): string =>
  sign(null, Buffer.from(canonical(statement)), keyOf(code, chain)).toString(
    'base64url'
  );

/** Whether the code with this public key signed exactly this statement. */
export function codeSigned(
  publicKey: string,
  statement: object,
  signature: unknown
): boolean {
  const key = readPublicKey(publicKey, -8);
  const bytes = fromBase64url(signature);
  return (
    !!key &&
    bytes?.length === 64 &&
    verify(null, Buffer.from(canonical(statement)), key, bytes)
  );
}
