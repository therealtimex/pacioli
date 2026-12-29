/**
 * Issue 360, part 3: which passkeys count.
 *
 * Every passkey is there because of one before it: the first signed itself,
 * the chain's id and the recovery code's key; each later one was signed for
 * by an owner's passkey that counts, or by the recovery code in force. A new
 * code, a revoke and a chain of its own are signed the same way. The owner's
 * key says nothing here, so replacing it neither ends a passkey nor lets
 * anybody in.
 *
 * Each of these links signs the hash of the one before it (`follows`). The
 * order comes from there alone: the time in a statement is chosen by whoever
 * signs it, and a row's number by whoever writes the file.
 *
 * Nothing is chosen between two links that follow the same one. Somebody who
 * held an ended code can make such a fork, and nothing in the file says
 * which branch is the true one. Only a passkey from before the fork that no
 * branch revokes can settle it. Without one, the last good backup is the way
 * back.
 *
 * What doesn't hold gives nobody anything, but it may have taken something
 * away, and it can't be believed about whom from:
 * - a revoke that doesn't hold: no passkey of the chain is usable;
 * - a new code that doesn't hold: the code in force registers nothing;
 * - a statement that can't be read: both.
 * Any other row that doesn't hold is only listed.
 *
 * A link that is missing (`LINK_MISSING`) needs no signature to be missed:
 * whoever writes the file can stop the approvals with one row. They could
 * delete the file as well.
 *
 * What this can't see: a file from which every later link was taken out, and
 * all that names them. That is an older backup of the file. For example: the
 * newest link is the revoke of a lost phone, and somebody deletes that action
 * whole and empties the phone's `revokedAt`. Then the phone counts again.
 */
import {
  checkStoredAssertion,
  PasskeyKey,
  statementHash,
} from './passkeyCheck';
import {
  AddedPasskeyStatement,
  FirstPasskeyStatement,
  NewCodeStatement,
  NextChainStatement,
  RecoveredPasskeyStatement,
  RevokedPasskeyStatement,
  SettledForkStatement,
  signedInTime,
} from './passkeyStatements';
import { codeSigned } from './recoveryCode';

/** Only an owner's passkey adds others; `approverCredential` of it. */
export const OWNERS_PASSKEY = 'owner';
/** A code that registered a passkey ends by itself after this. */
export const USED_CODE_MS = 24 * 3_600_000;

/**
 * A row of ApproverPasskey. Its columns are labels: a row whose columns say
 * something else than what was signed for it doesn't count.
 */
export interface StoredPasskey extends PasskeyKey {
  name: string;
  approverCredential: string;
  chain: string;
  rpId: string;
  addedAt: string;
  addedWith: string;
  /** JSON: a `PasskeyProof`. */
  addProof: string;
  revokedAt?: string | null;
}

/** An action that made a code, revoked a passkey or settled a fork. */
export interface StoredAct {
  actionId: string;
  /** What the row says it is: a label, as nothing signs it. */
  action: string;
  /** JSON: one of `ActStatement`. */
  statement: string;
  /** JSON: a `PasskeyAssertion`. */
  assertion: string;
}

/** What `addProof` holds, by `addedWith`. */
export type PasskeyProof =
  | { statement: FirstPasskeyStatement; assertion: unknown }
  | {
      statement: FirstPasskeyStatement;
      assertion: unknown;
      /** The passkey of the chain before. */
      before: { statement: NextChainStatement; assertion: unknown };
    }
  | { statement: AddedPasskeyStatement; assertion: unknown }
  | { statement: RecoveredPasskeyStatement; signature: string };
export type ActStatement =
  | NewCodeStatement
  | RevokedPasskeyStatement
  | SettledForkStatement;

/** The actions that are links, by what their statement says it is. */
export const ACTION_OF: Record<ActStatement['v'], string> = {
  'recovery-code-1': 'recovery_code_new',
  'passkey-revoked-1': 'passkey_revoke',
  'passkey-fork-settled-1': 'passkey_fork_settle',
};

/** What the settings say that the chain ends in. */
export interface KeptChain {
  chainId: string | null;
  recoveryPublicKey: string | null;
}

interface RecoveryCode {
  publicKey: string;
  /** Used: from then on it registers nothing more. */
  endsAt: string | null;
}

/** Whether there is a recovery code that still registers a passkey `at`. */
export const codeWorks = (
  { code, codeTaken }: Pick<PasskeyChain, 'code' | 'codeTaken'>,
  at: string
): boolean =>
  !!code &&
  !codeTaken &&
  (code.endsAt === null || Date.parse(at) < Date.parse(code.endsAt));

