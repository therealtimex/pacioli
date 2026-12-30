/**
 * Issue 414: the owner's account, signing in with a name and a password, and
 * the browsers this gives a key to. agent-tools/signInUsers.ts says who counts.
 *
 * - A password is hashed beside the company's queue, a few at a time
 *   (agent-tools/passwords.ts), and is in no file, answer, act or error. A
 *   change that waits for a passkey is stored with its request: so the
 *   password is prepared first and the request holds only a ticket.
 * - Every answer to a sign-in that fails is the same, in words and in time.
 * - A browser's key is answered once, after its row is in the file.
 */
import { assertOwnerNameFree } from '../agent-tools/ownerNameFree';
import { randomBytes, randomInt } from 'crypto';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { keyIdFor } from '../agent-tools/approvals';
import { CompanyContext, runInCompany } from '../agent-tools/companyContext';
import { AgentToolError } from '../agent-tools/errors';
import { serialized } from '../agent-tools/invoke';
import { BROWSER_ENDED_WORDS } from '../agent-tools/ownerPassword';
import { foundSignIn } from '../agent-tools/personCredential';
import {
  hashPassword,
  passphraseOf,
  passwordFault,
  passwordFits,
} from '../agent-tools/passwords';
import {
  ownerApproverName,
  recordApproverAction,
  setOwnerApproverName,
} from '../agent-tools/selfApproval';
import {
  clearTries,
  countTry,
  keepEndedBrowsers,
  keepEndedPassword,
  keepLapsing,
  takeTryBack,
  triesFor,
  waitFor,
} from '../agent-tools/signInsBeside';
import {
  accountOf,
  browserRows,
  loadUsers,
  nameCode,
  noteBrowser,
  noteLapsing,
  noteUser,
  OWNER_SIGN_IN,
  sha256,
  UserRow,
  userRows,
} from '../agent-tools/signInUsers';
import { passkeyMode } from '../agent-tools/approvalRules';
import type { ApproverAct } from './cashiers';
import { companyCard, ownerName } from './lastRead';
import {
  BROWSER_PREFIX,
  loadPeople,
  User,
  UserKind,
  userNamed,
  usersOf,
} from './userNames';
import {
  BROWSER,
  busyTold,
  digestsOf,
  ending,
  endRows,
  FAULTS,
  idsOf,
  isOpen,
  keepBeside,
  lapseWhatTheyApproved,
  newId,
  refusedField,
  refuseInCopy,
  signBrowser,
  signedUser,
  signUser,
  textOf,
  USER,
  writeRow,
} from './userRows';

/* ------------------------------------------------------------------ */
/* A password made ready                                                */
/* ------------------------------------------------------------------ */

const TICKET_LIVES = 15 * 60_000;
const TICKETS = 20;
interface Prepared {
  fyo: Fyo;
  user: string;
  secretHash: string;
  /** The approver key that sealed it: with another it would fit nothing. */
  keyId: string;
  until: number;
}
/** In memory only; gone with the program, and after a quarter of an hour. */
const prepared = new Map<string, Prepared>();

/**
 * Hashes the owner's new password for an account that isn't made yet. The
 * ticket stands for it in the request that makes the account.
 */
export async function prepareOwnerPassword(
  fyo: Fyo,
  key: string,
  input: { password: unknown; names: (string | null | undefined)[] },
  now = Date.now()
): Promise<{ ticket: string }> {
  const password = textOf(input.password, 'password');
  const fault = passwordFault(password, input.names);
  if (fault) throw refusedField('password', FAULTS[fault], fault);
  const user = newId('USR');
  const secretHash = await busyTold(hashPassword(key, user, password));
  for (const [ticket, p] of prepared)
    if (p.until < now) prepared.delete(ticket);
  while (prepared.size >= TICKETS)
    prepared.delete(prepared.keys().next().value as string);
  const ticket = randomBytes(16).toString('hex');
  prepared.set(ticket, {
    ...{ fyo, user, secretHash, keyId: keyIdFor(key) },
    until: now + TICKET_LIVES,
  });
  return { ticket };
}

