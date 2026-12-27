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
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { keyIdFor } from '../agent-tools/approvals';
import { CompanyContext, runInCompany } from '../agent-tools/companyContext';
import { recordApprovalEvent } from '../agent-tools/approvalEvents';
import { AgentToolError } from '../agent-tools/errors';
import { serialized } from '../agent-tools/invoke';
import {
  LapsedApproval,
  openApprovalsByBrowser,
} from '../agent-tools/openApprovals';
import {
  hashPassword,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordFault,
  passwordFits,
  PasswordsBusy,
} from '../agent-tools/passwords';
import {
  ownerApproverName,
  recordApproverAction,
  samePrincipal,
  setOwnerApproverName,
} from '../agent-tools/selfApproval';
import { APPROVER_BROWSER_ENDED } from '../agent-tools/signInEnd';
import {
  clearTries,
  countTry,
  keepEndedBrowsers,
  keepEndedPassword,
  keepLapsing,
  triesFor,
  waitFor,
} from '../agent-tools/signInsBeside';
import {
  BrowserRow,
  browserRows,
  browserSignature,
  isCopyOfCompany,
  loadUsers,
  nameCode,
  noteBrowser,
  noteEnded,
  noteLapsing,
  notEndedYet,
  noteUser,
  ownerAccount,
  OWNER_BROWSER_PREFIX,
  OWNER_SIGN_IN,
  sha256,
  UserRow,
  userRows,
  userSignature,
} from '../agent-tools/signInUsers';
import type { ApproverAct } from './cashiers';
import { companyCard, ownerName } from './lastRead';

const USER = ModelNameEnum.SignInUser;
const BROWSER = ModelNameEnum.SignInBrowser;
const newId = (prefix: string) =>
  `${prefix}-${randomBytes(8).toString('hex').toUpperCase()}`;

const refusedField = (field: string, message: string, reason?: string) =>
  new AgentToolError('VALIDATION_ERROR', `${field}: ${message}`, {
    field,
    ...(reason ? { reason } : {}),
    issues: [{ field, message }],
  });

const textOf = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value)
    throw refusedField(field, 'required');
  return value;
};

const FAULTS = {
  short: `at least ${PASSWORD_MIN} characters`,
  long: `at most ${PASSWORD_MAX} characters`,
  guessable:
    'easy to guess: it is mostly a common word, a name or a row of keys',
};

/** Too many at once is told as what it is: come again in a moment. */
async function busyTold<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof PasswordsBusy)
      throw new AgentToolError('SIGN_IN_WAIT', error.message, {
        waitSeconds: 5,
      });
    throw error;
  }
}

const refuseInCopy = (fyo: Fyo) => {
  if (isCopyOfCompany(fyo))
    throw new AgentToolError(
      'CONFLICT',
      "This is a copy of a company. Nobody signs in to a copy with a password: use the copy's own approver key.",
      { reason: 'company_copy' }
    );
};

/* ------------------------------------------------------------------ */
/* Signed rows                                                          */
/* ------------------------------------------------------------------ */

type Values = Record<string, string | number | boolean | Date | null>;

async function writeRow(fyo: Fyo, table: string, id: string, values: Values) {
  const doc = await fyo.doc.getDoc(table, id, { skipDocumentCache: true });
  await doc.setMultiple(values);
  await doc.sync();
}

/** As it is stored, then signed over just that, in this transaction. */
async function signUser(fyo: Fyo, key: string, id: string): Promise<UserRow> {
  await writeRow(fyo, USER, id, { keyId: keyIdFor(key) });
  const [row] = await userRows(fyo, id);
  await writeRow(fyo, USER, id, { signature: userSignature(key, row) });
  return (await userRows(fyo, id))[0];
}
async function signBrowser(
  fyo: Fyo,
  key: string,
  id: string
): Promise<BrowserRow> {
  await writeRow(fyo, BROWSER, id, { keyId: keyIdFor(key) });
  const [row] = await browserRows(fyo, id);
  await writeRow(fyo, BROWSER, id, { signature: browserSignature(key, row) });
  return (await browserRows(fyo, id))[0];
}

/** Refused from now on, also while it is written; again as before if not. */
async function ending<T>(
  fyo: Fyo,
  ids: string[],
  write: () => Promise<T>
): Promise<T> {
  const fresh = notEndedYet(fyo, ids);
  noteEnded(fyo, fresh);
  try {
    return await withDbTransaction(fyo, write);
  } catch (error) {
    noteEnded(fyo, fresh, false);
    throw error;
  }
}

/** The act is in the file: a full disk here undoes nothing, and is said. */
function keepBeside(write: () => void): void {
  try {
    write();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      '[pacioli] what ended is recorded in the company file, but not beside it (sign-ins.json): an older company file put back could bring it back:',
      (error as Error).message
    );
  }
}

const isOpen = (row: { endedAt: unknown }) => !row.endedAt;

