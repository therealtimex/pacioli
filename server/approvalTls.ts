/**
 * Issue 360: the TLS key and certificate of the approval listener
 * (server/approvalListener.ts), made once and kept in the data folder.
 *
 * The web server in front of it trusts exactly this certificate, so nobody
 * else needs to sign it and it needs no renewal. Whoever can read the folder
 * could pose as the listener while Pacioli is stopped, and no more than that:
 * a decision needs a challenge that is stored in the company file.
 */
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  X509Certificate,
} from 'crypto';
import fs from 'fs';
import path from 'path';

export const TLS_FILE = 'approval-listener.pem';
/** The name the web server checks (`proxy_ssl_name` in nginx). */
export const TLS_NAME = 'pacioli-approvals';

/* DER, as much of it as one certificate needs. */
const der = (tag: number, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const length =
    n < 0x80
      ? [n]
      : n < 0x100
      ? [0x81, n]
      : [0x82, Math.floor(n / 256), n % 256];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};
const seq = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));
const ECDSA_SHA256 = seq(oid('2a8648ce3d040302'));
const nameOf = (cn: string) =>
  seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from(cn)))));
const time = (at: Date) =>
  der(0x18, Buffer.from(at.toISOString().replace(/[-:T]|\.\d+/g, '')));
const extension = (id: string, value: Buffer, critical = false) =>
  seq(
    oid(id),
    ...(critical ? [der(0x01, Buffer.from([0xff]))] : []),
    der(0x04, value)
  );

/** A new key and its own certificate, both PEM. */
export function newTlsPair(now = new Date()): string {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40; // positive, and as long as it says
  // Not from today: made while the computer's clock was fast, it would be
  // refused as "not yet valid" once the clock is right.
  const from = new Date('2026-01-01T00:00:00Z');
  const to = new Date(now);
  to.setUTCFullYear(to.getUTCFullYear() + 50);
  const tbs = seq(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    ECDSA_SHA256,
    nameOf(TLS_NAME),
    seq(time(from), time(to)),
    nameOf(TLS_NAME),
    publicKey.export({ type: 'spki', format: 'der' }),
    der(
      0xa3,
      seq(
        // Its own issuer, and nobody else's.
        extension('551d13', seq(der(0x01, Buffer.from([0xff]))), true),
        extension(
          '551d11',
          seq(
            der(0x82, Buffer.from(TLS_NAME)),
            der(0x87, Buffer.from([127, 0, 0, 1]))
          )
        )
      )
    )
  );
  const signature = sign('sha256', tbs, privateKey);
  const certificate = seq(
    tbs,
    ECDSA_SHA256,
    der(0x03, Buffer.from([0]), signature)
  );
  const lines = certificate.toString('base64').match(/.{1,64}/g)!;
  return [
    '-----BEGIN CERTIFICATE-----',
    ...lines,
    '-----END CERTIFICATE-----',
    String(privateKey.export({ type: 'pkcs8', format: 'pem' })),
  ].join('\n');
}

export interface TlsPair {
  key: string;
  cert: string;
  /** SHA-256 of the certificate, as `AB:CD:…`. */
  fingerprint: string;
}

const part = (pem: string, what: string) =>
  new RegExp(`-----BEGIN ${what}-----[\\s\\S]+?-----END ${what}-----`).exec(
    pem
  )?.[0] ?? '';

/** Null: it isn't a key with its own certificate. */
export function readTlsPair(pem: string): TlsPair | null {
  try {
    const [key, cert] = [part(pem, 'PRIVATE KEY'), part(pem, 'CERTIFICATE')];
    const x509 = new X509Certificate(cert);
    if (!x509.checkPrivateKey(createPrivateKey(key))) return null;
    if (!x509.verify(createPublicKey(key))) return null;
    return { key, cert, fingerprint: x509.fingerprint256 };
  } catch {
    return null;
  }
}

/** The one in this folder, made if there is none. A damaged one is refused. */
export function tlsPairIn(folder: string): TlsPair {
  const file = path.join(folder, TLS_FILE);
  try {
    // `wx`: never over one that is there, which a web server trusts.
    fs.writeFileSync(file, newTlsPair(), { mode: 0o600, flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const pair = readTlsPair(fs.readFileSync(file, 'utf8'));
  if (!pair)
    throw new Error(
      `${TLS_FILE} in the data folder can't be read as a TLS key and its certificate. Move it away and start again: Pacioli makes a new one, and the web server has to trust that one.`
    );
  return pair;
}