/**
 * Makes the owner's account, or makes it anew: then the one before and all its
 * browsers end, and what was approved in any of them lapses, also in one that
 * has signed out: the owner's way out if somebody had the password. Only for
 * whoever has the approver key itself (the route asks). With passkeys on, the
 * request waits for one (never tried first: UNTRIED in
 * agent-tools/passkeyChanges.ts), and stays with the ticket alone.
 */
export async function setOwnerAccount(
  fyo: Fyo,
  key: string,
  input: { ticket: unknown; fullName?: unknown },
  who: ApproverAct
): Promise<{ name: string; user: string; lapsed: string[] }> {
  if (who.approverKind !== 'human')
    throw refusedField(
      'approverKind',
      "the owner's account is a person's: human, never a Delegate"
    );
  await loadUsers(fyo);
  refuseInCopy(fyo);
  const ready = prepared.get(String(input.ticket));
  if (
    ready?.fyo !== fyo ||
    ready.until < Date.now() ||
    ready.keyId !== keyIdFor(key)
  )
    throw refusedField('ticket', 'too old: type the password again', 'too_old');
  const { user, secretHash } = ready;
  const before = (await userRows(fyo)).filter(
    (r) => r.signIn === OWNER_SIGN_IN && isOpen(r)
  );
  if (before.some((r) => r.name === user))
    throw new AgentToolError(
      'CONFLICT',
      "The owner's account is made already."
    );
  const all = (await browserRows(fyo)).filter(
    (b) => b.signIn === OWNER_SIGN_IN
  );
  const browsers = all.filter(isOpen);
  const ended = [...idsOf(before), ...idsOf(browsers)];
  const { row, name, lapsed, signedOut } = await ending(
    fyo,
    ended,
    async () => {
      if (input.fullName !== undefined) {
        const value = textOf(input.fullName, 'fullName');
        await assertOwnerNameFree(fyo, value, 'fullName');
        await setOwnerApproverName(fyo, { ...who, value });
      }
      const name = await ownerApproverName(fyo);
      if (!name)
        throw refusedField('fullName', "the owner's name, to sign in with");
      await endRows(fyo, key, { users: before, browsers }, name, 'made anew');
      const { lapsed, signedOut } = await lapseWhatTheyApproved(fyo, all, who);
      const at = new Date();
      await fyo.doc
        .getNewDoc(USER, {
          name: user,
          signIn: OWNER_SIGN_IN,
          secretHash,
          isTemporary: false,
          setAt: at,
          madeAt: at,
          madeBy: who.approverId,
        })
        .sync();
      const row = await signUser(fyo, key, user);
      await recordApproverAction(fyo, {
        action: 'owner_account_set',
        approverId: who.approverId,
        approverKind: who.approverKind,
        reason: who.reason,
        detail: { user, name, ended, lapsed, signedOut },
      });
      return { row, name, lapsed, signedOut };
    }
  );
  prepared.delete(String(input.ticket));
  noteUser(fyo, row);
  const lapsing = [...idsOf(browsers), ...signedOut];
  noteLapsing(fyo, lapsing);
  keepBeside(() => {
    keepLapsing(lapsing);
    for (const r of before) keepEndedPassword(sha256(String(r.secretHash)));
    keepEndedBrowsers(digestsOf(browsers));
  });
  return { name, user, lapsed };
}

/* ------------------------------------------------------------------ */
/* Signing in                                                           */
/* ------------------------------------------------------------------ */

const REFUSED_WORDS =
  "The name and the password don't fit together, or this sign-in has ended. If you forgot your password, ask the owner. The owner can use the approver key.";

function refuseWhileWaiting(ms: number): void {
  if (!ms) return;
  const waitSeconds = Math.ceil(ms / 1000);
  throw new AgentToolError(
    'SIGN_IN_WAIT',
    `Too many wrong tries for this name. Try again in ${waitSeconds} seconds.`,
    { waitSeconds }
  );
}

interface Candidate {
  company: CompanyContext;
  fyo: Fyo;
  key: string;
  /** The user of that name here, or null. */
  user: User | null;
  code: string;
}

/**
 * Whether anybody could sign in with a name and a password here: the sign-in
 * page asks for these first then. It says no more than that.
 */
