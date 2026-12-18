/**
 * #25: whether the server still has no company (asked once, no
 * credentials). A server without the route, or one that does not answer,
 * has nothing to set up. The router sends every page to the setup page
 * while it is needed; the setup page says when it is done.
 */
import { api } from './useApi';

let check: Promise<boolean> | null = null;

export function setupNeeded(): Promise<boolean> {
  if (!check)
    check = api
      .setupStatus()
      .then((s) => s.setupNeeded === true)
      .catch(() => false);
  return check;
}

let refused: Promise<boolean> | null = null;

/**
 * Issue 234 (RFC 10 §8 C7): main's file was refused at start as a what-if
 * copy. The server runs on; the pages of main's books can't open, so the
 * router keeps main's sign-in at the company list, where the refusal is
 * named (asked once; a server that doesn't say, or doesn't answer: no).
 */
export function mainRefused(): Promise<boolean> {
  if (!refused)
    refused = api
      .health()
      .then((h) => Boolean(h.mainRefused))
      .catch(() => false);
  return refused;
}

/** The company was just created (or already exists): no more setup. */
export function setupFinished() {
  check = Promise.resolve(false);
}
