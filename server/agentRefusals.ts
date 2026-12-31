/**
 * Pacioli (#68, lead r84/r85; Product/UX S1-1): the owner's record of the
 * agent's refused calls.
 *
 * Once a company has a live cashier, or the installation keeps several
 * companies, an agent without its key is refused, and nothing told the
 * owner. Each such refusal on the agent tools is recorded here, so Home and
 * Agent activity can say so (GET /api/agent-access).
 *
 * - Two scopes. A company's (the refusal's company is known: cashier
 *   sign-ins, the approver key sent to the agent tools, a remote agent's
 *   missing or wrong key), shown to that company's approver; and the
 *   installation's (`company_token_required`: no company was resolved),
 *   shown to the owner only.
 * - What's kept: Pacioli's own code and reason, the time, a count, whether
 *   a key was sent, the tool's name when it is a tool of the manifest, and
 *   for a refused folder's token that folder's id. Never the token or any
 *   part or digest of it, the body, the caller's agentId or reason, the
 *   address or the headers: what the caller sends is never written here.
 * - Bounded whatever the call rate: per scope one bucket per (reason,
 *   folder), a has_company refusal from a tied workspace in a bucket of
 *   its own, and a ring of the last RING entries, repeats within a minute
 *   merged into one.
 * - Kept across restarts in a 0600 JSON file (a company's in its folder,
 *   main's and the installation's in the data folder), written at most once
 *   per WRITE_EVERY_MS, by write-then-rename. Never in a books file. With
 *   `main` in memory (no data folder) it is kept in memory only.
 * - The caller's answer never changes: recording comes after the refusal
 *   is decided, and nothing here can throw into the request.
 */
/* eslint-disable no-console */
import fs from 'fs';
import path from 'path';
import { MAIN_COMPANY } from '../agent-tools/companyContext';
import { AGENT_TOOLS } from '../agent-tools/registry';
import { besideCompanyFile } from './agentKeyMemory';
import { companiesRoot } from './companyFolders';
import { WORKSPACE_SLUG } from './workspaceBinding';

export const INSTALLATION = '*installation';

export type RefusalReason =
  /** 401 UNAUTHORIZED on loopback: the company has cashier sign-ins. */
  | 'cashier_sign_ins'
  /** #95: 401 UNAUTHORIZED on loopback: named approvers or viewers sign in. */
  | 'person_sign_ins'
  /** Issue 363: 401 UNAUTHORIZED on loopback: agents always need the key. */
  | 'agent_key_always'
  /** 403 FORBIDDEN: the approver key was sent to the agent tools. */
  | 'approver_key'
  /** Issue 414: 403: the key of the owner's signed-in browser was. */
  | 'owner_key'
  /** Issue 414: 403 CASHIER_NOT_ALLOWED: a cashier's key was. */
  | 'cashier_key'
  /** Issue 414: 403 VIEWER_NOT_ALLOWED: a viewer's key was. */
  | 'viewer_key'
  /** 401 UNAUTHORIZED off loopback, or through a web server: no key, or a wrong one. */
  | 'remote_bad_key'
  /** 401 company_token_required: no key sent. */
  | 'no_key'
  /** 401 company_token_required: a key that is no company's. */
  | 'unknown_key'
  /** 401 company_token_required: an archived company's key. */
  | 'archived_company'
  /** 401 company_token_required: the key of a folder that didn't open. */
  | 'unopened_company'
  /** #83: 403: the company is bound to a workspace, and the call named none. */
  | 'workspace_required'
  /** #83: 403: the company is bound to another workspace than the call's. */
  | 'workspace_mismatch'
  /** #83: 403: the call's workspace is bound to another company. */
  | 'workspace_has_company';

const REASONS: Record<RefusalReason, string> = {
  cashier_sign_ins: 'UNAUTHORIZED',
  person_sign_ins: 'UNAUTHORIZED',
  agent_key_always: 'UNAUTHORIZED',
  approver_key: 'FORBIDDEN',
  owner_key: 'FORBIDDEN',
  cashier_key: 'CASHIER_NOT_ALLOWED',
  viewer_key: 'VIEWER_NOT_ALLOWED',
  remote_bad_key: 'UNAUTHORIZED',
  no_key: 'company_token_required',
  unknown_key: 'company_token_required',
  archived_company: 'company_token_required',
  unopened_company: 'company_token_required',
  workspace_required: 'workspace_required',
  workspace_mismatch: 'workspace_mismatch',
  workspace_has_company: 'workspace_has_company',
};