export async function takesPasswords(
  companies: CompanyContext[]
): Promise<boolean> {
  for (const company of companies) {
    const fyo = company.fyo();
    const key = company.approverToken()?.trim();
    if (!fyo || !key) continue;
    const made = await runInCompany(company, async () => {
      await loadPeople(fyo);
      return (await usersOf(fyo, key)).length > 0;
    });
    if (made) return true;
  }
  return false;
}

/** Whom the name stands for in this company; null where nobody signs in. */
async function candidateIn(
  company: CompanyContext,
  name: string
): Promise<Candidate | null> {
  const fyo = company.fyo();
  const key = company.approverToken()?.trim();
  if (!fyo || !key) return null;
  await loadPeople(fyo);
  const user = await userNamed(fyo, key, name);
  return { company, fyo, key, user, code: nameCode(key, name) };
}

/** So many are always checked, or the time would say who is where. */
const ALWAYS_CHECKED = 4;

/** Whom a try is for, as a door sees it: the person, or nobody it knows. */
export interface TryFor {
  key: string;
  code: string;
  person: { signIn: string; digest: string } | null;
}

/**
 * Issue 414 U3.2a: the way in that a try came by. The computer's door (none
 * given) counts by the name alone, as before. The phone address counts its
 * own tries (server/routes/users.ts), and takes only `kinds`: any other
 * name there is answered and counted as one that nobody has.
 */
export interface Door {
  kinds?: readonly UserKind[];
  /**
   * Each company by its own count (339177b3's S2): one that waits is neither
   * checked nor counted, and costs the same idle work; "wait" only if
   * nothing fitted where it was checked. Unset: the longest wait of all
   * holds every company. Both doors set it (core-dev's rule, 30 Dec): at the
   * computer too, a company's typos never hold up another one's right
   * password, and a right password clears only where it fitted.
   */
  apart?: true;
  /** Under which key this try counts, and how long it must wait. */
  triesOf(t: TryFor): { key: string; wait: (now: number) => number };
}

const COMPUTER: Door = {
  apart: true,
  triesOf: ({ code }) => ({ key: code, wait: (now) => waitFor(code, now) }),
};

/** The person behind a name now, for the phone's mark; null: nobody. */
export async function personNow(
  company: CompanyContext,
  name: string
): Promise<TryFor | null> {
  const c = await runInCompany(company, () => candidateIn(company, name));
  return c ? tryFor(c) : null;
}

const tryFor = (c: Candidate): TryFor => ({
  key: c.key,
  code: c.code,
  person: c.user
    ? {
        signIn: String(c.user.account.name),
        digest: String(c.user.account.secretHash ?? ''),
      }
    : null,
});

export interface SignedIn {
  company: string;
  kind: UserKind;
  /** `owner`, APC-… or CSH-…. */
  signIn: string;
  name: string;
  browser: string;
  token: string;
  /** Wrong ones for this name before it: only now does somebody know. */
  wrongTries: number;
}

/** The passphrase fits: now the person chooses their own password. */
export interface ChoosePassword {
  choosePassword: true;
  company: string;
  companyName: string | null;
  name: string;
  /**
   * 339177b3's S4 of U3.1: an approver, with passkeys on. Their password
   * won't let them in yet; the page says so before they choose one.
   */
  passkeysWait?: true;
}

export interface WhichCompany {
  chooseFrom: { id: string; name: string | null }[];
  wrongTries: number;
}

/**
 * Signs in by name and password, in whichever of these companies they fit. The
 * try is counted before anything is checked. If they fit in more than one, it
 * says in which, and only then: whoever asks has proved who they are.
 */
