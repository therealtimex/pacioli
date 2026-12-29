/**
 * Issue 414 U3.2b (core-dev's D4): how the three requests that hand out a
 * passphrase or a long key make it ahead, when the owner's device is asked
 * (agent-tools/keptSecrets.ts). With passkeys on they reach their route only
 * through the owner's device (passkeyGuard.ts).
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { KEY_ROUTE } from '../agent-tools/keptSecrets';
import type { KeptSecret } from '../agent-tools/keptSecrets';
import type { AsAsked } from '../agent-tools/passkeyChanges';
import {
  APPROVER_TOKEN_PREFIX,
  personDigestHex,
  VIEWER_TOKEN_PREFIX,
} from '../agent-tools/personCredential';
import { passphraseAhead } from './people';

export async function secretAhead(
  { path, body }: AsAsked,
  fyo: Fyo
): Promise<KeptSecret> {
  if (!KEY_ROUTE.test(path)) return passphraseAhead(fyo);
  // The route refuses any other kind; a key made for it opens nothing.
  const prefix =
    body.kind === 'approver' ? APPROVER_TOKEN_PREFIX : VIEWER_TOKEN_PREFIX;
  const secret = `${prefix}${randomBytes(32).toString('hex')}`;
  return { secret, stored: personDigestHex(secret) };
}