/** The key of a person's sign-in, sent to the agent tools. */
const PERSON_KEYS: readonly RefusalReason[] = [
  'approver_key',
  'owner_key',
  'cashier_key',
  'viewer_key',
];
export const isPersonKey = (reason: unknown): reason is RefusalReason =>
  (PERSON_KEYS as readonly unknown[]).includes(reason);

/**
 * Reasons whose run stays up until dismissed: a key where it shouldn't be
 * (a person's key with the agent, lead r94; #83: the company's agent key
 * used from another workspace, or without one once bound). The agent's own
 * good call says nothing about where else that key is.
 */
const STAY_UNTIL_DISMISSED: readonly RefusalReason[] = [
  ...PERSON_KEYS,
  'workspace_required',
  'workspace_mismatch',
  'workspace_has_company',
];

export const RING = 20;
export const WRITE_EVERY_MS = 60_000;
/** An installation alert goes after this long without a new refusal. */
export const INSTALLATION_AGE_MS = 7 * 24 * 3600_000;
const FILE = 'agent-refusals.json';
const INSTALLATION_FILE = 'installation-agent-refusals.json';

export interface Refusal {
  reason: RefusalReason;
  /** A tool of the manifest, else null. */
  tool: string | null;
  keySent: boolean;
  /** The refused folder whose key it was (installation scope only). */
  companyId?: string | null;
  /**
   * #83 (ui-dev r121 3d, core-dev r87 note 6): the workspace the refused
   * call named, when it was a slug; and, for workspace_has_company, the
   * company that workspace keeps. Neither is a secret: both are the owner's.
   */
  workspaceSlug?: string | null;
  heldBy?: string | null;
  /**
   * lead r113 (Product/UX's P4 look, S3): a workspace_has_company from a
   * workspace two folders are set to (a tie), which keeps no company's
   * books. Names nothing, so a further company's approver sees it too.
   */
  tied?: boolean;
}

interface Bucket {
  code: string;
  reason: RefusalReason;
  companyId: string | null;
  firstAt: string;
  lastAt: string;
  count: number;
  lastTool: string | null;
  lastWorkspaceSlug: string | null;
  lastHeldBy: string | null;
  lastTied: boolean;
}

interface Entry {
  at: string;
  code: string;
  reason: RefusalReason;
  tool: string | null;
  keySent: boolean;
  companyId: string | null;
  workspaceSlug: string | null;
  heldBy: string | null;
  tied: boolean;
  count: number;
}

/**
 * Who closed the alert last: its approver; Pacioli on a new approver key;
 * or (#83 P4) the owner's act on the company's agent key or workspace.
 */
export type OwnerWorkspaceAct =
  | 'agent_key_replaced'
  | 'workspace_linked'
  | 'workspace_unlinked';
export type DismissedBy = 'approver' | 'key_replaced' | OwnerWorkspaceAct;
const DISMISSED_BY: readonly DismissedBy[] = [
  'approver',
  'key_replaced',
  'agent_key_replaced',
  'workspace_linked',
  'workspace_unlinked',
];
const WORKSPACE_REFUSALS: readonly RefusalReason[] = [
  'workspace_required',
  'workspace_mismatch',
  'workspace_has_company',
];

/** A call without the company's agent key: when, and if it was answered. */
export interface WithoutKey {
  at: string;
  answered: boolean;
}

interface Scope {
  /** The current episode: since the scope was last resolved or dismissed. */
  buckets: Bucket[];
  recent: Entry[];
  /** The last agent call to this company that sent its agent key. */
  keyInUseAt: string | null;
  /** Issue 372: the last one that came without it. */
  withoutKey: WithoutKey | null;
  dismissedAt: string | null;
  dismissedBy: DismissedBy | null;
}

interface Held {
  scopeId: string;
  scope: Scope;
  dirty: boolean;
  lastWrite: number;
  timer: NodeJS.Timeout | null;
  /** Where it is kept, or null (in memory only). */
  file: string | null;
}

