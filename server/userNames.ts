/**
 * Issue 414: whom a sign-in name stands for in a company. The owner's is their
 * recorded name, everybody else's the name on their own row, compared as the
 * approvers' names are. A name stands for one user.
 */
import type { Fyo } from 'fyo';
import {
  CASHIER_TOKEN_PREFIX,
  liveCashiers,
  loadCashiers,
} from '../agent-tools/cashierCredential';
import {
  APPROVER_TOKEN_PREFIX,
  loadPersonCredentials,
  signedPersons,
  VIEWER_TOKEN_PREFIX,
} from '../agent-tools/personCredential';
import { samePrincipal } from '../agent-tools/selfApproval';
import {
  accountOf,
  loadUsers,
  OWNER_BROWSER_PREFIX,
  OWNER_SIGN_IN,
  UserRow,
} from '../agent-tools/signInUsers';
import { ownerName } from './lastRead';

export type UserKind = 'owner' | 'approver' | 'viewer' | 'cashier';
export interface User {
  /** `owner`, APC-… or CSH-…. */
  signIn: string;
  kind: UserKind;
  name: string;
  account: UserRow;
}

export const BROWSER_PREFIX: Record<UserKind, string> = {
  owner: OWNER_BROWSER_PREFIX,
  approver: APPROVER_TOKEN_PREFIX,
  viewer: VIEWER_TOKEN_PREFIX,
  cashier: CASHIER_TOKEN_PREFIX,
};

export async function loadPeople(fyo: Fyo): Promise<void> {
  await loadUsers(fyo);
  await loadPersonCredentials(fyo);
  await loadCashiers(fyo);
}

/**
 * Everybody who can sign in with a password here, or could once they used their
 * passphrase: their account counts, and their own row is live and signed by
 * today's key. An approver's password opens nothing before the owner's tap
 * (issue 414 U3, `waitingOf`), but they sign in to wait for it. `loadPeople`
 * first.
 */
export async function usersOf(fyo: Fyo, key: string): Promise<User[]> {
  const owner = await ownerName(fyo);
  const people: Omit<User, 'account'>[] = [
    ...(owner
      ? [{ signIn: OWNER_SIGN_IN, kind: 'owner' as const, name: owner }]
      : []),
    ...signedPersons(fyo, key).map((p) => ({
      signIn: p.id,
      kind: p.kind,
      name: p.fullName,
    })),
    ...liveCashiers(fyo, key)
      .filter((c) => c.isSigned)
      .map((c) => ({
        signIn: c.id,
        kind: 'cashier' as const,
        name: c.fullName,
      })),
  ];
  return people.flatMap((p) => {
    const account = accountOf(fyo, key, p.signIn);
    return account ? [{ ...p, account }] : [];
  });
}

/** The user of this name, or null: also where two have it, as in an odd file. */
export async function userNamed(
  fyo: Fyo,
  key: string,
  name: string
): Promise<User | null> {
  const all = (await usersOf(fyo, key)).filter((u) =>
    samePrincipal(u.name, name)
  );
  return all.length === 1 ? all[0] : null;
}
