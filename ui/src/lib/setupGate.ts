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

let refused: Promise<MainRefusal | null> | null = null;

/** Issue 234: why main's file was refused (/api/health's `mainRefused`). */
export interface MainRefusal {
  code: string;
  reason: string;
  /** Issue 387 (v0.4.59): the version a newer file asks for. */
  needs?: string;
  /** Other companies are open here (health says so only when there are). */
  others: boolean;
}

/**
 * Issue 387: why main's file was refused, or null (asked once, as
 * `mainRefused`): the sign-in page says it.
 */
export function mainRefusal(): Promise<MainRefusal | null> {
  if (!refused)
    // A server (or a page's stand-in) that doesn't say: no refusal.
    refused = Promise.resolve()
      .then(() => api.health())
      .then((h) =>
        h.mainRefused
          ? { ...h.mainRefused, others: (h.companies ?? 0) > 1 }
          : null
      )
      .catch(() => null);
  return refused;
}

/**
 * Issue 234 (RFC 10 §8 C7): main's file was refused at start as a what-if
 * copy. The server runs on; the pages of main's books can't open, so the
 * router keeps main's sign-in at the company list, where the refusal is
 * named (asked once; a server that doesn't say, or doesn't answer: no).
 */
export async function mainRefused(): Promise<boolean> {
  return Boolean(await mainRefusal());
}

/** The company was just created (or already exists): no more setup. */
export function setupFinished() {
  check = Promise.resolve(false);
}