let now = () => Date.now();
const held = new Map<string, Held>();
let writes = 0;

/** For tests: how many times a record was written to its file. */
export function agentRefusalWrites(): number {
  return writes;
}

/** For tests: the clock (ms). */
export function setRefusalClock(clock: (() => number) | null): void {
  now = clock ?? (() => Date.now());
}

/** For tests and close: write what's pending, then forget everything. */
export function resetAgentRefusals(): void {
  flushAgentRefusals();
  for (const h of held.values()) if (h.timer) clearTimeout(h.timer);
  held.clear();
}

const iso = (ms: number) => new Date(ms).toISOString();

/** The manifest's tool of that name, else null (the caller's text). */
export function manifestTool(name: unknown): string | null {
  return typeof name === 'string' &&
    Object.prototype.hasOwnProperty.call(AGENT_TOOLS, name)
    ? name
    : null;
}

function fileOf(scopeId: string): string | null {
  if (scopeId !== INSTALLATION) return besideCompanyFile(scopeId, FILE);
  const root = companiesRoot();
  return root ? path.join(path.dirname(root), INSTALLATION_FILE) : null;
}

const empty = (): Scope => ({
  buckets: [],
  recent: [],
  keyInUseAt: null,
  withoutKey: null,
  dismissedAt: null,
  dismissedBy: null,
});

/**
 * lead r99: when Pacioli itself made the company a new approver key at this
 * start, else null. Only main's is ever made again: the launcher writes
 * approver.token when there is none, and says so (with the time) in
 * PACIOLI_APPROVER_TOKEN_CREATED_AT, which it sets or clears at every start.
 * A further company's key is made once, with its new folder (no record yet),
 * and never replaced by Pacioli: an owner who replaces it dismisses the
 * alert. A key file's time is never read: a touched or copied file is the
 * same key.
 */
function approverKeyCreatedAt(scopeId: string): number | null {
  if (scopeId !== MAIN_COMPANY) return null;
  const v = process.env.PACIOLI_APPROVER_TOKEN_CREATED_AT?.trim();
  return v && isIso(v) ? Date.parse(v) : null;
}

/**
 * A stamp: something Date.parse reads that has a four-digit year and a time
 * of day (ISO as Pacioli writes it, or another full date format, put back in
 * ISO by asIso). verifier-2 r72 note 2: a bare "1" or "2026" isn't one.
 */
const isIso = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length <= 40 &&
  /\d{4}/.test(v) &&
  /\d{1,2}:\d{2}/.test(v) &&
  !Number.isNaN(Date.parse(v));
/**
 * verifier-2 r69 note 3: a stamp read back is written the one way Pacioli
 * writes it (ISO, UTC, ms), so the string order the record relies on holds
 * for a file in another date format.
 */
const asIso = (v: unknown): string | null =>
  isIso(v) ? iso(Date.parse(v)) : null;
const isReason = (v: unknown): v is RefusalReason =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(REASONS, v);
const isCount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
const folderId = (v: unknown): string | null =>
  typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v) ? v : null;
const slugOf = (v: unknown): string | null =>
  typeof v === 'string' && WORKSPACE_SLUG.test(v) ? v : null;

/**
 * A file read back: only what this module writes is taken (Pacioli's own
 * reasons and codes, times, counts, manifest tool names, folder ids);
 * anything else in it is dropped. `rewrite`: what is kept differs from the
 * file (a stamp capped or put in ISO), so it is written back (verifier-2 r69
 * note 1): a restart then reads the capped time, not the future one again.
 */
