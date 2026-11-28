/**
 * Pacioli approval UI: the only HTTP client. It calls the approver surface
 * (`/api/approvals`, Bearer approver token), `/api/health` and
 * `/api/sign-in-help` (no token). It never calls
 * `/api/agent-tools` and never posts anything but a decision, as `human`
 * (the default) or `delegate`.
 *
 * Paths are relative ("api/…") so the page also works when the Local App
 * host serves it under a sub-path.
 */
import type { Approval, ApproverKind, Batch } from './view';
import type { SignInHelp } from './signin';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export interface Health {
  status: string;
  company?: { name: string; country: string; currency: string };
  approvals?: { approverConfigured: boolean };
}

type Fetch = typeof fetch;

export function createApi(base = '', fetchImpl: Fetch = (...a) => fetch(...a)) {
  async function call<T>(
    token: string | null,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
      });
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK',
        err instanceof Error ? err.message : String(err)
      );
    }

    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      json = {};
    }

    if (!res.ok || json.success === false) {
      const nested = json.error as
        | { code?: string; message?: string }
        | string
        | undefined;
      const code =
        (json.code as string | undefined) ??
        (typeof nested === 'object' ? nested?.code : undefined) ??
        String(res.status);
      const message =
        (typeof nested === 'string' ? nested : nested?.message) ??
        res.statusText ??
        'error';
      throw new ApiError(res.status, code, message);
    }

    return json as T;
  }

  return {
    health: () => call<Health>(null, 'GET', 'api/health'),

    /** Where the approver token is (its file path, never the token). */
    signInHelp: () => call<SignInHelp>(null, 'GET', 'api/sign-in-help'),

    /**
     * A read-only view (`/api/view/<route>`, approver token; agent-tools/VIEW.md).
     * Empty params are not sent: the routes refuse unknown or empty ones.
     */
    view: async <T>(
      token: string,
      route: string,
      params: Record<string, string | null | undefined> = {}
    ): Promise<T> => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== null && v !== undefined && v !== '') qs.set(k, v);
      }
      const q = qs.toString();
      const json = await call<Record<string, unknown>>(
        token,
        'GET',
        `api/view/${route}${q ? `?${q}` : ''}`
      );
      return unwrapView<T>(json);
    },

    /** A harmless read that proves the token. */
    check: (token: string) =>
      call<{ count: number }>(
        token,
        'GET',
        'api/approvals?status=pending&limit=1'
      ),

    listBatches: (token: string, status?: string) =>
      call<{ batches: Batch[] }>(
        token,
        'GET',
        `api/approvals?kind=batch&limit=500${
          status ? `&status=${encodeURIComponent(status)}` : ''
        }`
      ),

    listApprovals: (token: string, status?: string) =>
      call<{ approvals: Approval[] }>(
        token,
        'GET',
        `api/approvals?limit=500${
          status ? `&status=${encodeURIComponent(status)}` : ''
        }`
      ),

    /** A batch with its items and their stored snapshots. */
    getBatch: (token: string, id: string) =>
      call<{ batch: Batch }>(
        token,
        'GET',
        `api/approvals/${encodeURIComponent(id)}?snapshots=1`
      ),

    /** A batch's state and its items' posted marks, without the snapshots. */
    getBatchItems: (token: string, id: string) =>
      call<{ batch: Batch }>(
        token,
        'GET',
        `api/approvals/${encodeURIComponent(id)}?items=1`
      ),

    getApproval: (token: string, id: string) =>
      call<{ approval: Approval }>(
        token,
        'GET',
        `api/approvals/${encodeURIComponent(id)}`
      ),

    decide: (
      token: string,
      id: string,
      input: {
        decision: 'approve' | 'reject';
        approverId: string;
        /** Default human. A Delegate decides with the same approver token. */
        approverKind?: ApproverKind;
        reason: string;
      }
    ) =>
      call<{ replayed: boolean; batch?: Batch; approval?: Approval }>(
        token,
        'POST',
        `api/approvals/${encodeURIComponent(id)}/decide`,
        {
          decision: input.decision,
          approverId: input.approverId,
          approverKind:
            input.approverKind === 'delegate' ? 'delegate' : 'human',
          reason: input.reason,
        }
      ),
  };
}

export type Api = ReturnType<typeof createApi>;

/** A view route's payload: its own keys ({ ledger }, { format, trialBalance }, …) without `success`. */
export function unwrapView<T>(json: Record<string, unknown>): T {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { success, ...payload } = json;
  return payload as unknown as T;
}

export const isBatchId = (id: string) => /^APB-\d+$/.test(id);
