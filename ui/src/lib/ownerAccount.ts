/**
 * Issue 414: the owner's own name and password. What the server answers, and
 * its refusals in words. Pure: no Vue, no DOM, and no password is kept here.
 */
import { ApiError } from './apiError';

/** A browser signed in with the owner's password (its key begins so). */
const OWNER_BROWSER = /^pacioli-owner-/;
export const isPasswordToken = (token: string | null | undefined): boolean =>
  OWNER_BROWSER.test(token ?? '');

/**
 * Whether nobody on the way can read what is typed: this computer, or https.
 * A password is asked for only there.
 */
export const isPrivate = (): boolean =>
  globalThis.window?.isSecureContext !== false;

/** The shortest password, for everybody (the server asks for it). */
export const PASSWORD_MIN = 12;

export interface PasswordSignIn {
  company: string;
  kind: 'owner' | 'viewer' | 'cashier' | 'approver';
  /** `owner`, APC-… or CSH-…. */
  signIn: string;
  name: string;
  browser: string;
  token: string;
  /** How many wrong tries there were for this name before this one. */
  wrongTries: number;
}
/** The temporary passphrase fits: now they choose their own password. */
export interface ChoosePassword {
  choosePassword: true;
  company: string;
  companyName: string | null;
  name: string;
  /** An approver with passkeys on: their password won't let them in yet. */
  passkeysWait?: true;
}
/** The same name and password fit in more than one company here. */
export interface WhichCompany {
  chooseFrom: { id: string; name: string | null }[];
  wrongTries: number;
}

export interface OwnerBrowserView {
  id: string;
  madeAt: string;
  seenAt: string;
  isThis: boolean;
  /** Approved there and not posted yet: these lapse when the owner ends it. */
  openApprovals: string[];
}
/** Signed out since, and what was approved there still posts. */
export interface SignedOutBrowserView {
  id: string;
  madeAt: string;
  /** Null: not used for a day, so it ended by itself. */
  endedAt: string | null;
  openApprovals: string[];
}
export interface OwnerAccountView {
  exists: boolean;
  isCopy: boolean;
  /** The owner's name as recorded, or null. */
  name: string | null;
  setAt: string | null;
  /** For this name, since somebody last got in with it. */
  wrongTries: number;
  /** Wrong tries at names that nobody here has, in the last day. */
  unknownTries: number;
  /**
   * What lapses when the account is made anew: all of theirs together, and
   * what was approved in browsers that have signed out since.
   */
  openApprovals: string[];
  browsers: OwnerBrowserView[];
  signedOut: SignedOutBrowserView[];
}

export interface Words {
  key: string;
  params?: Record<string, string | number>;
}

interface FieldRefusal {
  field?: string;
  reason?: string;
  waitSeconds?: number;
}
export const detailsOf = (err: unknown): FieldRefusal =>
  err instanceof ApiError && err.details && typeof err.details === 'object'
    ? (err.details as FieldRefusal)
    : {};

/** How long the server lets nobody try this name; 0: it doesn't say. */
export function waitOf(err: unknown): number {
  if (!(err instanceof ApiError) || err.code !== 'SIGN_IN_WAIT') return 0;
  return Math.min(60, Math.max(1, detailsOf(err).waitSeconds ?? 5));
}

const FIELD_REASONS: Record<string, string> = {
  short: 'password.short',
  long: 'password.long',
  guessable: 'password.guessable',
  wrong: 'password.wrong',
  same: 'password.same',
};
/** A refusal that belongs at a field: which one, and its words. */
export function fieldRefusal(
  err: unknown
): (Words & { field: 'present' | 'password' }) | null {
  const { reason, ...at } = detailsOf(err);
  // The first sign-in calls the person's own one `newPassword`.
  const field = at.field === 'newPassword' ? 'password' : at.field;
  const key = FIELD_REASONS[reason ?? ''];
  if (!key || (field !== 'present' && field !== 'password')) return null;
  return { field, key, params: { n: PASSWORD_MIN } };
}