function parseScope(text: string): { scope: Scope; rewrite: boolean } {
  const out = empty();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { scope: out, rewrite: false };
  }
  if (!raw || typeof raw !== 'object') return { scope: out, rewrite: false };
  const r = raw as Record<string, unknown>;
  // A stamp kept in another form than the file's (not already ISO).
  let reformatted = false;
  const stamp = (v: unknown): string | null => {
    const s = asIso(v);
    if (s !== null && s !== v) reformatted = true;
    return s;
  };
  out.keyInUseAt = stamp(r.keyInUseAt);
  const w = (r.withoutKey ?? {}) as Record<string, unknown>;
  const withoutAt = stamp(w.at);
  if (withoutAt)
    out.withoutKey = { at: withoutAt, answered: w.answered === true };
  out.dismissedAt = stamp(r.dismissedAt);
  out.dismissedBy = out.dismissedAt
    ? DISMISSED_BY.includes(r.dismissedBy as DismissedBy)
      ? (r.dismissedBy as DismissedBy)
      : 'approver'
    : null;
  for (const b of Array.isArray(r.buckets) ? r.buckets : []) {
    const x = (b ?? {}) as Record<string, unknown>;
    if (!isReason(x.reason) || !isIso(x.firstAt) || !isIso(x.lastAt)) continue;
    if (!isCount(x.count)) continue;
    out.buckets.push({
      code: REASONS[x.reason],
      reason: x.reason,
      companyId: folderId(x.companyId),
      firstAt: stamp(x.firstAt)!,
      lastAt: stamp(x.lastAt)!,
      count: x.count,
      lastTool: manifestTool(x.lastTool),
      lastWorkspaceSlug: slugOf(x.lastWorkspaceSlug),
      lastHeldBy: folderId(x.lastHeldBy),
      lastTied: x.reason === 'workspace_has_company' && x.lastTied === true,
    });
  }
  for (const e of Array.isArray(r.recent) ? r.recent.slice(0, RING) : []) {
    const x = (e ?? {}) as Record<string, unknown>;
    if (!isReason(x.reason) || !isIso(x.at) || !isCount(x.count)) continue;
    out.recent.push({
      at: stamp(x.at)!,
      code: REASONS[x.reason],
      reason: x.reason,
      tool: manifestTool(x.tool),
      keySent: x.keySent === true,
      companyId: folderId(x.companyId),
      workspaceSlug: slugOf(x.workspaceSlug),
      heldBy: folderId(x.heldBy),
      tied: x.reason === 'workspace_has_company' && x.tied === true,
      count: x.count,
    });
  }
  const capped = capFuture(out);
  return { scope: out, rewrite: reformatted || capped };
}

/**
 * lead r88 (verifier-2 r68 note): a stamp from the future, read back, is
 * capped at the read time. A clock that was ahead and was put right would
 * otherwise floor every later refusal at that future time (a refusal is
 * stamped no earlier than the last resolve or dismissal), and merge them
 * all into one minute. The order is kept: a resolve or a dismissal that
 * covered the refusals stays 1 ms after them, so a closed alert stays
 * closed, and an open one stays open.
 */
function capFuture(s: Scope): boolean {
  const t = now();
  const rawLast = ms(lastAt(s));
  let capped = false;
  const cap = (v: string) => {
    if (Date.parse(v) <= t) return v;
    capped = true;
    return iso(t);
  };
  for (const b of s.buckets) {
    b.firstAt = cap(b.firstAt);
    b.lastAt = cap(b.lastAt);
  }
  for (const e of s.recent) e.at = cap(e.at);
  const last = ms(lastAt(s));
  const after = (v: string | null): string | null => {
    if (v === null) return null;
    const covered = Date.parse(v) > rawLast;
    const c = cap(v);
    return covered && Date.parse(c) <= last ? iso(last + 1) : c;
  };
  s.keyInUseAt = after(s.keyInUseAt);
  if (s.withoutKey) s.withoutKey.at = cap(s.withoutKey.at);
  s.dismissedAt = after(s.dismissedAt);
  return capped;
}

function hold(scopeId: string): Held {
  let h = held.get(scopeId);
  if (h) return h;
  const file = fileOf(scopeId);
  let scope = empty();
  let rewrite = false;
  if (file) {
    try {
      ({ scope, rewrite } = parseScope(fs.readFileSync(file, 'utf8')));
    } catch {
      // none yet, or unreadable: start empty
    }
  }
  h = { scopeId, scope, dirty: false, lastWrite: 0, timer: null, file };
  held.set(scopeId, h);
  if (!closeIfKeyReplaced(h) && rewrite) changed(h);
  return h;
}

/**
 * lead r97 (Product/UX r2 proposal, decided), narrowed by lead r99: the
 * approver key's alert closes by itself only on a real replacement. When
 * the record is first read after a start (the only time a key can have
 * changed), an open run with an approver_key refusal is closed as
 * `key_replaced` if Pacioli made a new key at this start, after the run's
 * last approver_key refusal (approverKeyCreatedAt): recorded like a
 * dismissal (dismissedAt, by key_replaced). A touched or copied key file,
 * or a key Pacioli didn't make, leaves it open, for the owner to dismiss. A
 * refusal after the new key (the agent sent the new one) starts a new run.
 * The key is never read, logged or kept here. True when it closed it.
 */
