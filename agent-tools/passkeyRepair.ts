/**
 * Issue 360, part 3: which rows of the copy beside the company file may go
 * back into a damaged chain of passkeys.
 *
 * The copy is a file like the other, so nothing in it is believed. A row goes
 * back only where the company file itself names it:
 * - a later link follows it (`follows` is its statement's hash);
 * - the settings name the code that it made, or the action that recorded a
 *   passkey names its hash: that is how the newest link is named;
 * - it is a damaged revoke or new code at the end of the chain, and the
 *   copy's has the same action number and follows the file's last link.
 *
 * Then the whole chain, with what went back, has to hold by its signatures
 * with nothing missing: no fork, no other settings. If it doesn't, nothing
 * goes back, and the last good backup is the way.
 *
 * And if the copy knows of a revoke or a new code that can't go back, nothing
 * does: a passkey whose row was damaged would come back without its revoke.
 *
 * So a copy that has more than the file (an older file was put back) gives
 * nobody anything: whoever held an ended code could have written the rest of
 * it. Those rows are only counted.
 */
import {
  ACTION_OF,
  KeptChain,
  linkOf,
  passkeyChain,
  PasskeyChain,
  StoredAct,
  StoredPasskey,
  tookAway,
} from './passkeyChain';

export interface ChainRows {
  passkeys: StoredPasskey[];
  acts: StoredAct[];
}

export interface Repair {
  /** With what went back. Null: nothing is to be put back, or can be. */
  chain: PasskeyChain | null;
  putBack: ChainRows;
  /** Links of the copy that the file neither has nor names. */
  onlyInCopy: string[];
}

/** The last link was a revoke or a new code, and its row still says so. */
const ENDS_SOMETHING = new Set([
  ACTION_OF['passkey-revoked-1'],
  ACTION_OF['recovery-code-1'],
]);

/** Told by the copy as the file has it; when it was revoked is no matter. */
const rowsAlike = (a: StoredPasskey, b: StoredPasskey) =>
  a.credentialId === b.credentialId &&
  a.publicKey === b.publicKey &&
  a.algorithm === b.algorithm &&
  a.approverCredential === b.approverCredential &&
  a.chain === b.chain &&
  a.rpId === b.rpId &&
  a.addedAt === b.addedAt &&
  a.addedWith === b.addedWith &&
  a.addProof === b.addProof;
const actsAlike = (a: StoredAct, b: StoredAct) =>
  a.action === b.action &&
  a.statement === b.statement &&
  a.assertion === b.assertion;

export function repairFrom(
  file: ChainRows & {
    kept: KeptChain;
    /** The hashes that the actions recorded with added passkeys. */
    recorded: Set<string>;
  },
  copy: ChainRows
): Repair {
  const read = (rows: ChainRows) =>
    passkeyChain(rows.passkeys, rows.acts, file.kept);
  const now = read(file);
  const passkeys = new Map(file.passkeys.map((p) => [p.name, p]));
  const acts = new Map(file.acts.map((a) => [a.actionId, a]));

  // What the copy says otherwise than the file, and that doesn't hold there.
  const left: {
    name: string;
    link: ReturnType<typeof linkOf>;
    row?: StoredPasskey;
    act?: StoredAct;
  }[] = [];
  const has = (name: string) =>
    (passkeys.has(name) || acts.has(name)) && !now.changed.includes(name);
  const onlyInCopy: string[] = [];
  const differs = (
    name: string,
    one: { row: StoredPasskey } | { act: StoredAct }
  ) => {
    const link = linkOf('row' in one ? one.row : one.act);
    if (has(name)) onlyInCopy.push(name);
    else left.push({ name, link, ...one });
  };
  for (const row of copy.passkeys) {
    const own = passkeys.get(row.name);
    if (!own || !rowsAlike(own, row)) differs(row.name, { row });
  }
  for (const act of copy.acts) {
    const own = acts.get(act.actionId);
    if (!own || !actsAlike(own, act)) differs(act.actionId, { act });
  }

  const atTheEnd = (act: StoredAct | undefined) => {
    const own = act && acts.get(act.actionId);
    return (
      !!own &&
      ENDS_SOMETHING.has(own.action) &&
      own.action === act.action &&
      linkOf(act).follows === now.head
    );
  };
  // A hash fixes what the statement says, so also what that one follows.
  const named = new Set<string | null>([
    ...[...file.passkeys, ...file.acts].map((x) => linkOf(x).follows),
    ...file.recorded,
  ]);
  const back = new Map<string, typeof left[number]>();
  for (let more = true; more; ) {
    more = false;
    for (const x of left) {
      const { hash, follows, recoveryKey } = x.link;
      const byCode =
        recoveryKey !== null && recoveryKey === file.kept.recoveryPublicKey;
      if (back.has(x.name)) continue;
      if (!named.has(hash) && !byCode && !atTheEnd(x.act)) continue;
      back.set(x.name, x);
      named.add(follows);
      more = true;
    }
  }
  onlyInCopy.push(...left.filter((x) => !back.has(x.name)).map((x) => x.name));

  const none: Repair = {
    chain: null,
    putBack: { passkeys: [], acts: [] },
    onlyInCopy,
  };
  const withheld = left.some(({ name, act }) => {
    const took = act && !back.has(name) && tookAway(act);
    return !!took && (took.passkeys || took.code);
  });
  if (!back.size || withheld) return none;
  const putBack: ChainRows = {
    passkeys: [...back.values()].flatMap((x) => x.row ?? []),
    acts: [...back.values()].flatMap((x) => x.act ?? []),
  };
  const chain = read({
    passkeys: [
      ...file.passkeys.filter((p) => !back.has(p.name)),
      ...putBack.passkeys,
    ],
    acts: [...file.acts.filter((a) => !back.has(a.actionId)), ...putBack.acts],
  });
  const holds =
    !chain.broken.length &&
    !chain.codeTaken &&
    ![...back.keys()].some((name) => chain.changed.includes(name));
  return holds ? { chain, putBack, onlyInCopy } : none;
}
