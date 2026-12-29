/**
 * Whether what somebody decided with their sign-in still counts (issues 95
 * and 365). It stops when the owner revokes the sign-in, and when the
 * company's own approver key doesn't verify its row in the company file.
 */
import type { Fyo } from 'fyo';
import { ApprovalEvent, lapseOf, recordApprovalEvent } from './approvalEvents';
import {
  ApprovalRecord,
  approverToken,
  keyIdFor,
  requireApproverToken,
  signatureValid,
} from './approvals';
import { BatchRecord, batchSignatureValid } from './batches';
import { openCompanyOf } from './companyContext';
import { AgentToolError } from './errors';
import {
  credentialNameOf,
  loadedSignInOf,
  notConfirmedWords,
  SIGN_IN_UNVERIFIED_WORDS,
} from './personCredential';
import { isKeptAsEnded } from './signInsBeside';
import {
  isBrowserIn,
  isEndedByOwner,
  isKeyEndRecorded,
  Waiting,
  waitingInFile,
} from './signInUsers';
import {
  keyReplacedAt,
  recordedRevokes,
  signInRows,
  signInVerifies,
} from './signInRow';

export const APPROVER_REVOKED = 'APPROVER_REVOKED';
export const APPROVER_SIGN_IN_UNVERIFIED = 'APPROVER_SIGN_IN_UNVERIFIED';
/**
 * Issue 414: the owner ended the browser that it was approved in. Written down
 * with that end; an older company file put back may not have it, so the gate asks
 * for itself. Whoever signs out themselves lapses nothing.
 */
export const APPROVER_BROWSER_ENDED = 'APPROVER_BROWSER_ENDED';
export const BROWSER_ENDED_WORDS =
  'the owner ended the signed-in browser it was approved in before it posted (APPROVER_BROWSER_ENDED)';

/**
 * Issue 414: the owner ended the approver's long key that it was approved with,
 * once that person signs in with a password.
 */
export const APPROVER_KEY_ENDED = 'APPROVER_KEY_ENDED';
export const KEY_ENDED_WORDS =
  'the owner ended the long key it was approved with before it posted (APPROVER_KEY_ENDED)';

/**
 * Issue 414 (339177b3's S2-1): decided without a browser by an approver who
 * signs in only with a password and never had a long key, its signature good
 * as it stands. Only 0.4.76 and 0.4.77 write that, past the owner's tap: it
 * never counts. (A browser that a version before 0.4.76 dropped is found
 * again by the signature, as before.)
 */
export const APPROVED_WITHOUT_BROWSER = 'APPROVED_WITHOUT_BROWSER';
export const WITHOUT_BROWSER_WORDS =
  'it was approved in version 0.4.76 or 0.4.77 of Pacioli by somebody who signs in only with a password, without a browser the owner confirmed (APPROVED_WITHOUT_BROWSER)';

/**
 * Issue 414 U3.2b (the Lead, 29 Dec): with passkeys on, the owner's passkey
 * that confirmed the approver's password stands behind it no more: revoked,
 * the passkeys started anew, or the owner gave them a new passphrase. For
 * good: a new confirmation doesn't bring it back (agent-tools/peopleLapse.ts).
 */
export const APPROVER_CONFIRMATION_ENDED = 'APPROVER_CONFIRMATION_ENDED';
export const CONFIRMATION_ENDED_WORDS =
  "the owner's passkey that confirmed the approver's password stood behind it no more before it posted: revoked, the passkeys started anew, or the owner gave them a new passphrase (APPROVER_CONFIRMATION_ENDED)";

/** The way in that something was approved by, ended by the owner: in words. */
const WAY_ENDED: Record<string, string> = {
  [APPROVER_BROWSER_ENDED]: BROWSER_ENDED_WORDS,
  [APPROVER_CONFIRMATION_ENDED]: CONFIRMATION_ENDED_WORDS,
  [APPROVER_KEY_ENDED]: KEY_ENDED_WORDS,
  [APPROVED_WITHOUT_BROWSER]: WITHOUT_BROWSER_WORDS,
};
export const isWayEnded = (code: string | null | undefined): code is string =>
  !!code && code in WAY_ENDED;
export const wayEndedWords = (codes: Iterable<string>): string =>
  [...new Set(codes)].map((code) => WAY_ENDED[code]).join(', or ');

