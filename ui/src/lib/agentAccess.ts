/**
 * #68 P2 (tools-dev's r84 plan §2–3, lead r85/r88; Product/UX S1-1, S3-8,
 * S3-11): the agent's refused calls and its key, for the owner, in words.
 *
 * The record is the server's (GET /api/agent-access, server/agentRefusals.ts):
 * Pacioli's own reasons, times, counts, manifest tool names and refused
 * folder ids; never a token or anything the caller sent. This file turns a
 * reason into the words and the one action the page offers. No Vue, no DOM.
 */

import type { AgentKeyNeed } from '../../../agent-tools/viewTypes';

/** The reasons the server records (server/agentRefusals.ts RefusalReason). */
export const REFUSAL_REASONS = [
  'cashier_sign_ins',
  // #95: named approvers' or viewers' sign-ins, as cashiers'.
  'person_sign_ins',
  // Issue 363: the owner's setting, agents always need their key.
  'agent_key_always',
  'approver_key',
  // Issue 414: the key of a browser that the owner signed in with a password.
  'owner_key',
  // Issue 414: a cashier's or a viewer's key.
  'cashier_key',
  'viewer_key',
  'remote_bad_key',
  'no_key',
  'unknown_key',
  'archived_company',
  'unopened_company',
  // #83: the company's agent key and its RealTimeX workspace.
  'workspace_required',
  'workspace_mismatch',
  'workspace_has_company',
] as const;
export type RefusalReason = typeof REFUSAL_REASONS[number];

/** #83: the refusals about the agent key's RealTimeX workspace. */
export const WORKSPACE_REASONS: readonly RefusalReason[] = [
  'workspace_required',
  'workspace_mismatch',
  'workspace_has_company',
];

export interface RefusalEntry {
  at: string;
  code: string;
  reason: RefusalReason;
  tool: string | null;
  keySent: boolean;
  companyId: string | null;
  /** lead r113 (S3): from a workspace two companies are set to (a tie). */
  tied?: boolean;
  count: number;
}

export interface RefusalScope {
  open: boolean;
  count: number;
  firstAt: string | null;
  last: {
    at: string;
    code: string;
    reason: RefusalReason;
    tool: string | null;
    companyId: string | null;
    tied?: boolean;
  } | null;
  byReason: {
    code: string;
    reason: RefusalReason;
    companyId: string | null;
    count: number;
    firstAt: string;
    lastAt: string;
    lastTool: string | null;
    lastTied?: boolean;
  }[];
  keyInUseAt: string | null;
  /** Issue 372: the last call without the key. Absent from an older server. */
  withoutKey?: { at: string; answered: boolean } | null;
  dismissedAt: string | null;
  /** Who closed it last (lead r97): its approver, Pacioli on a new key, or (#83 P4) the owner's Replace, Link or Unlink. */
  dismissedBy?:
    | 'approver'
    | 'key_replaced'
    | 'agent_key_replaced'
    | 'workspace_linked'
    | 'workspace_unlinked'
    | null;
  recent: RefusalEntry[];
}

/** A refused folder the installation's record names (the owner only). */
export interface RefusedCompany {
  id: string;
  name: string | null;
  state: 'archived' | 'unopened' | 'unknown';
}

/** Issue 363: whether agents need the key now, why, and if there is one. */
export type AgentKeyView = AgentKeyNeed & { exists: boolean };

export interface AgentAccessView {
  /** main's approver token: the installation's record comes too. */
  owner: boolean;
  company: RefusalScope & {
    id: string;
    /**
     * tools r116 (Product/UX's new S3): when this company was linked as the
     * only company left set to a workspace (its tie ended). Absent from an
     * older server.
     */
    settledAt?: string | null;
    /** Issue 363. Absent from an older server. */
    key?: AgentKeyView;
  };
  installation?: RefusalScope & { companies: RefusedCompany[] };
}

export type AccessScope = 'company' | 'installation';

/** Where the alert's one action goes. */
export type AccessAction = 'agent-key' | 'companies';

const isReason = (r: unknown): r is RefusalReason =>
  typeof r === 'string' && (REFUSAL_REASONS as readonly string[]).includes(r);

/** The words for a reason (`{at}`, and `{name}` for a refused folder). */
export function reasonKey(reason: unknown): string | null {
  return isReason(reason) ? `agentAccess.reason.${reason}` : null;
}

/**
 * The one action for a reason (plan §2): the company's own reasons hand the
 * agent its key (the agent-key page); the installation's go to Companies,
 * where every company's agent key is shown.
 */
