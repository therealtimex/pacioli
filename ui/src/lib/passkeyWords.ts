/**
 * Issue 360: what the server says of passkeys, in words: a change that waits
 * for one, and every refusal. The code and its `details.reason` together say
 * which it is. Pure: no Vue, no DOM.
 */
interface Refused {
  code: string;
  details?: unknown;
}
interface Words {
  key: string;
  params: Record<string, string>;
}

/**
 * The code the API client gives an answer 202: the change is stored and waits,
 * and nothing is saved. It is thrown like a refusal, so no page that knows
 * nothing of passkeys can take it for done.
 */
export const WAITS_FOR_PASSKEY = 'WAITS_FOR_PASSKEY';

/** A change that waits, as the server answers it. */
export interface WaitingChange {
  change: string;
  confirmOn: string | null;
  expiresAt: string;
}

export function waitingChangeOf(err: unknown): WaitingChange | null {
  const e = err as Refused | null;
  return e?.code === WAITS_FOR_PASSKEY ? (e.details as WaitingChange) : null;
}

/** `<code> <reason>` to the key under `passkey.refused.`. */
export const PASSKEY_REFUSALS: Record<string, string> = {
  'PASSKEY_REQUIRED NO_PASSKEY': 'needed',
  'PASSKEY_REQUIRED NO_STORED_POSTING': 'noPosting',
  'PASSKEY_REQUIRED NO_RECOVERY_CODE': 'needsCode',
  'PASSKEY_REQUIRED NOT_DEVICE_BOUND': 'copies',
  'PASSKEY_REQUIRED NOT_USABLE': 'notUsable',
  'PASSKEY_REQUIRED OTHER_STATEMENT': 'answer',
  'PASSKEY_REQUIRED REVOKED_SINCE': 'revokedSince',
  'PASSKEY_REQUIRED PASSKEYS_DAMAGED': 'damaged',
  'CONFLICT BAD_KEY': 'badKey',
  'CONFLICT CEREMONY_ENDED': 'again',
  'CONFLICT CHALLENGE_EXPIRED': 'again',
  'CONFLICT CHALLENGE_USED': 'again',
  'CONFLICT CHANGED_MEANWHILE': 'changedMeanwhile',
  'CONFLICT CODE_ENDED': 'codeEnded',
  'CONFLICT CODE_TAKEN': 'codeTaken',
  'CONFLICT COMPANY_CHANGED': 'changedMeanwhile',
  'CONFLICT COUNT_WENT_BACK': 'wentBack',
  'CONFLICT DEVICE_NAME': 'deviceName',
  'CONFLICT FORK': 'damaged',
  'CONFLICT LINK_MISSING': 'damaged',
  'CONFLICT NOTHING_TO_PUT_BACK': 'nothingBack',
  'CONFLICT NOT_A_CODE': 'notACode',
  'CONFLICT NOT_A_LINK': 'answer',
  'CONFLICT NOT_PENDING': 'notPending',
  'CONFLICT NOT_USABLE': 'notUsable',
  'CONFLICT NOT_VERIFIED_BY_DEVICE': 'verify',
  'CONFLICT NOT_YOURS': 'notYours',
  'CONFLICT NO_ADDRESS': 'noAddress',
  'CONFLICT NO_FIRST': 'damaged',
  'CONFLICT NO_FORK': 'noFork',
  'CONFLICT NO_PASSKEY': 'none',
  'CONFLICT NO_SUCH_PASSKEY': 'none',
  'CONFLICT OLDER_FILE': 'olderFile',
  'CONFLICT OTHER_CODE': 'otherCode',
  'CONFLICT OTHER_PASSKEY': 'answer',
  'CONFLICT OTHER_SETTINGS': 'damaged',
  'CONFLICT OTHER_STATEMENT': 'answer',
  'CONFLICT PASSKEYS_EXIST': 'exist',
  'CONFLICT PASSKEY_KNOWN': 'known',
  'CONFLICT REVOKED': 'revokedAlready',
  'CONFLICT REVOKED_ALREADY': 'revokedAlready',
  'CONFLICT REVOKE_DAMAGED': 'damaged',
  'CONFLICT SIGN_IN_ENDED': 'signInEnded',
  'CONFLICT SIGN_IN_UNVERIFIED': 'signInUnverified',
  'CONFLICT TOO_MANY_CHANGES': 'tooMany',
};

/** The key and its values, or null when it isn't about passkeys. */
export function passkeyWords(err: Refused): Words | null {
  const waits = waitingChangeOf(err);
  if (waits)
    return waits.confirmOn
      ? {
          key: 'passkey.waits',
          params: { change: waits.change, address: waits.confirmOn },
        }
      : { key: 'passkey.waitsNoAddress', params: { change: waits.change } };
  const { reason, pagesOff } = (err.details ?? {}) as Record<string, unknown>;
  let is = PASSKEY_REFUSALS[`${err.code} ${String(reason)}`];
  if (is === 'needed' && pagesOff) is = 'neededOff';
  return is ? { key: `passkey.refused.${is}`, params: {} } : null;
}
