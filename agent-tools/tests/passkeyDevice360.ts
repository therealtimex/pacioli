/**
 * Issue 360: a person's device and browser, played in a test: makes a key,
 * and signs as WebAuthn says. All names are made up.
 */
import { generateKeyPairSync, KeyObject, randomBytes, sign } from 'crypto';
import { PasskeyAssertion, PasskeyKey, sha256 } from '../passkeyCheck';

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
