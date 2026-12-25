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
 *      What an owner's confirmation put aside is left out of both. Only the
 *      head's own signed list (`setAside`) says what that is; a version
 *      saved later carries it on. And
 *   3. the version that Pacioli last ran this company with, kept beside the
 *      file (keptRules.ts), is one of these too, whatever was put aside.
 *      Otherwise an older company file was put back. Without such a copy, on
 *      another computer, the rules apply, and the owner is asked to confirm
 *      them there once (`confirmedHere`).
 * - A named approver is more than an id: whoever can write to the file could
 *   swap the digest of their token and sign in as them. So a version signs
 *   the id, name and digest of everybody it or an earlier one named, and who
 *   of them is revoked (`people`). A sign-in that differs meets no rule.
 *   That list is carried on from version to version and never read again
 *   from the sign-ins, or the owner's next save would sign a swapped one.
 *   Somebody new comes from a sign-in that today's key verifies
 *   (signInSignature.ts). A revoke is a version too.
 * - Otherwise nothing is approved or posted until the owner confirms which
 *   rules apply. If today's key verifies any version, only such a version is
 *   offered: the others weren't signed with it, whatever they say.
 * - Numbers never jump: a confirmation is one above the version it builds
 *   on. So they can repeat after a restore, and a version is always meant by
 *   number and hash. If the head's chain is broken, the confirmation starts a
 *   new one, one above the head: below it, the old head would stay the
 *   highest that verifies, and no confirmation would ever count. If today's
 *   key verifies no version, it starts again at 1.
 * - A newer Pacioli's rules that this one doesn't know can't be confirmed,
 *   changed or replaced here: Pacioli has to be updated.
 *
 * Without a rule row, and without a row that names a version, a company has
 * no rules: `{ state: 'none' }`, and no key is asked for.
 *
 * What this can't tell: a file from which the rules and every row that names
 * a version were removed or emptied, and the copy beside it, from one that
 * never had rules. In the same way, who can write to the file and to the
 * folder it is in, and has an older company file, can put the owner's older
 * rules back, and a sign-in revoked since that no rule had named; never rules
 * or a sign-in of their own. And whoever has the approver key can sign new
 * ones, until the owner has a passkey (`unsignedByOwner`).
 *
 * Read from the file at each use, never cached: a cache would miss a change
 * of the file's bytes made outside Pacioli.
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { inDbTransaction, withDbTransaction } from 'models/dbTransaction';
import {
  NamedPair,
  namedRulesVersions,
} from 'models/posting/approvalRulesNamed';
import { ModelNameEnum } from 'models/types';
import { OWNER, parseRules, savedRules } from './approvalRuleShape';
import {
  AGENT_APPROVAL,
  APPROVAL_SIGNED_FIELDS,
  keyIdFor,
  requireApproverToken,
  rowToApproval,
  signatureValid,
} from './approvals';
import {
  AGENT_APPROVAL_BATCH,
  batchSignatureValid,
  BATCH_SIGNED_FIELDS,
  rowToBatch,
} from './batches';
import { AgentToolError } from './errors';
import type { KeptRules } from './keptRules';
import { keepRules, keptRules } from './keptRules';
import { loadedDigestOf } from './personCredential';
import { timeOfAct } from './recordedAct';
import {
  actionRowVerifies,
  ACTION_SIGNED_FIELDS,
  APPROVER_ACTION,
  nextActionId,
  recordApproverAction,
} from './selfApproval';
import { countMoneyOnce } from './ruleMoneyOnce';
import { countRatesOnce } from './ruleRatesOnce';
import { needVersion, PASSKEYS_NEED } from './needVersion';
import { countRequests } from './ruleTogether';
import type {
  ApprovalRule,
  ApprovedWithoutRules,
  MayBeNamed,
  NamedPerson,
  OfferedVersion,
  RulesHistoryEntry,
  RulesToConfirmView,
  Took,
  UnverifiedWhy,
  VersionCause,
  VersionRef,
  WayOn,
} from './ruleViewTypes';
import {
  asksForPasskey,
  isPlainRevoke,
  namesPasskey,
  signedByOwner,
  VersionToCheck,
  VersionToSign,
} from './passkeyVersion';
import {
  NO_PASSKEY_COLUMNS,
  PasskeyColumns,
  passkeyColumnsOf,
} from './passkeyDecision';
import { LackedLinks, lackedLinks } from './passkeyCopy';
import { codeWorks, usable } from './passkeyChain';
import { passkeysBeside } from './passkeyMemory';
import { anyPasskeyIn, passkeysKept, readPasskeysAgain } from './passkeys';
import { signInRows, signInVerifies } from './signInSignature';
import { canonical } from './store';

export const APPROVAL_RULE_SET = ModelNameEnum.ApprovalRuleSet;
export const SET_APPROVAL_RULES = 'set_approval_rules';
const CREDENTIAL_REVOKE = 'credential_revoke';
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

export type { NamedPerson, VersionRef };

/**
 * What a version says. All of it is signed, and nothing else of a row (its
 * name, when it was created) is read, shown or used.
 */
const PASSKEY_COLUMNS = [
  'passkey',
  'passkeyStatement',
  'passkeyAssertion',
] as const;
const SIGNED_COLUMNS = [
  'version',
  'rules',
  'people',
  'prevHash',
  'cause',
  'reason',
  'took',
  'setAside',
  'setBy',
  'setAt',
  'actionId',
  'keyId',
  ...PASSKEY_COLUMNS,
] as const;
type Content = Record<typeof SIGNED_COLUMNS[number], unknown>;
type Stored = Content & { signature: unknown };
const STORED_COLUMNS = [...SIGNED_COLUMNS, 'signature'] as const;
/** A stored row and its hash: of all it says, and its signature. */
type Row = Stored & { hash: string };

/** Who a named approver is, as a version signs it. */
export interface SignedPerson {
  id: string;
  name: string;
  digest: string;
  /** Never undone, and never dropped from the list. */
  revokedAt?: string;
}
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
/**
 * Issue 360: what the owner's passkey signs of a version: all of it, but for
 * the passkey's own columns, and the number of the action, which another act
 * may take before the device answers. The action names the version's hash.
 */
const payloadHashOf = (row: Content) =>
  sha256(
    payloadOf({
      ...row,
      actionId: null,
      passkey: null,
      passkeyStatement: null,
      passkeyAssertion: null,
    })
  );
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
const pairKey = (p: NamedPair) =>
  canonical([p.version ?? null, p.hash ?? null]);
const pairOf = (r: Row): NamedPair => ({ version: r.version, hash: r.hash });

/* ------------------------------------------------------------------ */
/* Reading the file                                                    */
/* ------------------------------------------------------------------ */

/**
 * Every row, the highest number first. Rows with one hash say the same and
 * are read as one: a copy could never be put aside without the original.
 */