export interface SignInEnd {
  code: typeof APPROVER_REVOKED | typeof APPROVER_SIGN_IN_UNVERIFIED;
  fullName: string | null;
  /** Null unless it was revoked. */
  revokedAt: string | null;
  /** Issue 408: Pacioli recorded that its key was replaced, and when. */
  keyReplacedAt?: string;
}

/** The company's own key; never that of the company a request is for. */
export function keyOf(fyo: Fyo): string | null {
  const company = openCompanyOf(fyo);
  if (company) return company.approverToken()?.trim() || null;
  try {
    return approverToken();
  } catch {
    return null; // Several companies are open, and this isn't one of them.
  }
}

const isoOf = (at: unknown) => {
  const date = new Date(at as string);
  return Number.isNaN(date.getTime()) ? String(at) : date.toISOString();
};

/**
 * Why this sign-in doesn't count, read from the company file; null if it does,
 * or for the owner's key. Without an approver key nothing can be told, and
 * nothing posts either: it is null then, and whoever lets something through
 * asks for the key (`requireApproverToken`).
 */
export async function signInEndOf(
  fyo: Fyo,
  credential: string | null | undefined
): Promise<SignInEnd | null> {
  if (!credential || credential === 'owner') return null;
  const [row] = await signInRows(fyo, credential);
  const fullName = row?.fullName ? String(row.fullName) : null;
  const revoked = (at: unknown): SignInEnd => ({
    code: APPROVER_REVOKED,
    fullName,
    revokedAt: isoOf(at),
  });
  if (row?.revokedAt) return revoked(row.revokedAt);
  // An older row put back says "live", with a good signature.
  if (loadedSignInOf(fyo, credential)?.revoked !== false) {
    const at = (await recordedRevokes(fyo)).get(credential);
    if (at) return revoked(at);
  }
  const key = keyOf(fyo);
  if (!key || (row && signInVerifies(key, row))) return null;
  // By today's key as the row says: then it isn't the key's replacement.
  const replaced =
    row?.signature && row.keyId !== keyIdFor(key)
      ? await keyReplacedAt(fyo, row.keyId)
      : null;
  return {
    code: APPROVER_SIGN_IN_UNVERIFIED,
    fullName,
    revokedAt: null,
    ...(replaced ? { keyReplacedAt: isoOf(replaced) } : {}),
  };
}

/**
 * #95 (agent-dev's reading S3-1, lead): checked again inside the company's
 * queue, where a decide or a post runs: a sign-in that ended while the request
 * waited is refused, so nothing is decided or posted under it. The owner key
 * always passes.
 */
export async function assertCredentialLive(
  fyo: Fyo,
  credential: string | null | undefined,
  /** Issue 414: the browser (SIB-…) it is done in, if by password. */
  device: string | null = null
): Promise<void> {
  const isNamed = !!credential && credential !== 'owner';
  if (device && !isBrowserIn(fyo, requireApproverToken(fyo), device))
    throw new AgentToolError(
      isNamed ? 'APPROVER_TOKEN_INVALID' : 'OWNER_SIGN_IN_ENDED',
      'The sign-in in this browser ended while the request waited: nothing was decided or posted. Sign in again.'
    );
  if (!isNamed) return;
  const key = requireApproverToken(fyo);
  const end = await signInEndOf(fyo, credential);
  if (!end) return await assertWayInCounts(fyo, key, credential, device);
  if (end.code === APPROVER_SIGN_IN_UNVERIFIED)
    throw new AgentToolError('SIGN_IN_UNVERIFIED', SIGN_IN_UNVERIFIED_WORDS, {
      credential,
    });
  const { revokedAt } = end;
  throw new AgentToolError(
    'APPROVER_TOKEN_INVALID',
    `This approver sign-in was revoked (${String(
      revokedAt
    )}) while the request waited: nothing was decided or posted. Ask the owner for a new one.`,
    { credential, revokedAt }
  );
}

/**
 * Issue 414: the way in that this approver uses still counts, as the file says
 * it now: their password only once the owner said that it is them, their long
 * key only while the owner hasn't ended it.
 */
