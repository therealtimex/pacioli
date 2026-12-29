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
import {
  openApprovalsByBrowser,
  openApprovalsOf,
} from '../agent-tools/openApprovals';
import type { LapsedApproval } from '../agent-tools/openApprovals';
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
  keepLapsing,
  keepEndedPassword,
  strangersAtPhone,
  triesShown,
} from '../agent-tools/signInsBeside';
import {
  accountOf,
  BrowserRow,
  browserRows,
  browsersOf,
  nameCode,
  noteEnded,
  noteUser,
  isTapLate,
  noteConfirmed,
  noteKeyEnd,
  noteLapsing,
  OWNER_SIGN_IN,
  sha256,
  USER_CONFIRM,
  UserRow,
  userRows,
  Waiting,
  waitingOf,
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
  ConfirmedPerson,
  PEOPLE_CONFIRMED,
} from '../agent-tools/peopleConfirmed';
import { passkeyMode } from '../agent-tools/approvalRules';
import { lapseAll, openOf, sameAsNamed } from '../agent-tools/peopleLapse';
import type { KeptSecret } from '../agent-tools/keptSecrets';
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

export type PersonWithPassword = 'approver' | 'viewer' | 'cashier';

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
/**
 * Hashed before the transaction; nobody but the answer has the passphrase.
 * Issue 414 U3.2b (core-dev's D4): with passkeys on it was made when the
 * owner's device was asked (`passphraseAhead`), and the passkey signed for it.
 */
async function readyPassphrase(fyo: Fyo, kept?: KeptSecret): Promise<Ready> {
  await loadPeople(fyo);
  refuseInCopy(fyo);
  const key = ownerKey(fyo)?.token;
  if (!key)
    throw new AgentToolError(
      'APPROVER_SURFACE_DISABLED',
      'Without an approver key nobody can sign in with a password.'
    );
  if (kept) {
    // Hashed with the approver key of then: a new key since opens nothing.
    if (!kept.row || kept.keyed !== sha256(key))
      throw new AgentToolError(
        'CONFLICT',
        "The approver key changed since this was confirmed, so the passphrase wouldn't open anything. Discard the change and ask again."
      );
    return {
      key,
      user: kept.row,
      passphrase: kept.secret,
      secretHash: kept.stored,
    };
  }
  const user = newId('USR');
  const passphrase = makePassphrase();
  const secretHash = await busyTold(
    hashPassword(key, user, passphraseOf(passphrase))
  );
  return { key, user, passphrase, secretHash };
}