async function endRows(
  fyo: Fyo,
  key: string,
  rows: { users?: UserRow[]; browsers: BrowserRow[] },
  by: string,
  endReason: string
) {
  const values = { endedAt: new Date(), endedBy: by, endReason };
  for (const { name } of rows.users ?? []) {
    await writeRow(fyo, USER, String(name), values);
    await signUser(fyo, key, String(name));
  }
  for (const { name } of rows.browsers) {
    await writeRow(fyo, BROWSER, String(name), values);
    await signBrowser(fyo, key, String(name));
  }
}
/**
 * What was approved in these browsers and hasn't posted lapses, each written
 * down in the same transaction. Where the owner ends them, or makes the account
 * anew: never for the person's own sign-out or new password.
 */
async function lapseWhatTheyApproved(
  fyo: Fyo,
  browsers: BrowserRow[],
  who: ApproverAct
): Promise<string[]> {
  const lapsed: LapsedApproval[] = [];
  const byBrowser = await openApprovalsByBrowser(fyo);
  for (const row of browsers) {
    const id = String(row.name);
    for (const open of byBrowser.get(id) ?? []) {
      await recordApprovalEvent(fyo, {
        approval: open.id,
        kind: 'lapsed',
        schemaName: open.schemaName,
        name: open.name,
        code: APPROVER_BROWSER_ENDED,
        message: isOpen(row)
          ? `approved in the signed-in browser ${id}, ended by ${who.approverId} before it posted: ${who.reason}`
          : `approved in the browser ${id}, which had signed out; ${who.approverId} made the account anew before it posted: ${who.reason}`,
        agentId: `human:${who.approverId}`,
        callKey: null,
      });
      lapsed.push(open);
    }
  }
  return lapsed.map((l) => l.id);
}

/**
 * Beforehand: what would lapse, by the browser it was approved in; also one
 * that has signed out since, for when the account is made anew.
 */
export async function wouldLapse(fyo: Fyo): Promise<Map<string, string[]>> {
  const byBrowser = await openApprovalsByBrowser(fyo);
  return new Map(
    (await browserRows(fyo))
      .filter((b) => b.signIn === OWNER_SIGN_IN)
      .map((b) => String(b.name))
      .filter((id) => byBrowser.has(id))
      .map((id) => [id, byBrowser.get(id)!.map((o) => o.id)])
  );
}
const idsOf = (rows: { name: unknown }[]) => rows.map((r) => String(r.name));
const digestsOf = (rows: BrowserRow[]) =>
  rows.map((r) => String(r.tokenDigest));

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
      if (input.fullName !== undefined)
        await setOwnerApproverName(fyo, {
          ...who,
          value: textOf(input.fullName, 'fullName'),
        });
      const name = await ownerApproverName(fyo);
      if (!name)
        throw refusedField('fullName', "the owner's name, to sign in with");
      await endRows(fyo, key, { users: before, browsers }, name, 'made anew');
      const open = await openApprovalsByBrowser(fyo);
      const signedOut = idsOf(all.filter((b) => !isOpen(b))).filter((id) =>
        open.has(id)
      );
      const lapsed = await lapseWhatTheyApproved(fyo, all, who);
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
  row: UserRow | null;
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
      await loadUsers(fyo);
      return ownerAccount(fyo, key) !== null;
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
  await loadUsers(fyo);
  const owner = await ownerName(fyo);
  const row = samePrincipal(owner, name) ? ownerAccount(fyo, key) : null;
  return { company, fyo, key, row, code: nameCode(key, name) };
}

/** So many are always checked, or the time would say who is where. */
const ALWAYS_CHECKED = 4;

export interface SignedIn {
  company: string;
  kind: 'owner';
  name: string;
  browser: string;
  token: string;
  /** Wrong ones for this name before it: only now does somebody know. */
  wrongTries: number;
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
  input: { name: unknown; password: unknown; company?: unknown },
  now = Date.now()
): Promise<SignedIn | WhichCompany> {
  const name = textOf(input.name, 'name').slice(0, 200);
  const password = textOf(input.password, 'password');
  const found = await Promise.all(
    companies.map((c) => runInCompany(c, () => candidateIn(c, name)))
  );
  const all = found.filter((c): c is Candidate => c !== null);
  refuseWhileWaiting(
    Math.max(
      0,
      ...all.map((c) => runInCompany(c.company, () => waitFor(c.code, now)))
    )
  );
  for (const c of all)
    runInCompany(c.company, () => countTry(c.code, c.row !== null, now));

  const known = all.filter((c) => c.row);
  const checks = known.map(async (c) => ({
    c,
    fits: await passwordFits(
      c.key,
      String(c.row!.name),
      c.row!.secretHash,
      password
    ),
  }));
  const more = Math.min(Math.max(all.length, 1), ALWAYS_CHECKED) - known.length;
  const idle = Array.from({ length: Math.max(0, more) }, () =>
    passwordFits(all[0]?.key ?? '', null, null, password)
  );
  const [answers] = await busyTold(
    Promise.all([Promise.all(checks), Promise.all(idle)])
  );
  const fit = answers.filter((a) => a.fits).map((a) => a.c);
  if (!fit.length) throw new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
  // Without this one, which was counted before it was checked.
  const wrongTries = Math.max(
    0,
    ...all.map((c) => runInCompany(c.company, () => triesFor(c.code)) - 1)
  );
  for (const c of all) runInCompany(c.company, () => clearTries(c.code));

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
  const signedIn = await runInCompany(chosen.company, () =>
    serialized(() => openBrowser(chosen, now))
  );
  return { ...signedIn, wrongTries };
}

