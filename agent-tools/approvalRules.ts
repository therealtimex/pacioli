/**
 * Issue 359: who has to approve what. The owner's rules, as kept in the
 * company file, and whether they can be trusted.
 *
 * - `ApprovalRuleSet` has one row per version, only ever added to. "No rules
 *   any more" is a version too, with an empty list. Each names the hash of
 *   the row before it (`prevHash`) and is signed with the approver key (an
 *   HMAC, as decisions are).
 * - **Only today's key counts.** A version signed with a key that has been
 *   replaced can't be checked, and the `keyId` it names is no proof: anyone
 *   who can write to the file could add looser rules under a made-up id.
 * - **The head** is the highest version that today's key verifies. The rules
 *   are in force when
 *   1. the file has exactly the versions up to the head's, each once,
 *      joined by their hashes, and no other row, and
 *   2. every decision and recorded change that names a version names one of
 *      these, by number and hash. Whether the row that names it is signed
 *      doesn't matter: a forged one can only stop postings, never loosen.
 *   What an owner's confirmation put aside is left out of both. Only the
 *   head's own signed list (`setAside`) says what that is; a version saved
 *   later carries it on.
 * - Otherwise nothing is approved or posted until the owner confirms which
 *   rules apply. If today's key verifies any version, only such a version is
 *   offered: the others weren't signed with it, whatever they say.
 * - Numbers never jump: a confirmation is one above the version it builds
 *   on. So they can repeat after a restore, and a version is always meant by
 *   number and hash. If the head's chain is broken, the confirmation starts a
 *   new one, one above the head: below it, the old head would stay the
 *   highest that verifies, and no confirmation would ever count.
 *
 * Without a rule row, and without a row that names a version, a company has
 * no rules: `{ state: 'none' }`, and no key is asked for.
 *
 * What this can't tell: a file from which the rules and every row that names
 * a version were removed, from one that never had rules. In the same way,
 * who can write to the file and has an older copy of it can put the owner's
 * older rules back, never rules of their own. And whoever has the approver
 * key can sign new ones.
 *
 * Read from the file at each use, never cached: a cache would miss a change
 * of the file's bytes made outside Pacioli.
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { ApprovalRule, parseRules, savedRules } from './approvalRuleShape';
import {
  AGENT_APPROVAL,
  getApproval,
  keyIdFor,
  requireApproverToken,
  signatureValid,
} from './approvals';
import { AGENT_APPROVAL_BATCH, batchSignatureValid, getBatch } from './batches';
import { AgentToolError } from './errors';
import {
  approverActionVerifies,
  APPROVER_ACTION,
  nextActionId,
  recordApproverAction,
} from './selfApproval';
import { canonical } from './store';

export const APPROVAL_RULE_SET = ModelNameEnum.ApprovalRuleSet;
export const SET_APPROVAL_RULES = 'set_approval_rules';
export const CONFIRM_APPROVAL_RULES = 'accept_restored_rules';

/** No number above this is a version, or calculated with. */
export const MAX_RULES_VERSION = 1_000_000;

const isVersion = (v: unknown): v is number =>
  Number.isInteger(v) &&
  (v as number) >= 1 &&
  (v as number) <= MAX_RULES_VERSION;

/* ------------------------------------------------------------------ */
/* A version, its hash and its signature                               */
/* ------------------------------------------------------------------ */

/**
 * Why the rules can't be trusted:
 * - `changed`: a version is missing, doubled, altered, or not signed with
 *   today's key although something later or earlier is;
 * - `cannot_check`: today's key verifies nothing that belongs to the rules.
 *   The key was replaced, or somebody else wrote them: Pacioli can't tell;
 * - `older`: the versions are whole, but something names one that the file
 *   doesn't have;
 * - `unknown_rule`: the head is whole, but this version of Pacioli doesn't
 *   know all it asks for.
 */
export type UnverifiedWhy =
  | 'changed'
  | 'cannot_check'
  | 'older'
  | 'unknown_rule';