export async function signInWithPassword(
  companies: CompanyContext[],
  input: {
    name: unknown;
    password: unknown;
    company?: unknown;
    /** With a temporary passphrase in `password`: the person's own. */
    newPassword?: unknown;
  },
  now = Date.now(),
  door: Door = COMPUTER
): Promise<SignedIn | WhichCompany | ChoosePassword> {
  const name = textOf(input.name, 'name').slice(0, 200);
  const password = textOf(input.password, 'password');
  const newPassword =
    input.newPassword === undefined
      ? null
      : textOf(input.newPassword, 'newPassword');
  const found = await Promise.all(
    companies.map((c) => runInCompany(c, () => candidateIn(c, name)))
  );
  const all = found
    .filter((c): c is Candidate => c !== null)
    // Another kind at this door: as a name that nobody has.
    .map((c) =>
      c.user && door.kinds && !door.kinds.includes(c.user.kind)
        ? { ...c, user: null }
        : c
    );
  const tries = new Map(
    all.map((c) => [c, runInCompany(c.company, () => door.triesOf(tryFor(c)))])
  );
  const keyOf = (c: Candidate) => tries.get(c)!.key;
  // From reading the waits to counting the try: no await, so that tries at
  // once can't pass a company's wait together (core-dev's T2).
  const waits = new Map(
    all.map((c) => [c, runInCompany(c.company, () => tries.get(c)!.wait(now))])
  );
  const longest = Math.max(0, ...waits.values());
  const open = door.apart ? all.filter((c) => !waits.get(c)) : all;
  if (!open.length || !door.apart) refuseWhileWaiting(longest);
  for (const c of open)
    runInCompany(c.company, () => countTry(keyOf(c), c.user !== null, now));

  // The idle work below stands in for the companies that wait, too.
  const known = open.filter((c) => c.user && !isLate(c.user.account, now));
  const checks = known.map(async (c) => ({
    c,
    fits: await passwordFits(
      c.key,
      String(c.user!.account.name),
      c.user!.account.secretHash,
      // As it is said by phone: capitals, spaces and dashes aside.
      c.user!.account.isTemporary ? passphraseOf(password) : password
    ),
  }));
  const more = Math.min(Math.max(all.length, 1), ALWAYS_CHECKED) - known.length;
  const idle = Array.from({ length: Math.max(0, more) }, () =>
    passwordFits(all[0]?.key ?? '', null, null, password)
  );
  const [answers] = await busyTold(
    Promise.all([Promise.all(checks), Promise.all(idle)])
  ).catch((error) => {
    // Nothing was checked: that isn't a wrong try.
    if (error instanceof AgentToolError && error.code === 'SIGN_IN_WAIT')
      for (const c of open)
        runInCompany(c.company, () => takeTryBack(keyOf(c), now));
    throw error;
  });
  const fit = answers.filter((a) => a.fits).map((a) => a.c);
  // Where a company waited, the password may be its: never "wrong" then.
  if (!fit.length) refuseWhileWaiting(longest);
  if (!fit.length) throw new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
  // Without this one, which was counted before it was checked.
  const wrongTries = Math.max(
    0,
    ...open.map((c) => runInCompany(c.company, () => triesFor(keyOf(c))) - 1)
  );
  // Right in one company isn't a wrong try in another: the password tried is
  // the one that fits there (339177b3's S3).
  if (door.apart)
    for (const c of open)
      if (!fit.includes(c))
        runInCompany(c.company, () => takeTryBack(keyOf(c), now));
  // Its own count only: a right password at the phone leaves the computer's.
  // There, only where it fitted: a browser known in one company doesn't end
  // the strangers' count of another.
  for (const c of door.apart ? fit : open)
    runInCompany(c.company, () => clearTries(keyOf(c), now));

  const chosen =
    fit.length === 1 && input.company === undefined
      ? fit[0]
      : fit.find((c) => c.company.id === input.company);
  if (!chosen)
    return {
      wrongTries,
      chooseFrom: await Promise.all(
        fit.map(async ({ company, fyo }) => ({
          id: company.id,
          name: await runInCompany(
            company,
            async () => (await companyCard(fyo)).name
          ),
        }))
      ),
    };
  const { company, fyo, key } = chosen;
  const user = chosen.user!;
  const signedIn = await runInCompany(company, async () => {
    if (!user.account.isTemporary) {
      if (newPassword !== null)
        throw refusedField(
          'newPassword',
          'only with a temporary passphrase; change your password once you are signed in',
          'not_temporary'
        );
      return await serialized(() => openBrowser(chosen, now));
    }
    const companyName = (await companyCard(fyo)).name;
    if (newPassword === null)
      return {
        choosePassword: true as const,
        company: company.id,
        companyName,
        name: user.name,
        // In the company's write queue, as every read of its rules is.
        ...(user.kind === 'approver' &&
        (await serialized(() => passkeyMode(fyo)))
          ? { passkeysWait: true as const }
          : {}),
      };
    const fault = passwordFault(newPassword, [user.name, companyName]);
    if (fault) throw refusedField('newPassword', FAULTS[fault], fault);
    if (passphraseOf(newPassword) === passphraseOf(password))
      throw refusedField('newPassword', 'another than the passphrase', 'same');
    const own = await busyTold(
      hashPassword(key, String(user.account.name), newPassword)
    );
    return await serialized(() => openBrowser(chosen, now, own));
  });
  return 'choosePassword' in signedIn ? signedIn : { ...signedIn, wrongTries };
}