/** Two or more links that follow the same one. */
export interface Fork {
  at: string | null;
  /** `rows`: what each did since, by the names of its rows. */
  branches: { first: string; head: string; rows: string[] }[];
  /** By credential id: those that can settle it. */
  settledBy: string[];
}

export interface PasskeyChain {
  /** Null: no first passkey counts. */
  id: string | null;
  /** The hash that the next link follows. */
  head: string | null;
  /** Every link that holds, by its hash, the oldest first; `head` is the last. */
  links: string[];
  /**
   * By credential id, revoked ones too: what they signed stays checkable.
   * `revokedAt` is the earlier of what the row and a signed revoke say.
   */
  passkeys: Map<string, StoredPasskey>;
  code: RecoveryCode | null;
  /** The version of the rules that the first passkey of this chain names. */
  rules: FirstPasskeyStatement['rules'];
  fork: Fork | null;
  /** A new code that doesn't hold: `code` registers nothing. */
  codeTaken: boolean;
  /**
   * Why no passkey approves anything until the owner has looked: a fork, a
   * link after one that was taken out or changed, a revoke that doesn't hold,
   * or settings that name another chain or code than the links do.
   */
  broken: ('FORK' | 'LINK_MISSING' | 'REVOKE_DAMAGED' | 'OTHER_SETTINGS')[];
  /** Rows and actions that aren't links of the chain. */
  changed: string[];
  /** Those of a branch that the owner put aside. */
  setAside: string[];
  /** Revoked by the row alone, or sooner by the signed action than there. */
  halfRevoked: string[];
  /**
   * Issue 414 U3.2b: when a signed action revoked each, by credential id (a
   * row alone can say so too). Who was confirmed is read by these.
   */
  signedRevokes?: Map<string, string>;
}

const at = (iso: unknown) => (typeof iso === 'string' ? Date.parse(iso) : NaN);

/** Not revoked by then; a revoke whose time can't be read counts always. */
export const inForce = (p: Pick<StoredPasskey, 'revokedAt'>, when: string) =>
  !p.revokedAt || at(when) < at(p.revokedAt);

