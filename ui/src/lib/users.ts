/**
 * Issue 414: the people who come into the company's books, for its owner: what
 * `/api/users` answers, and how the Users page reads it. Pure: no Vue, no DOM,
 * and no passphrase is kept here.
 */
export type UserRole = 'approver' | 'viewer' | 'cashier';
/** Issue 414 U3: an approver too. */
export type PasswordRole = 'viewer' | 'cashier' | 'approver';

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
  /** The first sign-in of this person, with whichever password. */
  firstSignInAt: string | null;
  /** N2: the first sign-in with the password they have now, and whether it is again. */
  signedInAt?: string | null;
  isAgain?: boolean;
  /** 339177b3's V5: the owner said No to their sign-in, then (it ended). */
  refusedAt?: string | null;
  /** The Lead's V4 rule: what Remove lapses, and what ending the old key does. */
  openApprovals?: string[];
  keyApprovals?: string[];
  isSeen: boolean;
  wrongTries: number;
  /** Issue 414: wrong tries at the phone address by browsers not known there. */
  phoneTries?: number;
  /** `openApprovals`: approved there and not posted yet. */
  browsers: {
    id: string;
    madeAt: string;
    seenAt: string;
    openApprovals?: string[];
  }[];
  /**
   * Issue 414: signed out since, and what was approved there still waits or
   * posts: the owner can take it back, as for their own browsers.
   */
  signedOut?: {
    id: string;
    madeAt: string;
    endedAt: string | null;
    openApprovals: string[];
  }[];
  /**
   * Issue 414 U3: an approver who waits for the owner. `tap`: for the owner to
   * compare the number; `peopleConfirmed`: passkeys are on, and the owner's
   * passkey confirms them (U3.2b). `isLate`: nobody answered within 24 hours.
   */
  waits?: {
    why: 'tap' | 'peopleConfirmed';
    until: string | null;
    isLate: boolean;
  } | null;
  /** A cashier's till session that isn't posted yet. */
  openSession: string | null;
}
/** Issue 414 U3.2b: each approval's document; a batch's first, and how many. */
export type ApprovalDocuments = Record<
  string,
  { schemaName: string; name: string; items?: number }
>;
export interface UsersAnswer {
  users: UserView[];
  isCopy: boolean;
  /** Passkeys are on: the owner's passkey confirms an approver's password. */
  passkeysOn?: boolean;
  approvalDocuments?: ApprovalDocuments;
  /** Issue 414 U3.2b: by sign-in, what a new passphrase lapses (the act's list). */
  passphraseLapses?: Record<string, string[]>;
}
/** The passphrase in it is shown once, and kept nowhere. */
/**
 * Issue 414 U3: an approver whose first sign-in waits for the owner's tap, as
 * the owner's page reads it (GET /api/users/:id/tap). The number is read here
 * and on that person's own screen only.
 */
export interface ToConfirm {
  signIn: string;
  name: string;
  number: string;
  since: string | null;
  until: string | null;
  /** The owner said yes to this person before: a forgotten password. */
  again?: boolean;
  /** Approved by them before, waiting for this Yes to post. */
  waitingApprovals?: string[];
}

/** Issue 414 U3: what an approver's own browser reads while it waits. */
export type MyWait =
  | {
      waits: true;
      name: string;
      why: 'tap' | 'peopleConfirmed';
      number: string | null;
      since: string | null;
      until: string | null;
      company: string | null;
      owner: string | null;
    }
  | { waits: false; name: string; byPasskey?: true };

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
/**
 * Issue 414 U3: whether this approver waits for the owner, and for what. An
 * answer from before `waits` was sent: an approver not seen waits for the tap.
 */
export const waitsOf = (u: UserView): UserView['waits'] =>
  u.waits !== undefined
    ? u.waits
    : u.kind === 'approver' && u.password === 'own' && !u.isSeen
    ? { why: 'tap', until: null, isLate: false }
    : null;
/** The owner's tap is there to be made: Home and Users offer it. */
export const toTap = (u: UserView): boolean => {
  const w = waitsOf(u);
  return w?.why === 'tap' && !w.isLate;
};

export const toSee = (users: UserView[]): UserView[] =>
  users
    // Issue 414 U3: an approver's "seen" is the owner's tap.
    // An approver's tap that came too late stays, to say that it ended.
    .filter((u) =>
      u.kind === 'approver'
        ? waitsOf(u)?.why === 'tap'
        : u.password === 'own' && !u.isSeen
    )
    .sort((a, b) =>
      (a.firstSignInAt ?? '').localeCompare(b.firstSignInAt ?? '')
    );

export type UserAct =
  | 'make-new'
  | 'passphrase'
  | 'long-key'
  | 'end-old-key'
  | 'confirm'
  | 'passkey-confirm'
  | 'remove';
/**
 * What the owner can do with this person now, the likeliest first. `isChanged`:
 * the row was changed after the owner's key signed it, so removing comes first.
 */
export function actsFor(
  u: UserView,
  isChanged = false,
  passkeysOn = false
): UserAct[] {
  if (u.makeNew)
    return isChanged ? ['remove', 'make-new'] : ['make-new', 'remove'];
  const isIn = u.password === 'own';
  const isApprover = u.kind === 'approver';
  // Issue 414 U3.2b: with passkeys on, the owner's passkey behind them; as the
  // server takes it, once they chose their own password, within the day.
  const byPasskey =
    isApprover &&
    passkeysOn &&
    isIn &&
    u.waits?.why === 'peopleConfirmed' &&
    !u.waits.isLate;
  return [
    ...(byPasskey ? (['passkey-confirm'] as const) : []),
    // Issue 414 U3: an approver's "seen" is the owner's tap (its own page).
    ...(isIn && !u.isSeen && !isApprover ? (['confirm'] as const) : []),
    'passphrase' as const,
    // The Lead's V1: what the words say lets them in, as a button: the long
    // key in place of the password, in one step.
    ...(isApprover && !u.hasOldKey ? (['long-key'] as const) : []),
    ...(isIn && u.hasOldKey ? (['end-old-key'] as const) : []),
    'remove',
  ];
}

/**
 * 339177b3's S2-4, V5: an approver with no password is listed with the others
 * only after the owner's No, or with something approved still open; one with
 * a long key alone is in the keys' list below.
 */
export const listedWithPassword = (u: UserView): boolean =>
  u.kind !== 'approver' ||
  u.password !== 'none' ||
  !!u.refusedAt ||
  !!u.signedOut?.length;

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
