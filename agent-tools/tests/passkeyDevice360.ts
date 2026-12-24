/**
 * Issue 360: a person's device and browser, played in a test: makes a key,
 * and signs as WebAuthn says. All names are made up.
 */
import {
  createPublicKey,
  generateKeyPairSync,
  KeyObject,
  randomBytes,
  sign,
} from 'crypto';
import { PasskeyAssertion, PasskeyKey, sha256 } from '../passkeyCheck';
import { PasskeyRegistration } from '../passkeyRegistration';

const pairs = {
  [-7]: () => generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  [-8]: () => generateKeyPairSync('ed25519'),
  [-257]: () => generateKeyPairSync('rsa', { modulusLength: 2048 }),
};

export interface Signing {
  challenge: Buffer;
  origin?: string;
  rpId?: string;
  type?: string;
  /** Present and verified, when nothing else is said. */
  flags?: number;
  signCount?: number;
  client?: Record<string, unknown>;
  /** After the 37 bytes that every device gives. */
  more?: Buffer;
}

export const ORIGIN = 'https://books.example';
export const RP_ID = 'books.example';
export const PRESENT = 1;
export const VERIFIED = 4;
export const HAS_KEY = 64;

/** CBOR, as far as a key needs it. */
const head = (major: number, n: number) =>
  Buffer.from(
    n < 24
      ? [(major << 5) | n]
      : n < 256
      ? [(major << 5) | 24, n]
      : [(major << 5) | 25, n >> 8, n & 255]
  );
export const cbor = (v: number | Buffer) =>
  Buffer.isBuffer(v)
    ? Buffer.concat([head(2, v.length), v])
    : v < 0
    ? head(1, -1 - v)
    : head(0, v);
export const cborMap = (pairs: [number, number | Buffer][]) =>
  Buffer.concat([
    head(5, pairs.length),
    ...pairs.map(([k, v]) => Buffer.concat([cbor(k), cbor(v)])),
  ]);

export class Device {
  readonly key: PasskeyKey;
  private readonly secret: KeyObject;
  constructor(readonly algorithm: -7 | -8 | -257 = -7) {
    const pair = pairs[algorithm]();
    this.secret = pair.privateKey;
    this.key = {
      credentialId: randomBytes(16).toString('base64url'),
      publicKey: pair.publicKey
        .export({ format: 'der', type: 'spki' })
        .toString('base64url'),
      algorithm,
    };
  }

  /** The key as the device writes it into its data. */
  cose(): [number, number | Buffer][] {
    const jwk = createPublicKey({
      key: Buffer.from(this.key.publicKey, 'base64url'),
      format: 'der',
      type: 'spki',
    }).export({ format: 'jwk' }) as Record<string, string>;
    const b = (name: string) => Buffer.from(jwk[name], 'base64url');
    if (this.algorithm === -7)
      return [
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, b('x')],
        [-3, b('y')],
      ];
    return this.algorithm === -8
      ? [
          [1, 1],
          [3, -8],
          [-1, 6],
          [-2, b('x')],
        ]
      : [
          [1, 3],
          [3, -257],
          [-1, b('n')],
          [-2, b('e')],
        ];
  }

  /** The device makes this key now; `key` is what it writes instead. */
  create(s: Signing, key = cborMap(this.cose())): PasskeyRegistration {
    const id = Buffer.from(this.key.credentialId, 'base64url');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(id.length);
    const { signature: _, ...made } = this.sign({
      type: 'webauthn.create',
      flags: PRESENT | VERIFIED | HAS_KEY,
      more: Buffer.concat([Buffer.alloc(16), length, id, key]),
      ...s,
    });
    return made;
  }

  sign(s: Signing): PasskeyAssertion {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(s.signCount ?? 0);
    const data = Buffer.concat([
      sha256(s.rpId ?? RP_ID),
      Buffer.from([s.flags ?? PRESENT | VERIFIED]),
      count,
      s.more ?? Buffer.alloc(0),
    ]);
    const client = Buffer.from(
      JSON.stringify({
        type: s.type ?? 'webauthn.get',
        challenge: s.challenge.toString('base64url'),
        origin: s.origin ?? ORIGIN,
        crossOrigin: false,
        ...s.client,
      })
    );
    return {
      credentialId: this.key.credentialId,
      authenticatorData: data.toString('base64url'),
      clientDataJSON: client.toString('base64url'),
      signature: sign(
        this.algorithm === -8 ? null : 'sha256',
        Buffer.concat([data, sha256(client)]),
        this.secret
      ).toString('base64url'),
    };
  }
}
