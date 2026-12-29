/**
 * Issue 360: the pages at the approval listener's address, where a person
 * approves on their own device with a passkey. The listener has only the
 * routes these need (server/passkeyListener.ts HANDED_ON), so no other page
 * opens there; and the passkeys' own page opens nowhere else.
 */
import type { EnteredPerson } from '../../../agent-tools/asking/viewTypes';
import type {
  DeviceState,
  PasskeyShown,
  PasskeysPageView,
  PasskeyState,
} from '../../../agent-tools/passkeyViewTypes';
import { when } from './format';
import type { ApprovalDocuments } from './users';
import type { CreateOptions, SignOptions } from './webauthn';

export type { DeviceState, PasskeyShown, PasskeysPageView, PasskeyState };

/** What begins a passkey's steps (server/routes/device.ts STARTS). */
export type PasskeyStart =
  | { kind: 'first' | 'add'; deviceName: string }
  | { kind: 'recover'; deviceName: string; typed: string }
  | { kind: 'code'; by: string }
  | { kind: 'revoke'; by: string; revoked: string }
  | { kind: 'chain'; deviceName: string; by: string }
  | { kind: 'settle'; by: string; kept: string };

/** What the server asks for next. */
export type PasskeyStep = { ceremony: string } & (
  | { next: 'type'; code: string }
  | { next: 'create'; options: CreateOptions }
  | { next: 'sign'; options: SignOptions }
  | { next: 'wait'; check: string }
  | { next: 'done' }
);

/** A change as this device is asked to sign it. */
export interface ChangeToSign {
  ceremony: string;
  options: SignOptions;
  statement: {
    /** Null: it couldn't be tried first. Absent: a version of the rules. */
    does?: { action: string; detail: Record<string, unknown> }[] | null;
    old?: unknown;
    new: unknown;
  };
  /** Issue 310: whom it approves, as shown when they were entered. */
  person?: EnteredPerson;
  /** Issue 414: whose new passphrase it is; null: nobody has that number now. */
  user?: { id: string; kind: string; name: string } | null;
  /** Issue 414 U3.2b: the documents of what a new passphrase lapses. */
  documents?: ApprovalDocuments;
}

export const DEVICE_HOME = 'device';

const DEVICE_PAGES: ReadonlySet<string> = new Set([
  DEVICE_HOME,
  // What waits, and one request or batch, with the same warnings as always.
  'list',
  'detail',
]);

/** Where the router goes instead of the page `to`, or null to open it. */
export function deviceRedirect(device: boolean, to: string): string | null {
  if (device) return DEVICE_PAGES.has(to) ? null : DEVICE_HOME;
  return to === DEVICE_HOME ? 'home' : null;
}

/**
 * A link on one of the device's pages to a page that isn't there: it stays
 * where it is, with what is typed, and says so. From the sign-in it goes on.
 */
export const staysHere = (device: boolean, from: string, to: string) =>
  device && DEVICE_PAGES.has(from) && !DEVICE_PAGES.has(to);

/** The person's own passkeys that count, the last one added first. */
export const usablePasskeys = (s: Pick<DeviceState, 'passkeys' | 'who'>) =>
  s.passkeys
    .filter(
      (p) => p.counts && p.approverCredential === s.who.approverCredential
    )
    .reverse();

/*
 * Which of them this device holds: the browser doesn't tell. So the one that
 * signed here last is offered first. Its name (PK-…) is no secret.
 */
const LAST_KEY = 'pacioli.device.passkey';
export function lastUsed(): string | null {
  try {
    return window.localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}
export function rememberUsed(name: string) {
  try {
    window.localStorage.setItem(LAST_KEY, name);
  } catch {
    /* asked again next time */
  }
}
/** Of these, the one to offer first. */
export const offered = (names: string[], last = lastUsed()) =>
  last !== null && names.includes(last) ? last : names[0] ?? null;

type Tr = (key: string, params?: Record<string, string | number>) => string;
/** No port is set though passkeys are in use: what needs one stands still. */
export const pagesOff = (s: Pick<PasskeysPageView, 'asking' | 'listener'>) =>
  s.asking && !s.listener;

/** Of what still tells of passkeys that are gone; the page has the count. */
const TRACES_SHOWN = 5;
/** What is wrong with a company's passkeys, in words, the worst first. */
export function passkeyTroubles(
  t: Tr,
  s: PasskeyState &
    Partial<Pick<PasskeysPageView, 'sameElsewhere'>> &
    Partial<Pick<DeviceState, 'who'>>
): { id: string; level: 'stop' | 'attention'; words: string }[] {
  const out: ReturnType<typeof passkeyTroubles> = [];
  const add = (
    id: string,
    level: 'stop' | 'attention',
    params: Record<string, string> = {}
  ) => out.push({ id, level, words: t(`passkeys.trouble.${id}`, params) });
  const isOlder = s.damaged?.reason === 'OLDER_FILE';
  if (s.damaged && !(isOlder && s.wentOn))
    add(s.fork ? 'fork' : isOlder ? 'olderFile' : 'damaged', 'stop');
  // Of a company that never had one, too: somebody wrote it there then.
  const left = s.damaged?.traces.map((x) => x.name) ?? [];
  if (left.length) {
    const more = left.length - TRACES_SHOWN;
    const names = left.slice(0, TRACES_SHOWN);
    if (more > 0) names.push(t('rules.newlyCovered.more', { count: more }));
    add('traces', 'stop', { names: names.join(', ') });
  }
  // Known, and it stays so in this file: said once, with what helps.
  if (s.wentOn)
    add('wentOn', 'attention', { at: when(s.wentOn.at), name: s.wentOn.by });
  if (s.onlyInCopy && !s.wentOn)
    add(s.onlyInCopy.canGoBack ? 'copyHasMore' : 'copyDiffers', 'attention');
  if (s.passkeys.some((p) => p.halfRevoked)) add('halfRevoked', 'attention');
  // Without a code that works, a lost device locks its owner out. Only they
  // can make one: on another approver's own device it says nothing.
  const isOwner = !s.who || s.who.approverCredential === 'owner';
  if (isOwner && s.registered && !s.damaged) {
    if (s.codeTaken) add('codeTaken', 'stop');
    else if (!s.code) add('noCode', 'attention');
    else if (s.code.endsAt)
      add('codeEnds', 'attention', { at: when(s.code.endsAt) });
    // Not on the device itself: the second one is added on another.
    const own = s.passkeys.filter(
      (p) => p.counts && p.approverCredential === 'owner'
    );
    if (!s.who && s.asking && own.length === 1) add('onlyOne', 'attention');
  }
  if (s.events.some((e) => e.action === 'passkeys_put_back'))
    add('putBack', 'attention');
  // Each passkey once, however often: the log has every time.
  const copied = s.events.filter((e) => e.action === 'passkey_count_went_back');
  for (const device of new Set(copied.map((e) => e.deviceName ?? '?')))
    add('outOfTurn', 'attention', { device });
  if (s.sameElsewhere) add('sameElsewhere', 'attention');
  return out;
}

/** Added so lately that the owner is asked whether it is theirs. */
export const NEW_DAYS = 30;
export const newPasskeys = (s: PasskeyState, now = new Date()) =>
  s.passkeys.filter(
    (p) =>
      !p.revokedAt &&
      now.getTime() - Date.parse(p.addedAt) < NEW_DAYS * 24 * 3_600_000
  );