async function assertWayInCounts(
  fyo: Fyo,
  key: string,
  credential: string,
  device: string | null
): Promise<void> {
  if (device) {
    const waiting = await waitingInFile(fyo, key, credential);
    if (waiting)
      throw new AgentToolError(
        'APPROVER_NOT_CONFIRMED',
        `${notConfirmedWords(waiting)} Nothing was decided or posted.`
      );
  } else if (await isKeyEnded(fyo, credential))
    throw new AgentToolError(
      'APPROVER_TOKEN_INVALID',
      'The owner ended this key: nothing was decided or posted. Sign in with your name and password.',
      { credential }
    );
}

/**
 * Issue 414 U3 (plan 1, 11): a named approver who can't sign in now. Their
 * long key never was (made with a password) or was ended, and no account of
 * theirs is confirmed by the owner. The rules may name them; asking doesn't
 * count them.
 */
export async function waitsForTapNow(
  fyo: Fyo,
  credential: string
): Promise<boolean> {
  const key = keyOf(fyo);
  if (!key || credential === 'owner') return false;
  const hasKey =
    !(await madeWithPassword(fyo)).has(credential) &&
    !(await isKeyEnded(fyo, credential));
  return !hasKey && !!(await waitingInFile(fyo, key, credential));
}

/**
 * The Lead's S4 of U3.1: read once while nothing is written to the approvers'
 * acts (a rollback counts as a write, issue 378), not again for each approval
 * of a list.
 */
type ReadOnce = Map<string, { stamp: number; value: unknown }>;
const readOnce = new WeakMap<Fyo, ReadOnce>();
async function untilActsWritten<T>(
  fyo: Fyo,
  key: string,
  read: () => Promise<T>
): Promise<T> {
  const stamp = fyo.db.writesTo('ApproverAction');
  const all = readOnce.get(fyo) ?? (new Map() as ReadOnce);
  readOnce.set(fyo, all);
  const last = all.get(key);
  if (last?.stamp === stamp) return last.value as T;
  const value = await read();
  all.set(key, { stamp, value });
  return value;
}

/** Those made with a password, who never had a long key. */
const madeWithPassword = (fyo: Fyo): Promise<Set<string>> =>
  untilActsWritten(fyo, 'madeWithPassword', () => madeWithPasswordRead(fyo));
async function madeWithPasswordRead(fyo: Fyo): Promise<Set<string>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'user_create' },
  })) as { detail: unknown }[];
  const out = new Set<string>();
  for (const { detail } of acts)
    try {
      const { signIn } = JSON.parse(String(detail)) as { signIn?: unknown };
      if (typeof signIn === 'string') out.add(signIn);
    } catch {
      // Damaged: then its long key is asked, as for anybody.
    }
  return out;
}

/** By its act, or by the list beside the file, whatever the file says. */
async function isKeyEnded(fyo: Fyo, credential: string): Promise<boolean> {
  const digest = loadedSignInOf(fyo, credential)?.digest;
  return (
    (!!digest && isKeptAsEnded(digest)) ||
    (await untilActsWritten(fyo, `keyEnd ${credential}`, () =>
      isKeyEndRecorded(fyo, credential)
    ))
  );
}

/** Of an approval that posts nothing yet: whom it waits for, and why. */
export interface WaitsForOwner {
  approver: string | null;
  since: string | null;
  why: Waiting['why'];
  /** A new passphrase nobody has signed in with yet (see Waiting). */
  unused?: true;
}
export const APPROVAL_WAITS = 'APPROVAL_WAITS_FOR_OWNER';

/**
 * Issue 414: approved by somebody in a browser signed in with their password,
 * and the owner has to say first (again) that it is them. It hasn't lapsed; it
 * posts nothing meanwhile, and never by itself afterwards. Ask `lapseNow` first.
 */
export async function waitsForOwner(
  fyo: Fyo,
  a: Decided
): Promise<WaitsForOwner | null> {
  const { approverCredential: credential, approverDevice } = a;
  if (a.status !== 'approved' || !approverDevice) return null;
  if (!credential || credential === 'owner') return null;
  const key = keyOf(fyo);
  const waiting = key ? await waitingInFile(fyo, key, credential) : null;
  if (!waiting) return null;
  const { since, why, unused } = waiting;
  return {
    approver: await credentialNameOf(fyo, credential),
    since,
    why,
    ...(unused ? { unused } : {}),
  };
}

