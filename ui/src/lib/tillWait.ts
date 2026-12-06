/**
 * #79: a till's refusal as a wait (lib/cashiers.ts has the reasons and
 * their words; this module adds the translation, so cashiers.ts stays free
 * of Vue).
 */
import { ApiError } from './api';
import { tillReason, tillReasonKey } from './cashiers';
import { t } from './session';

/**
 * A till's refusal keyed on `details.reason` (TILL_REASONS: a session
 * someone else opened, a till only a cashier works) is a wait, not an
 * error: its words, and the reason for a data attribute. The cashier is not
 * shown the code (Product/UX r111 S3). null for anything else. In its own
 * module, not in useApi: a page test that mocks useApi keeps it.
 */
export interface TillWait {
  words: string;
  reason: string;
  /** The words' key (tillReasonKey), for a page that says it its own way. */
  key: string;
}
export function tillWaitOf(err: unknown): TillWait | null {
  if (!(err instanceof ApiError)) return null;
  // #80: another opener can win after the tills view was read. The
  // refusal means to wait for that session's closing, not try the form.
  if (err.code === 'SESSION_OPEN') {
    const key = 'till.wait.sessionOpen';
    return { words: t(key), reason: err.code, key };
  }
  const reason = tillReason(err.details);
  if (!reason) return null;
  const key = tillReasonKey(err.details)!;
  return { words: t(key), reason, key };
}