/** core-dev's D4: a passphrase made when the owner's device is asked. */
export async function passphraseAhead(fyo: Fyo): Promise<KeptSecret> {
  const { key, user, passphrase, secretHash } = await readyPassphrase(fyo);
  return {
    secret: passphrase,
    stored: secretHash,
    row: user,
    keyed: sha256(key),
  };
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

/**
 * A new approver, viewer or cashier with a temporary passphrase. Issue 414
 * U3: an approver's password counts only once the owner has said, on their
 * first sign-in, that it is them (`confirmApprover`).
 */
export async function makeUser(
  fyo: Fyo,
  input: { kind: unknown; fullName: unknown; replaces?: unknown },
  who: ApproverAct,
  /** Issue 414 U3.2b: what the owner's passkey signed for. */
  kept?: KeptSecret
): Promise<MadeUser> {
  const { kind } = input;
  if (kind !== 'approver' && kind !== 'viewer' && kind !== 'cashier')
    throw refusedField('kind', 'approver, viewer or cashier');
  const name = personName(input.fullName, 'fullName');
  const ready = await readyPassphrase(fyo, kept);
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

/** A live approver, viewer or cashier, as the lists in memory have them. */
function personHere(fyo: Fyo, key: string, id: string): Person {
  const cashier = liveCashiers(fyo, key).find((c) => c.id === id);
  if (cashier) return { ...cashier, kind: 'cashier' };
  for (const kind of ['approver', 'viewer'] as const) {
    const person = livePersons(fyo, kind).find((p) => p.id === id);
    if (person)
      return {
        id,
        kind,
        fullName: person.fullName,
        isSigned: signedPersons(fyo, key).some((p) => p.id === id),
      };
  }
  throw notFound(id);
}

/**
 * Issue 414 U3.2b (the Lead, 29 Dec 19:52Z): the one list of what a new
 * passphrase lapses, for Users, the device, the check and the act. With
 * passkeys on, what every account of that sign-in approved and isn't carried
 * out; with passkeys off nothing (it stays, as released).
 */
export async function passphraseLapses(
  fyo: Fyo,
  signIn: string,
  fullName = '',
  read?: Map<string, LapsedApproval[]>
): Promise<(LapsedApproval & { by: string })[]> {
  if (!(await passkeyMode(fyo))) return [];
  return openOf(
    fyo,
    (await userRows(fyo))
      .filter((u) => u.signIn === signIn)
      .map((u) => ({ user: String(u.name), signIn, fullName })),
    read
  );
}

/**
 * A temporary passphrase for somebody who is here: they forgot their password,
 * closed the page too early, or had a long key. The password before it and
 * their browsers end; their long key and their till session go on.
 */
export async function givePassphrase(
  fyo: Fyo,
  id: string,
  who: ApproverAct,
  /**
   * Issue 414 U3: somebody else had that sign-in, so what was approved there
   * lapses; a forgotten password keeps it.
   */
  {
    isNotThem = false,
    kept,
    lapses,
  }: {
    isNotThem?: boolean;
    /** Issue 414 U3.2b: what the owner's passkey signed for. */
    kept?: KeptSecret;
    /** 339177b3's I: what the page named as lapsing, signed with the request. */
    lapses?: unknown;
  } = {}
): Promise<MadeUser> {
  const ready = await readyPassphrase(fyo, kept);
  const { key } = ready;
  const person = personHere(fyo, key, id);
  const { kind, fullName: name } = person;
  // From memory: this act signs only the new row that it writes itself.
  if (!person.isSigned) throw makeNewOne(name);
  await assertFree(fyo, key, name, { without: id, others: false });
  const { users, browsers } = await openAccounts(fyo, id);
  const ended = [...idsOf(users), ...idsOf(browsers)];
  const toLapse = await passphraseLapses(fyo, id, name);
  // The Lead's W: what isn't named doesn't lapse, so it is refused.
  sameAsNamed(
    toLapse,
    Array.isArray(lapses) ? lapses : [],
    'press the same button on their row on Settings, Users again, and look at what it names. If it keeps happening, remove them on Users instead: that works at once.'
  );
  const expiresAt = await ending(fyo, ended, async () => {
    await endRows(
      fyo,
      key,
      { users, browsers },
      who.approverId,
      'a new passphrase'
    );
    const lapsed = await lapseAll(
      fyo,
      toLapse,
      (by) =>
        `approved by ${by}, who was given a new passphrase by ${who.approverId} before it posted`,
      `human:${who.approverId}`
    );
    const made = await writeAccount(fyo, ready, id, who);
    await recordApproverAction(fyo, {
      action: 'user_passphrase',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: {
        user: ready.user,
        signIn: id,
        fullName: name,
        ended,
        ...made,
        ...(isNotThem ? { isNotThem: true } : {}),
        ...(lapsed.length ? { lapsed } : {}),
      },
    });
    await atTheEnd(fyo, (saved) => {
      if (saved) keepEndedOf(users, browsers);
    });
    return made.expiresAt;
  });
  if (isNotThem) lapsesThere(fyo, browsers);
  return { signIn: id, kind, name, passphrase: ready.passphrase, expiresAt };
}

/**
 * Issue 414 U3: an approver who waits for the owner's tap, as the owner's page
 * shows them: the number is read here and on their own screen only.
 */
export interface ToConfirm {
  signIn: string;
  name: string;
  number: string;
  since: string | null;
  until: string | null;
  /** The owner said yes to this person before: a forgotten password. */
  again: boolean;
  /** Approved by them before, waiting for this Yes to post. */
  waitingApprovals: string[];
}

/** The approver behind `id` whose first sign-in waits for the tap, or why not. */
async function waitingApprover(fyo: Fyo, id: string) {
  await loadPeople(fyo);
  const key = ownerKey(fyo)?.token ?? '';
  const user = (await usersOf(fyo, key)).find(
    (u) => u.signIn === id && u.kind === 'approver'
  );
  if (!user) throw notFound(id);
  const { account } = user;
  if (account.isTemporary)
    throw new AgentToolError(
      'CONFLICT',
      `${user.name} hasn't signed in yet. Nothing was changed.`
    );
  const waiting = waitingOf(fyo, account);
  if (!waiting || waiting.why !== 'tap' || !waiting.number)
    throw new AgentToolError(
      'CONFLICT',
      `${user.name} doesn't wait for your answer. Nothing was changed.`,
      { reason: 'not_waiting' }
    );
  if (isTapLate(waiting))
    throw new AgentToolError(
      'CONFLICT',
      `Nobody answered for ${user.name} in 24 hours, so that sign-in ended. Make a new passphrase. Nothing was changed.`,
      { reason: 'late' }
    );
  return {
    key,
    user,
    account,
    waiting: { ...waiting, number: waiting.number },
  };
}

/** What the owner's page shows before Yes or No. */
export async function toConfirm(fyo: Fyo, id: string): Promise<ToConfirm> {
  const { user, waiting } = await waitingApprover(fyo, id);
  const { number, since, until } = waiting;
  // 339177b3's S3-3: after a forgotten password it isn't the first time, and
  // the Yes lets post what they approved before, which the page names.
  const again = await tappedBefore(fyo, id);
  const waitingApprovals = again
    ? (await openApprovalsOf(fyo, id)).map((a) => a.id)
    : [];
  return {
    ...{ signIn: id, name: user.name, number, since, until },
    ...{ again, waitingApprovals },
  };
}

/** The owner's tap said yes to an account of this person's before. */
async function tappedBefore(fyo: Fyo, signIn: string): Promise<boolean> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { action: 'user_confirm' },
  })) as { detail: unknown }[];
  return acts.some(({ detail }) => {
    try {
      const d = JSON.parse(String(detail)) as {
        signIn?: unknown;
        seen?: unknown;
      };
      return d.signIn === signIn && d.seen === undefined;
    } catch {
      return false;
    }
  });
}