/** For whoever would post it, an agent too. */
export const waitsWords = ({
  approver,
  why,
  unused,
}: WaitsForOwner): string => {
  const who = approver ?? 'an approver';
  // 339177b3's S4 of U3.1: a new passphrase nobody has used yet.
  if (why === 'tap' && unused)
    return `it was approved by ${who}, who has a new passphrase from the owner that nobody has signed in with yet (${APPROVAL_WAITS}). It hasn't lapsed: it posts once ${who} has signed in with it and the owner has confirmed that sign-in. Tell the owner once that Settings, Users shows how ${who}'s sign-in stands, and that the approval can be taken back there; don't ask for approval again, don't discard the draft, and never ask for, pass on or confirm a passphrase or a number on anybody's screen`;
  // 339177b3's V2: Home lists only one who signed in and waits; Settings,
  // Users always has the person, and the way to take it back.
  if (why === 'tap')
    return `it was approved by ${who}, who signed in with a new password that the owner hasn't confirmed yet (${APPROVAL_WAITS}). It hasn't lapsed: it posts once the owner has. Tell the owner once that Settings, Users shows how ${who}'s sign-in stands, and that the approval can be taken back there; don't ask for approval again, don't discard the draft, and never ask for, pass on or confirm a number on anybody's screen`;
  // S3-6: no password now (the owner's No, or a copy): no number can come.
  if (why === 'noPassword')
    return `it was approved by ${who}, who has no password now: the owner said the last sign-in wasn't them, or this is a copy of the company (${APPROVAL_WAITS}). It hasn't lapsed, and posts nothing until ${who} has a new passphrase and the owner confirms them. Tell the owner once that Settings, Users shows ${who}, and that taking the approval back there lets it be asked for again; don't discard the draft`;
  // Issue 414 U3.2b: with passkeys on, the owner's passkey confirms them.
  return `it was approved by ${who}, who signs in with a password that the owner's passkey hasn't confirmed as it is now (${APPROVAL_WAITS}). It has not lapsed. It can be considered for posting after the owner confirms ${who} with their passkey on Settings, Users ("Confirm with your passkey" on ${who}'s row); the other posting checks still apply. Tell the owner once. If it shouldn't post, the owner ends ${who}'s browser there, or takes it back if it signed out. Don't ask for approval again, and don't discard the draft`;
};

export type Lapse = Pick<
  ApprovalEvent,
  'at' | 'code' | 'schemaName' | 'name' | 'agentId' | 'message'
> &
  Pick<SignInEnd, 'keyReplacedAt'>;

/** A batch that lapsed so, and the words for it. */
export interface UnverifiedLapse {
  id: string;
  words: string | null;
}

interface Decided {
  id: string;
  status: string;
  approverCredential: string | null;
  approverDevice: string | null;
  /** Decided with a passkey: then no browser is needed. */
  passkey?: string | null;
}
interface Of {
  schemaName: string;
  name: string;
}

/**
 * The lapse of an approval or a batch: the one written down, or, when it was
 * approved with a sign-in that doesn't count any more, that one.
 */
