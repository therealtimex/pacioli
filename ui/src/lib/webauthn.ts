/**
 * Issue 360: asks this device for a passkey, or for its signature. What it
 * signs comes from the server and goes back as the device gave it: this page
 * decides nothing about it.
 */
export interface CreateOptions {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: { type: 'public-key'; alg: number }[];
  excludeCredentials: { type: 'public-key'; id: string }[];
  authenticatorSelection: { userVerification: 'required' };
  attestation: 'none';
  timeout: number;
}
export interface SignOptions {
  challenge: string;
  rpId: string;
  allowCredentials: { type: 'public-key'; id: string }[];
  userVerification: 'required';
  timeout: number;
}
export interface MadePasskey {
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
}
export interface DeviceSignature extends MadePasskey {
  signature: string;
}

export function fromBase64url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
export function toBase64url(data: ArrayBuffer): string {
  let binary = '';
  for (const b of new Uint8Array(data)) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
const ids = (list: { type: 'public-key'; id: string }[]) =>
  list.map(({ type, id }) => ({ type, id: fromBase64url(id) }));

/** Why this device gave none, as a key under `device.no.`. */
export type NoAnswer = 'cancelled' | 'known' | 'unsupported' | 'failed';
export class DeviceError extends Error {
  constructor(readonly why: NoAnswer) {
    super(why);
    this.name = 'DeviceError';
  }
}
/** Cancelled and timed out look the same: the browser doesn't say which. */
const WHY: Record<string, NoAnswer> = {
  NotAllowedError: 'cancelled',
  AbortError: 'cancelled',
  InvalidStateError: 'known',
  NotSupportedError: 'unsupported',
};

/** Browsers offer passkeys only on a page that came over HTTPS. */
export const hasPasskeys = () =>
  typeof navigator !== 'undefined' &&
  typeof navigator.credentials?.create === 'function' &&
  typeof PublicKeyCredential === 'function';

async function asked(
  run: () => Promise<Credential | null>
): Promise<PublicKeyCredential> {
  if (!hasPasskeys()) throw new DeviceError('unsupported');
  let given: Credential | null;
  try {
    given = await run();
  } catch (err) {
    throw new DeviceError(
      WHY[(err as { name?: string }).name ?? ''] ?? 'failed'
    );
  }
  if (!given) throw new DeviceError('cancelled');
  return given as PublicKeyCredential;
}

export async function makePasskey(o: CreateOptions): Promise<MadePasskey> {
  const made = await asked(() =>
    navigator.credentials.create({
      publicKey: {
        ...o,
        challenge: fromBase64url(o.challenge),
        user: { ...o.user, id: fromBase64url(o.user.id) },
        excludeCredentials: ids(o.excludeCredentials),
      },
    })
  );
  // Not in this TypeScript's own types yet; every browser with passkeys has it.
  const response = made.response as AuthenticatorAttestationResponse & {
    getAuthenticatorData(): ArrayBuffer;
  };
  return {
    credentialId: toBase64url(made.rawId),
    authenticatorData: toBase64url(response.getAuthenticatorData()),
    clientDataJSON: toBase64url(response.clientDataJSON),
  };
}

export async function signOnDevice(o: SignOptions): Promise<DeviceSignature> {
  const signed = await asked(() =>
    navigator.credentials.get({
      publicKey: {
        ...o,
        challenge: fromBase64url(o.challenge),
        allowCredentials: ids(o.allowCredentials),
      },
    })
  );
  const response = signed.response as AuthenticatorAssertionResponse;
  return {
    credentialId: toBase64url(signed.rawId),
    authenticatorData: toBase64url(response.authenticatorData),
    clientDataJSON: toBase64url(response.clientDataJSON),
    signature: toBase64url(response.signature),
  };
}
