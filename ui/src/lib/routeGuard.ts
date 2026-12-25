/**
 * Where the router sends a page, as one function of the sign-in and the
 * server's state (router.ts runs it before every page). Issue 387: kept
 * apart from the router, which imports every page, so a test can walk
 * every page with every sign-in and see that each ends on one page.
 *
 * - While the server has no company yet (#25), every page is the setup page.
 * - Without a token, every page but sign-in is sign-in (it names the page to
 *   go back to), and **nothing leads away from sign-in**: issue 387, a main
 *   file that was refused sent it to the company list and back, for ever.
 *   The sign-in page says why main can't open.
 * - A viewer and a named approver read only their pages (#95), a cashier the
 *   till's (#65).
 * - Issue 234: main's file refused, main's sign-in stays at the company
 *   list, which names why and the way out, if it may open that list. A
 *   further company's goes on.
 * - Issue 360: a person's own device has only its few pages (lib/device).
 *   Nothing leads away from those: each says itself what the server refuses.
 */
import type { Role } from './session';
import { pageMayOpen, redirectFor, VIEWER_HOME } from './credentials';
import { deviceRedirect } from './device';

export interface GuardState {
  /** Whether the server has no company yet (setupGate.setupNeeded). */
  setupNeeded: () => Promise<boolean>;
  token: boolean;
  role: Role;
  /** A named approver's sign-in (session.isNamedApprover). */
  named: boolean;
  /** Signed in at the approval listener's address (issue 360). */
  device: boolean;
  /** The company signed in to, if a further one is known. */
  company: string | null;
  /** Whether main's file was refused (setupGate.mainRefused). */
  mainRefused: () => Promise<boolean>;
}

export interface GuardTo {
  name: string;
  path: string;
  fullPath: string;
}

export type GuardAnswer =
  | true
  | { name: string; query?: Record<string, string> };

/** The page a signed-in role starts on. */
export const homeOf = (role: Role) =>
  role === 'cashier' ? 'till' : role === 'viewer' ? VIEWER_HOME : 'home';

/**
 * The page instead of `to`, or true. `beforeRoles` runs once the sign-in is
 * settled, before a role's pages are judged (the router's blocked line).
 */
export async function guard(
  to: GuardTo,
  s: GuardState,
  beforeRoles: () => void = () => undefined
): Promise<GuardAnswer> {
  if (await s.setupNeeded())
    return to.name === 'setup-company' ? true : { name: 'setup-company' };
  if (to.name === 'setup-company') return { name: s.token ? 'home' : 'signin' };
  if (!s.token)
    return to.name === 'signin'
      ? true
      : {
          name: 'signin',
          query: to.fullPath !== '/' ? { next: to.fullPath } : {},
        };
  if (to.name === 'signin') return { name: homeOf(s.role) };
  beforeRoles();
  const onDevice = deviceRedirect(s.device, to.name);
  if (onDevice) return { name: onDevice };
  if (s.device) return true;
  const instead = redirectFor(s.role, s.named, to.name);
  if (instead) return { name: instead };
  if (
    to.name !== 'companies' &&
    // Only whoever may open the company list (issue 387: a named
    // approver went to it and was sent back home, for ever). The others'
    // pages say the server's refusal.
    !redirectFor(s.role, s.named, 'companies') &&
    s.role !== 'cashier' &&
    s.role !== 'viewer' &&
    (!s.company || s.company === 'main') &&
    (await s.mainRefused())
  )
    return { name: 'companies' };
  if (s.role === 'cashier' && !pageMayOpen('cashier', false, to.name, to.path))
    return { name: 'till' };
  return true;
}