/** `set`: saved in the ordinary way; else why the owner had to confirm. */
export type VersionCause = 'set' | UnverifiedWhy;

/**
 * What a version says. All of it is signed, and nothing else of a row (its
 * name, when it was created) is read, shown or used.
 */
const SIGNED_COLUMNS = [
  'version',
  'rules',
  'prevHash',
  'cause',
  'reason',
  'took',
  'unchecked',
  'setAside',
  'setBy',
  'setAt',
  'actionId',
  'keyId',
] as const;
type Content = Record<typeof SIGNED_COLUMNS[number], unknown>;
type Stored = Content & { signature: unknown };
/** A stored row and its hash: of all it says, and its signature. */
type Row = Stored & { hash: string };

/** A version is always meant by its number and its hash. */
interface VersionRef {
  version: number;
  hash: string;
}
/** A rule row (without a name), or a row of `table` that names a version. */
interface AsideRow {
  table: string;
  name?: string;
  version: unknown;
  hash: unknown;
}
/** Where a confirmed version's rules came from. */
export type Took =
  | { from: 'file' | 'copy'; version: number; hash: string }
  | {
      from: 'typed';
    };

/**
 * The values as they are stored, with their types: `null` left out, so a
 * column added later changes neither the hash nor the signature of the rows
 * before it. What is stored in another form is then another row, which
 * nobody signed, and a confirmation can put it aside.
 */
function payloadOf(row: Content): string {
  const signed: Record<string, unknown> = { v: 'rules-1' };
  for (const c of SIGNED_COLUMNS) signed[c] = row[c] ?? undefined;
  return canonical(signed);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const withHash = (row: Stored): Row => ({
  ...row,
  hash: sha256(canonical([payloadOf(row), row.signature ?? null])),
});
const signatureOf = (token: string, row: Content) =>
  createHmac('sha256', token).update(payloadOf(row)).digest('hex');

function verifies(token: string, row: Row): boolean {
  const { signature } = row;
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature))
    return false;
  return timingSafeEqual(
    Buffer.from(signatureOf(token, row), 'hex'),
    Buffer.from(signature, 'hex')
  );
}