/**
 * The number the page was shown, sent back with the answer: of a sign-in that
 * a new passphrase has replaced since, the answer is refused.
 */
const sameNumber = (shown: unknown, number: string, name: string) => {
  if (shown !== number)
    throw new AgentToolError(
      'CONFLICT',
      `${name}'s sign-in has changed since this page was opened. Open it again. Nothing was changed.`,
      { reason: 'changed' }
    );
};

/**
 * "Yes, it's them": the owner compared the number. Recorded with what it
 * binds (core-dev C1): a new passphrase makes another account and needs
 * another tap; the person's own new password doesn't.
 */
export async function confirmApprover(
  fyo: Fyo,
  id: string,
  shown: unknown,
  who: ApproverAct
): Promise<{ confirmedAt: string }> {
  const { key, user, account, waiting } = await waitingApprover(fyo, id);
  sameNumber(shown, waiting.number, user.name);
  const at = new Date();
  const row = await withDbTransaction(fyo, async () => {
    const inFile = await signedUser(fyo, key, String(account.name));
    if (inFile?.signature !== account.signature) throw makeNewOne(user.name);
    await writeRow(fyo, USER, String(account.name), {
      confirmedAt: at,
      confirmedBy: who.approverId,
      checkNumber: null,
    });
    await recordApproverAction(fyo, {
      action: USER_CONFIRM,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: {
        user: account.name,
        signIn: id,
        fullName: user.name,
        role: 'approver',
        keyId: account.keyId,
        secret: sha256(String(account.secretHash)),
        setAt: account.setAt,
        number: waiting.number,
      },
    });
    return await signUser(fyo, key, String(account.name));
  });
  noteUser(fyo, row);
  noteConfirmed(fyo, row);
  return { confirmedAt: at.toISOString() };
}