/** Issue 414 U3: what an approver's browser that waits for the owner is told. */
export type MyWait =
  | {
      waits: true;
      name: string;
      why: 'tap' | 'peopleConfirmed';
      /** On this screen only, and on the owner's page. */
      number: string | null;
      since: string | null;
      until: string | null;
      /** Whose company, and who confirms: the screen names them. */
      company: string | null;
      owner: string | null;
    }
  | {
      waits: false;
      name: string;
      /**
       * U3.2b: an approver with passkeys on, whose own new password would wait
       * for the owner's passkey again: the change-password form says so first.
       */
      byPasskey?: true;
    };

/**
 * The one answer that an approver's browser gets before the owner said that it
 * is them: whether it still waits, and with which number. Every open company's
 * sign-ins are compared, as at every other route. Ended, late or unknown: 401.
 */
export async function myWait(
  all: CompanyContext[],
  given: string | null
): Promise<MyWait> {
  // A route of no company: nothing has read the people yet (after a restart,
  // the first question a waiting browser asks is this one), as the company
  // routes' readCashiersFor does. Not read: closed, never open.
  await Promise.all(
    all.map(async (c) => {
      const fyo = c.fyo();
      if (fyo)
        await runInCompany(c, () => loadUsers(fyo)).catch(() => undefined);
    })
  );
  const hits = all.map((c) =>
    runInCompany(c, () => ({
      c,
      hit: foundSignIn(c.fyo(), given, c.approverToken()?.trim()),
    }))
  );
  const found = hits.find(({ hit: h }) => h?.isSigned && h.browser);
  if (!found) throw new AgentToolError('SIGN_IN_REFUSED', BROWSER_ENDED_WORDS);
  const { c, hit } = found;
  const name = hit!.person.fullName;
  const fyo = c.fyo()!;
  if (!hit!.waiting) {
    // In the company's write queue, as every read of its rules is.
    const byPasskey =
      hit!.person.kind === 'approver' &&
      (await runInCompany(c, () => serialized(() => passkeyMode(fyo))));
    return { waits: false, name, ...(byPasskey ? { byPasskey: true } : {}) };
  }
  const { why, number, since, until } = hit!.waiting;
  const [card, owner] = await runInCompany(c, () =>
    Promise.all([companyCard(fyo), ownerName(fyo)])
  );
  return {
    waits: true,
    ...{ name, why, number, since, until },
    company: card.name,
    owner,
  };
}

/**
 * Issue 414 (339177b3's S3-1): a browser that waits for the owner signs out
 * by itself. The company routes refuse it, so it is found as for `myWait`;
 * nothing it approved is touched, as for anybody's own sign-out.
 */
export async function signOutWaiting(
  all: CompanyContext[],
  given: string | null
): Promise<{ ended: string[] }> {
  await myWait(all, given);
  for (const c of all) {
    const key = c.approverToken()?.trim();
    const fyo = c.fyo();
    if (!fyo || !key) continue;
    const hit = runInCompany(c, () => foundSignIn(fyo, given, key));
    if (!hit?.isSigned || !hit.browser) continue;
    const { browser, person } = hit;
    return await runInCompany(c, () =>
      serialized(() =>
        endBrowsers(
          fyo,
          key,
          [browser],
          {
            approverId: person.fullName,
            approverKind: 'human',
            reason: 'Signed out',
          },
          { isOwnSignOut: true }
        )
      )
    );
  }
  throw new AgentToolError('SIGN_IN_REFUSED', BROWSER_ENDED_WORDS);
}