function closeIfKeyReplaced(h: Held): boolean {
  const s = h.scope;
  const leaked = s.buckets.find((b) => b.reason === 'approver_key');
  if (!leaked || !isOpen(h.scopeId, s, now())) return false;
  const createdAt = approverKeyCreatedAt(h.scopeId);
  if (createdAt === null || !(createdAt > ms(leaked.lastAt))) return false;
  s.dismissedAt = stampAfterRefusals(s);
  s.dismissedBy = 'key_replaced';
  console.log(
    `[pacioli] ${h.scopeId}: the approver key was replaced after the agent sent the old one; that alert is closed`
  );
  changed(h, true);
  return true;
}

function write(h: Held): void {
  h.dirty = false;
  h.lastWrite = now();
  // The data folder may be known only now (the setup page made main).
  h.file = h.file ?? fileOf(h.scopeId);
  if (!h.file) return;
  const tmp = `${h.file}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(h.scope)}\n`, { mode: 0o600 });
    fs.chmodSync(tmp, 0o600);
    fs.renameSync(tmp, h.file);
    writes += 1;
  } catch (e) {
    console.error(
      `[pacioli] could not keep the agent's refused calls in ${h.file}: ${
        (e as Error).message
      }`
    );
  }
}

/** At most once per WRITE_EVERY_MS; `force` writes now (a dismissal). */
function changed(h: Held, force = false): void {
  h.dirty = true;
  const wait = h.lastWrite + WRITE_EVERY_MS - now();
  if (force || wait <= 0) {
    if (h.timer) clearTimeout(h.timer);
    h.timer = null;
    write(h);
    return;
  }
  if (h.timer) return;
  h.timer = setTimeout(() => {
    h.timer = null;
    if (h.dirty) write(h);
  }, wait);
  h.timer.unref?.();
}

/** Writes every scope with something pending (server close). */
export function flushAgentRefusals(): void {
  for (const h of held.values()) {
    if (h.timer) clearTimeout(h.timer);
    h.timer = null;
    if (h.dirty) write(h);
  }
}

const lastAt = (s: Scope): string | null =>
  s.buckets.reduce<string | null>(
    (m, b) => (m === null || b.lastAt > m ? b.lastAt : m),
    null
  );

const ms = (v: string | null): number => (v ? Date.parse(v) : -Infinity);

/**
 * Whether the scope's alert is up at `t`. verifier-2 r67: by the order of
 * the stamps, never a tie. A resolve (the agent's keyed call) or a
 * dismissal is stamped strictly after the refusals it covers, and a refusal
 * no earlier than the last resolve or dismissal, so one in the same
 * millisecond as either is still counted and still shown.
 */
function isOpen(scopeId: string, s: Scope, t: number): boolean {
  const last = lastAt(s);
  if (!last) return false;
  const lastMs = ms(last);
  if (ms(s.dismissedAt) > lastMs) return false;
  // ui-dev r112: the installation's age rule comes before the approver
  // key's below. Fine as it is: the installation scope never holds an
  // approver_key refusal (only company_token_required ones, no company
  // resolved); an approver key sent to the agent tools is the company's.
  if (scopeId === INSTALLATION) return t - lastMs < INSTALLATION_AGE_MS;
  // lead r94 (Product/UX recheck r2): the agent's own key doesn't replace a
  // leaked approver key, so an episode with an approver_key refusal stays up
  // until the owner dismisses it (with the reason, e.g. "Replaced it").
  // #83: so does one where the agent key came from the wrong workspace.
  if (s.buckets.some((b) => STAY_UNTIL_DISMISSED.includes(b.reason)))
    return true;
  return !(ms(s.keyInUseAt) > lastMs);
}

/** A resolve's or a dismissal's stamp: after every refusal it covers. */
function stampAfterRefusals(s: Scope): string {
  return iso(Math.max(now(), ms(lastAt(s)) + 1));
}