/**
 * Issue 414 U3.2b: with passkeys on, the owner's passkey behind an approver
 * who signs in with a password, as they are now. The route waits for the
 * owner's device like every change (passkeyGuard.ts); what the device signs
 * holds the act below, so the confirmed change is the proof
 * (peopleConfirmed.ts). Their own new password, or a new passphrase, needs it
 * again: the values differ.
 */
export async function confirmWithPasskey(
  fyo: Fyo,
  id: string,
  who: ApproverAct
): Promise<{ confirmed: string }> {
  if (!(await passkeyMode(fyo)))
    throw new AgentToolError(
      'CONFLICT',
      'Passkeys are off in this company: you confirm an approver by the number on their screen. Nothing was changed.',
      { reason: 'passkeys_off' }
    );
  await loadPeople(fyo);
  const key = ownerKey(fyo)?.token ?? '';
  const user = (await usersOf(fyo, key)).find(
    (u) => u.signIn === id && u.kind === 'approver'
  );
  if (!user) throw notFound(id);
  const { account } = user;
  if (account.isTemporary)
    throw new AgentToolError(
      'CONFLICT',
      `${user.name} hasn't chosen their own password yet: you confirm them once they have. Nothing was changed.`,
      { reason: 'not_chosen' }
    );
  const waiting = waitingOf(fyo, account);
  if (!waiting)
    throw new AgentToolError(
      'CONFLICT',
      `Your passkey already stands behind ${user.name}. Nothing was changed.`,
      { reason: 'not_waiting' }
    );
  if (isTapLate(waiting))
    throw new AgentToolError(
      'CONFLICT',
      `Nobody answered for ${user.name} in 24 hours, so that sign-in ended. Make a new passphrase. Nothing was changed.`,
      { reason: 'late' }
    );
  await withDbTransaction(fyo, async () => {
    const inFile = await signedUser(fyo, key, String(account.name));
    if (inFile?.signature !== account.signature) throw makeNewOne(user.name);
    const person: ConfirmedPerson = {
      user: String(account.name),
      signIn: id,
      kind: 'approver',
      fullName: user.name,
      secret: sha256(String(account.secretHash)),
      keyId: String(account.keyId),
    };
    await recordApproverAction(fyo, {
      action: PEOPLE_CONFIRMED,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { people: [person] },
    });
  });
  return { confirmed: id };
}

/**
 * "No: end it": somebody else had that sign-in. Their password and browsers
 * end, and what was approved there lapses (`isNotThem`, unlike a forgotten
 * password). The owner then makes a new passphrase.
 */
export async function notThem(
  fyo: Fyo,
  id: string,
  shown: unknown,
  who: ApproverAct
): Promise<{ ended: string[] }> {
  const { key, user, waiting } = await waitingApprover(fyo, id);
  sameNumber(shown, waiting.number, user.name);
  const { users, browsers } = await openAccounts(fyo, id);
  const ended = [...idsOf(users), ...idsOf(browsers)];
  await ending(fyo, ended, async () => {
    await endRows(fyo, key, { users, browsers }, who.approverId, who.reason);
    await recordApproverAction(fyo, {
      action: 'user_end',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { signIn: id, fullName: user.name, ended, isNotThem: true },
    });
    await atTheEnd(fyo, (saved) => {
      if (saved) keepEndedOf(users, browsers);
    });
  });
  lapsesThere(fyo, browsers);
  return { ended };
}