function readable(json: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
const parsed = (json: string) => readable(json) ?? {};

/** The chain as far as it was followed. */
interface State {
  id: string | null;
  head: string | null;
  passkeys: Map<string, StoredPasskey>;
  /** When a signed action says that each was revoked. */
  revokes: Map<string, string>;
  code: RecoveryCode | null;
  rules: FirstPasskeyStatement['rules'];
  used: Item[];
  setAside: Item[];
  /** What holds on the branches of a fork that nobody has settled. */
  open: Item[];
  fork: Fork | null;
  settled: { by: string; statement: SettledForkStatement }[];
}

/** One row. Told apart by itself: a passkey can be given an action's name. */
interface Item {
  id: string;
  hash: string;
  follows: string | null;
  /** The state after this link, or null: it doesn't hold there. */
  after(state: State): State | null;
}

const copy = (s: State): State => ({
  ...s,
  passkeys: new Map(s.passkeys),
  revokes: new Map(s.revokes),
  used: [...s.used],
  setAside: [...s.setAside],
  settled: [...s.settled],
});

type SignedByPasskey = {
  chain: string;
  rpId: string;
  approverCredential: string;
  passkey: string;
};

/**
 * By an owner's passkey of this chain that no link before has revoked. A
 * revoke in the row alone doesn't count here: nothing says which links it
 * came after. It does for whoever signs now (`usable`).
 */
function signedByOwner(
  state: State,
  statement: SignedByPasskey,
  assertion: unknown
): boolean {
  const by = state.passkeys.get(statement.passkey);
  return (
    !!by &&
    by.chain === state.id &&
    by.approverCredential === OWNERS_PASSKEY &&
    statement.approverCredential === OWNERS_PASSKEY &&
    statement.chain === state.id &&
    statement.rpId === by.rpId &&
    !state.revokes.has(statement.passkey) &&
    checkStoredAssertion(assertion, { key: by, statement, rpId: by.rpId }).ok
  );
}

const sameKey = (
  s: { publicKey: string; algorithm: number; rpId: string },
  row: StoredPasskey
) =>
  s.publicKey === row.publicKey &&
  s.algorithm === row.algorithm &&
  s.rpId === row.rpId;

type Proof = Record<string, unknown>;

/** A version of the rules, or that there was none: said, and not left out. */
const namesRules = (r: unknown) =>
  r === null ||
  (typeof r === 'object' &&
    Number.isInteger((r as { version?: unknown }).version) &&
    HASH.test(String((r as { hash?: unknown }).hash)));

/** A first passkey, by its own signature; what it follows is checked apart. */
function signedItself(row: StoredPasskey, proof: Proof): boolean {
  const s = proof.statement as FirstPasskeyStatement;
  return (
    s?.v === 'passkey-first-1' &&
    row.approverCredential === OWNERS_PASSKEY &&
    s.approverCredential === OWNERS_PASSKEY &&
    s.passkey === row.credentialId &&
    sameKey(s, row) &&
    s.chain === row.chain &&
    typeof s.chain === 'string' &&
    s.chain !== '' &&
    typeof s.recoveryKey === 'string' &&
    namesRules(s.rules) &&
    signedInTime(s, row.addedAt) &&
    checkStoredAssertion(proof.assertion, {
      key: row,
      statement: s,
      rpId: row.rpId,
    }).ok
  );
}

/** How a passkey got in: whether that holds, and the code from then on. */
const ways: Record<
  string,
  (state: State, row: StoredPasskey, proof: Proof) => RecoveryCode | null
> = {
  first(state, row, proof) {
    const s = proof.statement as FirstPasskeyStatement;
    return state.id === null && signedItself(row, proof)
      ? { publicKey: s.recoveryKey, endsAt: null }
      : null;
  },

  /** The chain before ends in this file; what it signed stays checkable. */
  chain(state, row, proof) {
    const before = (proof.before ?? {}) as Partial<{
      statement: NextChainStatement;
      assertion: unknown;
    }>;
    const s = before.statement;
    return s?.v === 'passkey-chain-1' &&
      s.nextChain === row.chain &&
      s.nextChain !== state.id &&
      s.newPasskey === row.credentialId &&
      sameKey(s, row) &&
      signedItself(row, proof) &&
      (proof.statement as FirstPasskeyStatement).follows === hashOf(s) &&
      signedByOwner(state, s, before.assertion)
      ? {
          publicKey: (proof.statement as FirstPasskeyStatement).recoveryKey,
          endsAt: null,
        }
      : null;
  },

  passkey(state, row, proof) {
    const s = proof.statement as AddedPasskeyStatement;
    return s?.v === 'passkey-added-1' &&
      s.newPasskey === row.credentialId &&
      s.addedFor === row.approverCredential &&
      sameKey(s, row) &&
      row.chain === state.id &&
      signedInTime(s, row.addedAt) &&
      signedByOwner(state, s, proof.assertion)
      ? state.code
      : null;
  },

  code(state, row, proof) {
    const s = proof.statement as RecoveredPasskeyStatement;
    const { code } = state;
    if (
      s?.v !== 'passkey-recovered-1' ||
      !code ||
      s.recoveryKey !== code.publicKey ||
      row.approverCredential !== OWNERS_PASSKEY ||
      s.chain !== state.id ||
      row.chain !== state.id ||
      s.newPasskey !== row.credentialId ||
      !sameKey(s, row) ||
      s.at !== row.addedAt ||
      !(at(s.at) > 0) ||
      (code.endsAt !== null && !(at(s.at) < at(code.endsAt))) ||
      !codeSigned(code.publicKey, s, proof.signature)
    )
      return null;
    // Used: it ends, also when no new one was typed back.
    return {
      publicKey: code.publicKey,
      endsAt: code.endsAt ?? new Date(at(s.at) + USED_CODE_MS).toISOString(),
    };
  },
};

function passkeyLink(row: StoredPasskey): Item {
  const proof = parsed(row.addProof);
  const own = proof.statement as { follows?: unknown } | undefined;
  const before = proof.before as { statement?: { follows?: unknown } };
  const first = row.addedWith === 'first';
  return {
    id: row.name,
    hash: hashOf(own),
    follows: first
      ? followed(own, null)
      : followed(row.addedWith === 'chain' ? before?.statement : own),
    after(state) {
      const way = Object.prototype.hasOwnProperty.call(ways, row.addedWith)
        ? ways[row.addedWith]
        : null;
      const code = way?.(state, row, proof);
      if (!code || state.passkeys.has(row.credentialId)) return null;
      const next = copy(state);
      next.id = row.chain;
      next.code = code;
      if (row.addedWith === 'first' || row.addedWith === 'chain')
        next.rules = (proof.statement as FirstPasskeyStatement).rules;
      next.passkeys.set(row.credentialId, row);
      return next;
    },
  };
}

function actLink(act: StoredAct): Item {
  const s = parsed(act.statement) as unknown as ActStatement;
  return {
    id: act.actionId,
    hash: hashOf(s),
    follows: followed(s),
    after(state) {
      const next = copy(state);
      if (s.v === 'recovery-code-1') {
        if (
          typeof s.recoveryKey !== 'string' ||
          s.recoveryKey === state.code?.publicKey ||
          s.endedKey !== state.code?.publicKey
        )
          return null;
        next.code = { publicKey: s.recoveryKey, endsAt: null };
      } else if (s.v === 'passkey-revoked-1') {
        const p = state.passkeys.get(s.revoked);
        if (p?.chain !== state.id || state.revokes.has(s.revoked)) return null;
        next.revokes.set(s.revoked, s.issuedAt);
        if (inForce(p, s.issuedAt))
          next.passkeys.set(s.revoked, { ...p, revokedAt: s.issuedAt });
      } else if (s.v === 'passkey-fork-settled-1') {
        if (!Array.isArray(s.setAside)) return null;
        next.settled.push({ by: s.passkey, statement: s });
      } else return null;
      return signedByOwner(state, s, parsed(act.assertion)) ? next : null;
    },
  };
}

const HASH = /^[0-9a-f]{64}$/;
/** Never a hash: a row that says nothing readable about what it follows. */
const NOTHING = 'nothing';
const hashOf = (statement: unknown) =>
  statement && typeof statement === 'object'
    ? statementHash(statement).toString('hex')
    : NOTHING;
function followed(s: { follows?: unknown } | undefined, first?: null) {
  if (first === null && s?.follows === null) return null;
  return typeof s?.follows === 'string' && HASH.test(s.follows)
    ? s.follows
    : NOTHING;
}

/** Follows the chain from `state` on, into each branch of a fork. */
function follow(
  start: State,
  items: Map<string | null, Item[]>,
  reached: Set<string>
): State {
  let state = start;
  for (;;) {
    const branches: { first: string; next: State }[] = [];
    for (const item of items.get(state.head) ?? []) {
      // The same statement twice is one link and a copy of its row, no fork.
      if (branches.some((b) => b.first === item.hash)) continue;
      const next = item.after(state);
      if (!next) continue;
      next.head = item.hash;
      next.used.push(item);
      reached.add(item.hash);
      branches.push({ first: item.hash, next });
    }
    if (!branches.length) return state;
    if (branches.length === 1) {
      state = branches[0].next;
      continue;
    }
    return atFork(
      state,
      branches.map(({ first, next }) => ({
        first,
        end: follow(next, items, reached),
      }))
    );
  }
}

function atFork(shared: State, branches: { first: string; end: State }[]) {
  /** From before the fork, and revoked neither before it nor on `others`. */
  const maySettle = (id: string, others: { end: State }[]) =>
    shared.passkeys.get(id)?.approverCredential === OWNERS_PASSKEY &&
    shared.passkeys.get(id)?.chain === shared.id &&
    others.every((b) => !b.end.revokes.has(id));

  const stays = branches.flatMap((b) => {
    const others = branches.filter((o) => o !== b);
    const rest = others.map((o) => o.first).sort();
    // On its own branch it wasn't revoked when it signed: that was followed.
    const s = b.end.settled.find(
      ({ by, statement }) =>
        statement.forkAt === shared.head &&
        statement.kept === b.first &&
        [...statement.setAside].sort().join() === rest.join() &&
        maySettle(by, others)
    );
    return s ? [{ b, others, s }] : [];
  });
  if (stays.length === 1) {
    const [{ b, others, s }] = stays;
    const next = copy(b.end);
    next.settled = next.settled.filter((x) => x !== s);
    const mine = new Set(b.end.used);
    for (const o of others)
      next.setAside.push(
        ...o.end.setAside,
        ...o.end.used.filter((i) => !mine.has(i))
      );
    return next;
  }
  const state = copy(shared);
  state.open = branches.flatMap(({ end }) => [
    ...end.used,
    ...end.setAside,
    ...end.open,
  ]);
  state.fork = {
    at: shared.head,
    branches: branches.map((b) => ({
      first: b.first,
      head: b.end.head!,
      rows: b.end.used.filter((i) => !shared.used.includes(i)).map((i) => i.id),
    })),
    settledBy: [...shared.passkeys.keys()].filter((id) =>
      maySettle(id, branches)
    ),
  };
  return state;
}

/** What a row says of itself, unchecked: its place, and the code it made. */
export function linkOf(row: StoredPasskey | StoredAct) {
  // A stored passkey names its action too, so by what only a passkey has.
  const isAct = !('addProof' in row);
  const { hash, follows } = isAct ? actLink(row) : passkeyLink(row);
  const s = isAct
    ? parsed(row.statement)
    : ((parsed(row.addProof).statement ?? {}) as Record<string, unknown>);
  const makesCode = s.v === 'passkey-first-1' || s.v === 'recovery-code-1';
  const recoveryKey =
    makesCode && typeof s.recoveryKey === 'string' ? s.recoveryKey : null;
  return { hash, follows, recoveryKey };
}

/** What an action that doesn't hold may have ended, by all that it says. */
export function tookAway(act: StoredAct) {
  const v = readable(act.statement)?.v;
  const is = (kind: ActStatement['v']) =>
    typeof v !== 'string' || v === kind || act.action === ACTION_OF[kind];
  return { passkeys: is('passkey-revoked-1'), code: is('recovery-code-1') };
}

export function passkeyChain(
  rows: StoredPasskey[],
  acts: StoredAct[],
  kept: KeptChain
): PasskeyChain {
  const actItems = acts.map(actLink);
  const all = [...rows.map(passkeyLink), ...actItems].sort((a, b) =>
    a.id < b.id ? -1 : 1
  );
  const items = new Map<string | null, Item[]>();
  for (const item of all)
    items.set(item.follows, [...(items.get(item.follows) ?? []), item]);
  /** The links that hold, on every branch. */
  const reached = new Set<string>();
  const end = follow(
    {
      id: null,
      head: null,
      passkeys: new Map(),
      revokes: new Map(),
      code: null,
      rules: null,
      used: [],
      setAside: [],
      open: [],
      fork: null,
      settled: [],
    },
    items,
    reached
  );

  const known = new Set([...end.used, ...end.setAside, ...end.open]);
  const changed = all.filter((i) => !known.has(i));
  const lost = acts.filter((_, i) => !known.has(actItems[i])).map(tookAway);
  const missing =
    changed.some(
      ({ follows: f }) => f !== null && f !== NOTHING && !reached.has(f)
    ) || end.settled.length > 0;
  const broken: PasskeyChain['broken'] = [];
  if (end.fork) broken.push('FORK');
  if (missing) broken.push('LINK_MISSING');
  if (lost.some((l) => l.passkeys)) broken.push('REVOKE_DAMAGED');
  if (
    (kept.chainId || null) !== end.id ||
    (kept.recoveryPublicKey || null) !== (end.code?.publicKey ?? null)
  )
    broken.push('OTHER_SETTINGS');
  return {
    id: end.id,
    head: end.head,
    links: end.used.map((i) => i.hash),
    passkeys: end.passkeys,
    code: end.code,
    rules: end.rules,
    codeTaken: lost.some((l) => l.code),
    fork: end.fork,
    broken,
    changed: changed.map((i) => i.id),
    setAside: end.setAside.map((i) => i.id),
    halfRevoked: rows
      .filter((r) => {
        if (end.passkeys.get(r.credentialId)?.name !== r.name) return false;
        const signed = end.revokes.get(r.credentialId);
        return signed && r.revokedAt
          ? !(at(r.revokedAt) <= at(signed))
          : !!signed !== !!r.revokedAt;
      })
      .map((r) => r.name),
    signedRevokes: new Map(end.revokes),
  };
}

/** Whether somebody can sign with it now. */
export const usable = (
  chain: PasskeyChain,
  credentialId: string,
  now: string
): StoredPasskey | null => {
  const p = chain.passkeys.get(credentialId);
  return !chain.broken.length && p?.chain === chain.id && inForce(p, now)
    ? p
    : null;
};

/**
 * Whether it could sign at a time that is long past: also one of a chain
 * before this one, until this one started.
 */
export function usableThen(
  chain: PasskeyChain,
  credentialId: string,
  when: string
): StoredPasskey | null {
  const p = chain.passkeys.get(credentialId);
  if (!p || p.chain === chain.id) return usable(chain, credentialId, when);
  const started = [...chain.passkeys.values()]
    .filter((k) => k.chain === chain.id)
    .map((k) => at(k.addedAt));
  return !chain.broken.length &&
    inForce(p, when) &&
    at(when) < Math.min(...started)
    ? p
    : null;
}
