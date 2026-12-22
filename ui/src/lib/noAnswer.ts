import { ApiError } from './api';

/**
 * Issue 259: approving a large batch takes minutes, and a browser or a proxy
 * can give up before the answer. Then nobody knows yet what was decided. Not
 * Pacioli's own refusals: those carry a code of their own.
 */
export function noAnswerOf(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  if (err.status === 0) return true;
  return (
    (err.status === 408 || err.status >= 500) && err.code === String(err.status)
  );
}
