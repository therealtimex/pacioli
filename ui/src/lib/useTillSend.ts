/**
 * #21 §4: a till page's sends. A send that gets no answer blocks the page
 * (components/till/NotRecorded.vue) until "Try again" gets one: the same
 * body under the same key (lib/till.ts onceSender). The caller's await
 * resolves once it is recorded, or rejects when the server refuses it.
 */
import { reactive } from 'vue';
import { ApiError } from './api';
import {
  failureKind,
  onceSender,
  TILL_REFUSAL_DETAIL,
  tillKey,
  tillRefusalKey,
} from './till';
import { tillReason, tillReasonKey } from './cashiers';
import type { OnceSender } from './till';
import { t } from './session';

export type TillWhat = 'sale' | 'open' | 'close' | 'discard' | 'return';

function detailOf(err: unknown): string {
  if (err instanceof ApiError)
    return err.status === 0
      ? t('app.unreachable')
      : `${err.code}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * A refusal the till routes name (lib/till.ts TILL_REFUSAL_CODES) in words,
 * with its code; where the server's message names the particulars (which
 * payment, which document, how much), that too. null for anything else
 * (the page's usual handling then).
 */
export function tillRefusalText(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  // #65 P2: keyed on details.reason first (a view's FORBIDDEN carries it).
  const reason = tillReason(err.details);
  // The write's own code (SESSION_NOT_YOURS), else the reason (a view's).
  if (reason)
    return `${t(tillReasonKey(err.details)!)} (${
      tillRefusalKey(err.code) ? err.code : reason
    })`;
  const k = tillRefusalKey(err.code);
  if (!k) return null;
  const detail =
    TILL_REFUSAL_DETAIL.includes(err.code) && err.message
      ? ` ${t('till.refusal.detail', { message: err.message })}`
      : '';
  return `${t(k)}${detail} (${err.code})`;
}

export function useTillSend() {
  const blocked = reactive({
    open: false,
    what: 'sale' as TillWhat,
    trying: false,
    detail: '',
    key: null as string | null,
  });
  let again: (() => Promise<void>) | null = null;

  /** One sender per kind of request: its key is new for each first send. */
  function sender<B extends object, R>(
    prefix: string,
    send: (body: B & { idempotencyKey: string }) => Promise<R>
  ): OnceSender<B, R> {
    return onceSender<B, R>(send, () => tillKey(prefix));
  }

  async function run<B extends object, R>(
    s: OnceSender<B, R>,
    body: B,
    what: TillWhat
  ): Promise<R> {
    try {
      return await s.send(body);
    } catch (err) {
      if (failureKind(err) !== 'notRecorded') throw err;
      return new Promise<R>((resolve, reject) => {
        blocked.open = true;
        blocked.what = what;
        blocked.detail = detailOf(err);
        blocked.key = s.key;
        again = async () => {
          blocked.trying = true;
          try {
            const out = await s.retry();
            blocked.open = false;
            again = null;
            resolve(out);
          } catch (e) {
            if (failureKind(e) === 'notRecorded') {
              blocked.detail = detailOf(e);
            } else {
              blocked.open = false;
              again = null;
              reject(e);
            }
          } finally {
            blocked.trying = false;
          }
        };
      });
    }
  }

  return {
    blocked,
    sender,
    run,
    retry: () => void again?.(),
  };
}
