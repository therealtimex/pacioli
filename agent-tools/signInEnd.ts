/**
 * Whether what somebody decided with their sign-in still counts (issues 95
 * and 365). It stops when the owner revokes the sign-in, and when the
 * company's own approver key doesn't verify its row in the company file.
 */
import type { Fyo } from 'fyo';
import { ApprovalEvent, lapseOf, recordApprovalEvent } from './approvalEvents';
import { approverToken, keyIdFor, requireApproverToken } from './approvals';
import { openCompanyOf } from './companyContext';
import { AgentToolError } from './errors';
import { SIGN_IN_UNVERIFIED_WORDS, loadedSignInOf } from './personCredential';
import { isBrowserIn, isEndedByOwner } from './signInUsers';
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
  if (device && !isBrowserIn(fyo, requireApproverToken(fyo), device))
    throw new AgentToolError(
      'OWNER_SIGN_IN_ENDED',
      'The sign-in in this browser ended while the request waited: nothing was decided or posted. Sign in again.'
    );
  if (!credential || credential === 'owner') return;
  requireApproverToken(fyo);
  const end = await signInEndOf(fyo, credential);
  if (!end) return;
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
    lapse?.code !== APPROVER_SIGN_IN_UNVERIFIED &&
    lapse?.code !== APPROVER_BROWSER_ENDED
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