/**
 * Somebody else had that sign-in: what was approved in its browsers and hasn't
 * posted lapses (APPROVER_BROWSER_ENDED), from now on in memory and beside the
 * file, as the owner's ending of a browser (server/users.ts).
 */
function lapsesThere(fyo: Fyo, browsers: BrowserRow[]): void {
  const ids = idsOf(browsers);
  noteLapsing(fyo, ids);
  keepBeside(() => keepLapsing(ids));
}

/**
 * The owner has seen that this person signed in for the first time. It lets
 * nobody in and keeps nobody out: no lookup of a viewer or cashier asks for it.
 * An approver's first sign-in is answered with the tap instead.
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
  if (user.kind === 'approver')
    throw new AgentToolError(
      'CONFLICT',
      `${user.name} is an approver: compare the number on their screen, and answer Yes or No. Nothing was changed.`,
      { reason: 'tap' }
    );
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
 * itself stands beside the file, for an older file put back. An approver's
 * row keeps its digest (issue 414 U3, #359: the rules know it): the act and
 * the list beside the file end the key, and an older Pacioli still takes it
 * (the page and APPROVALS.md say so).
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
    // Issue 414 U3 (plan 7, #359): an approver's row keeps its digest, which
    // the rules know; the act and the list beside the file end the key.
    if (person.kind === 'approver') {
      // Nothing in the row.
    } else if (!isCashier) {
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
  noteKeyEnd(fyo, id);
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

/**
 * 339177b3's V5: when the owner said "No: it wasn't them" to the sign-in a
 * person has now, by sign-in. Only the last of making, a new passphrase and
 * that No counts: a passphrase after it is a new start.
 */
async function refusals(fyo: Fyo): Promise<Map<string, string>> {
  const acts = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'detail', 'created'],
    filters: { action: ['in', ['user_create', 'user_passphrase', 'user_end']] },
    orderBy: 'created',
    order: 'asc',
  })) as { action: unknown; detail: unknown; created: unknown }[];
  const out = new Map<string, string>();
  for (const { action, detail, created } of acts)
    try {
      const d = JSON.parse(String(detail)) as {
        signIn?: unknown;
        isNotThem?: unknown;
      };
      if (typeof d.signIn !== 'string') continue;
      if (action === 'user_end' && d.isNotThem === true)
        out.set(d.signIn, isoOf(created) ?? '');
      else if (action !== 'user_end') out.delete(d.signIn);
    } catch {
      // Damaged: then nothing is said of a No.
    }
  return out;
}

