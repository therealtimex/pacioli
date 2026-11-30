/**
 * #21 §4: a till page's sends. A send that gets no answer blocks the page
 * (components/till/NotRecorded.vue) until "Try again" gets one: the same
 * body under the same key (lib/till.ts onceSender). The caller's await
 * resolves once it is recorded, or rejects when the server refuses it.
 */
import { reactive } from 'vue';
import { ApiError } from './api';
import { failureKind, onceSender, tillKey, tillRefusalKey } from './till';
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
 * A refusal the core names (lib/till.ts TILL_REFUSAL_CODES) in words, with
 * its code; null for anything else (the page's usual handling then).
 */
export function tillRefusalText(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const k = tillRefusalKey(err.code);
  return k ? `${t(k)} (${err.code})` : null;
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