/** Four digits, each as likely as the next. */
const checkNumber = (): string => String(randomInt(0, 10_000)).padStart(4, '0');

/**
 * A temporary passphrase that nobody used in its 24 hours. `now` is when the
 * sign-in was sent: a queue of hashes before it doesn't make it late.
 */
const isLate = (account: UserRow, now: number): boolean =>
  !!account.isTemporary &&
  !(new Date(String(account.expiresAt)).getTime() > now);

/**
 * A key for this browser, if the user still stands as they were checked. With
 * `own`, the hash of the password they chose: it takes the passphrase's place
 * in the same transaction, once, so of two with one passphrase one gets in.
 */
async function openBrowser(
  { company, fyo, key, user, code }: Candidate,
  now: number,
  own?: string
): Promise<Omit<SignedIn, 'wrongTries'>> {
  const { signIn, kind, name, account } = user!;
  const id = newId('SIB');
  const userId = String(account.name);
  const token = `${BROWSER_PREFIX[kind]}${randomBytes(32).toString('hex')}`;
  const refused = () => {
    // Whoever comes second with a passphrase has tried once more.
    if (own) countTry(code, true, now);
    return new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
  };
  const { browser, row } = await withDbTransaction(fyo, async () => {
    // The password was changed, or the person removed, while it was checked.
    const still = (await usersOf(fyo, key)).find((u) => u.signIn === signIn);
    const inFile = await signedUser(fyo, key, userId);
    if (
      still?.account.signature !== account.signature ||
      inFile?.signature !== account.signature ||
      isLate(account, now)
    )
      throw refused();
    let row: UserRow | null = null;
    if (own) {
      const isFirst = await fyo.db.updateIfStill(
        USER,
        { name: userId, signature: String(account.signature), isTemporary: 1 },
        { isTemporary: 0, secretHash: own }
      );
      if (!isFirst) throw refused();
      await writeRow(fyo, USER, userId, {
        setAt: new Date(now),
        expiresAt: null,
        // Issue 414 U3: an approver waits for the owner, who compares this
        // number with the one on their screen. From the server's random source;
        // emptied by the owner's answer.
        ...(kind === 'approver' ? { checkNumber: checkNumber() } : {}),
      });
      row = await signUser(fyo, key, userId);
      await recordApproverAction(fyo, {
        action: 'user_password_set',
        approverId: name,
        approverKind: 'human',
        reason: 'The first sign-in',
        detail: { user: userId, signIn, browser: id, isFirst: true, ended: [] },
      });
    }
    await fyo.doc
      .getNewDoc(BROWSER, {
        name: id,
        user: userId,
        signIn,
        tokenDigest: sha256(token),
        madeAt: new Date(now),
      })
      .sync();
    return { browser: await signBrowser(fyo, key, id), row };
  });
  if (row) {
    noteUser(fyo, row);
    keepBeside(() => keepEndedPassword(sha256(String(account.secretHash))));
  }
  noteBrowser(fyo, browser);
  return { company: company.id, kind, signIn, name, browser: id, token };
}

/* ------------------------------------------------------------------ */
/* What a user does with their own sign-in                              */
/* ------------------------------------------------------------------ */

/** Whose sign-in it is: the owner's, a viewer's or a cashier's. */
export interface Self {
  signIn: string;
  name: string | null;
}
const theOwner = async (fyo: Fyo): Promise<Self> => ({
  signIn: OWNER_SIGN_IN,
  name: await ownerName(fyo),
});

/**
 * Somebody types their own password again. Wrong ones are counted as at the
 * sign-in: a browser's key alone must not let anybody guess on.
 */