/** A key for this browser, if the user still stands as they were checked. */
async function openBrowser(
  { company, fyo, key, row }: Candidate,
  now: number
): Promise<Omit<SignedIn, 'wrongTries'>> {
  const id = newId('SIB');
  const token = `${OWNER_BROWSER_PREFIX}${randomBytes(32).toString('hex')}`;
  const stored = await withDbTransaction(fyo, async () => {
    const account = ownerAccount(fyo, key);
    const [inFile] = await userRows(fyo, String(row!.name));
    // The password was changed, or the account ended, while it was checked.
    if (
      account?.signature !== row!.signature ||
      inFile?.signature !== row!.signature
    )
      throw new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
    await fyo.doc
      .getNewDoc(BROWSER, {
        name: id,
        user: String(row!.name),
        signIn: OWNER_SIGN_IN,
        tokenDigest: sha256(token),
        madeAt: new Date(now),
      })
      .sync();
    return await signBrowser(fyo, key, id);
  });
  noteBrowser(fyo, stored);
  return {
    company: company.id,
    kind: 'owner',
    name: (await ownerApproverName(fyo)) ?? '',
    browser: id,
    token,
  };
}

/* ------------------------------------------------------------------ */
/* What a user does with their own sign-in                              */
/* ------------------------------------------------------------------ */

/**
 * The owner types their password again. Wrong ones are counted as at the
 * sign-in: a browser's key alone must not let anybody guess on.
 */
export async function assertOwnPassword(
  fyo: Fyo,
  key: string,
  password: unknown,
  field = 'password',
  now = Date.now()
): Promise<UserRow> {
  const typed = textOf(password, field);
  const account = ownerAccount(fyo, key);
  const name = await ownerName(fyo);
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
  clearTries(code);
  return account;
}

/** The owner's own new password; every other browser of theirs ends. */
export async function changeOwnPassword(
  fyo: Fyo,
  key: string,
  input: {
    present: unknown;
    password: unknown;
    names: (string | null | undefined)[];
    /** The browser it is done in, which goes on. */
    browser: string;
  }
): Promise<{ endedBrowsers: number }> {
  const password = textOf(input.password, 'password');
  const fault = passwordFault(password, input.names);
  if (fault) throw refusedField('password', FAULTS[fault], fault);
  const account = await assertOwnPassword(fyo, key, input.present, 'present');
  const user = String(account.name);
  const secretHash = await busyTold(hashPassword(key, user, password));
  return await serialized(async () => {
    if (ownerAccount(fyo, key)?.signature !== account.signature)
      throw new AgentToolError('SIGN_IN_REFUSED', REFUSED_WORDS);
    const browsers = (await browserRows(fyo)).filter(
      (b) => b.user === user && b.name !== input.browser && isOpen(b)
    );
    const ended = idsOf(browsers);
    const row = await ending(fyo, ended, async () => {
      const by = (await ownerApproverName(fyo)) ?? OWNER_SIGN_IN;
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

/** Ends these browsers from the next request on; ended ones stay as they are. */
export async function endBrowsers(
  fyo: Fyo,
  key: string,
  ids: string[],
  who: ApproverAct,
  /** The person's own sign-out: what they approved goes on. */
  { isOwnSignOut = false } = {}
): Promise<{ ended: string[]; lapsed: string[] }> {
  await loadUsers(fyo);
  const browsers = (await browserRows(fyo)).filter(
    (b) => ids.includes(String(b.name)) && isOpen(b)
  );
  const ended = idsOf(browsers);
  if (!ended.length) return { ended, lapsed: [] };
  const lapsed = await ending(fyo, ended, async () => {
    await endRows(fyo, key, { browsers }, who.approverId, who.reason);
    const lapsed = isOwnSignOut
      ? []
      : await lapseWhatTheyApproved(fyo, browsers, who);
    await recordApproverAction(fyo, {
      action: 'browser_end',
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { ended, lapsed, ...(isOwnSignOut ? { isOwnSignOut } : {}) },
    });
    return lapsed;
  });
  if (!isOwnSignOut) noteLapsing(fyo, ended);
  keepBeside(() => {
    if (!isOwnSignOut) keepLapsing(ended);
    keepEndedBrowsers(digestsOf(browsers));
  });
  return { ended, lapsed };
}
