/**
 * Issue 414: what lasts longer than the sign-in asks the owner for the password
 * again (the server's PASSWORD_AGAIN). The page asks once (App.vue's
 * PasswordAgain) and then does what was wanted.
 */
import { reactive } from 'vue';
import { ApiError } from './apiError';

/** The open question, or null. No password is kept here. */
export const asking = reactive({ open: false });
let answer: ((given: boolean) => void) | null = null;

export function answered(given: boolean): void {
  asking.open = false;
  const told = answer;
  answer = null;
  told?.(given);
}

const isAsked = (err: unknown) =>
  err instanceof ApiError && err.code === 'PASSWORD_AGAIN';

/** Asks when the server does, then tries once more; "Not now" is a refusal. */
export function withPassword<A extends unknown[], R>(
  call: (...args: A) => Promise<R>
): (...args: A) => Promise<R> {
  return async (...args) => {
    try {
      return await call(...args);
    } catch (err) {
      if (!isAsked(err)) throw err;
      answered(false);
      const given = await new Promise<boolean>((resolve) => {
        answer = resolve;
        asking.open = true;
      });
      if (!given) throw err;
      return await call(...args);
    }
  };
}
