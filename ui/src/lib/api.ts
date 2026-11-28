/**
 * Pacioli approval UI: the only HTTP client. It calls the approver surface
 * (`/api/approvals`, Bearer approver token), `/api/health` and
 * `/api/sign-in-help` (no token), and (#11) `/api/ui/drafts/…` for drafts a
 * person starts in the UI. It never calls `/api/agent-tools`. It sends a
 * decision (as `human`, the default, or `delegate`), a draft a person typed
 * (#11), and, through the approval core's own route, the posting of a
 * person's own approved draft: the core's posting gate decides, never this
 * client.
 *
 * Paths are relative ("api/…") so the page also works when the Local App
 * host serves it under a sub-path.
 */
import type { Approval, ApproverKind, Batch } from './view';
import type { SignInHelp } from './signin';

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
      throw new ApiError(res.status, code, message, json.details);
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

    /**
     * #11: a person drafts in the UI (POST /api/ui/drafts/<kind>, approver
     * token only). Creates a DRAFT; never approves or posts.
     */
    createDraft: (
      token: string,
      kind: DraftKind,
      body: Record<string, unknown>
    ) =>
      call<{
        kind: DraftKind;
        createdBy: string;
        draft: Record<string, unknown>;
        replayed: boolean;
      }>(token, 'POST', `api/ui/drafts/${kind}`, body),

    /**
     * #11, the approval core (agent-dev; to the agreed contract in
     * team/ui-dev/s08-issue11-ui-contract.md, not merged yet): request
     * approval of your own UI draft with `createdBy` recorded.
     */
    requestOwnDraft: (
      token: string,
      schemaName: string,
      name: string,
      body: { createdBy: string; reason: string }
    ) =>
      call<{ approval: Approval }>(
        token,
        'POST',
        `api/ui/drafts/${encodeURIComponent(schemaName)}/${encodeURIComponent(
          name
        )}/request`,
        body
      ),

    /** #11, the approval core: post an approved, self-drafted request. */
    postApproved: (token: string, id: string) =>
      call<{ posted: unknown }>(
        token,
        'POST',
        `api/approvals/${encodeURIComponent(id)}/post`,
        {}
      ),
  };
}

export type DraftKind = 'journal-entry' | 'sales-invoice' | 'purchase-invoice';

export type Api = ReturnType<typeof createApi>;

/** A view route's payload: its own keys ({ ledger }, { format, trialBalance }, …) without `success`. */
export function unwrapView<T>(json: Record<string, unknown>): T {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { success, ...payload } = json;
  return payload as unknown as T;
}

export const isBatchId = (id: string) => /^APB-\d+$/.test(id);