/**
 * Records one refused agent call. Never throws: the caller's answer is
 * decided already and doesn't change.
 */
export function recordAgentRefusal(scopeId: string, r: Refusal): void {
  try {
    const h = hold(scopeId);
    const s = h.scope;
    // Never before the last resolve or dismissal (a tie is the refusal's).
    const t = Math.max(now(), ms(s.keyInUseAt), ms(s.dismissedAt));
    const at = iso(t);
    // A new episode once the last one was resolved, dismissed or aged out.
    if (s.buckets.length && !isOpen(scopeId, s, t)) s.buckets = [];
    const code = REASONS[r.reason];
    const companyId =
      scopeId === INSTALLATION ? folderId(r.companyId ?? null) : null;
    const tool = manifestTool(r.tool);
    const workspaceSlug = slugOf(r.workspaceSlug);
    const heldBy =
      r.reason === 'workspace_has_company' ? folderId(r.heldBy) : null;
    const tied = r.reason === 'workspace_has_company' && r.tied === true;
    // tools r115 (verifier-2 r80 note 2): a tie's has_company refusals keep
    // a bucket of their own, so an untied one (the workspace keeps another
    // company) neither adds to the tie line's count nor loses its own line.
    const bucket = s.buckets.find(
      (b) =>
        b.reason === r.reason &&
        b.companyId === companyId &&
        b.lastTied === tied
    );
    if (bucket) {
      bucket.count += 1;
      bucket.lastAt = at;
      bucket.lastTool = tool;
      bucket.lastWorkspaceSlug = workspaceSlug;
      bucket.lastHeldBy = heldBy;
      bucket.lastTied = tied;
    } else {
      s.buckets.push({
        code,
        reason: r.reason,
        companyId,
        firstAt: at,
        lastAt: at,
        count: 1,
        lastTool: tool,
        lastWorkspaceSlug: workspaceSlug,
        lastHeldBy: heldBy,
        lastTied: tied,
      });
    }
    const head = s.recent[0];
    if (
      head &&
      head.reason === r.reason &&
      head.tool === tool &&
      head.keySent === r.keySent &&
      head.companyId === companyId &&
      head.workspaceSlug === workspaceSlug &&
      head.heldBy === heldBy &&
      head.tied === tied &&
      head.at.slice(0, 16) === at.slice(0, 16)
    ) {
      head.count += 1;
    } else {
      s.recent.unshift({
        at,
        code,
        reason: r.reason,
        tool,
        keySent: r.keySent,
        companyId,
        workspaceSlug,
        heldBy,
        tied,
        count: 1,
      });
      if (s.recent.length > RING) s.recent.length = RING;
    }
    changed(h);
  } catch (e) {
    console.error(
      `[pacioli] could not record a refused agent call: ${(e as Error).message}`
    );
  }
}

/**
 * An agent call to `companyId` answered: with its agent key (`keyed`), it
 * resolves the company's alert, unless the episode has an approver_key
 * refusal (that one waits for a dismissal; see isOpen). Kept (written) only
 * when it is the first keyed call after a refusal (or the first ever).
 */
export function recordAgentSuccess(companyId: string, keyed: boolean): void {
  if (!keyed) return;
  try {
    const h = hold(companyId);
    const s = h.scope;
    const before = s.keyInUseAt;
    s.keyInUseAt = stampAfterRefusals(s);
    // Written when it resolves an alert (or is the first), not every call.
    const last = lastAt(s);
    if (!before || (last && ms(before) <= ms(last))) changed(h);
  } catch (e) {
    console.error(
      `[pacioli] could not record the agent's call: ${(e as Error).message}`
    );
  }
}

/**
 * Issue 372: an agent call to `companyId` came without its agent key, so the
 * owner can see that always asking for the key would stop an agent (or has
 * stopped one). It opens and closes no alert. Only the time and whether it
 * was answered are kept, never what was sent.
 */
export function recordCallWithoutKey(
  companyId: string,
  answered: boolean
): void {
  try {
    const h = hold(companyId);
    h.scope.withoutKey = { at: iso(now()), answered };
    changed(h);
  } catch (e) {
    console.error(
      `[pacioli] could not record a call without the key: ${
        (e as Error).message
      }`
    );
  }
}