export async function lapseNow(
  fyo: Fyo,
  a: Decided,
  of: Of = { schemaName: '', name: '' }
): Promise<Lapse | null> {
  const recorded = await lapseOf(fyo, a.id);
  const unverified = recorded?.code === APPROVER_SIGN_IN_UNVERIFIED;
  if ((recorded && !unverified) || a.status !== 'approved') return recorded;
  if (
    !recorded &&
    a.approverDevice &&
    (await isEndedByOwner(fyo, a.approverDevice))
  )
    return {
      ...of,
      at: null,
      code: APPROVER_BROWSER_ENDED,
      agentId: null,
      message: `approved in the signed-in browser ${a.approverDevice}, which the owner ended before it posted`,
    };
  const { approverCredential } = a;
  if (
    !recorded &&
    !a.approverDevice &&
    approverCredential &&
    approverCredential !== 'owner' &&
    (await isKeyEnded(fyo, approverCredential))
  )
    return {
      ...of,
      at: null,
      code: APPROVER_KEY_ENDED,
      agentId: null,
      message: `approved with the long key of sign-in ${approverCredential}, which the owner ended before it posted`,
    };
  // Not for one with a long key AND a password: a decision 0.4.76/0.4.77 wrote
  // for them passes here; the browser tag alone protects (no released version
  // writes an approver's browser row under the approvers' tag) (Lead 15:24Z).
  if (
    !recorded &&
    !a.approverDevice &&
    !a.passkey &&
    approverCredential &&
    approverCredential !== 'owner' &&
    (await madeWithPassword(fyo)).has(approverCredential) &&
    signedWithoutBrowser(fyo, a)
  )
    return {
      ...of,
      at: null,
      code: APPROVED_WITHOUT_BROWSER,
      agentId: null,
      message: `approved without a browser with sign-in ${approverCredential}, which was made with a password and never had a long key`,
    };
  const end = await signInEndOf(fyo, a.approverCredential);
  // Written down before Pacioli named the key's replacement: named now.
  if (!end || (recorded && !end.keyReplacedAt)) return recorded;
  return {
    ...(recorded ?? { ...of, at: end.revokedAt, code: end.code }),
    agentId: null,
    message:
      end.code === APPROVER_SIGN_IN_UNVERIFIED
        ? unverifiedWords(
            `Approval ${a.id.startsWith('APB-') ? 'batch ' : ''}${a.id}`,
            end
          )
        : null,
    ...(end.keyReplacedAt ? { keyReplacedAt: end.keyReplacedAt } : {}),
  };
}

/**
 * Its signature holds as it stands, without a browser: so it was decided
 * without one (0.4.76, 0.4.77). Where a version before 0.4.76 dropped the
 * browser the signature needs it, and the browser is found again
 * (`droppedBrowser`): that decision goes on as before.
 */
function signedWithoutBrowser(fyo: Fyo, a: Decided): boolean {
  const key = keyOf(fyo);
  if (!key) return false;
  // Every caller passes the whole record: an approval or a batch (APB-…).
  return a.id.startsWith('APB-')
    ? batchSignatureValid(key, a as unknown as BatchRecord)
    : signatureValid(key, a as unknown as ApprovalRecord);
}

const IF_NOT_KNOWN = ' If not, the owner revokes it.';

/**
 * Issue 192: the same for a till session. What can be done is on its page: one
 * that holds a draft which can't post may have no way out, and revoking the
 * approver gives none.
 */
export const forTillSession = (words: string): string =>
  `${words.replace(
    IF_NOT_KNOWN,
    ''
  )} For a till session, the cashier then requests its batch again (closing), unless the session's page says that it can't be finished yet.`;

/**
 * For an approval that posts nothing: what the owner does about it. Never that
 * the sign-in is as it was: with another key nobody can tell.
 */
export function unverifiedWords(
  what: string,
  { fullName, keyReplacedAt }: Pick<SignInEnd, 'fullName' | 'keyReplacedAt'>
): string {
  const whose = fullName ? `${fullName}'s sign-in` : 'a sign-in';
  return `${what} lapsed: it was decided with ${whose}, which the owner's key hasn't signed (${APPROVER_SIGN_IN_UNVERIFIED}), so it posts nothing. Nothing was posted. ${
    keyReplacedAt
      ? `Pacioli recorded on ${keyReplacedAt} that the approver key was replaced, and no sign-in from before that counts any more.`
      : "Whether that sign-in was changed can't be told."
  } If the owner knows ${
    fullName ?? 'who has it'
  }, they make them a new sign-in in Settings, and then the approval is asked for again.${IF_NOT_KNOWN}`;
}

/**
 * Writes the lapse down where something was refused because of it, so that
 * the approval doesn't count again whatever becomes of the sign-in's row.
 */
export async function keepUnverifiedLapse(
  fyo: Fyo,
  a: Decided,
  of: Of
): Promise<void> {
  if (await lapseOf(fyo, a.id)) return;
  const lapse = await lapseNow(fyo, a, of);
  if (
    !lapse ||
    (lapse.code !== APPROVER_SIGN_IN_UNVERIFIED && !isWayEnded(lapse.code))
  )
    return;
  await recordApprovalEvent(fyo, {
    approval: a.id,
    kind: 'lapsed',
    ...of,
    code: lapse.code,
    message: lapse.message,
    agentId: null,
    callKey: null,
  });
}
