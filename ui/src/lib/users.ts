/**
 * Issue 414: the people who come into the company's books, for its owner: what
 * `/api/users` answers, and how the Users page reads it. Pure: no Vue, no DOM,
 * and no passphrase is kept here.
 */
export type UserRole = 'approver' | 'viewer' | 'cashier';
export type PasswordRole = 'viewer' | 'cashier';

export interface UserView {
  /** APC-… or CSH-…. */
  signIn: string;
  kind: UserRole;
  name: string;
  madeAt: string | null;
  madeBy: string | null;
  /** `none`: a long key only. `waits`: for the first sign-in, in time. */
  password: 'none' | 'waits' | 'late' | 'own';
  expiresAt: string | null;
  hasOldKey: boolean;
  /** The owner's key hasn't signed it: it can only be made new. */
  makeNew: boolean;
  firstSignInAt: string | null;
  isSeen: boolean;
  wrongTries: number;
  browsers: { id: string; madeAt: string; seenAt: string }[];
  /** A cashier's till session that isn't posted yet. */
  openSession: string | null;
}
export interface UsersAnswer {
  users: UserView[];
  isCopy: boolean;
}
/** The passphrase in it is shown once, and kept nowhere. */
export interface MadeUser {
  signIn: string;
  kind: PasswordRole;
  name: string;
  passphrase: string;
  expiresAt: string;
  agentTokenNowRequired?: true;
  agentTokenNote?: string;
}

export const ROLES: UserRole[] = ['approver', 'viewer', 'cashier'];

/** By role; a role without anybody is left out. */
export const byRole = (users: UserView[]) =>
  ROLES.map((role) => ({
    role,
    users: users.filter((u) => u.kind === role),
  })).filter((g) => g.users.length);

/** The first sign-ins that the owner hasn't looked at, the oldest first. */
export const toSee = (users: UserView[]): UserView[] =>
  users
    .filter((u) => u.kind !== 'approver' && u.password === 'own' && !u.isSeen)
    .sort((a, b) =>
      (a.firstSignInAt ?? '').localeCompare(b.firstSignInAt ?? '')
    );

export type UserAct =
  | 'make-new'
  | 'passphrase'
  | 'end-old-key'
  | 'confirm'
  | 'remove';
/**
 * What the owner can do with this person now, the likeliest first. `isChanged`:
 * the row was changed after the owner's key signed it, so removing comes first.
 */
export function actsFor(u: UserView, isChanged = false): UserAct[] {
  // An approver keeps a key of their own; their row is the list's below.
  if (u.kind === 'approver') return [];
  if (u.makeNew)
    return isChanged ? ['remove', 'make-new'] : ['make-new', 'remove'];
  const isIn = u.password === 'own';
  return [
    ...(isIn && !u.isSeen ? (['confirm'] as const) : []),
    'passphrase',
    ...(isIn && u.hasOldKey ? (['end-old-key'] as const) : []),
    'remove',
  ];
}

/** The word for a new passphrase: the first, one more, or a forgotten one. */
export const passphraseWord = (u: UserView): string =>
  u.password === 'none'
    ? 'users.do.give'
    : u.password === 'own'
    ? 'users.do.reset'
    : 'users.do.again';

/** The latest use of any of their browsers, or null. */
export const lastSeen = (u: UserView): string | null =>
  u.browsers
    .map((b) => b.seenAt)
    .sort()
    .pop() ?? null;
