/**
 * Issue 414: a request from a browser that the owner signed in to with a
 * password. The server lets it through for one route at a time
 * (server/ownerPasswordMay.ts); every other check refuses it. So code that asks
 * who somebody is, and is reached in a way nobody thought of, stays closed.
 *
 * The headers object of that very request is known here, by itself and not by
 * what it says: nothing that arrives over the network can be one.
 */
import type { IncomingMessage } from 'http';
import type { OwnerBrowser } from './signInUsers';

const admitted = new WeakMap<object, OwnerBrowser>();

export function admitOwnerBrowser(
  headers: IncomingMessage['headers'],
  browser: OwnerBrowser
): void {
  admitted.set(headers, browser);
}
export const admittedOwnerBrowser = (
  headers: IncomingMessage['headers']
): OwnerBrowser | undefined => admitted.get(headers);

export const KEY_ITSELF_WORDS =
  "This needs the approver key itself, not the owner's password: showing or making keys, the owner's account, passkeys, and going on with an older company file. Nothing was changed. Sign in with the approver key for it.";
export const BROWSER_ENDED_WORDS =
  'You are signed out in this browser. Sign in again with your name and password.';
export const OWNER_SIGN_IN_ENDED_WORDS =
  "The owner's sign-in in this browser has ended. Sign in again with your name and password, or with the approver key.";
