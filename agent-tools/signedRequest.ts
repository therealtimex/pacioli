/**
 * Issue 360: a stored request of the owner's, or of a named approver's, that
 * the server runs again itself once their passkey confirmed it.
 *
 * Nobody's key is kept for that. The headers object the server makes for the
 * run is known here, by itself and not by what it says, so nothing that
 * arrives over the network can be one.
 */
import type { IncomingMessage } from 'http';
import type { SignedOnDevice } from './approvalRules';
import type { ApproverWho } from './approverHttp';
import type { KeptSecret } from './keptSecrets';

export interface SignedRequest {
  who: ApproverWho;
  /** For a version of the approval rules, which the passkey signs itself. */
  passkey: SignedOnDevice;
  /** Issue 414 U3.2b: the passphrase or key the passkey signed for. */
  secret?: KeptSecret;
}
const requests = new WeakMap<object, SignedRequest>();

export function headersOfSigned(r: SignedRequest): IncomingMessage['headers'] {
  const headers = {};
  requests.set(headers, r);
  return headers;
}
export const signedRequest = (headers: IncomingMessage['headers']) =>
  requests.get(headers);