/** The owner (or the company's approver) dismissed the alert. */
export function dismissAgentRefusals(scopeId: string): string {
  const h = hold(scopeId);
  h.scope.dismissedAt = stampAfterRefusals(h.scope);
  h.scope.dismissedBy = 'approver';
  changed(h, true);
  return h.scope.dismissedAt;
}

/**
 * #83 P4 (Product/UX S3-4; lead r110, r112): the owner's Replace agent key,
 * Unlink or Link on a company closes that company's workspace alert, as a
 * new approver key closes #68's (`key_replaced`): the act is what the alert
 * asked for. Recorded like a dismissal (dismissedAt, by the act). Only an
 * open episode with a workspace refusal and no person's key in it: a leaked
 * one is fixed by neither a new agent key nor a link. A later
 * refusal starts a new episode, so the alert opens again. Never throws (the
 * act is done already). True when it closed it.
 */
export function closeWorkspaceAlert(
  scopeId: string,
  by: OwnerWorkspaceAct
): boolean {
  try {
    const h = hold(scopeId);
    const s = h.scope;
    if (!isOpen(scopeId, s, now())) return false;
    if (!s.buckets.some((b) => WORKSPACE_REFUSALS.includes(b.reason)))
      return false;
    if (s.buckets.some((b) => isPersonKey(b.reason))) return false;
    s.dismissedAt = stampAfterRefusals(s);
    s.dismissedBy = by;
    console.log(
      `[pacioli] ${scopeId}: the owner's act (${by}) closes its workspace alert`
    );
    changed(h, true);
    return true;
  } catch (e) {
    console.error(
      `[pacioli] could not close ${scopeId}'s workspace alert: ${
        (e as Error).message
      }`
    );
    return false;
  }
}

export interface RefusalView {
  /** The alert is up: refused since the agent last used its key (or a dismissal). */
  open: boolean;
  /** The current episode: every refusal since the last resolve or dismissal. */
  count: number;
  firstAt: string | null;
  last: {
    at: string;
    code: string;
    reason: RefusalReason;
    tool: string | null;
    companyId: string | null;
    workspaceSlug: string | null;
    heldBy: string | null;
    tied: boolean;
  } | null;
  byReason: {
    code: string;
    reason: RefusalReason;
    companyId: string | null;
    count: number;
    firstAt: string;
    lastAt: string;
    lastTool: string | null;
    lastWorkspaceSlug: string | null;
    lastHeldBy: string | null;
    lastTied: boolean;
  }[];
  keyInUseAt: string | null;
  withoutKey: WithoutKey | null;
  dismissedAt: string | null;
  /**
   * Who closed it last: its approver, Pacioli when the approver key was
   * replaced, or (#83 P4) the owner's act on the agent key or workspace.
   */
  dismissedBy: DismissedBy | null;
  recent: Entry[];
}

export function agentRefusalsView(scopeId: string): RefusalView {
  const s = hold(scopeId).scope;
  const byReason = [...s.buckets]
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1))
    .map((b) => ({
      code: b.code,
      reason: b.reason,
      companyId: b.companyId,
      count: b.count,
      firstAt: b.firstAt,
      lastAt: b.lastAt,
      lastTool: b.lastTool,
      lastWorkspaceSlug: b.lastWorkspaceSlug,
      lastHeldBy: b.lastHeldBy,
      lastTied: b.lastTied,
    }));
  const top = byReason[0];
  return {
    open: isOpen(scopeId, s, now()),
    count: byReason.reduce((n, b) => n + b.count, 0),
    firstAt: byReason.reduce<string | null>(
      (m, b) => (m === null || b.firstAt < m ? b.firstAt : m),
      null
    ),
    last: top
      ? {
          at: top.lastAt,
          code: top.code,
          reason: top.reason,
          tool: top.lastTool,
          companyId: top.companyId,
          workspaceSlug: top.lastWorkspaceSlug,
          heldBy: top.lastHeldBy,
          tied: top.lastTied,
        }
      : null,
    byReason,
    keyInUseAt: s.keyInUseAt,
    withoutKey: s.withoutKey ? { ...s.withoutKey } : null,
    dismissedAt: s.dismissedAt,
    dismissedBy: s.dismissedBy,
    recent: s.recent.map((e) => ({ ...e })),
  };
}