export function reasonAction(reason: RefusalReason): AccessAction {
  return reason === 'cashier_sign_ins' ||
    reason === 'person_sign_ins' ||
    reason === 'agent_key_always' ||
    reason === 'approver_key' ||
    reason === 'owner_key' ||
    reason === 'cashier_key' ||
    reason === 'viewer_key' ||
    reason === 'remote_bad_key'
    ? 'agent-key'
    : 'companies';
}

/** A refused call's words in a list (Agent activity), without its time. */
export function shortKey(reason: unknown): string | null {
  return isReason(reason) ? `agentAccess.short.${reason}` : null;
}

/** The action's words: connect the agent, every agent, or see Companies. */
export function actionKey(reason: RefusalReason): string {
  if (reasonAction(reason) === 'agent-key') return 'agentAccess.do.connect';
  return reason === 'no_key' || reason === 'unknown_key'
    ? 'agentAccess.do.connectAll'
    : 'agentAccess.do.companies';
}

/** The refused folder's name for the words: its name, else its id. */
export function refusedName(
  companyId: string | null,
  companies: RefusedCompany[] = []
): string {
  if (!companyId) return '';
  const c = companies.find((x) => x.id === companyId);
  return c?.name || companyId;
}

/** One alert on Home: an open scope, its latest reason, its action. */
export interface AccessAlert {
  scope: AccessScope;
  reason: RefusalReason;
  code: string;
  at: string;
  firstAt: string;
  count: number;
  name: string;
  action: AccessAction;
  /**
   * lead r97 (Product/UX r3 S3): the approver key's alert, and the agent
   * has called with its own key since that refusal; what's left is
   * replacing the approver key.
   */
  agentConnected: boolean;
  /**
   * ui r171 (#68 S4-2; Product/UX words-r171 B): the approver key's alert
   * for an approver who isn't the installation's owner (the view's `owner`
   * false): only the owner makes a new approver key, so it says to ask
   * them, and the owner's steps ("How to replace it") don't show.
   */
  askOwner?: boolean;
  /**
   * lead r113 (Product/UX's P4 look, S3): the refusal came from a workspace
   * two companies are set to (a tie), which keeps no company's books.
   */
  tied: boolean;
  /**
   * tools r116 (Product/UX's new S3): a tied refusal, and the tie has ended
   * since, with this company linked as the only company left: when.
   */
  settledAt: string | null;
}

/**
 * lead r113 (S3): an alert's words; a tie's has its own, and (tools r116)
 * one in the past once the tie ended with this company linked.
 */
export const alertReasonKey = (
  a: Pick<AccessAlert, 'reason' | 'tied'> & { settledAt?: string | null }
) =>
  a.tied && a.reason === 'workspace_has_company'
    ? a.settledAt
      ? 'agentAccess.reason.workspace_tied_settled'
      : 'agentAccess.reason.workspace_tied'
    : reasonKey(a.reason);

/**
 * ui r171 (#68 S4-2): the alert's words: once the agent sends its own key,
 * what's left (replace the approver key, or ask the owner for one); an
 * approver who isn't the owner is told to ask them, and where it's done.
 */
export const alertWordsKey = (
  a: Pick<AccessAlert, 'reason' | 'tied' | 'agentConnected' | 'askOwner'> & {
    settledAt?: string | null;
  }
) =>
  a.agentConnected
    ? a.askOwner
      ? 'agentAccess.askOwnerKey.connected'
      : 'agentAccess.reason.approver_key_connected'
    : a.askOwner && a.reason === 'approver_key'
    ? 'agentAccess.askOwnerKey.alert'
    : alertReasonKey(a);

/**
 * ui r171 (#68 S4-1; Product/UX words-r171 A): a refused call that sent the
 * approver key, when its alert closed by itself because Pacioli made a new
 * approver key afterwards (`dismissedBy` key_replaced, at or after it).
 */
export function closedByNewKey(
  v: AgentAccessView | null,
  e: { scope: AccessScope; reason: unknown; at: string }
): boolean {
  if (!v || e.reason !== 'approver_key') return false;
  const s = e.scope === 'company' ? v.company : v.installation;
  return (
    !!s?.dismissedAt &&
    s.dismissedBy === 'key_replaced' &&
    Date.parse(e.at) <= Date.parse(s.dismissedAt)
  );
}

/** lead r113 (S3): a refused call's words in a list; a tie's has its own. */
export const entryShortKey = (e: { reason: unknown; tied?: boolean }) =>
  e.tied && e.reason === 'workspace_has_company'
    ? 'agentAccess.short.workspace_tied'
    : shortKey(e.reason);

/** After `at`: the agent called with its key since that refusal. */
export const keyedSince = (keyInUseAt: string | null, at: string): boolean =>
  !!keyInUseAt && Date.parse(keyInUseAt) > Date.parse(at);

