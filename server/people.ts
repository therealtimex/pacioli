/**
 * Issue 414: the viewers and cashiers whom the owner makes with a name and a
 * temporary passphrase. The person's own row is a named sign-in's as ever
 * (server/credentials.ts, server/cashiers.ts); the account with the password
 * stands beside it (agent-tools/signInUsers.ts), written in one transaction.
 *
 * - The passphrase is answered once and is in no file, act, stored request or
 *   error. A lost or forgotten one is made new: that is a new account, and the
 *   one before ends with its browsers.
 * - Nobody signs a row as it stands: a sign-in that today's key hasn't signed
 *   gets no password, and is made new (issues 365 and 398).
 * - Whoever is removed is out with their row; what stands beside the company
 *   file keeps an older file from bringing them back.
 */
import { createHash, randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { atTheEnd, withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { liveCashiers, noteCashier } from '../agent-tools/cashierCredential';
import { cashierRows } from '../agent-tools/cashierRow';
import { cashierStates } from '../agent-tools/cashierSignIns';
import { AgentToolError } from '../agent-tools/errors';
import {
  hashPassword,
  makePassphrase,
  passphraseOf,
} from '../agent-tools/passwords';
import {
  livePersons,
  notePersonCredential,
  signedPersons,
} from '../agent-tools/personCredential';
import {
  personName,
  recordApproverAction,
  samePrincipal,
} from '../agent-tools/selfApproval';
import { signInRows, signInVerifies } from '../agent-tools/signInRow';
import {
  isCashierSigned,
  ownerKey,
  signCashier,
  signSignIn,
} from '../agent-tools/signInSignature';
import {
  keepEndedBrowsers,
  keepEndedKey,
  keepEndedPassword,
  triesFor,
} from '../agent-tools/signInsBeside';
import {
  accountOf,
  BrowserRow,
  browserRows,
  browsersOf,
  nameCode,
  noteEnded,
  noteUser,
  OWNER_SIGN_IN,
  sha256,
  UserRow,
  userRows,
} from '../agent-tools/signInUsers';
import { ApproverAct, makeCashier, revokeCashier } from './cashiers';
import {
  listCredentials,
  makeCredential,
  revokeCredential,
} from './credentials';
import { ownerName } from './lastRead';
import { loadPeople, userNamed, usersOf } from './userNames';
import {
  busyTold,
  digestsOf,
  ending,
  endRows,
  idsOf,
  isOpen,
  keepBeside,
  newId,
  refusedField,
  refuseInCopy,
  signedUser,
  signUser,
  USER,
  writeRow,
} from './userRows';

const HOUR = 3_600_000;
/** How long a temporary passphrase can be used. */
export const PASSPHRASE_LIVES = 24 * HOUR;

export type PersonWithPassword = 'viewer' | 'cashier';

const notFound = (id: string) =>
  new AgentToolError(
    'NOT_FOUND',
    `No viewer or cashier ${id} who can sign in`,
    {
      field: 'id',
    }
  );
const makeNewOne = (name: string) =>
  new AgentToolError(
    'CONFLICT',
    `The owner's key hasn't signed ${name}'s sign-in as it is now, so Pacioli can't tell whether it is right. Nothing was changed. Make ${name} a new one in its place.`,
    { reason: 'not_signed' }
  );

/* ------------------------------------------------------------------ */
/* Names                                                                */
/* ------------------------------------------------------------------ */

const takenBy = (name: string) =>
  refusedField(
    'fullName',
    `${name} signs in here already: each name signs in one person. Give this one another name, such as with a second name.`,
    'taken'
  );

/** A long key too can't be made for the name of somebody with a password. */
export async function assertNotAUsersName(
  fyo: Fyo,
  fullName: string,
  /** The sign-in that this one replaces. */
  without?: string
): Promise<void> {
  const key = ownerKey(fyo);
  if (!key) return;
  await loadPeople(fyo);
  const user = await userNamed(fyo, key.token, fullName);
  // The owner's own name is judged by each maker, as it always was.
  if (user && user.signIn !== without && user.signIn !== OWNER_SIGN_IN)
    throw takenBy(fullName);
}

/**
 * Whether somebody can sign in with this name: not the owner's, not an
 * approver's, not another user's. `others`: nor of anybody with a long key.
 */
async function assertFree(
  fyo: Fyo,
  key: string,
  fullName: string,
  { without, others }: { without?: string; others: boolean }
): Promise<void> {
  const same = (p: { id: string; fullName: string }) =>
    p.id !== without && samePrincipal(p.fullName, fullName);
  const user = await userNamed(fyo, key, fullName);
  if (
    samePrincipal(await ownerName(fyo), fullName) ||
    livePersons(fyo, 'approver').some(same) ||
    (user && user.signIn !== without) ||
    (others &&
      [...livePersons(fyo, 'viewer'), ...liveCashiers(fyo, key)].some(same))
  )
    throw takenBy(fullName);
}

/* ------------------------------------------------------------------ */
/* The account beside a person's row                                    */
/* ------------------------------------------------------------------ */

interface Ready {
  key: string;
  user: string;
  passphrase: string;
  secretHash: string;
}
/** Hashed before the transaction; nobody but the answer has the passphrase. */
async function readyPassphrase(fyo: Fyo): Promise<Ready> {
  await loadPeople(fyo);
  refuseInCopy(fyo);
  const key = ownerKey(fyo)?.token;
  if (!key)
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      'Without an approver key nobody can sign in with a password.'
    );
  const user = newId('USR');
  const passphrase = makePassphrase();
  const secretHash = await busyTold(
    hashPassword(key, user, passphraseOf(passphrase))
  );
  return { key, user, passphrase, secretHash };
}

/** The account that waits for its first sign-in, in this transaction. */
async function writeAccount(
  fyo: Fyo,
  { key, user, secretHash }: Ready,
  signIn: string,
  who: ApproverAct
): Promise<{ expiresAt: string }> {
  const at = new Date();
  const expiresAt = new Date(at.getTime() + PASSPHRASE_LIVES);
  await fyo.doc
    .getNewDoc(USER, {
      name: user,
      signIn,
      secretHash,
      isTemporary: true,
      setAt: at,
      expiresAt,
      madeAt: at,
      madeBy: who.approverId,
    })
    .sync();
  const row = await signUser(fyo, key, user);
  await atTheEnd(fyo, (saved) => {
    if (saved) noteUser(fyo, row);
  });
  return { expiresAt: expiresAt.toISOString() };
}

const openAccounts = async (fyo: Fyo, signIn: string) => ({
  users: (await userRows(fyo)).filter((r) => r.signIn === signIn && isOpen(r)),
  browsers: (await browserRows(fyo)).filter(
    (b) => b.signIn === signIn && isOpen(b)
  ),
});

/** What ended stays so, whatever a company file says later. */
function keepEndedOf(users: UserRow[], browsers: BrowserRow[]): void {
  keepBeside(() => {
    for (const r of users) keepEndedPassword(sha256(String(r.secretHash)));
    keepEndedBrowsers(digestsOf(browsers));
  });
}

/**
 * With the revoke of a person's sign-in, in its transaction: their password
 * and browsers end. They are refused already, with the person's own row.
 */
export async function endUserOf(
  fyo: Fyo,
  signIn: string,
  who: ApproverAct,
  /** The name on the sign-in, for the log in Settings. */
  fullName: string
): Promise<void> {
  const key = ownerKey(fyo)?.token;
  if (!key) return;
  const { users, browsers } = await openAccounts(fyo, signIn);
  if (!users.length && !browsers.length) return;
  const ended = [...idsOf(users), ...idsOf(browsers)];
  await endRows(fyo, key, { users, browsers }, who.approverId, who.reason);
  await recordApproverAction(fyo, {
    action: 'user_end',
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    detail: { signIn, fullName, ended },
  });
  await atTheEnd(fyo, (saved) => {
    if (!saved) return;
    noteEnded(fyo, ended);
    keepEndedOf(users, browsers);
  });
}

/* ------------------------------------------------------------------ */
/* What the owner does                                                  */
/* ------------------------------------------------------------------ */

export interface MadeUser {
  signIn: string;
  kind: PersonWithPassword;
  name: string;
  /** Shown once. */
  passphrase: string;
  expiresAt: string;
  agentTokenNowRequired?: true;
  agentTokenNote?: string;
}

/** A new viewer or cashier with a temporary passphrase. */
export async function makeUser(
  fyo: Fyo,
  input: { kind: unknown; fullName: unknown; replaces?: unknown },
  who: ApproverAct
): Promise<MadeUser> {
  const { kind } = input;
  if (kind === 'approver')
    throw refusedField(
      'kind',
      'an approver still gets a key of their own (Users, "Make a key"); nothing was made',
      'approver_key'
    );
  if (kind !== 'viewer' && kind !== 'cashier')
    throw refusedField('kind', 'viewer or cashier');
  const name = personName(input.fullName, 'fullName');
  const ready = await readyPassphrase(fyo);
  const replaces =
    input.replaces === undefined ? undefined : String(input.replaces);
  // The till's own check says 400 only on its own route; here it would be 500.
  if (
    kind === 'cashier' &&
    replaces !== undefined &&
    !liveCashiers(fyo, ready.key).some(
      (c) => c.id === replaces && samePrincipal(c.fullName, name)
    )
  )
    throw refusedField(
      'replaces',
      `${replaces} isn't a sign-in of ${name}'s that is still there; nothing was made`,
      'cashier_replaces'
    );
  await assertFree(fyo, ready.key, name, { without: replaces, others: true });
  let expiresAt = '';
  const withUser = async (signIn: string) => {
    ({ expiresAt } = await writeAccount(fyo, ready, signIn, who));
    await recordApproverAction(fyo, {
      action: 'user_create',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { user: ready.user, signIn, kind, fullName: name, expiresAt },
    });
  };
  const made =
    kind === 'cashier'
      ? await makeCashier(fyo, name, who, replaces, withUser)
      : await makeCredential(
          fyo,
          { kind, fullName: name, replaces },
          who,
          withUser
        );
  const { agentTokenNowRequired, agentTokenNote } = made;
  return {
    signIn: 'cashier' in made ? made.cashier.id : made.credential.id,
    kind,
    name,
    passphrase: ready.passphrase,
    expiresAt,
    ...(agentTokenNowRequired ? { agentTokenNowRequired, agentTokenNote } : {}),
  };
}

interface Person {
  id: string;
  kind: PersonWithPassword;
  fullName: string;
  isSigned: boolean;
}
/**
 * Whose a passphrase that waits for the owner's passkey is, for the device to
 * show before it signs: the route names the sign-in only by its number. Null:
 * nobody live has that number now, or the key hasn't signed their row; the
 * change then fails by itself.
 */
export async function personShown(
  fyo: Fyo,
  id: string
): Promise<{ id: string; kind: PersonWithPassword; name: string } | null> {
  await loadPeople(fyo);
  const key = ownerKey(fyo)?.token;
  if (!key) return null;
  try {
    // Only from a row today's key signed: a name changed in the file isn't
    // shown as if it were right (the passphrase is refused for it anyway).
    const { kind, fullName, isSigned } = personHere(fyo, key, id);
    return isSigned ? { id, kind, name: fullName } : null;
  } catch {
    return null;
  }
}

/** A live viewer or cashier, as the lists in memory have them. */
function personHere(fyo: Fyo, key: string, id: string): Person {
  const cashier = liveCashiers(fyo, key).find((c) => c.id === id);
  if (cashier) return { ...cashier, kind: 'cashier' };
  const viewer = livePersons(fyo, 'viewer').find((p) => p.id === id);
  if (!viewer) throw notFound(id);
  return {
    id,
    kind: 'viewer',
    fullName: viewer.fullName,
    isSigned: signedPersons(fyo, key).some((p) => p.id === id),
  };
}

/**
 * A temporary passphrase for somebody who is here: they forgot their password,
 * closed the page too early, or had a long key. The password before it and
 * their browsers end; their long key and their till session go on.
 */
export async function givePassphrase(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<MadeUser> {
  const ready = await readyPassphrase(fyo);
  const { key } = ready;
  const person = personHere(fyo, key, id);
  const { kind, fullName: name } = person;
  // From memory: this act signs only the new row that it writes itself.
  if (!person.isSigned) throw makeNewOne(name);
  await assertFree(fyo, key, name, { without: id, others: false });
  const { users, browsers } = await openAccounts(fyo, id);
  const ended = [...idsOf(users), ...idsOf(browsers)];
  const expiresAt = await ending(fyo, ended, async () => {
    await endRows(
      fyo,
      key,
      { users, browsers },
      who.approverId,
      'a new passphrase'
    );
    const made = await writeAccount(fyo, ready, id, who);
    await recordApproverAction(fyo, {
      action: 'user_passphrase',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { user: ready.user, signIn: id, fullName: name, ended, ...made },
    });
    await atTheEnd(fyo, (saved) => {
      if (saved) keepEndedOf(users, browsers);
    });
    return made.expiresAt;
  });
  return { signIn: id, kind, name, passphrase: ready.passphrase, expiresAt };
}

/**
 * The owner has seen that this person signed in for the first time. It lets
 * nobody in and keeps nobody out: no lookup of a viewer or cashier asks for it.
 */
export async function noteSeenByOwner(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<{ seenAt: string }> {
  await loadPeople(fyo);
  const key = ownerKey(fyo)?.token ?? '';
  const user = (await usersOf(fyo, key)).find((u) => u.signIn === id);
  if (!user || user.kind === 'owner') throw notFound(id);
  const { account } = user;
  if (account.isTemporary)
    throw new AgentToolError(
      'CONFLICT',
      `${user.name} hasn't signed in yet. Nothing was changed.`
    );
  if (account.confirmedAt)
    return { seenAt: new Date(String(account.confirmedAt)).toISOString() };
  const at = new Date();
  const row = await withDbTransaction(fyo, async () => {
    if (!(await signedUser(fyo, key, String(account.name))))
      throw makeNewOne(user.name);
    await writeRow(fyo, USER, String(account.name), {
      confirmedAt: at,
      confirmedBy: who.approverId,
    });
    await recordApproverAction(fyo, {
      action: 'user_confirm',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: {
        user: account.name,
        signIn: id,
        fullName: user.name,
        seen: true,
      },
    });
    return await signUser(fyo, key, String(account.name));
  });
  noteUser(fyo, row);
  return { seenAt: at.toISOString() };
}

/**
 * The long key of somebody who signs in with a password now. Its digest gives
 * way to one that no key has, so an older Pacioli refuses it too; the digest
 * itself stands beside the file, for an older file put back.
 */
export async function endOldKey(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<{ signIn: string }> {
  await loadPeople(fyo);
  const key = ownerKey(fyo)?.token ?? '';
  const person = personHere(fyo, key, id);
  if (!person.isSigned) throw makeNewOne(person.fullName);
  const account = accountOf(fyo, key, id);
  if (!account || account.isTemporary)
    throw new AgentToolError(
      'CONFLICT',
      `${person.fullName} hasn't signed in with a password yet, and would have no way in. Nothing was changed.`,
      { reason: 'no_password_yet' }
    );
  if ((await withoutOldKey(fyo)).has(id))
    throw new AgentToolError(
      'CONFLICT',
      `${person.fullName} has no old key any more.`
    );
  const nobodys = createHash('sha256').update(randomBytes(32)).digest('hex');
  const isCashier = person.kind === 'cashier';
  let digest = '';
  await withDbTransaction(fyo, async () => {
    // As the file has it now: a row changed there is never signed with this.
    const [cashier] = isCashier ? await cashierRows(fyo, id) : [];
    const [viewer] = isCashier ? [] : await signInRows(fyo, id);
    const isSigned = isCashier
      ? await isCashierSigned(fyo, id)
      : !!viewer && signInVerifies(key, viewer);
    if (!isSigned) throw makeNewOne(person.fullName);
    digest = String((cashier ?? viewer).tokenDigest);
    if (!isCashier) {
      await writeRow(fyo, ModelNameEnum.ApproverCredential, id, {
        tokenDigest: nobodys,
      });
      await signSignIn(fyo, id);
    } else {
      // The model refuses a changed digest in every ordinary write.
      const isStill = await fyo.db.updateIfStill(
        ModelNameEnum.TillCashier,
        { name: id, tokenDigest: digest },
        { tokenDigest: nobodys }
      );
      if (!isStill) throw makeNewOne(person.fullName);
      await signCashier(fyo, id);
    }
    await recordApproverAction(fyo, {
      action: 'own_key_end',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { signIn: id, kind: person.kind, fullName: person.fullName },
    });
  });
  if (isCashier) noteCashier(fyo, (await cashierRows(fyo, id))[0]);
  else notePersonCredential(fyo, (await signInRows(fyo, id))[0]);
  keepBeside(() => keepEndedKey(digest));
  return { signIn: id };
}

/** Removed: today's revoke, with the password and the browsers. */
export async function removeUser(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<{ signIn: string }> {
  await loadPeople(fyo);
  const person = personHere(fyo, ownerKey(fyo)?.token ?? '', id);
  if (person.kind === 'cashier') await revokeCashier(fyo, id, who);
  else await revokeCredential(fyo, id, who);
  return { signIn: id };
}

/* ------------------------------------------------------------------ */
/* The list                                                             */
/* ------------------------------------------------------------------ */

/** Those made with a password, or whose long key the owner ended. */
async function withoutOldKey(fyo: Fyo): Promise<Set<string>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: ['in', ['user_create', 'own_key_end']] },
  })) as { detail: unknown }[];
  const out = new Set<string>();
  for (const { detail } of acts)
    try {
      const { signIn } = JSON.parse(String(detail)) as { signIn?: unknown };
      if (typeof signIn === 'string') out.add(signIn);
    } catch {
      // Damaged: then it is said that there is an old key.
    }
  return out;
}