export interface UserView {
  signIn: string;
  kind: PersonWithPassword;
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
  /** The first sign-in of this person, whichever password it was with. */
  firstSignInAt: string | null;
  /**
   * The first sign-in with the password they have now (Home's time), and
   * whether they signed in before it with another (N2: "again").
   */
  signedInAt: string | null;
  isAgain: boolean;
  /** 339177b3's V5: the owner said No to their sign-in (it ended then). */
  refusedAt: string | null;
  /**
   * The Lead's V4 rule: what Remove would lapse (all they approved that hasn't
   * posted), and what ending their old key would (approved with that key).
   */
  openApprovals: string[];
  keyApprovals: string[];
  /** The owner said that they saw it. */
  isSeen: boolean;
  wrongTries: number;
  /**
   * Issue 414 U3.2a (339177b3's S3): wrong tries at the phone address by
   * browsers it doesn't know for them, which may keep a new phone waiting.
   */
  phoneTries: number;
  /** Signed in now; `openApprovals`: approved there, not posted yet. */
  browsers: OpenBrowser[];
  /**
   * Issue 414 (339177b3's way out): signed out, or ended by a new password,
   * and what was approved there still waits or posts: the owner can take it
   * back (POST /api/owner-account/browsers/end), as for their own.
   */
  signedOut: (Omit<OpenBrowser, 'seenAt'> & { endedAt: string | null })[];
  /** An approver who waits for the owner; `isLate`: nobody answered in time. */
  waits: { why: Waiting['why']; until: string | null; isLate: boolean } | null;
  /** A cashier's till session that isn't posted yet. */
  openSession: string | null;
}
interface OpenBrowser {
  id: string;
  madeAt: string;
  seenAt: string;
  openApprovals: string[];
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
  const byBrowser = await openApprovalsByBrowser(fyo);
  const refused = await refusals(fyo);
  const inBrowsers = new Set(
    [...byBrowser.values()].flatMap((l) => l.map((o) => o.id))
  );
  const openIn = (id: string) => (byBrowser.get(id) ?? []).map((o) => o.id);
  const view = (
    p: Pick<UserView, 'signIn' | 'kind' | 'name' | 'madeAt' | 'madeBy'>,
    {
      makeNew,
      openSession,
      openApprovals = [],
    }: Pick<UserView, 'makeNew' | 'openSession'> & { openApprovals?: string[] }
  ): UserView => {
    const account = accountOf(fyo, key, p.signIn);
    const user = account && String(account.name);
    const expiresAt = account?.isTemporary ? isoOf(account.expiresAt) : null;
    const signedIn = user ? browsersOf(fyo, key, user, now) : [];
    const isIn = new Set(signedIn.map(({ row }) => String(row.name)));
    const inFile =
      p.kind === 'approver' && account ? waitingOf(fyo, account) : null;
    // 339177b3's S2-3: before a password of their own nobody signed in, so
    // nothing waits for the owner's tap and nothing is late. With passkeys
    // on, nobody can confirm them (it waits on, and isn't late). What their
    // approvals wait for is unchanged (waitingInFile).
    const waiting =
      // 339177b3's ZB: a passphrase nobody used yet, or one that ran out,
      // waits for nobody's passkey: its own words say so.
      inFile && account?.isTemporary
        ? null
        : inFile?.why === 'peopleConfirmed'
        ? { ...inFile, until: null }
        : inFile;
    const theirs = allBrowsers.filter((b) => b.signIn === p.signIn);
    const firstOf = (rows: typeof allBrowsers) =>
      rows.map((b) => isoOf(b.madeAt) ?? '').sort()[0] || null;
    const ownNow = user ? theirs.filter((b) => b.user === user) : [];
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
      firstSignInAt: firstOf(theirs),
      signedInAt: firstOf(ownNow),
      isAgain: theirs.some((b) => b.user !== user),
      refusedAt: !account ? refused.get(p.signIn) || null : null,
      openApprovals,
      keyApprovals: openApprovals.filter((id) => !inBrowsers.has(id)),
      isSeen: !!account?.confirmedAt,
      wrongTries: account ? triesShown(nameCode(key, p.name), now) : 0,
      // Approvers only: nobody else signs in at the phone address.
      phoneTries:
        account && p.kind === 'approver'
          ? triesShown(strangersAtPhone(nameCode(key, p.name)), now)
          : 0,
      browsers: signedIn.map(({ row, seenAt }) => ({
        id: String(row.name),
        madeAt: isoOf(row.madeAt) ?? '',
        seenAt: new Date(seenAt).toISOString(),
        openApprovals: openIn(String(row.name)),
      })),
      signedOut: allBrowsers
        .filter((b) => b.signIn === p.signIn)
        .filter(
          (b) => !isIn.has(String(b.name)) && openIn(String(b.name)).length
        )
        .map((b) => ({
          id: String(b.name),
          madeAt: isoOf(b.madeAt) ?? '',
          endedAt: isoOf(b.endedAt),
          openApprovals: openIn(String(b.name)),
        })),
      waits: waiting
        ? {
            why: waiting.why,
            until: waiting.until,
            isLate: isTapLate(waiting, now),
          }
        : null,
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
        {
          makeNew: c.doesNotCount === 'unverified',
          openSession: null,
          openApprovals: c.openApprovals,
        }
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