function jsonList<T>(json: unknown): T[] {
  try {
    const v = JSON.parse(String(json ?? '[]')) as unknown;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}
const asideKey = (a: AsideRow) =>
  canonical([a.table, a.name ?? null, a.version ?? null, a.hash ?? null]);

/* ------------------------------------------------------------------ */
/* Reading the file                                                    */
/* ------------------------------------------------------------------ */

/**
 * Every row, the highest number first. Rows with one hash say the same and
 * are read as one: a copy could never be put aside without the original.
 */
async function ruleRows(fyo: Fyo): Promise<Row[]> {
  const stored = (await fyo.db.getAllRaw(APPROVAL_RULE_SET, {
    fields: [...SIGNED_COLUMNS, 'signature'],
  })) as Stored[];
  const rows = new Map(stored.map(withHash).map((r) => [r.hash, r]));
  const order = (r: Row) =>
    isVersion(r.version) ? r.version : MAX_RULES_VERSION + 1;
  return [...rows.values()].sort(
    (a, b) => order(b) - order(a) || (a.hash < b.hash ? -1 : 1)
  );
}

/**
 * From `row` down to where its chain starts, joined by hash and without a
 * gap; null when it breaks off. It starts at version 1, or at a confirmation
 * that had nothing whole to build on (`confirmApprovalRules`).
 */
function chainOf(row: Row, byHash: Map<string, Row>): Row[] | null {
  const chain: Row[] = [];
  let at: Row | undefined = row;
  while (at) {
    if (!isVersion(at.version)) return null;
    chain.push(at);
    if (at.prevHash === null) return chain;
    const before: Row | undefined = byHash.get(String(at.prevHash));
    if (before?.version !== at.version - 1) return null;
    at = before;
  }
  return null;
}

const namingTables = () => [
  AGENT_APPROVAL,
  AGENT_APPROVAL_BATCH,
  APPROVER_ACTION,
];

/** The decisions and recorded changes that name a version not in `chain`. */
async function namingOthers(fyo: Fyo, chain: Row[]): Promise<AsideRow[]> {
  const inChain = new Set(chain.map((r) => canonical([r.version, r.hash])));
  const found: AsideRow[] = [];
  for (const table of namingTables()) {
    // The pairs first: a file has many decisions, and few versions.
    const pairs = (await fyo.db.getAllRaw(table, {
      fields: ['rulesVersion', 'rulesHash'],
      groupBy: ['rulesVersion', 'rulesHash'],
      orderBy: 'rulesVersion',
    })) as { rulesVersion: unknown; rulesHash: unknown }[];
    for (const { rulesVersion, rulesHash } of pairs) {
      // A row that names none has 0, or nothing if it is older than the column.
      if (!rulesVersion && rulesHash === null) continue;
      if (inChain.has(canonical([rulesVersion, rulesHash]))) continue;
      const rows = (await fyo.db.getAllRaw(table, {
        fields: ['name', 'rulesVersion', 'rulesHash'],
        filters: rulesVersion
          ? { rulesVersion: ['=', rulesVersion as number] }
          : { rulesHash: rulesHash as string },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string; rulesVersion: unknown; rulesHash: unknown }[];
      for (const r of rows)
        if (r.rulesVersion === rulesVersion && r.rulesHash === rulesHash)
          found.push({
            table,
            name: r.name,
            version: rulesVersion,
            hash: rulesHash,
          });
    }
  }
  return found;
}

/** Whether today's key verifies a decision or a change that names a version. */
async function anyNamingRowVerifies(fyo: Fyo, token: string): Promise<boolean> {
  const checks: [string, (name: string) => Promise<boolean>][] = [
    [APPROVER_ACTION, (name) => approverActionVerifies(fyo, token, name)],
    [
      AGENT_APPROVAL_BATCH,
      async (name) => {
        const b = await getBatch(fyo, name);
        return !!b && batchSignatureValid(token, b);
      },
    ],
    [
      AGENT_APPROVAL,
      async (name) => {
        const a = await getApproval(fyo, name);
        return !!a && signatureValid(token, a);
      },
    ],
  ];
  for (const [table, check] of checks) {
    const rows = (await fyo.db.getAllRaw(table, {
      fields: ['name'],
      filters: { rulesVersion: ['>=', 1] },
      orderBy: 'name',
      order: 'desc',
    })) as { name: string }[];
    for (const { name } of rows) if (await check(name)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* The rules in force                                                  */
/* ------------------------------------------------------------------ */

/** A version the owner may confirm. */
export interface OfferedVersion extends VersionRef {
  rules: ApprovalRule[];
  /** Who it says set it, and when: checked only if `checked`. */
  setBy: string;
  setAt: string;
  /** Signed with today's key. */
  checked: boolean;
}

export type RulesState =
  | { state: 'none' }
  | ({
      state: 'inForce';
      rules: ApprovalRule[];
      setBy: string;
      setAt: string;
      cause: VersionCause;
    } & VersionRef)
  | {
      state: 'unverified';
      why: UnverifiedWhy;
      /** The highest number named that the file doesn't have, or null. */
      missing: number | null;
      /** What the owner can choose from, besides typing the rules in. */
      offered: OfferedVersion[];
      /** What the owner was shown: sent back with the confirmation. */
      seen: string;
    };
type Unverified = Extract<RulesState, { state: 'unverified' }>;

interface Reading {
  state: RulesState;
  rows: Row[];
  byHash: Map<string, Row>;
  /** The head and the versions below it, when they are whole. */
  chain: Row[];
}

async function read(fyo: Fyo): Promise<Reading> {
  const rows = await ruleRows(fyo);
  const byHash = new Map(rows.map((r) => [r.hash, r]));
  if (!rows.length && !(await namingOthers(fyo, [])).length)
    return { state: { state: 'none' }, rows, byHash, chain: [] };

  const token = requireApproverToken(fyo);
  const signed = rows.filter((r) => isVersion(r.version) && verifies(token, r));
  const head = signed[0] as Row | undefined;
  const aside = new Set(jsonList<AsideRow>(head?.setAside).map(asideKey));
  const kept = rows.filter((r) => !aside.has(asideKey(ruleAside(r))));
  const chain = (head && chainOf(head, byHash)) ?? [];
  const whole =
    !!head &&
    signed[1]?.version !== head.version &&
    chain.length === kept.length &&
    chain.every((r) => kept.includes(r));
  const strangers = (await namingOthers(fyo, chain)).filter(
    (r) => !aside.has(asideKey(r))
  );
  const rules = head ? savedRules(String(head.rules)) : null;

  if (head && whole && !strangers.length && rules)
    return {
      state: {
        state: 'inForce',
        version: head.version as number,
        hash: head.hash,
        rules,
        setBy: String(head.setBy),
        setAt: String(head.setAt),
        cause: head.cause as VersionCause,
      },
      rows,
      byHash,
      chain,
    };

  const known = !!head || (await anyNamingRowVerifies(fyo, token));
  const why: UnverifiedWhy = !known
    ? 'cannot_check'
    : rows.length && !whole
    ? 'changed'
    : strangers.length
    ? 'older'
    : 'unknown_rule';
  const offered: OfferedVersion[] = [];
  // Only the highest that verifies; both, if two have that number.
  const heads = signed.filter((r) => r.version === head?.version);
  for (const r of known ? heads : rows) {
    const itsRules = savedRules(String(r.rules));
    if (!itsRules || !isVersion(r.version)) continue;
    offered.push({
      version: r.version,
      hash: r.hash,
      rules: itsRules,
      setBy: String(r.setBy ?? ''),
      setAt: String(r.setAt ?? ''),
      checked: known,
    });
  }
  const missing = strangers.map((s) => s.version).filter(isVersion);
  return {
    state: {
      state: 'unverified',
      why,
      missing: missing.length ? missing.reduce((a, b) => Math.max(a, b)) : null,
      offered,
      seen: sha256(canonical([why, rows.map((r) => r.hash), strangers])),
    },
    rows,
    byHash,
    chain: whole ? chain : [],
  };
}

const ruleAside = (r: Row): AsideRow => ({
  table: APPROVAL_RULE_SET,
  version: r.version,
  hash: r.hash,
});

/** The company's rules as its file has them now. */
export async function approvalRules(fyo: Fyo): Promise<RulesState> {
  return (await read(fyo)).state;
}

function whyWords(s: Unverified): string {
  switch (s.why) {
    case 'cannot_check':
      return "Pacioli can't check who set this company's approval rules: nothing about them is signed with today's approver key";
    case 'older':
      return `An approval or a recorded change in this company file names ${
        s.missing ? `version ${s.missing}` : 'a version'
      } of the approval rules that the file doesn't have`;
    case 'unknown_rule':
      return "This company's approval rules ask for something this version of Pacioli doesn't know";
    default:
      return "This company's approval rules were changed outside Pacioli, or a version isn't signed with today's approver key";
  }
}

export const unverifiedRules = (s: Unverified) =>
  new AgentToolError(
    'APPROVAL_RULES_UNVERIFIED',
    `${whyWords(
      s
    )}. Nothing is approved or posted until the owner confirms which rules apply. Tell the owner.`,
    { reason: s.why }
  );

/** One version for the owner's history. */
export interface RulesHistoryEntry {
  version: number | null;
  hash: string;
  rules: ApprovalRule[] | null;
  setBy: string;
  setAt: string;
  cause: string;
  reason: string;
  took: Took | null;
  /**
   * `checked`: vouched for by the rules in force, or, without any, signed
   * with today's key. `unchecked`: nothing could check it when the owner
   * confirmed the rules, and that stays so. `setAside`: a confirmation put
   * it aside.
   */
  standing: 'checked' | 'unchecked' | 'setAside';
}

/** Every version in the file, the highest number first. */
export async function rulesHistory(fyo: Fyo): Promise<RulesHistoryEntry[]> {
  const { state, rows, chain } = await read(fyo);
  if (!rows.length) return [];
  const token = requireApproverToken(fyo);
  const inForce = state.state === 'inForce';
  const doubted = new Set(
    chain.flatMap((r) => jsonList<VersionRef>(r.unchecked).map((u) => u.hash))
  );
  const standing = (r: Row) => {
    if (inForce && !chain.includes(r)) return 'setAside';
    const checked = inForce ? !doubted.has(r.hash) : verifies(token, r);
    return checked ? 'checked' : 'unchecked';
  };
  return rows.map((r) => ({
    version: isVersion(r.version) ? r.version : null,
    hash: r.hash,
    rules: savedRules(String(r.rules)),
    setBy: String(r.setBy ?? ''),
    setAt: String(r.setAt ?? ''),
    cause: String(r.cause ?? ''),
    reason: String(r.reason ?? ''),
    took: tookOf(r.took),
    standing: standing(r),
  }));
}

function tookOf(json: unknown): Took | null {
  try {
    return json ? (JSON.parse(String(json)) as Took) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Saving and confirming: the owner's own acts                         */
/* ------------------------------------------------------------------ */

interface OwnersAct {
  approverId: string;
  /** The owner's own words. */
  reason: string;
}

/** The named approvers who can sign in now. */
async function people(fyo: Fyo): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ApproverCredential, {
    fields: ['name', 'credentialKind', 'revokedAt'],
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => r.credentialKind === 'approver' && !r.revokedAt)
    .map((r) => String(r.name));
}

const after = (on: Row | undefined) => ({
  version: on ? (on.version as number) + 1 : 1,
  prevHash: on?.hash ?? null,
});

/** Writes a version and its approver action, both signed. */
async function write(
  fyo: Fyo,
  act: OwnersAct,
  next: {
    action: string;
    version: number;
    prevHash: string | null;
    rules: ApprovalRule[];
    cause: VersionCause;
    took: Took | null;
    unchecked: VersionRef[];
    setAside: AsideRow[];
    detail: Record<string, unknown>;
  }
): Promise<string> {
  const token = requireApproverToken(fyo);
  const { version } = next;
  if (!isVersion(version))
    throw new AgentToolError(
      'CONFLICT',
      `The approval rules can have ${MAX_RULES_VERSION} versions at most. Nothing was saved.`
    );
  const actionId = await nextActionId(fyo);
  const content: Content = {
    version,
    rules: canonical(next.rules),
    prevHash: next.prevHash,
    cause: next.cause,
    reason: act.reason,
    took: next.took ? canonical(next.took) : null,
    unchecked: next.unchecked.length ? canonical(next.unchecked) : null,
    setAside: next.setAside.length ? canonical(next.setAside) : null,
    setBy: act.approverId,
    setAt: new Date().toISOString(),
    actionId,
    keyId: keyIdFor(token),
  };
  const { hash, ...row } = withHash({
    ...content,
    signature: signatureOf(token, content),
  });
  // Two versions can have one number, after a confirmation, and nobody can
  // take this name beforehand.
  const name = `RULES-${String(version).padStart(4, '0')}-${hash.slice(0, 12)}`;
  await fyo.doc
    .getNewDoc(APPROVAL_RULE_SET, { name, ...row } as DocValueMap, false)
    .sync();
  return recordApproverAction(
    fyo,
    {
      action: next.action,
      approverId: act.approverId,
      approverKind: 'human',
      reason: act.reason,
      detail: { version, ...next.detail },
    },
    { id: actionId, token, rulesVersion: version, rulesHash: hash }
  );
}

/**
 * Saves the owner's rules as the next version. Rules that can't be trusted
 * aren't built on: the owner first confirms which apply.
 */
export async function saveApprovalRules(
  fyo: Fyo,
  act: OwnersAct & { rules: unknown }
): Promise<{ changed: boolean; actionId: string | null }> {
  return withDbTransaction(fyo, async () => {
    const { state, chain } = await read(fyo);
    if (state.state === 'unverified') throw unverifiedRules(state);
    const rules = parseRules(act.rules, await people(fyo));
    const before = state.state === 'inForce' ? state.rules : [];
    if (canonical(before) === canonical(rules))
      return { changed: false, actionId: null };
    const on = chain[0] as Row | undefined;
    const actionId = await write(fyo, act, {
      action: SET_APPROVAL_RULES,
      ...after(on),
      rules,
      cause: 'set',
      took: null,
      unchecked: [],
      // Only the head's own list counts, so it is carried on.
      setAside: jsonList<AsideRow>(on?.setAside),
      detail: { before, after: rules },
    });
    return { changed: true, actionId };
  });
}

/** An offered version, by number and hash; or the rules typed in. */
export type RulesChoice = VersionRef | { rules: unknown };

/**
 * The owner decides which rules apply when Pacioli can't trust the file's.
 * `seen` is the state the owner was shown: if the file has changed since,
 * nothing is confirmed.
 */
export async function confirmApprovalRules(
  fyo: Fyo,
  act: OwnersAct & { choice: RulesChoice; seen: string }
): Promise<{ actionId: string }> {
  return withDbTransaction(fyo, async () => {
    const { state, rows, byHash } = await read(fyo);
    if (state.state !== 'unverified')
      throw new AgentToolError(
        'CONFLICT',
        'The approval rules need no confirmation. Nothing was saved.'
      );
    if (act.seen !== state.seen)
      throw new AgentToolError(
        'CONFLICT',
        'The approval rules in the file changed since they were shown. Look at them again. Nothing was saved.'
      );
    const { choice } = act;
    let took: Took = { from: 'typed' };
    let rules: ApprovalRule[];
    if ('rules' in choice) rules = parseRules(choice.rules, await people(fyo));
    else {
      const { version, hash } = choice;
      const offer = state.offered.find(
        (o) => o.version === version && o.hash === hash
      );
      if (!offer)
        throw new AgentToolError(
          'VALIDATION_ERROR',
          'choice: one of the versions shown, or the rules themselves. Nothing was saved.'
        );
      rules = offer.rules;
      took = { from: 'file', version, hash };
    }

    // It builds on the head. If today's key verifies nothing, on the version
    // the owner picked. If that isn't whole, it starts a new chain.
    const token = requireApproverToken(fyo);
    const signed = rows.filter(
      (r) => isVersion(r.version) && verifies(token, r)
    );
    const chosen = 'hash' in choice ? byHash.get(choice.hash) : undefined;
    const heads = signed.filter((r) => r.version === signed[0].version);
    const bases = (signed.length ? heads : chosen ? [chosen] : []).filter((r) =>
      chainOf(r, byHash)
    );
    const on = bases.find((r) => r === chosen) ?? bases[0];
    const chain = (on && chainOf(on, byHash)) ?? [];
    const refOf = (r: Row): VersionRef => ({
      version: r.version as number,
      hash: r.hash,
    });
    const unchecked = signed.length ? [] : chain.map(refOf);
    const setAside = [
      ...rows.filter((r) => !chain.includes(r)).map(ruleAside),
      ...(await namingOthers(fyo, chain)),
    ];
    const actionId = await write(fyo, act, {
      action: CONFIRM_APPROVAL_RULES,
      ...(on || !signed.length
        ? after(on)
        : { version: after(signed[0]).version, prevHash: null }),
      rules,
      cause: state.why,
      took,
      unchecked,
      setAside,
      detail: { why: state.why, took, rules, unchecked, setAside },
    });
    return { actionId };
  });
}