export async function assertOwnPassword(
  fyo: Fyo,
  key: string,
  password: unknown,
  field = 'password',
  now = Date.now(),
  self?: Self
): Promise<UserRow> {
  const typed = textOf(password, field);
  const { signIn, name } = self ?? (await theOwner(fyo));
  const account = accountOf(fyo, key, signIn);
  const code = nameCode(key, name ?? '');
  refuseWhileWaiting(waitFor(code, now));
  countTry(code, true, now);
  const fits = await busyTold(
    passwordFits(
      key,
      account && String(account.name),
      account?.secretHash,
      typed
    )
  );
  if (!fits || !account)
    throw refusedField(field, "this isn't your present password", 'wrong');
  clearTries(code, now);
  return account;
}

/** Somebody's own new password; every other browser of theirs ends. */
export async function changeOwnPassword(
  fyo: Fyo,
  key: string,
  input: {
    present: unknown;
    password: unknown;
    names: (string | null | undefined)[];
    /** The browser it is done in, which goes on. */
    browser: string;
  },
  self?: Self
): Promise<{ endedBrowsers: number }> {
  const password = textOf(input.password, 'password');
  const fault = passwordFault(password, input.names);
  if (fault) throw refusedField('password', FAULTS[fault], fault);
  const { signIn, name } = self ?? (await theOwner(fyo));
  const account = await assertOwnPassword(
    fyo,
    key,
    input.present,
    'present',
    Date.now(),
    { signIn, name }
  );
  const user = String(account.name);
  const secretHash = await busyTold(hashPassword(key, user, password));
  return await serialized(async () => {
    if (accountOf(fyo, key, signIn)?.signature !== account.signature)
      throw new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
    const browsers = (await browserRows(fyo)).filter(
      (b) => b.user === user && b.name !== input.browser && isOpen(b)
    );
    const ended = idsOf(browsers);
    const row = await ending(fyo, ended, async () => {
      const by = name ?? signIn;
      if (!(await signedUser(fyo, key, user)))
        throw new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
      await endRows(fyo, key, { browsers }, by, 'new password');
      await writeRow(fyo, USER, user, { secretHash, setAt: new Date() });
      const row = await signUser(fyo, key, user);
      await recordApproverAction(fyo, {
        action: 'user_password_set',
        approverId: by,
        approverKind: 'human',
        reason: 'A new password',
        detail: { user, browser: input.browser, ended },
      });
      return row;
    });
    noteUser(fyo, row);
    keepBeside(() => {
      keepEndedPassword(sha256(String(account.secretHash)));
      keepEndedBrowsers(digestsOf(browsers));
    });
    return { endedBrowsers: ended.length };
  });
}

/**
 * Ends these browsers from the next request on. One that has signed out before
 * stays as it is, and what was approved there and hasn't posted lapses too.
 */
export async function endBrowsers(
  fyo: Fyo,
  key: string,
  ids: string[],
  who: ApproverAct,
  /** The person's own sign-out: what they approved goes on. */
  { isOwnSignOut = false } = {}
): Promise<{ ended: string[]; lapsed: string[] }> {
  await loadUsers(fyo);
  const all = (await browserRows(fyo)).filter((b) =>
    ids.includes(String(b.name))
  );
  const browsers = all.filter(isOpen);
  const ended = idsOf(browsers);
  if (!ended.length && (isOwnSignOut || !all.length))
    return { ended, lapsed: [] };
  const { lapsed, signedOut } = await ending(fyo, ended, async () => {
    await endRows(fyo, key, { browsers }, who.approverId, who.reason);
    const its = isOwnSignOut
      ? { lapsed: [], signedOut: [] }
      : await lapseWhatTheyApproved(fyo, all, who);
    if (ended.length || its.lapsed.length)
      await recordApproverAction(fyo, {
        action: 'browser_end',
        approverId: who.approverId,
        approverKind: who.approverKind,
        reason: who.reason,
        detail: {
          ended,
          lapsed: its.lapsed,
          ...(its.signedOut.length ? { signedOut: its.signedOut } : {}),
          ...(isOwnSignOut ? { isOwnSignOut } : {}),
        },
      });
    return its;
  });
  const lapsing = [...ended, ...signedOut];
  if (!isOwnSignOut) noteLapsing(fyo, lapsing);
  keepBeside(() => {
    if (!isOwnSignOut) keepLapsing(lapsing);
    keepEndedBrowsers(digestsOf(browsers));
  });
  return { ended, lapsed };
}