export interface UserView {
  signIn: string;
  kind: 'approver' | PersonWithPassword;
  name: string;
  madeAt: string | null;
  madeBy: string | null;
  /** `none`: a long key only. `waits`: for the first sign-in. */
  password: 'none' | 'waits' | 'late' | 'own';
  /** Until when the passphrase can be used. */
  expiresAt: string | null;
  hasOldKey: boolean;
  /** Today's key hasn't signed it: it gets no password, and is made new. */
  makeNew: boolean;
  firstSignInAt: string | null;
  /** The owner said that they saw it. */
  isSeen: boolean;
  wrongTries: number;
  browsers: { id: string; madeAt: string; seenAt: string }[];
  /** A cashier's till session that isn't posted yet. */
  openSession: string | null;
}

const isoOf = (v: unknown): string | null => {
  const at = v ? new Date(v as string) : null;
  return at && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
};

/** Everybody but the owner who can come in, by role and in the order made. */
export async function listUsers(
  fyo: Fyo,
  now = Date.now()
): Promise<UserView[]> {
  await loadPeople(fyo);
  const key = ownerKey(fyo)?.token ?? '';
  const noOldKey = await withoutOldKey(fyo);
  const allBrowsers = await browserRows(fyo);
  const view = (
    p: Pick<UserView, 'signIn' | 'kind' | 'name' | 'madeAt' | 'madeBy'>,
    { makeNew, openSession }: Pick<UserView, 'makeNew' | 'openSession'>
  ): UserView => {
    const account = accountOf(fyo, key, p.signIn);
    const user = account && String(account.name);
    const expiresAt = account?.isTemporary ? isoOf(account.expiresAt) : null;
    const first = allBrowsers
      .filter((b) => user && b.user === user)
      .map((b) => isoOf(b.madeAt) ?? '')
      .sort()[0];
    return {
      ...p,
      password: !account
        ? 'none'
        : !account.isTemporary
        ? 'own'
        : Date.parse(expiresAt ?? '') > now
        ? 'waits'
        : 'late',
      expiresAt,
      hasOldKey: !noOldKey.has(p.signIn),
      makeNew,
      firstSignInAt: first || null,
      isSeen: !!account?.confirmedAt,
      wrongTries: account ? triesFor(nameCode(key, p.name)) : 0,
      browsers: (user ? browsersOf(fyo, key, user, now) : []).map(
        ({ row, seenAt }) => ({
          id: String(row.name),
          madeAt: isoOf(row.madeAt) ?? '',
          seenAt: new Date(seenAt).toISOString(),
        })
      ),
      openSession,
    };
  };
  const people = (await listCredentials(fyo))
    .filter((c) => !c.revokedAt && c.doesNotCount !== 'revoked')
    .map((c) =>
      view(
        {
          ...{ signIn: c.id, kind: c.kind, name: c.fullName },
          ...{ madeAt: c.madeAt, madeBy: c.madeBy },
        },
        { makeNew: c.doesNotCount === 'unverified', openSession: null }
      )
    );
  const cashiers = (await cashierStates(fyo))
    .filter((c) => !c.revokedAt)
    .map((c) =>
      view(
        {
          ...{ signIn: c.id, kind: 'cashier' as const, name: c.fullName },
          ...{ madeAt: c.madeAt, madeBy: c.madeBy },
        },
        { makeNew: c.signing !== 'signed', openSession: c.openSession }
      )
    );
  return [...people, ...cashiers];
}