async function ruleRows(fyo: Fyo): Promise<Row[]> {
  const stored = (await fyo.db.getAllRaw(APPROVAL_RULE_SET, {
    fields: [...STORED_COLUMNS],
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
 * above a head whose chain was broken (`confirmApprovalRules`). One that the
 * owner's passkey should have signed (`unsignedByOwner`) breaks it as well.
 */
function chainOf(
  row: Row,
  { byHash, unsigned }: Pick<Reading, 'byHash' | 'unsigned'>
): Row[] | null {
  const chain: Row[] = [];
  let at: Row | undefined = row;
  while (at) {
    if (!isVersion(at.version) || unsigned.has(at.hash)) return null;
    chain.push(at);
    if (at.prevHash === null) return chain;
    const before: Row | undefined = byHash.get(String(at.prevHash));
    if (before?.version !== at.version - 1) return null;
    at = before;
  }
  return null;
}

/**
 * Issue 360: a version of rules that aren't kept (`previewRules`). It is a
 * parameter of that one call, so nothing else in the process can use it.
 */
export interface PreviewPass {
  version: string | null;
}

/** What each version's passkey signed, for as long as the chain is the same. */
const checkedVersions = new WeakMap<object, Map<string, boolean>>();

/** What the passkeys say about the versions of the rules. */
interface ByPasskeys {
  /** Those that the owner's passkey should have signed, and didn't. */
  unsigned: Set<string>;
  /** The version that the first passkey names (`FirstPasskeyStatement`). */
  anchor: VersionRef | null;
  /** It and those below it, by their hashes. */
  earlier: Set<string>;
  /** The file's own passkeys can't be read as they were made. */
  damaged: boolean;
  /** Only the copy beside the file shows any: an older file, probably. */
  onlyBeside: boolean;
}

/**
 * Issue 360: once anything says that there is a passkey, every version needs
 * the owner's, however it came to be there: what was deleted or changed can't
 * be asked what it said. It isn't needed for
 * 1. the version that the first passkey names, and those below it: they are
 *    from before, and it signed that. If its row can't be read, nothing says
 *    which those are, and none is let through;
 * 2. a plain revoke, which only refuses more (`isPlainRevoke`);
 * 3. the next version after one that the passkey signed and that asks for
 *    none (`isOff`): the owner chose that. Unless it puts anything aside. A
 *    later version, deleted from the file, may have asked for one again.
 *    And not after one that the first passkey names: whoever registers one
 *    wants it asked for, also in a chain of its own.
 *
 * `passkeyMode` says the same: where it is on, no other version is in force.
 */
async function unsignedByOwner(
  fyo: Fyo,
  signed: Row[],
  byHash: Map<string, Row>,
  preview: PreviewPass | null,
  beside: boolean
): Promise<ByPasskeys> {
  const unsigned = new Set<string>();
  const earlier = new Set<string>();
  const kept = await passkeysKept(fyo);
  const inFile =
    kept ||
    [...byHash.values()].some(
      (r) =>
        r.hash !== preview?.version &&
        (namesPasskey(passkeyColumnsOf(r)) || asksForPasskey(r))
    );
  if (!inFile && !beside)
    return {
      unsigned,
      anchor: null,
      earlier,
      damaged: false,
      onlyBeside: false,
    };

  const chain = await readPasskeysAgain(fyo);
  const anchor = chain.rules;
  let at = anchor ? byHash.get(anchor.hash) : undefined;
  while (at && !earlier.has(at.hash)) {
    earlier.add(at.hash);
    at = byHash.get(String(at.prevHash));
  }
  const known = checkedVersions.get(chain) ?? new Map<string, boolean>();
  checkedVersions.set(chain, known);
  for (const v of signed) {
    if (v.hash === preview?.version || earlier.has(v.hash)) continue;
    const before = byHash.get(String(v.prevHash));
    if (before && isPlainRevoke(checkable(v), checkable(before))) continue;
    if (
      before &&
      !namesPasskey(passkeyColumnsOf(v)) &&
      isOff(before, byHash, earlier) &&
      (v.setAside ?? null) === (before.setAside ?? null)
    )
      continue;
    const holds =
      known.get(v.hash) ??
      signedByOwner(chain, checkable(v), before ?? null, payloadHashOf(v));
    known.set(v.hash, holds);
    if (!holds) unsigned.add(v.hash);
  }
  return {
    unsigned,
    anchor,
    earlier,
    damaged: chain.broken.length > 0 || (chain.id === null && kept),
    onlyBeside: !inFile,
  };
}

/**
 * Whether the owner's passkey said last that none is asked for: it signed
 * this version, or one that only revokes follow. That it did sign is checked
 * where the version itself is. `earlier`: those from before the passkeys.
 */
function isOff(
  row: Row,
  byHash: Map<string, Row>,
  earlier: Set<string>
): boolean {
  let at = row;
  for (;;) {
    if (earlier.has(at.hash)) return false;
    if (namesPasskey(passkeyColumnsOf(at))) return !asksForPasskey(at);
    const before = byHash.get(String(at.prevHash));
    if (!before || !isPlainRevoke(checkable(at), checkable(before)))
      return false;
    at = before;
  }
}
const checkable = (r: Row): VersionToCheck => ({
  ...r,
  ...passkeyColumnsOf(r),
});

const namingTables = () => [
  AGENT_APPROVAL,
  AGENT_APPROVAL_BATCH,
  APPROVER_ACTION,
];

/**
 * What decisions, recorded changes and the first passkey (`anchor`) name that
 * is not in `chain`: each
 * version and hash once. One more row that names the same proves nothing new,
 * and it can't post: its version isn't in the chain.
 */
async function namedOthers(
  fyo: Fyo,
  chain: Row[],
  anchor: VersionRef | null
): Promise<NamedPair[]> {
  const inChain = new Set(chain.map((r) => pairKey(pairOf(r))));
  const found = new Map<string, NamedPair>();
  for (const pair of [
    ...(await namedRulesVersions(fyo)),
    ...(anchor ? [anchor] : []),
  ])
    if (!inChain.has(pairKey(pair))) found.set(pairKey(pair), pair);
  return [...found.keys()].sort().map((key) => found.get(key)!);
}

/** How many decisions and recorded changes name one of `pairs`. */
async function rowsNaming(fyo: Fyo, pairs: NamedPair[]): Promise<number> {
  const wanted = new Set(pairs.map(pairKey));
  let count = 0;
  for (const table of namingTables())
    for (const { rulesVersion, rulesHash } of (await fyo.db.getAllRaw(table, {
      fields: ['rulesVersion', 'rulesHash'],
    })) as { rulesVersion: unknown; rulesHash: unknown }[])
      if (wanted.has(pairKey({ version: rulesVersion, hash: rulesHash })))
        count++;
  return count;
}

/** Whether today's key verifies a decision or a change that names a version. */
async function anyNamingRowVerifies(fyo: Fyo, token: string): Promise<boolean> {
  const checks: [
    string,
    string[],
    (row: Record<string, unknown>) => boolean
  ][] = [
    [
      APPROVER_ACTION,
      ACTION_SIGNED_FIELDS,
      (row) => actionRowVerifies(token, row),
    ],
    [
      AGENT_APPROVAL_BATCH,
      BATCH_SIGNED_FIELDS,
      (row) => batchSignatureValid(token, rowToBatch(row)),
    ],
    [
      AGENT_APPROVAL,
      APPROVAL_SIGNED_FIELDS,
      (row) => signatureValid(token, rowToApproval(row)),
    ],
  ];
  const AT_ONCE = 500;
  for (const [table, fields, check] of checks) {
    const names = (
      (await fyo.db.getAllRaw(table, {
        fields: ['name'],
        filters: { rulesVersion: ['>=', 1] },
      })) as { name: string }[]
    ).map((r) => r.name);
    for (let i = 0; i < names.length; i += AT_ONCE) {
      const rows = (await fyo.db.getAllRaw(table, {
        fields,
        filters: { name: ['in', names.slice(i, i + AT_ONCE)] },
      })) as Record<string, unknown>[];
      if (rows.some(check)) return true;
    }
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* The rules in force                                                  */
/* ------------------------------------------------------------------ */

/** Versions offered at once: a page has to stay readable. */
export const MAX_OFFERED = 20;

export type RulesState =
  | { state: 'none' }
  | ({
      state: 'inForce';
      rules: ApprovalRule[];
      setBy: string;
      setAt: string;
      cause: VersionCause;
      /** Everybody the rules name, as signed. */
      people: SignedPerson[];
      /** This version and those before it: what a decision can name. */
      chain: VersionRef[];
      /**
       * Pacioli ran with these rules, or a version before them, on this
       * computer. If not, the owner is asked to confirm them once
       * (`confirmRulesHere`): an older file would have older rules, and
       * nothing here could tell. True where nothing can be kept.
       */
      confirmedHere: boolean;
    } & VersionRef)
  | {
      state: 'unverified';
      /**
       * `unsigned`: today's key verifies no version. Whether that is
       * `changed`, `older` or `cannot_check` takes reading every decision,
       * so only the owner's page asks (`rulesToConfirm`).
       */
      why: UnverifiedWhy | 'unsigned';
      /**
       * The highest version named that the file doesn't have; `known`: it has
       * another one with that number.
       */
      missing: { version: number; known: boolean } | null;
      /** The version Pacioli last ran with, when the file's differ from it. */
      lastRan: (VersionRef & { setBy: string; setAt: string }) | null;
      /** Only with `before_passkeys`. */
      lacked?: LackedLinks;
    };
type Unverified = Extract<RulesState, { state: 'unverified' }>;

/** What the owner is shown when they have to confirm the rules. */
export type RulesToConfirm = Unverified &
  Omit<RulesToConfirmView, 'lapses'> & {
    /** Shown as revoked, but not in their own rows: revoked there as well. */
    revokedBefore: EndedSignIn[];
  };

interface Reading {
  state: RulesState;
  rows: Row[];
  byHash: Map<string, Row>;
  /** Those that the owner's passkey should have signed, and didn't. */
  unsigned: Set<string>;
  /** The version that the first passkey names. */
  anchor: VersionRef | null;
  earlier: Set<string>;
  /** The versions that today's key verifies, the head first. */
  signed: Row[];
  /** What is named that isn't in the head's chain, nor put aside. */
  strangers: NamedPair[];
  /** The head and the versions below it, when they are whole. */
  chain: Row[];
  /**
   * The version Pacioli last ran with, when it isn't in that chain;
   * `checked`: today's key verifies it.
   */
  copy: { row: Row; checked: boolean } | null;
  /** The file itself has a passkey, or a trace of one. */
  inFile: boolean;
  /** The owner went on with it as an older file (`goOnWithOlderFile`). */
  goneOn?: WentOn;
}

/** The copy beside the file, as a version. */
function copyOfRules(): Row | Exclude<KeptRules['at'], 'kept'> {
  const kept = keptRules();
  if (kept.at !== 'kept') return kept.at;
  const { row } = kept;
  const isValue = (v: unknown) =>
    v === null || typeof v === 'string' || typeof v === 'number';
  // Until 0.4.56 it was kept without these.
  for (const c of PASSKEY_COLUMNS) row[c] ??= null;
  if (!isVersion(row.version) || !STORED_COLUMNS.every((c) => isValue(row[c])))
    return 'unreadable';
  return withHash(
    Object.fromEntries(STORED_COLUMNS.map((c) => [c, row[c]])) as Stored
  );
}

const nameOfCopy = (last: ReturnType<typeof copyOfRules>) =>
  last === 'nowhere' || last === 'none'
    ? null
    : last === 'unreadable'
    ? last
    : last.hash;

/** Makes this the version Pacioli last ran with; false if it can't. */
function keepAsLastRan(head: Row): boolean {
  try {
    keepRules(Object.fromEntries(STORED_COLUMNS.map((c) => [c, head[c]])));
    return true;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] could not keep the approval rules beside the company file: ${
        (error as Error).message
      }`
    );
    return false;
  }
}

/**
 * After the owner's own act, once the file has it. When it can't be written,
 * the last copy stays: a version saved on it is still known by it, and after
 * a confirmation the rules stay unverified, so that the owner is asked again.
 */
async function keepWhatApplies(fyo: Fyo): Promise<boolean> {
  // A transaction around it may still be undone; the next reading keeps it.
  if (inDbTransaction(fyo)) return false;
  // Beside an older file the copy stays the newer file's.
  if ((await read(fyo)).goneOn) return true;
  const [head] = (await read(fyo, { withCopy: false })).chain;
  return keepAsLastRan(head);
}

/**
 * After a confirmation: the owner is told if the copy can't be written, as
 * Pacioli would ask again. Within a larger act, whoever runs that calls it
 * after the act is kept (`finishChange`).
 */
export async function keepConfirmed(fyo: Fyo): Promise<void> {
  if (inDbTransaction(fyo)) return;
  if ((await approvalRules(fyo)).state === 'none') return;
  if (!(await keepWhatApplies(fyo))) throw notKept();
}

/** The owner went on with an older file as it is (`goOnWithOlderFile`). */
const OLDER_FILE_ACCEPTED = 'older_file_accepted';

/** When, and by whom as they said it: with the owner's key. */
export interface WentOn {
  at: string;
  by: string;
  reason: string;
}

/** What the owner accepted: exactly this file beside exactly those copies. */
interface AcceptedFile {
  /** The links that the file lacks (`lackedLinks`). */
  lacked: string[];
  /** The copy of the rules beside it, by its hash; `unreadable`; or none. */
  rulesCopy: string | null;
  /** The file's own version of the rules, if it has any. */
  version: VersionRef | null;
  /** When: signed with the rest, unlike the row's own `created`. */
  at: string;
}

/**
 * Issue 360: a file from before the first passkey, beside a copy of the
 * passkeys that shows some. Nothing in the file says that it is older. Null:
 * it isn't one. Otherwise what goes on if the owner goes on with it: the file
 * read as if there were no copies (`own`), so its own rules, or none. It has
 * to be whole by itself: signed with today's key, and naming nothing that it
 * lacks. A file with any trace of passkeys isn't from before them; without
 * rules it is asked about too, but only the owner's passkey goes on with it.
 *
 * It asks the owner to look; it keeps nobody out who can write in the folder,
 * and could take the copies away as well.
 */
async function olderFile(
  fyo: Fyo,
  { rows, inFile }: Pick<Reading, 'rows' | 'inFile'>,
  last: ReturnType<typeof copyOfRules>,
  preview: PreviewPass | null
): Promise<{
  lacked: LackedLinks;
  own: Reading;
  accepted: WentOn | null;
} | null> {
  const rulesCopy = nameOfCopy(last);
  // First, as it costs nothing: so is every company with passkeys and rules.
  if (inFile && (rows.length || rulesCopy)) return null;
  const lacked = await lackedLinks(fyo);
  if (!lacked) return null;
  const own = await read(fyo, { withCopy: false, preview });
  const { state, chain } = own;
  if (state.state === 'unverified') return null;

  const token = requireApproverToken(fyo);
  const answers = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ACTION_SIGNED_FIELDS,
    filters: { action: OLDER_FILE_ACCEPTED },
  })) as Record<string, unknown>[];
  const [accepted] = answers
    .filter((r) => actionRowVerifies(token, r))
    .map((r) => ({
      ...(JSON.parse(String(r.detail)) as AcceptedFile),
      by: String(r.approverId),
      reason: String(r.reason ?? ''),
    }))
    .filter(
      (a) =>
        canonical(a.lacked) === canonical(lacked.links) &&
        a.rulesCopy === rulesCopy &&
        stillThat(chain, a.version, preview)
    )
    .sort((a, b) => (a.at < b.at ? 1 : -1));
  return {
    ...{ lacked, own },
    accepted: accepted
      ? { at: accepted.at, by: accepted.by, reason: accepted.reason }
      : null,
  };
}

/** Whether only revokes were added since: nothing else is the owner's here. */
function stillThat(
  chain: Row[],
  version: VersionRef | null,
  preview: PreviewPass | null
): boolean {
  if (!version) return chain.every((v) => v.hash === preview?.version);
  const at = chain.findIndex((v) => v.hash === version.hash);
  return (
    at >= 0 &&
    chain
      .slice(0, at)
      .every(
        (v, i) =>
          v.hash === preview?.version ||
          isPlainRevoke(checkable(v), checkable(chain[i + 1]))
      )
  );
}

async function read(
  fyo: Fyo,
  {
    withCopy = true,
    preview = null,
  }: { withCopy?: boolean; preview?: PreviewPass | null } = {}
): Promise<Reading> {
  const rows = await ruleRows(fyo);
  const byHash = new Map(rows.map((r) => [r.hash, r]));
  const last = withCopy ? copyOfRules() : 'nowhere';
  // With no version there is nothing to check, and no key is asked for.
  const token = rows.length ? requireApproverToken(fyo) : null;
  const signed = rows.filter(
    (r) => isVersion(r.version) && verifies(token!, r)
  );
  const beside = withCopy && passkeysBeside();
  const { damaged, onlyBeside, ...signedBy } = await unsignedByOwner(
    fyo,
    signed,
    byHash,
    preview,
    beside
  );
  const { unsigned, anchor } = signedBy;
  const older = beside
    ? await olderFile(fyo, { rows, inFile: !onlyBeside }, last, preview)
    : null;
  // The copies stay as they are: they are the newer file's.
  if (older?.accepted) return { ...older.own, goneOn: older.accepted };
  if (
    !rows.length &&
    (last === 'nowhere' || last === 'none') &&
    !(await namedOthers(fyo, [], anchor)).length
  ) {
    return {
      state: older
        ? { state: 'unverified', ...beforePasskeys(older) }
        : { state: 'none' },
      rows,
      byHash,
      ...signedBy,
      signed: [],
      strangers: [],
      chain: [],
      copy: null,
      inFile: !onlyBeside,
    };
  }

  const head = signed[0] as Row | undefined;
  const aside = new Set(jsonList<NamedPair>(head?.setAside).map(pairKey));
  const kept = rows.filter((r) => !aside.has(pairKey(pairOf(r))));
  const chain = (head && chainOf(head, { byHash, unsigned })) ?? [];
  const whole =
    !!head &&
    signed[1]?.version !== head.version &&
    chain.length === kept.length &&
    chain.every((r) => kept.includes(r));
  const strangers = (await namedOthers(fyo, chain, anchor)).filter(
    (p) => !aside.has(pairKey(p))
  );
  // Not even a list of what the owner put aside excuses the copy: the
  // confirmation replaces it.
  // With nothing signed, one that the file has too is the file's own.
  const known = head ? chain : rows;
  const copy =
    typeof last === 'string' || known.some((r) => r.hash === last.hash)
      ? null
      : { row: last, checked: verifies(requireApproverToken(fyo), last) };
  const found = {
    ...{ rows, byHash, ...signedBy, signed, strangers, copy },
    inFile: !onlyBeside,
  };
  const unknown =
    headsOf(signed).some((r) => !contentOf(r)) ||
    (copy?.checked && !contentOf(copy.row));
  const content = head ? contentOf(head) : null;

  if (
    head &&
    whole &&
    !strangers.length &&
    !copy &&
    last !== 'unreadable' &&
    content
  ) {
    // Saved since then, by an act whose copy couldn't be written, or a revoke.
    if (
      typeof last !== 'string' &&
      last.hash !== head.hash &&
      !inDbTransaction(fyo) &&
      canonical(copyOfRules()) === canonical(last)
    )
      keepAsLastRan(head);
    return {
      state: {
        state: 'inForce',
        version: head.version as number,
        hash: head.hash,
        ...content,
        setBy: String(head.setBy),
        setAt: String(head.setAt),
        cause: head.cause as VersionCause,
        chain: chain.map(refOf),
        confirmedHere: last !== 'none',
      },
      ...found,
      chain,
    };
  }

  // Not over what a newer Pacioli signed: this one can't show what it says.
  if (older && !unknown)
    return {
      state: { state: 'unverified', ...beforePasskeys(older) },
      ...found,
      chain: [],
    };

  const missing = [...strangers, ...(copy ? [pairOf(copy.row)] : [])]
    .map((s) => s.version)
    .filter(isVersion)
    .reduce((a, b) => Math.max(a, b), 0);
  return {
    state: {
      state: 'unverified',
      // First: what a newer Pacioli signed is never written over.
      why: unknown
        ? 'unknown_rule'
        : !head
        ? // A file from before there were rules says nothing about the key.
          !rows.length && copy?.checked
          ? 'older'
          : 'unsigned'
        : !whole && damaged
        ? 'passkeys_damaged'
        : !whole
        ? onlyBeside
          ? 'older'
          : 'changed'
        : copy || strangers.length
        ? 'older'
        : 'copy_unreadable',
      missing: missing
        ? { version: missing, known: rows.some((r) => r.version === missing) }
        : null,
      lastRan: copy && {
        ...refOf(copy.row),
        setBy: String(copy.row.setBy ?? ''),
        setAt: String(copy.row.setAt ?? ''),
      },
    },
    ...found,
    chain: whole ? chain : [],
  };
}

const beforePasskeys = ({ lacked }: { lacked: LackedLinks }) => ({
  why: 'before_passkeys' as const,
  missing: null,
  lastRan: null,
  lacked,
});

/** What today's key vouches for, the file's head first. */
const vouchedFor = ({ signed, copy }: Reading): Row[] =>
  copy?.checked ? [...signed, copy.row] : signed;

/** The highest version that verifies; two, if both have that number. */
const headsOf = (signed: Row[]) =>
  signed.filter((r) => r.version === signed[0].version);

/** What a version says, or null when this Pacioli doesn't know all of it. */
function contentOf(
  r: Row
): { rules: ApprovalRule[]; people: SignedPerson[] } | null {
  const rules = savedRules(String(r.rules));
  const people = savedPeople(r.people);
  const known = new Set(people?.map((p) => p.id));
  return rules &&
    people &&
    rules.every((x) => x.approvers.every((a) => a === OWNER || known.has(a)))
    ? { rules, people }
    : null;
}

function savedPeople(json: unknown): SignedPerson[] | null {
  if (json === null || json === undefined) return [];
  const people = jsonList<SignedPerson>(json);
  const wrong = people.some(
    (p, i) =>
      typeof p !== 'object' ||
      p === null ||
      !Object.keys(p).every((k) =>
        ['id', 'name', 'digest', 'revokedAt'].includes(k)
      ) ||
      !/^APC-\d+$/.test(p.id) ||
      typeof p.name !== 'string' ||
      !/^[0-9a-f]{64}$/.test(p.digest) ||
      (p.revokedAt !== undefined && typeof p.revokedAt !== 'string') ||
      (i > 0 && people[i - 1].id >= p.id)
  );
  return people.length && !wrong && canonical(people) === json ? people : null;
}

/** Whether the owner has a passkey that counts now, by the file's chain. */
export async function ownerCanSign(fyo: Fyo): Promise<boolean> {
  const chain = await readPasskeysAgain(fyo);
  const now = new Date().toISOString();
  return [...chain.passkeys.values()].some(
    (p) =>
      p.approverCredential === OWNER && !!usable(chain, p.credentialId, now)
  );
}

async function wayOn(
  fyo: Fyo,
  why: Unverified['why'],
  { inFile }: Pick<Reading, 'inFile'>
): Promise<WayOn> {
  if (why === 'unknown_rule') return 'update';
  if (why === 'passkeys_damaged') return 'passkeys';
  if (await ownerCanSign(fyo))
    return (await passkeyMode(fyo)) ? 'passkey' : 'choose';
  if (why === 'before_passkeys') return inFile ? 'newestFile' : 'goOn';
  return (await passkeyMode(fyo)) ? 'newestFile' : 'choose';
}

/** Everything the owner is shown, and which confirmation is possible. */
async function toConfirm(fyo: Fyo, reading: Reading): Promise<RulesToConfirm> {
  const { rows, byHash, anchor, signed, strangers, copy } = reading;
  const state = reading.state as Unverified;
  const vouched = vouchedFor(reading);
  let { why } = state;
  if (why === 'unsigned')
    why = !(
      copy?.checked ||
      (anchor && !byHash.has(anchor.hash)) ||
      (await anyNamingRowVerifies(fyo, requireApproverToken(fyo)))
    )
      ? 'cannot_check'
      : rows.length
      ? 'changed'
      : 'older';
  const now = await signInsAndRevokes(fyo);
  const way = await wayOn(fyo, why, reading);
  const first = why === 'unknown_rule' || why === 'passkeys_damaged';
  const ofFile = first
    ? []
    : signed.length
    ? headsOf(signed)
    : why === 'cannot_check'
    ? rows
    : [];
  const from =
    copy && !first
      ? [...ofFile.filter((r) => r.hash !== copy.row.hash), copy.row]
      : ofFile;
  const everybody = vouched.length
    ? null
    : everybodyNamed(copy ? [...rows, copy.row] : rows, now, ENDS);
  const asItIs = why === 'before_passkeys';
  const endsAgain = asItIs ? revokedSince(copy, now) : [];
  const offered = from.flatMap((r): OfferedVersion[] => {
    const content = contentOf(r);
    if (!content || !isVersion(r.version)) return [];
    const isCopy = r === copy?.row;
    const checked = isCopy ? copy.checked : signed.length > 0;
    // Nobody that only an unchecked copy knows is taken from it.
    const as = new Map(
      (checked || everybody ? [] : peopleOf(null, vouched)).map((p) => [
        p.id,
        p,
      ])
    );
    return [
      {
        ...refOf(r),
        from: isCopy ? 'copy' : 'file',
        rules: content.rules,
        people: content.people.map((p) => {
          if (!everybody) return namedPerson(as.get(p.id) ?? p, now);
          // As the confirmation will write them.
          const kept = namedPerson(everybody.get(p.id)!, now);
          return kept.revokedAt === ENDS
            ? {
                ...kept,
                signIn: now.has(p.id) ? 'ends' : 'gone',
                revokedAt: null,
              }
            : kept;
        }),
        setBy: String(r.setBy ?? ''),
        setAt: String(r.setAt ?? ''),
        checked,
      },
    ];
  });
  // Going on with an older file ends only those that the owner had revoked.
  const own = asItIs ? offered.find((o) => o.from === 'file') : undefined;
  const cannotBeMet = (own?.rules ?? [])
    .filter(
      ({ approvers }) =>
        !approvers.some(
          (id) =>
            id === OWNER ||
            (own!.people.some((p) => p.id === id && p.signIn === 'same') &&
              !endsAgain.some((p) => p.id === id))
        )
    )
    .map(({ id }) => id);
  const endsSignIns = [...((asItIs ? null : everybody)?.values() ?? [])]
    .filter((p) => p.revokedAt === ENDS && now.has(p.id))
    .map(({ id, name }) => ({ id, name }));
  // By the record or a version only: the row was changed, or is an older
  // file's. The sign-in would get in with it.
  const known = everybody?.values() ?? peopleOf(null, vouched);
  const revokedBefore = (asItIs ? [] : [...known]).flatMap(
    (p): EndedSignIn[] => {
      const s = now.get(p.id);
      const at = p.revokedAt ?? s?.revokedAt;
      return s && !s.inRow && at && at !== ENDS
        ? [{ id: p.id, at, isRecorded: !!s.isRecorded }]
        : [];
    }
  );
  return {
    ...state,
    why,
    way,
    passkeysSince: state.lacked?.since ?? null,
    offered: offered.slice(0, MAX_OFFERED),
    more: Math.max(0, offered.length - MAX_OFFERED),
    file: !rows.length
      ? 'none'
      : why !== 'cannot_check' && rows.some((r) => !signed.includes(r))
      ? 'unsigned'
      : null,
    endsSignIns,
    endsAgain,
    cannotBeMet,
    revokedBefore,
    seen: sha256(
      canonical([
        why,
        rows.map((r) => r.hash),
        strangers,
        copy?.row.hash ?? null,
        offered.map((o) => o.people),
        endsSignIns,
        revokedBefore,
        ...(state.lacked
          ? [state.lacked.links, copyOfRules(), endsAgain, cannotBeMet]
          : []),
      ])
    ),
  };
}

/**
 * Whom the owner revoked after an older file was made: the newer rules' copy
 * says so, today's key signed it, and the file would still let them in. The
 * same sign-in, not another person's that got this number in this file.
 */
const revokedSince = (
  copy: Reading['copy'],
  now: Map<string, SignInNow>
): RulesToConfirm['endsAgain'] =>
  (copy?.checked ? savedPeople(copy.row.people) ?? [] : []).flatMap((p) => {
    const s = now.get(p.id);
    const isTheirs = s && (!s.verified || s.digest === p.digest);
    return p.revokedAt && isTheirs && !s.inRow
      ? [{ id: p.id, name: s.name, at: p.revokedAt }]
      : [];
  });

const refOf = (r: Row): VersionRef => ({
  version: r.version as number,
  hash: r.hash,
});

/** The versions that today's key signed, for a decision that names none. */
export async function signedVersions(fyo: Fyo): Promise<VersionRef[]> {
  const { chain, signed } = await read(fyo);
  return (chain.length ? chain : signed).map(refOf);
}

/* ------------------------------------------------------------------ */
/* Who the named approvers are                                         */
/* ------------------------------------------------------------------ */

/** A named approver's sign-in, as the file has it now. */
interface SignInNow extends SignedPerson {
  revokedAt?: string;
  /** Signed with today's key as it is. */
  verified: boolean;
  /** Its own row says that it is revoked; that is what lets it in or not. */
  inRow: boolean;
  /** A `credential_revoke` names it. */
  isRecorded?: true;
}

/** A sign-in that a confirmation revokes in the file. */
export interface EndedSignIn {
  id: string;
  at: string;
  /** Its revoke is recorded already. */
  isRecorded: boolean;
  /** The owner's act that it is part of, for its own record. */
  with?: string;
}

async function signInsOf(fyo: Fyo): Promise<Map<string, SignInNow>> {
  const rows = (await signInRows(fyo)).filter(
    (r) => r.credentialKind === 'approver'
  );
  if (!rows.length) return new Map();
  const token = requireApproverToken(fyo);
  return new Map(
    rows.map((r) => {
      const id = String(r.name);
      // Who gets in is told by what was read into memory at the start: a
      // digest swapped only until then is still the one that lets them in.
      const digest = String(r.tokenDigest ?? '');
      const loaded = loadedDigestOf(fyo, id);
      const same = loaded === null || loaded === digest;
      return [
        id,
        {
          id,
          name: String(r.fullName),
          digest: same ? digest : '',
          ...(r.revokedAt ? { revokedAt: String(r.revokedAt) } : {}),
          verified: same && signInVerifies(token, r),
          inRow: !!r.revokedAt,
        },
      ];
    })
  );
}

/**
 * For the owner's confirmation: a sign-in also counts as revoked if any
 * recorded revoke names it, signed or not. One made while the rules weren't
 * verified is only there and in the sign-in, where it could be taken out
 * again. A made-up one can end a sign-in, but never bring one back.
 */
async function signInsAndRevokes(fyo: Fyo): Promise<Map<string, SignInNow>> {
  const now = await signInsOf(fyo);
  const revokes = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail', 'created'],
    filters: { action: CREDENTIAL_REVOKE },
  })) as { detail: unknown; created: unknown }[];
  for (const { detail, created } of revokes) {
    const p = now.get(revokedIn(detail) ?? '');
    if (!p) continue;
    p.revokedAt ??= String(created);
    p.isRecorded = true;
  }
  return now;
}

function revokedIn(detail: unknown): string | null {
  try {
    const { credential } = JSON.parse(String(detail)) as Record<
      string,
      unknown
    >;
    return typeof credential === 'string' ? credential : null;
  } catch {
    return null;
  }
}

/** Every sign-in's id in a version's own text, whether it can be read or not. */
const idsIn = (r: Pick<Row, 'people' | 'rules'>) =>
  `${String(r.people)} ${String(r.rules)}`.match(/\bAPC-\d+\b/g) ?? [];

const ENDS = 'with the confirmation';

/**
 * Everybody that any version names, when today's key verifies none. Then
 * nothing says whose sign-in it is: somebody could have put their own there,
 * in the version too. So the confirmation keeps only a sign-in that today's
 * key signed, and ends the others at `endedAt`. Nobody is left out, not even
 * when their version was made unreadable: then they would be held to no
 * sign-in at all.
 */
function everybodyNamed(
  rows: Row[],
  now: Map<string, SignInNow>,
  endedAt: string
): Map<string, SignedPerson> {
  const said = new Map<string, SignedPerson>();
  for (const p of rows.flatMap((r) => savedPeople(r.people) ?? []))
    if (!said.has(p.id)) said.set(p.id, p);
  const all = new Map<string, SignedPerson>();
  for (const id of new Set(rows.flatMap(idsIn))) {
    const signIn = now.get(id);
    // As the sign-in has it, never as a version that nothing vouches for.
    const p = signIn ?? said.get(id);
    // Nobody can sign in with it, and `nextId` never gives it again.
    if (!p) continue;
    const revokedAt =
      signIn?.revokedAt ??
      (signIn?.verified ? undefined : said.get(id)?.revokedAt ?? endedAt);
    all.set(id, {
      id,
      name: p.name,
      // Whatever was put there: it is ended.
      digest: /^[0-9a-f]{64}$/.test(p.digest) ? p.digest : '0'.repeat(64),
      ...(revokedAt ? { revokedAt } : {}),
    });
  }
  return all;
}

/**
 * Whether the sign-in is still the one that was signed as this person's.
 * Today's key verifies the version that says so. It then signed the sign-in
 * as well, when it was made and when it was revoked, so one that it doesn't
 * verify was changed.
 */
function namedPerson(
  signed: SignedPerson,
  now: Map<string, SignInNow>
): NamedPerson {
  const p = now.get(signed.id);
  // Whichever says so: clearing it in the sign-in changes nothing.
  const revokedAt = signed.revokedAt ?? p?.revokedAt ?? null;
  const same =
    p?.digest === signed.digest && p.name === signed.name && p.verified;
  return {
    id: signed.id,
    name: signed.name,
    signIn: revokedAt ? 'revoked' : !p ? 'gone' : same ? 'same' : 'changed',
    checked: !!p?.verified,
    revokedAt,
  };
}

/** The people of the rules in force, and whether each sign-in is theirs. */
export async function namedPeople(
  fyo: Fyo,
  signed: SignedPerson[]
): Promise<NamedPerson[]> {
  if (!signed.length) return [];
  const now = await signInsOf(fyo);
  return signed.map((p) => namedPerson(p, now));
}

/**
 * Whom a rule can name now, and why not the others who have a sign-in, so
 * that the owner reads it before writing a rule (`rulesAndPeople` refuses).
 */
export async function mayBeNamed(fyo: Fyo): Promise<MayBeNamed[]> {
  const { state, ...reading } = await read(fyo);
  const known = new Map(
    (state.state === 'inForce'
      ? state.people
      : peopleOf(null, vouchedFor({ state, ...reading }))
    ).map((p) => [p.id, p])
  );
  const now = await signInsOf(fyo);
  return [...now.values()].flatMap((p): MayBeNamed[] => {
    const before = known.get(p.id);
    if (p.revokedAt || before?.revokedAt) return [];
    const not = before
      ? namedPerson(before, now).signIn === 'same'
        ? null
        : 'changed'
      : p.verified
      ? null
      : 'unchecked';
    return [{ id: p.id, name: before?.name ?? p.name, not }];
  });
}

/**
 * By sign-in: the rules in force that name it (`rules`), and those that would
 * have nobody left if it were revoked now (`rulesLeftEmpty`), as nobody else
 * they name can approve either. Empty while no rules can be trusted.
 */
export async function rulesNaming(
  fyo: Fyo
): Promise<Map<string, { rules: string[]; rulesLeftEmpty: string[] }>> {
  const { state } = await read(fyo);
  const out = new Map<string, { rules: string[]; rulesLeftEmpty: string[] }>();
  if (state.state !== 'inForce') return out;
  const able = new Set([
    OWNER,
    ...(await namedPeople(fyo, state.people))
      .filter((p) => p.signIn === 'same')
      .map((p) => p.id),
  ]);
  for (const { id: rule, approvers } of state.rules)
    for (const id of approvers.filter((a) => a !== OWNER)) {
      const its = out.get(id) ?? { rules: [], rulesLeftEmpty: [] };
      its.rules.push(rule);
      if (!approvers.some((a) => a !== id && able.has(a)))
        its.rulesLeftEmpty.push(rule);
      out.set(id, its);
    }
  return out;
}

const signInRefused = (id: string, reason: string, words: string) =>
  new AgentToolError('VALIDATION_ERROR', `${words} Nothing was saved.`, {
    field: 'approvalRules',
    reason,
    signIn: id,
  });

/**
 * The rules as typed, and the people of the next version: everybody the last
 * one had, as it had them, and whom the rules name for the first time.
 */
function rulesAndPeople(
  value: unknown,
  had: SignedPerson[],
  now: Map<string, SignInNow>
): { rules: ApprovalRule[]; people: SignedPerson[] } {
  const known = new Map(had.map((p) => [p.id, p]));
  // Before the rules are read, which need people who can sign in.
  const asked = (Array.isArray(value) ? value : []).flatMap(
    (r: { approvers?: unknown } | null) => r?.approvers ?? []
  );
  const revoked = [...known.values(), ...now.values()].find(
    (p) => p.revokedAt && asked.includes(p.id)
  );
  if (revoked)
    throw signInRefused(
      revoked.id,
      'SIGN_IN_REVOKED',
      `${revoked.name}'s sign-in (${revoked.id}) was revoked. Make ${revoked.name} a new one, then name that in the rule.`
    );
  const live = [...now.values()].filter(
    (p) => !p.revokedAt && !known.get(p.id)?.revokedAt
  );
  const rules = parseRules(
    value,
    live.map((p) => p.id)
  );
  for (const id of new Set(rules.flatMap((r) => r.approvers))) {
    if (id === OWNER) continue;
    const p = now.get(id)!;
    const before = known.get(id);
    if (before) {
      if (namedPerson(before, now).signIn !== 'same')
        throw signInRefused(
          id,
          'SIGN_IN_CHANGED',
          `The sign-in ${id} isn't the one the approval rules know as ${
            before.name
          }'s: its ${
            p.name !== before.name
              ? `name (now ${p.name})`
              : p.digest !== before.digest
              ? 'token'
              : 'entry'
          } was changed outside Pacioli. Revoke it, make ${
            before.name
          } a new one and name that in the rule.`
        );
      continue;
    }
    if (!p.verified)
      throw signInRefused(
        id,
        'SIGN_IN_UNCHECKED',
        `${p.name}'s sign-in (${id}) can't be checked: it isn't signed with today's approver key as it is. Make ${p.name} a new one, then name that in the rule.`
      );
    known.set(id, { id, name: p.name, digest: p.digest });
  }
  return { rules, people: inOrder(known) };
}

/**
 * Everybody that a chosen version names, and whoever else today's key vouches
 * for as named: a person named once is never forgotten, whichever version the
 * owner takes. Whatever of it says that somebody was revoked holds.
 */
function peopleOf(
  chosen: SignedPerson[] | null,
  vouched: Row[]
): SignedPerson[] {
  const named = vouched.flatMap((r) => savedPeople(r.people) ?? []);
  const all = new Map((chosen ?? []).map((p) => [p.id, p]));
  for (const p of named) if (!all.has(p.id)) all.set(p.id, p);
  const revoked = new Map(
    named
      .filter((p) => p.revokedAt)
      .map((p) => [canonical([p.id, p.digest]), p.revokedAt])
  );
  return inOrder(all).map((p) => {
    const at = p.revokedAt ?? revoked.get(canonical([p.id, p.digest]));
    return at ? { ...p, revokedAt: at } : p;
  });
}

const inOrder = (people: Map<string, SignedPerson>) =>
  [...people.values()].sort((a, b) => (a.id < b.id ? -1 : 1));

/** The company's rules as its file has them now. */
export async function approvalRules(
  fyo: Fyo,
  preview: PreviewPass | null = null
): Promise<RulesState> {
  return (await read(fyo, { preview })).state;
}

/** The sign-ins that any version names, checked or not: never given again. */
export async function idsNamed(fyo: Fyo): Promise<string[]> {
  const copy = copyOfRules();
  return [
    ...(await ruleRows(fyo)),
    ...(typeof copy === 'string' ? [] : [copy]),
  ].flatMap(idsIn);
}

/** What the owner has to confirm; null when there is nothing to. */
export async function rulesToConfirm(fyo: Fyo): Promise<RulesToConfirm | null> {
  const reading = await read(fyo);
  return reading.state.state === 'unverified' ? toConfirm(fyo, reading) : null;
}

function whyWords(s: Unverified): string {
  switch (s.why) {
    case 'unsigned':
      return "No version of this company's approval rules is signed with today's approver key: the key was replaced, or the rules were changed outside Pacioli";
    case 'cannot_check':
      return "Pacioli can't check who set this company's approval rules: nothing about them is signed with today's approver key";
    case 'copy_unreadable':
      return "Pacioli can't read which approval rules it last ran this company with, so it can't tell whether an older company file was put back";
    case 'passkeys_damaged':
      return "This company's approval rules were signed with a passkey, and its passkeys were damaged or changed outside Pacioli";
    case 'before_passkeys':
      return "The copy of the passkeys beside this company file shows some that the file doesn't have, so it is probably an older one";
    case 'older':
      if (s.lastRan && s.lastRan.version === s.missing?.version)
        return `Pacioli last ran this company with version ${
          s.lastRan.version
        } of the approval rules, ${
          s.missing.known
            ? "and the company file's has other content"
            : "which the company file doesn't have"
        }. An older company file may have been put back`;
      return `An approval or a recorded change in this company file names ${
        !s.missing
          ? "a version of the approval rules that the file doesn't have"
          : s.missing.known
          ? `a version ${s.missing.version} of the approval rules with other content than the file's`
          : `version ${s.missing.version} of the approval rules, which the file doesn't have`
      }`;
    case 'unknown_rule':
      return "A newer Pacioli set this company's approval rules, and this one doesn't know all they ask for";
    default:
      return "This company's approval rules were changed outside Pacioli, or a version isn't signed with today's approver key";
  }
}

export const unverifiedRules = (s: Unverified) =>
  new AgentToolError(
    'APPROVAL_RULES_UNVERIFIED',
    `${whyWords(s)}. Nothing is approved or posted until ${
      s.why === 'unknown_rule'
        ? 'Pacioli is updated'
        : s.why === 'passkeys_damaged'
        ? "the owner has looked at the passkeys' page"
        : s.why === 'before_passkeys'
        ? 'the owner puts the right file back, or says on the rules page to go on with this one'
        : 'the owner confirms which rules apply'
    }. Tell the owner.`,
    { reason: s.why }
  );

/** Issue 378: when the first rules were set; null in a company without any. */
export async function firstRulesSetAt(fyo: Fyo): Promise<string | null> {
  const { chain, signed } = await read(fyo);
  const versions = chain.length ? chain : signed;
  const first = versions[versions.length - 1] as Row | undefined;
  return first ? String(first.setAt) : null;
}

/**
 * What was approved without the rules since the company has some: this
 * Pacioli names a version in every decision, so an older one was run on the
 * file. For the owner to look at; the books stay as they are.
 *
 * An older Pacioli also drops the columns it doesn't know, so afterwards the
 * decisions made under the rules name no version either. Their signature is
 * over it: one that verifies with a version of these isn't listed.
 */
export async function approvedWithoutRules(
  fyo: Fyo
): Promise<{ decisions: ApprovedWithoutRules[]; more: number }> {
  const { chain, signed } = await read(fyo);
  const versions = chain.length ? chain : signed;
  const first = versions[versions.length - 1] as Row | undefined;
  if (!first) return { decisions: [], more: 0 };
  const token = requireApproverToken(fyo);
  const found: ApprovedWithoutRules[] = [];
  // Null, or 0 where the column was there before the rules were.
  for (const [kind, table] of [
    ['approval', AGENT_APPROVAL],
    ['batch', AGENT_APPROVAL_BATCH],
  ] as const)
    for (const rulesVersion of [null, ['=', 0] as (string | number)[]])
      for (const r of (await fyo.db.getAllRaw(table, {
        fields:
          kind === 'approval' ? APPROVAL_SIGNED_FIELDS : BATCH_SIGNED_FIELDS,
        filters: {
          status: 'approved',
          rulesVersion,
          decidedAt: ['>', String(first.setAt)],
        },
      })) as Record<string, unknown>[]) {
        const verifiesWith = (v: VersionRef | null) => {
          const named = {
            rulesVersion: v?.version ?? null,
            rulesHash: v?.hash ?? null,
          };
          return kind === 'approval'
            ? signatureValid(token, { ...rowToApproval(r), ...named })
            : batchSignatureValid(token, { ...rowToBatch(r), ...named });
        };
        if (versions.some((v) => verifiesWith(refOf(v)))) continue;
        found.push({
          kind,
          id: String(r.name),
          schemaName: r.referenceType ? String(r.referenceType) : null,
          name: r.referenceName ? String(r.referenceName) : null,
          approverId: String(r.approverId ?? ''),
          decidedAt: new Date(String(r.decidedAt)).toISOString(),
          checked: verifiesWith(null),
        });
      }
  found.sort((a, b) => (a.decidedAt < b.decidedAt ? 1 : -1));
  return {
    decisions: found.slice(0, MAX_OFFERED),
    more: Math.max(0, found.length - MAX_OFFERED),
  };
}

/** Every version in the file, the highest number first. */
export async function rulesHistory(fyo: Fyo): Promise<RulesHistoryEntry[]> {
  const { state, rows, chain } = await read(fyo);
  if (!rows.length) return [];
  const token = requireApproverToken(fyo);
  const inForce = state.state === 'inForce';
  // The confirmation that put a version aside, the first of them.
  const by = new Map<string, Row>();
  for (const v of [...chain].reverse())
    for (const p of jsonList<NamedPair>(v.setAside))
      if (!by.has(pairKey(p))) by.set(pairKey(p), v);
  const standing = (r: Row) => {
    if (!inForce) return verifies(token, r) ? 'checked' : 'unchecked';
    if (chain.includes(r)) return 'checked';
    return by.get(pairKey(pairOf(r)))?.cause === 'cannot_check'
      ? 'unchecked'
      : 'setAside';
  };
  const confirmedAt = (r: Row) =>
    inForce && !chain.includes(r)
      ? String(by.get(pairKey(pairOf(r)))?.setAt)
      : null;
  return rows.map((r) => ({
    version: isVersion(r.version) ? r.version : null,
    hash: r.hash,
    rules: savedRules(String(r.rules)),
    people: jsonList<SignedPerson>(r.people).map(({ id, name }) => ({
      id,
      name,
    })),
    setBy: String(r.setBy ?? ''),
    setAt: String(r.setAt ?? ''),
    cause: String(r.cause ?? ''),
    reason: String(r.reason ?? ''),
    took: tookOf(r.took),
    standing: standing(r),
    confirmedAt: confirmedAt(r),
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
  approverKind: 'human' | 'delegate';
  /** Whose sign-in or key it is: `owner`, or a named approver's id. */
  credential: string;
  /** The owner's own words. */
  reason: string;
  /** Issue 360: signed on the owner's device (passkeyChanges.ts). */
  passkey?: SignedOnDevice;
}
export interface SignedOnDevice {
  /** The statement's `issuedAt`: all that the act writes has this time. */
  at: string;
  /** The columns, if exactly this is what was signed; it throws if not. */
  sign: (version: VersionToSign) => PasskeyColumns;
}

/** Here too, so that no route can forget it. */
function assertOwner(act: OwnersAct) {
  if (act.credential === OWNER && act.approverKind === 'human') return;
  throw new AgentToolError(
    'FORBIDDEN',
    "Only the owner sets or confirms the approval rules, as a Human with the owner's approver key. Nothing was saved.",
    { field: act.credential === OWNER ? 'approverKind' : 'credential' }
  );
}

const after = (on: Row | undefined) => ({
  version: on ? (on.version as number) + 1 : 1,
  prevHash: on?.hash ?? null,
  old: on ? (JSON.parse(String(on.rules)) as ApprovalRule[]) : null,
});

/**
 * The release that brings the rules: any before it would ignore them. A test
 * asks the changelog whether it did (testRulesRestored359.spec.ts).
 */
export const RULES_NEED = '0.4.55';

/**
 * A Pacioli from before the rules would let anybody approve. From now on such
 * a file isn't opened by an older one that knows to ask
 * (backend/database/neededVersion.ts). Never lowered, also not when the owner
 * takes all rules away: the decisions made under them stay.
 */
const needVersionWithRules = (fyo: Fyo, rules: ApprovalRule[]) =>
  // 0.4.55 to 0.4.58 can't read a rule that asks for a passkey, and would
  // only say that the rules aren't verified.
  needVersion(fyo, rules.some((r) => r.passkey) ? PASSKEYS_NEED : RULES_NEED);

async function assertOwnerSigned(fyo: Fyo, token: string, hash: string) {
  const rows = await ruleRows(fyo);
  const { unsigned, damaged } = await unsignedByOwner(
    fyo,
    rows.filter((r) => r.hash === hash && verifies(token, r)),
    new Map(rows.map((r) => [r.hash, r])),
    null,
    passkeysBeside()
  );
  if (unsigned.has(hash))
    throw new AgentToolError(
      'PASSKEY_REQUIRED',
      `The approval rules ask for a passkey, so they are changed only with the owner's passkey${
        damaged
          ? ", and the passkeys are damaged: look at the passkeys' page first"
          : ", on the owner's own device"
      }. Nothing was saved.`,
      { reason: damaged ? 'PASSKEYS_DAMAGED' : 'NO_PASSKEY' }
    );
}

/**
 * Issue 360: whether what loosens needs the owner's passkey. It does as soon
 * as anything in the company file, or beside it, says that there is one: the
 * approver key alone could otherwise take away what says so. Only the
 * passkey itself ends it, by saving rules that ask for none.
 *
 * A copy of the rules that can't be read says nothing: every company with
 * rules has one, and most have no passkey.
 */
export async function passkeyMode(fyo: Fyo): Promise<boolean> {
  const { state, chain, byHash, earlier } = await read(fyo);
  if (state.state === 'inForce' && isOff(chain[0], byHash, earlier))
    return false;
  const copy = copyOfRules();
  return (
    (typeof copy !== 'string' &&
      (namesPasskey(passkeyColumnsOf(copy)) || asksForPasskey(copy))) ||
    passkeysBeside() ||
    (await anyPasskeyIn(fyo))
  );
}

/**
 * If this company goes on with an older file where no passkey of the owner's
 * counts: since when. With one that counts, nothing is closed there.
 */
export const wentOnWithOlderFile = async (fyo: Fyo): Promise<WentOn | null> =>
  (await ownerCanSign(fyo)) ? null : (await read(fyo)).goneOn ?? null;

/** For the first passkey to name: null, if there is none that is in force. */
export async function rulesHead(fyo: Fyo): Promise<VersionRef | null> {
  const state = await approvalRules(fyo);
  return state.state === 'inForce'
    ? { version: state.version, hash: state.hash }
    : null;
}

/** For what the owner's key does alone while there are no passkeys. */
async function assertSignedAct(fyo: Fyo, act: Pick<OwnersAct, 'passkey'>) {
  if (act.passkey || !(await passkeyMode(fyo))) return;
  throw needsOwnersPasskey();
}
const needsOwnersPasskey = () =>
  new AgentToolError(
    'PASSKEY_REQUIRED',
    "This company has passkeys, so this is confirmed with the owner's passkey, on the owner's own device. Nothing was saved.",
    { reason: 'NO_PASSKEY' }
  );

/**
 * The first rule that asks for a passkey: whoever saves it has one, and a
 * way back if it is lost. Nobody could approve or change it otherwise. A code
 * that was used and has ended is no way back.
 */
async function assertCanAskForPasskeys(fyo: Fyo, passkey?: SignedOnDevice) {
  if (passkey && codeWorks(await readPasskeysAgain(fyo), passkey.at)) return;
  throw new AgentToolError(
    'PASSKEY_REQUIRED',
    `A rule can ask for a passkey once the owner has ${
      passkey
        ? 'a recovery code that works: make a new one first'
        : 'one, and saves the rule with it: register it first'
    }. Nothing was saved.`,
    { reason: passkey ? 'NO_RECOVERY_CODE' : 'NO_PASSKEY' }
  );
}

/** Writes a version and its approver action, both signed. */
async function write(
  fyo: Fyo,
  act: Omit<OwnersAct, 'credential'>,
  next: {
    action: string;
    version: number;
    prevHash: string | null;
    old: ApprovalRule[] | null;
    rules: ApprovalRule[];
    people: SignedPerson[];
    cause: VersionCause;
    took: Took | null;
    setAside: NamedPair[];
    detail: Record<string, unknown>;
  },
  preview: PreviewPass | null = null
): Promise<string> {
  const token = requireApproverToken(fyo);
  const { version } = next;
  if (!isVersion(version))
    throw new AgentToolError(
      'CONFLICT',
      `The approval rules can have ${MAX_RULES_VERSION} versions at most. Nothing was saved.`
    );
  const actionId = await nextActionId(fyo);
  const unsigned: Content = {
    ...NO_PASSKEY_COLUMNS,
    version,
    rules: canonical(next.rules),
    people: next.people.length ? canonical(next.people) : null,
    prevHash: next.prevHash,
    cause: next.cause,
    reason: act.reason,
    took: next.took ? canonical(next.took) : null,
    setAside: next.setAside.length ? canonical(next.setAside) : null,
    setBy: act.approverId,
    setAt: act.passkey?.at ?? new Date().toISOString(),
    actionId,
    keyId: keyIdFor(token),
  };
  const content: Content = {
    ...unsigned,
    ...act.passkey?.sign({
      old: next.old,
      new: next.rules,
      reason: act.reason,
      prevHash: next.prevHash,
      payloadHash: payloadHashOf(unsigned),
    }),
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
  if (preview) preview.version = hash;
  // As every reader will take it, whoever wrote it.
  else await assertOwnerSigned(fyo, token, hash);
  // For `together`: whatever was asked for while there were no rules.
  await countRequests(fyo);
  await needVersionWithRules(fyo, next.rules);
  // Issue 375: the first rules saved by this version count money from now.
  await countMoneyOnce(fyo, true);
  await countRatesOnce(fyo);
  return recordApproverAction(
    fyo,
    {
      action: next.action,
      approverId: act.approverId,
      approverKind: act.approverKind,
      reason: act.reason,
      detail: { ...next.detail, version },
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
  act: OwnersAct & {
    rules: unknown;
    /** The version that the owner changed; null: there were none. */
    from?: VersionRef | null;
    /**
     * Rules that ask for no passkey, to end asking for one: also the same
     * ones as before, or none, as only a version that is signed ends it.
     */
    stopAsking?: boolean;
  },
  preview: PreviewPass | null = null
): Promise<{ changed: boolean; actionId: string | null }> {
  const saved = await withDbTransaction(fyo, async () => {
    assertOwner(act);
    const { state, chain } = await read(fyo);
    if (state.state === 'unverified') throw unverifiedRules(state);
    if (
      act.from !== undefined &&
      act.from?.hash !== (state.state === 'inForce' ? state.hash : undefined)
    )
      throw changedSinceShown();
    const [before, had] =
      state.state === 'inForce' ? [state.rules, state.people] : [[], []];
    const { rules, people } = rulesAndPeople(
      act.rules,
      had,
      await signInsOf(fyo)
    );
    const asks = (r: ApprovalRule) => r.passkey;
    if (act.stopAsking && rules.some(asks))
      throw new AgentToolError(
        'VALIDATION_ERROR',
        'stopAsking: only with rules of which none asks for a passkey. Nothing was saved.',
        { field: 'stopAsking' }
      );
    if (
      canonical(before) === canonical(rules) &&
      !(act.stopAsking && (await passkeyMode(fyo)))
    )
      return { changed: false, actionId: null };
    if (!preview) {
      await assertSignedAct(fyo, act);
      if (rules.some(asks) && !before.some(asks))
        await assertCanAskForPasskeys(fyo, act.passkey);
    }
    const on = chain[0] as Row | undefined;
    const actionId = await write(
      fyo,
      act,
      {
        action: SET_APPROVAL_RULES,
        ...after(on),
        rules,
        people,
        cause: 'set',
        took: null,
        // Only the head's own list counts, so it is carried on.
        setAside: jsonList<NamedPair>(on?.setAside),
        detail: {
          before,
          after: rules,
        },
      },
      preview
    );
    return { changed: true, actionId };
  });
  // Also the first time on this computer: the owner had them on the page.
  if (saved.changed) await keepWhatApplies(fyo);
  return saved;
}

/**
 * The rules came with a company file that Pacioli hasn't run here before:
 * the owner says once that these are the ones. They apply until then too, so
 * that a move to another computer doesn't stop the business.
 */
export async function confirmRulesHere(
  fyo: Fyo,
  act: OwnersAct & { shown: VersionRef }
): Promise<{ actionId: string }> {
  const actionId = await withDbTransaction(fyo, async () => {
    assertOwner(act);
    const { state } = await read(fyo);
    if (state.state === 'unverified') throw unverifiedRules(state);
    if (state.state === 'none' || state.confirmedHere)
      throw new AgentToolError(
        'CONFLICT',
        'The approval rules need no confirmation. Nothing was saved.'
      );
    const { version, hash } = state;
    if (act.shown.version !== version || act.shown.hash !== hash)
      throw changedSinceShown();
    await assertSignedAct(fyo, act);
    return recordApproverAction(
      fyo,
      {
        action: CONFIRM_APPROVAL_RULES,
        approverId: act.approverId,
        approverKind: act.approverKind,
        reason: act.reason,
        detail: { why: 'new_computer', version, rules: state.rules },
      },
      {
        id: await nextActionId(fyo),
        token: requireApproverToken(fyo),
        rulesVersion: version,
        rulesHash: hash,
      }
    );
  });
  await keepConfirmed(fyo);
  return { actionId };
}

/**
 * Issue 360: the owner goes on with an older file as it is, with its own
 * rules or none (`olderFile`). With an old backup only, nothing could ever be
 * posted again otherwise. The Human said yes to it on 25 December 2026. Newer
 * rules beside it are shown and can't be chosen.
 *
 * It opens nothing else: that there were passkeys stays known
 * (`passkeyMode`), so the owner's key alone makes no rule and no first
 * passkey. With a passkey that counts in the file, that one is needed.
 */
export async function goOnWithOlderFile(
  fyo: Fyo,
  act: OwnersAct & { seen: string },
  revoke: (ended: EndedSignIn[]) => Promise<void>
): Promise<{ actionId: string }> {
  return withDbTransaction(fyo, async () => {
    assertOwner(act);
    const reading = await read(fyo);
    const { state } = reading;
    if (state.state !== 'unverified' || !state.lacked)
      throw new AgentToolError(
        'CONFLICT',
        "This isn't an older company file from before its passkeys. Nothing was saved."
      );
    const { seen, endsAgain } = await toConfirm(fyo, reading);
    if (act.seen !== seen) throw changedSinceShown();
    // One that has a passkey, or a trace of one, isn't from before them.
    if (!act.passkey && (reading.inFile || (await ownerCanSign(fyo))))
      throw needsOwnersPasskey();
    const { state: own } = await read(fyo, { withCopy: false });
    const version =
      own.state === 'inForce' ? { version: own.version, hash: own.hash } : null;
    const accepted: AcceptedFile = {
      lacked: state.lacked.links,
      rulesCopy: nameOfCopy(copyOfRules()),
      version,
      at: timeOfAct(),
    };
    const actionId = await recordApproverAction(
      fyo,
      {
        action: OLDER_FILE_ACCEPTED,
        approverId: act.approverId,
        approverKind: act.approverKind,
        reason: act.reason,
        detail: {
          ...accepted,
          ...(endsAgain.length
            ? { signInsRevoked: endsAgain.map((p) => p.id) }
            : {}),
        },
      },
      {
        id: await nextActionId(fyo),
        token: requireApproverToken(fyo),
        rulesVersion: version?.version ?? null,
        rulesHash: version?.hash ?? null,
      }
    );
    // Once the answer is there, each is a plain revoke in the file's own rules.
    if (endsAgain.length)
      await revoke(
        endsAgain.map(({ id, at }) => ({
          ...{ id, at, isRecorded: false },
          with: OLDER_FILE_ACCEPTED,
        }))
      );
    if (!(await read(fyo)).goneOn)
      throw new AgentToolError(
        'EXECUTION_ERROR',
        "Pacioli couldn't record it so that it holds. Nothing was saved."
      );
    return { actionId };
  });
}

const changedSinceShown = () =>
  new AgentToolError(
    'CONFLICT',
    'The approval rules in the file changed since they were shown. Look at them again. Nothing was saved.',
    { reason: 'RULES_CHANGED' }
  );

const notKept = () =>
  new AgentToolError(
    'EXECUTION_ERROR',
    `The confirmation is recorded, but Pacioli can't write the approval rules beside the company file (approval-rules.json), so it will ask again. Free some space or let Pacioli write to the company's folder, then confirm again.`,
    { reason: 'RULES_COPY_NOT_WRITTEN' }
  );

/**
 * Whether a revoke that the sign-in shows was the owner's. One written into
 * the file could be taken out again, after the owner had read "revoked".
 */
export async function revokeHolds(fyo: Fyo, id: string): Promise<boolean> {
  const state = await approvalRules(fyo);
  if (
    state.state === 'inForce' &&
    state.people.some((p) => p.id === id && !p.revokedAt)
  )
    return false;
  const [row] = await signInRows(fyo, id);
  return !row?.signature || signInVerifies(requireApproverToken(fyo), row);
}

/**
 * Records that the owner revoked a named approver's sign-in. If the rules in
 * force know the person, that is a version of the rules too, so that clearing
 * it in the file changes nothing. A revoke never waits: while the rules
 * aren't verified it is only recorded, and the confirmation takes it over.
 */
export async function recordRevoke(
  fyo: Fyo,
  act: Omit<OwnersAct, 'credential'> & {
    id: string;
    revokedAt: string;
    detail: Record<string, unknown>;
  }
): Promise<string> {
  const action = CREDENTIAL_REVOKE;
  const { state, chain } = await read(fyo);
  if (
    state.state === 'inForce' &&
    state.version < MAX_RULES_VERSION &&
    state.people.some((p) => p.id === act.id && !p.revokedAt)
  )
    return write(fyo, act, {
      action,
      ...after(chain[0]),
      rules: state.rules,
      people: state.people.map((p) =>
        p.id === act.id ? { ...p, revokedAt: act.revokedAt } : p
      ),
      cause: 'revoke',
      took: null,
      setAside: jsonList<NamedPair>(chain[0].setAside),
      detail: act.detail,
    });
  return recordApproverAction(fyo, {
    action,
    approverId: act.approverId,
    approverKind: act.approverKind,
    reason: act.reason,
    detail: act.detail,
  });
}

/**
 * After a revoke is in the file: the copy beside it has it too, by the same
 * reading as any other. An older file put back is then noticed also when
 * Pacioli stopped before anything read the rules. The revoke stands whatever
 * happens here; the next reading keeps it then.
 */
export async function keepRevoke(fyo: Fyo): Promise<void> {
  try {
    await read(fyo);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] could not read the approval rules after a revoke: ${
        (error as Error).message
      }`
    );
  }
}

/** An offered version, by number and hash; or the rules typed in. */
export type RulesChoice = VersionRef | { rules: unknown };

/**
 * The owner decides which rules apply when Pacioli can't trust the file's.
 * `seen` is the state the owner was shown: if the file has changed since,
 * nothing is confirmed. `revoke` revokes the sign-ins that the confirmation
 * ends, in its transaction; the server's `confirmRules` brings it.
 */
export async function confirmApprovalRules(
  fyo: Fyo,
  act: OwnersAct & { choice: RulesChoice; seen: string },
  revoke: (ended: EndedSignIn[]) => Promise<void>
): Promise<{ actionId: string }> {
  const confirmed = await withDbTransaction(fyo, async () => {
    assertOwner(act);
    const reading = await read(fyo);
    if (reading.state.state !== 'unverified')
      throw new AgentToolError(
        'CONFLICT',
        'The approval rules need no confirmation. Nothing was saved.'
      );
    // An older Pacioli never writes over what it doesn't understand. And with
    // damaged passkeys nobody could sign the confirmation.
    if (
      ['unknown_rule', 'passkeys_damaged', 'before_passkeys'].includes(
        reading.state.why
      )
    )
      throw unverifiedRules(reading.state);
    const { rows, byHash, anchor, signed, copy } = reading;
    const vouched = vouchedFor(reading);
    const state = await toConfirm(fyo, reading);
    if (act.seen !== state.seen) throw changedSinceShown();
    await assertSignedAct(fyo, act);
    const { choice } = act;
    const heads = signed.length ? headsOf(signed) : [];
    const chosen =
      'hash' in choice
        ? choice.hash === copy?.row.hash
          ? copy.row
          : byHash.get(choice.hash)
        : undefined;
    const now = await signInsAndRevokes(fyo);
    const endedAt = act.passkey?.at ?? new Date().toISOString();
    const everybody = vouched.length
      ? null
      : everybodyNamed(copy ? [...rows, copy.row] : rows, now, endedAt);
    const had = everybody ? [...everybody.values()] : peopleOf(null, vouched);
    let took: Took = { from: 'typed' };
    let next: { rules: ApprovalRule[]; people: SignedPerson[] };
    if ('rules' in choice) {
      next = rulesAndPeople(choice.rules, had, now);
    } else {
      const { version, hash } = choice;
      const offer = state.offered.find(
        (o) => o.version === version && o.hash === hash
      );
      if (!offer || !chosen)
        throw new AgentToolError(
          'VALIDATION_ERROR',
          'choice: one of the versions shown, or the rules themselves. Nothing was saved.'
        );
      const { rules, people } = contentOf(chosen)!;
      // The people as that version has them: the owner is shown where they
      // differ from the sign-ins. Not as a copy has them that today's key
      // doesn't verify, beside something it does: then only its rules count,
      // as if they were typed in.
      next = everybody
        ? { rules, people: inOrder(everybody) }
        : offer.checked
        ? { rules, people: peopleOf(people, vouched) }
        : rulesAndPeople(
            rules.map(({ id: _, ...r }) => r),
            had,
            now
          );
      took = { from: offer.from, version, hash };
    }
    const { rules } = next;
    // The sign-in too can say that somebody was revoked.
    const people = next.people.map((p) => {
      const at = p.revokedAt ?? now.get(p.id)?.revokedAt;
      return at ? { ...p, revokedAt: at } : p;
    });
    // While the rules aren't verified yet: each is recorded, and the version
    // below is the only one written.
    const ends = [
      ...state.endsSignIns.map(
        ({ id }): EndedSignIn => ({ id, at: endedAt, isRecorded: false })
      ),
      ...state.revokedBefore,
    ];
    if (ends.length) await revoke(ends);

    // It builds on the head. If the head's chain is broken, a new one starts
    // above it; if today's key verifies nothing, at 1: what can't be checked
    // says nothing about the number either.
    const bases = heads.filter((r) => chainOf(r, reading));
    const on = bases.find((r) => r === chosen) ?? bases[0];
    const chain = (on && chainOf(on, reading)) ?? [];
    const named = await namedOthers(fyo, chain, anchor);
    const setAside = [
      ...rows.filter((r) => !chain.includes(r)).map(pairOf),
      ...named,
      // For whoever remembers it elsewhere. It excuses nothing here.
      ...(copy ? [pairOf(copy.row)] : []),
    ].filter(
      (p, i, all) => all.findIndex((q) => pairKey(q) === pairKey(p)) === i
    );
    const actionId = await write(fyo, act, {
      action: CONFIRM_APPROVAL_RULES,
      ...(on
        ? after(on)
        : { version: after(signed[0]).version, prevHash: null, old: null }),
      rules,
      people,
      cause: state.why,
      took,
      setAside,
      detail: {
        why: state.why,
        took,
        rules,
        setAside: setAside.length,
        ...(ends.length ? { signInsRevoked: ends.map((p) => p.id) } : {}),
        rowsNamingThem: await rowsNaming(fyo, named),
      },
    });
    return { actionId };
  });
  await keepConfirmed(fyo);
  return confirmed;
}
