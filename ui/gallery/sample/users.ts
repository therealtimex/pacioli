/** Issue 414: people who come into the sample company's books, made up. */
import type { Cashier, OldCashiers } from '../../src/lib/cashiers';
import type { MadeUser, UsersAnswer, UserView } from '../../src/lib/users';

const at = (hour: string, day = '28') => `2026-12-${day}T${hour}:00.000Z`;
const person = (
  signIn: string,
  kind: UserView['kind'],
  name: string,
  more: Partial<UserView> = {}
): UserView => ({
  signIn,
  kind,
  name,
  madeAt: at('01:00', '27'),
  madeBy: 'Sample Owner',
  password: 'own',
  expiresAt: null,
  hasOldKey: false,
  makeNew: false,
  firstSignInAt: at('03:32'),
  isSeen: true,
  wrongTries: 0,
  browsers: [{ id: `SIB-${signIn}`, madeAt: at('03:32'), seenAt: at('07:05') }],
  openSession: null,
  ...more,
});
const none = { firstSignInAt: null, browsers: [] };

export const WAITS = person('APC-0011', 'viewer', 'Mai Sample', {
  ...none,
  password: 'waits',
  expiresAt: at('02:00', '29'),
});
export const LATE = person('APC-0012', 'viewer', 'Binh Sample', {
  ...none,
  password: 'late',
  expiresAt: at('02:00', '26'),
});
export const IN = person('CSH-0021', 'cashier', 'Lan Sample', {
  openSession: 'TS-0004',
});
export const NEW_IN = person('CSH-0022', 'cashier', 'Hoa Sample', {
  isSeen: false,
});
export const NEW_VIEWER = person('APC-0013', 'viewer', 'Mai Sample', {
  isSeen: false,
});
/** Issue 414 U3: an approver with a password, the owner's tap still to come. */
export const NEW_APPROVER = person('APC-0015', 'approver', 'Vinh Sample', {
  isSeen: false,
});
/** Issue 414 U3.1: nobody answered in 24 hours; the tap ended. */
export const LATE_APPROVER = person('APC-0017', 'approver', 'Kim Sample', {
  isSeen: false,
  waits: { why: 'tap', until: '2026-12-28T01:00:00.000Z', isLate: true },
});
/**
 * Issue 414 U3.1: passkeys on, with a password from before: it waits; what
 * was approved in each browser, also one they signed out of.
 */
export const PASSKEYS_APPROVER = person('APC-0018', 'approver', 'Hoa Sample', {
  isSeen: false,
  waits: { why: 'peopleConfirmed', until: null, isLate: false },
  browsers: [
    {
      id: 'SIB-0031',
      madeAt: '2026-12-28T02:00:00.000Z',
      seenAt: '2026-12-28T03:00:00.000Z',
      openApprovals: ['APR-0007'],
    },
  ],
  signedOut: [
    {
      id: 'SIB-0032',
      madeAt: '2026-12-27T02:00:00.000Z',
      endedAt: '2026-12-27T09:00:00.000Z',
      openApprovals: ['APB-0002'],
    },
  ],
});
/** Issue 414 U3: one the owner confirmed. */
export const APPROVER = person('APC-0016', 'approver', 'Quan Sample', {});
export const BOTH = person('APC-0014', 'viewer', 'Tuan Sample', {
  hasOldKey: true,
  wrongTries: 3,
});
export const KEY_ONLY = person('CSH-0023', 'cashier', 'Vy Sample', {
  ...none,
  password: 'none',
  hasOldKey: true,
});
export const UNSIGNED = person('CSH-0024', 'cashier', 'Ann Sample', {
  ...none,
  password: 'none',
  hasOldKey: true,
  makeNew: true,
  openSession: 'TS-0005',
});
export const CHANGED = person('CSH-0025', 'cashier', 'Cy Sample', {
  ...none,
  password: 'none',
  hasOldKey: true,
  makeNew: true,
});

const cashierOf = (u: UserView, more: Partial<Cashier> = {}): Cashier => ({
  id: u.signIn,
  fullName: u.name,
  madeAt: u.madeAt,
  madeBy: u.madeBy,
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  ...(u.openSession ? { openSession: u.openSession } : {}),
  ...more,
});
export const CASHIER_ROWS = {
  unsigned: cashierOf(UNSIGNED, { makeNew: 'none' }),
  changed: cashierOf(CHANGED, { makeNew: 'changed' }),
};
export const USERS = (
  users: UserView[],
  isCopy = false
): { users: UsersAnswer; cashiers: OldCashiers } => ({
  users: { users, isCopy },
  cashiers: {
    oldUntil: '2027-01-15',
    cashiers: users
      .filter((u) => u.kind === 'cashier')
      .map((u) =>
        u === UNSIGNED
          ? CASHIER_ROWS.unsigned
          : u === CHANGED
          ? CASHIER_ROWS.changed
          : cashierOf(u)
      ),
  },
});
export const PASSPHRASE: MadeUser = {
  signIn: 'APC-0011',
  kind: 'viewer',
  name: 'Mai Sample',
  passphrase: 'sampl-epass-phras-eonly-shown',
  expiresAt: at('02:00', '29'),
};
