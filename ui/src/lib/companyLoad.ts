/**
 * #46/#84: what a page needs about the company a token is for, loaded once
 * after sign-in (App.vue): `/api/session` (every role), then, for an
 * approver, whether the token is the owner's and the company view.
 *
 * ui r135 (Product/UX S3 1, S4 2):
 * - The company's zone comes from `/api/session`'s company, so a cashier's
 *   till reads the same times as the owner's pages (core-dev-2 r105). From
 *   an older server, the company view's zone (an approver's only).
 * - `session.zoneLoading` is on until the zone is known, the tries are
 *   used up, or the token changes: pages wait meanwhile (App.vue), so no
 *   time is shown in the browser's zone first and then changed.
 * - ui r144: `session.companyLoading` likewise until the company view (its
 *   fiscal year) is read or given up: a report's default period is then
 *   the company's year from its first read.
 * - A call that fails for want of a server (no answer, 5xx such as the
 *   boot window's 503 core_not_ready) is tried again after a short wait; a
 *   refusal (4xx) is not. After the last try, the browser's zone, named.
 *
 * - ui r136 (verifier r27 note 1): a try that hasn't answered after
 *   `TRY_LIMIT` ms counts as no answer, so a server that takes the call
 *   and then stalls ends the wait too (three tries), never a page held
 *   for good.
 *
 * An answer for an earlier token is dropped. No Vue component, no DOM:
 * tested in ui/tests/testApprovalUi.spec.ts.
 */
import { ApiError } from './api';
import type { SessionCompany } from './companies';
import { session } from './session';
import type { CompanyView } from './views';

/** The waits before each further try, in ms: three tries in all. */
export const RETRY_WAITS = [400, 1600];

/** How long one try may take before it counts as no answer, in ms. */
export const TRY_LIMIT = 5000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `p`, or a rejection (no answer: worth another try) after `ms`. */
function limited<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer after ${ms} ms`)), ms);
  });
  return Promise.race([p, late]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/** True for a failure another try might not have: no answer, or a 5xx. */
export function worthRetrying(err: unknown): boolean {
  return !(err instanceof ApiError) || err.status >= 500;
}

/**
 * `fn`, tried again after each of `waits` while it fails for want of a
 * server; a try longer than `limit` ms is one that failed (no answer).
 */
export async function retried<T>(
  fn: () => Promise<T>,
  waits: readonly number[] = RETRY_WAITS,
  sleep: (ms: number) => Promise<unknown> = wait,
  limit: number = TRY_LIMIT
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await limited(fn(), limit);
    } catch (err) {
      if (i >= waits.length || !worthRetrying(err)) throw err;
      await sleep(waits[i]);
    }
  }
}

export interface CompanyLoadApi {
  session: (token: string) => Promise<{ company: SessionCompany }>;
  companies: (token: string) => Promise<{ owner: boolean }>;
  companyView: (token: string) => Promise<CompanyView>;
}

/** The session's company as the page keeps it, with its zone when given. */
function kept(c: SessionCompany) {
  return {
    id: c.id,
    name: c.name ?? '',
    currency: c.currency ?? '',
    ...(typeof c.timeZone === 'string' && c.timeZone
      ? {
          timeZone: c.timeZone,
          ...(c.timeZoneSource ? { timeZoneSource: c.timeZoneSource } : {}),
        }
      : {}),
  };
}

/** Load `token`'s company into the session (see the file's comment). */
export async function loadCompany(
  token: string,
  api: CompanyLoadApi,
  opts: {
    waits?: readonly number[];
    sleep?: (ms: number) => Promise<unknown>;
    limit?: number;
  } = {}
): Promise<void> {
  if (!token || session.company) return;
  const current = () => session.token === token;
  const tries = <T>(fn: () => Promise<T>) =>
    retried(fn, opts.waits, opts.sleep, opts.limit);
  session.zoneLoading = true;
  session.companyLoading = true;
  try {
    try {
      const c = (await tries(() => api.session(token))).company;
      if (!current()) return;
      session.company = kept(c);
      session.companyCopy = c.companyCopy ?? null;
      if (session.company.timeZone) session.zoneLoading = false;
    } catch {
      /* amounts fall back to 2 decimals; times to the browser's zone */
    }
    // #65: a cashier reaches the session and the till only; the rest
    // would be refused (CASHIER_NOT_ALLOWED).
    if (session.role === 'cashier' || !current()) return;
    // #95: a viewer reads no company list (VIEWER_NOT_ALLOWED): never the
    // owner.
    // Issue 360: nor has a person's own device the companies.
    if (session.role !== 'viewer' && !session.device)
      try {
        const list = await api.companies(token);
        if (current()) session.owner = list.owner;
      } catch {
        /* not the owner, as far as this page knows */
      }
    // The company's own decimals and fiscal year (WP4 view route); and its
    // zone from an older server. Optional.
    try {
      const view = await tries(() => api.companyView(token));
      if (current()) session.companyView = view;
    } catch {
      /* Intl decimals and the calendar year are used instead */
    }
  } finally {
    if (current()) {
      session.zoneLoading = false;
      session.companyLoading = false;
    }
  }
}