/**
 * The refusals an alert keeps telling, whatever came after them in its run,
 * worst first. lead r94: a leaked approver key. lead r123 (#83, Product/UX
 * on f405a3e8): the company's key from another workspace, or from one that
 * keeps another company, over a later call that named no workspace. Within
 * a tier, the latest of its reasons.
 */
const KEPT_TIERS: readonly (readonly RefusalReason[])[] = [
  ['approver_key', 'owner_key'],
  ['cashier_key', 'viewer_key'],
  ['workspace_mismatch', 'workspace_has_company'],
];

/**
 * The open alerts, the company's first, then the installation's (the
 * owner's only, as the server answers). A scope that is closed, or whose
 * reason this UI doesn't know, gives none.
 */
export function openAlerts(v: AgentAccessView | null): AccessAlert[] {
  if (!v) return [];
  const out: AccessAlert[] = [];
  const add = (
    scope: AccessScope,
    s: RefusalScope | undefined,
    companies: RefusedCompany[] = []
  ) => {
    // lead r94, r123: the worst refusal of the run is the one to tell,
    // whatever came after it (the server keeps these runs up until they're
    // dismissed: STAY_UNTIL_DISMISSED).
    let kept: RefusalScope['byReason'][number] | undefined;
    for (const tier of KEPT_TIERS) {
      for (const b of s?.byReason ?? [])
        if (
          tier.includes(b.reason) &&
          (!kept || Date.parse(b.lastAt) > Date.parse(kept.lastAt))
        )
          kept = b;
      if (kept) break;
    }
    const last = kept
      ? {
          ...kept,
          at: kept.lastAt,
          tool: kept.lastTool,
          tied: kept.lastTied === true,
        }
      : s?.last;
    if (!s?.open || !last || !isReason(last.reason)) return;
    const tied = last.reason === 'workspace_has_company' && last.tied === true;
    const settled = scope === 'company' ? v.company.settledAt ?? null : null;
    // tools r125 (follow-up S4 2): the count and its "since" are the named
    // reason's (a tie's: its tied runs only), not every reason's.
    const named = (s.byReason ?? []).filter(
      (b) =>
        b.reason === last.reason &&
        // verifier-2 r88: an installation alert names one company; its
        // buckets are per company (a company scope's are all null).
        (b.companyId ?? null) === (last.companyId ?? null) &&
        (last.reason !== 'workspace_has_company' ||
          (b.lastTied === true) === tied)
    );
    out.push({
      scope,
      reason: last.reason,
      code: last.code,
      at: last.at,
      firstAt: named.length
        ? named.reduce(
            (m, b) => (Date.parse(b.firstAt) < Date.parse(m) ? b.firstAt : m),
            named[0].firstAt
          )
        : s.firstAt ?? last.at,
      count: named.length ? named.reduce((n, b) => n + b.count, 0) : s.count,
      name: refusedName(last.companyId, companies),
      action: reasonAction(last.reason),
      agentConnected:
        last.reason === 'approver_key' && keyedSince(s.keyInUseAt, last.at),
      askOwner: last.reason === 'approver_key' && v.owner === false,
      tied,
      settledAt:
        tied && settled && Date.parse(settled) > Date.parse(last.at)
          ? settled
          : null,
    });
  };
  add('company', v.company);
  if (v.owner) add('installation', v.installation, v.installation?.companies);
  return out;
}

/** The latest refused calls of both scopes, newest first (Agent activity). */
export function recentRefusals(
  v: AgentAccessView | null
): (RefusalEntry & { scope: AccessScope; name: string })[] {
  if (!v) return [];
  const own = v.company.recent.map((e) => ({
    ...e,
    scope: 'company' as const,
    name: '',
  }));
  const inst =
    v.owner && v.installation
      ? v.installation.recent.map((e) => ({
          ...e,
          scope: 'installation' as const,
          name: refusedName(e.companyId, v.installation?.companies),
        }))
      : [];
  return [...own, ...inst]
    .filter((e) => isReason(e.reason))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/**
 * Where the agent puts its key, for an agent of the owner's own: the
 * header it sends. The key itself is never in it (the page shows the key
 * apart, with Copy).
 */
export const AGENT_KEY_HEADER = 'Authorization: Bearer <agent key>';

/**
 * #68 (lead r90, Product/UX S2 2): how to replace the approver key, in the
 * docs (the public repository's getting-started guide).
 */
export const REPLACE_KEY_DOC =
  'https://github.com/therealtimex/pacioli/blob/master/docs/getting-started.md#replace-the-approver-key';

/**
 * #68 (lead r90, Product/UX S3 5): Connect your agent reads the record again
 * this often while it's open, to notice the agent's key arriving.
 */
export const AGENT_POLL_MS = 5000;
