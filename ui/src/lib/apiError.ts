/**
 * A refusal or failure as the API client throws it (lib/api, which exports
 * both), in a file of its own (issue 77): a helper that only reads one,
 * such as lib/till, then doesn't bring the client with it.
 */
export class ApiError extends Error {
  status: number;
  code: string;
  /** The server's `details` (field issues on a refused draft, #11). */
  details: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details ?? null;
  }
}

/**
 * The token itself was refused (sign in again): 401, or the approver
 * surface's 403 for agent credentials (FORBIDDEN with no field). A 403 that
 * names a field or another code is a refusal of the action (#11:
 * SELF_APPROVAL_REFUSED, SECOND_APPROVER_REQUIRED, FORBIDDEN for an agent's
 * request, APPROVAL_INVALID): the person stays signed in and is told why.
 */
export function isTokenRefusal(err: ApiError): boolean {
  if (err.status === 401) return true;
  if (err.status !== 403 || err.code !== 'FORBIDDEN') return false;
  const d = err.details as { field?: unknown } | null;
  return !(d && typeof d === 'object' && d.field);
}

/**
 * Issue 284: Pacioli answered, and its answer is no: not found, say. Not one
 * that can't be reached, is busy, had a fault of its own, or asks to wait.
 */
export const isRefusal = (err: unknown): err is ApiError =>
  err instanceof ApiError &&
  err.status >= 400 &&
  err.status < 500 &&
  ![408, 429].includes(err.status);
