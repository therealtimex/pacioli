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

/** The company was just created (or already exists): no more setup. */
export function setupFinished() {
  check = Promise.resolve(false);
}
