/**
 * Issue 360, part 3: the steps on a person's device that change who can sign:
 * the first passkey, a later one, one by the recovery code, a new code, a
 * revoke, a settled fork, and a chain of its own for a copy.
 *
 * Only the listener's routes call this, after its sign-in, and each call runs
 * in the company's queue (server/http.ts) with that company's fyo: a write
 * from beside it would be undone with a step that is refused. That sign-in is
 * no barrier: an agent that has the owner's key has it too. So nothing here
 * rests on it but what the owner's key may do without a passkey.
 *
 * What is open is in this process's memory alone. A restart ends it, and the
 * person starts again. The recovery code is in no answer but the one that
 * shows it, in no file and in no log, and it is typed back before anything
 * hangs on it. What a device signs is built here, never taken from the page;
 * the challenge is used up in the transaction that writes what was signed.
 */
import { randomBytes, randomInt } from 'crypto';
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  Fork,
  OWNERS_PASSKEY,
  PasskeyChain,
  PasskeyProof,
  StoredPasskey,
} from './passkeyChain';
import {
  challengeFor,
  checkAssertion,
  countsUp,
  PASSKEY_ALGORITHMS,
  PasskeyAssertion,
  PasskeyKey,
  PasskeyRefusal,
  PasskeyResult,
  sha256,
  statementHash,
} from './passkeyCheck';
import {
  checkRegistration,
  PasskeyRegistration,
  RegistrationResult,
} from './passkeyRegistration';
import { rulesHead } from './approvalRules';
import {
  companyCopy,
  passkeysInBooks,
  refusePasskeyInCopy,
  REVOKED_HERE_ONLY,
} from './companyCopy';
import { AgentToolError } from './errors';
import { keepPasskeys } from './passkeyCopy';
import { recordApproverAction } from './selfApproval';
import { canonical } from './store';
import {
  addPasskey,
  answered,
  askDevice,
  damageOf,
  assertionOf,
  codeTakenWords,
  damagedWords,
  NOT_AMONG,
  maySign,
  NewPasskey,
  readPasskeys,
  recordPasskeyAct,
  refused,
} from './passkeys';
import {
  AddedPasskeyStatement,
  FirstPasskeyStatement,
  NewCodeStatement,
  NextChainStatement,
  RecoveredPasskeyStatement,
  RegistrationStatement,
  RevokedPasskeyStatement,
  SettledForkStatement,
  STATEMENT_MS,
  statementTimes,
} from './passkeyStatements';
import {
  newCode,
  readCode,
  recoveryPublicKey,
  signWithCode,
  writeCode,
} from './recoveryCode';
import { signInEndOf } from './signInEnd';
import { signInRows } from './signInRow';

/** What the listener knows of a request, never what the page says. */
export interface Here {
  fyo: Fyo;
  company: { id: string; name: string };
  /** Of the settings: `https://books.example` and `books.example`. */
  origin: string;
  rpId: string;
  /** Who signed in: `owner`, or a named approver's sign-in. */
  who: { approverCredential: string; approverId: string };
  /** Issue 414: the browser (SIB-…) they are signed in to by password. */
  browser?: string | null;
  /** For the tests. */
  now?: () => Date;
}

/** Passkeys are named as in the file (`PK-…`), a branch by its first link. */
export type Start =
  | { kind: 'first'; deviceName: string }
  | { kind: 'add'; deviceName: string }
  | { kind: 'recover'; deviceName: string; typed: string }
  | { kind: 'chain'; deviceName: string; by: string }
  | { kind: 'code'; by: string }
  | { kind: 'revoke'; by: string; revoked: string }
  | { kind: 'settle'; by: string; kept: string };

/** What the page does next. */
export type Step = { ceremony: string; hereOnly?: string } & (
  | { next: 'type'; code: string }
  | { next: 'create'; options: ReturnType<typeof createOptions> }
  | {
      next: 'sign';
      options: ReturnType<typeof signOptions>;
      statement: Signed;
    }
  /** The owner signs for it on a device of theirs that counts. */
  | { next: 'wait'; check: string }
  | { next: 'done'; chain: PasskeyChain }
);

type Signed =
  | FirstPasskeyStatement
  | NextChainStatement
  | AddedPasskeyStatement
  | NewCodeStatement
  | RevokedPasskeyStatement
  | SettledForkStatement;

type Made = Extract<RegistrationResult, { ok: true }>;

interface Open {
  id: string;
  start: Start;
  /** Whose sign-in goes on with it. */
  whose: string;
  /** Whose passkey it makes, and what that person is called. */
  addedFor: string;
  approverId: string;
  chain: string;
  until: number;
  /** The public half of the code that was shown, and whether it came back. */
  recoveryKey?: string;
  typedBack?: boolean;
  /** The code that somebody typed to get back in. */
  code?: Buffer;
  made?: Made;
  /** Shown on both devices while it waits (`drawNumber`). */
  check?: string;
  asked?: { challenge: string; statement: RegistrationStatement | Signed };
  /** A chain of its own: what the chain before signed. */
  before?: { statement: NextChainStatement; assertion: PasskeyAssertion };
}

/** From the first step to the last. */
export const CEREMONY_MS = 10 * 60_000;
/** Of one sign-in; the oldest goes, so nobody can keep another one out. */
export const OPEN_AT_ONCE = 5;
const MAX_NAME = 60;

const REASONS: Record<Start['kind'], string> = {
  first: 'The first passkey of this company',
  add: 'Another passkey',
  recover: 'Registered with the recovery code',
  chain: 'A chain of its own for this copy',
  code: 'A new recovery code',
  revoke: 'The passkey was revoked',
  settle: 'One branch of the passkeys was kept',
};

export const ENDED =
  'This step ended: after 10 minutes, or because Pacioli restarted. Start again.';

const open = new WeakMap<Fyo, Map<string, Open>>();
const ceremonies = (fyo: Fyo) => {
  const all = open.get(fyo) ?? new Map<string, Open>();
  open.set(fyo, all);
  return all;
};
export const nowOf = (here: Here) => here.now?.() ?? new Date();

function end(fyo: Fyo, c: Open) {
  c.code?.fill(0);
  ceremonies(fyo).delete(c.id);
}

/** Issue 376: the file was marked as a copy: what was begun before ends. */
export function endCeremonies(fyo: Fyo): void {
  for (const c of [...ceremonies(fyo).values()]) end(fyo, c);
}

/** Said before a passkey is revoked in a copy, and after. */
async function onlyHere(here: Here, start: Start) {
  return start.kind === 'revoke' && passkeysInBooks(await companyCopy(here.fyo))
    ? { hereOnly: REVOKED_HERE_ONLY }
    : {};
}

function clearOld(here: Here) {
  const now = nowOf(here).getTime();
  for (const c of [...ceremonies(here.fyo).values()])
    if (!(now < c.until)) end(here.fyo, c);
}

function find(here: Here, id: string): Open {
  clearOld(here);
  const c = ceremonies(here.fyo).get(id);
  if (!c || c.whose !== here.who.approverCredential)
    throw refused(ENDED, 'CEREMONY_ENDED');
  return c;
}

/* ------------------------------------------------------------------ */
/* What is asked of a device, and its answer                           */
/* ------------------------------------------------------------------ */

const createOptions = (
  here: Here,
  c: Open,
  challenge: string,
  others: string[]
) => ({
  challenge,
  rp: { id: here.rpId, name: 'Pacioli' },
  user: {
    // Tells nothing, and is another one for each person and chain: a device
    // replaces a passkey of the same name and user.
    id: sha256(`${c.chain} ${c.addedFor}`).toString('base64url'),
    name: c.approverId,
    displayName: `${c.approverId}, ${here.company.name}`,
  },
  pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({
    type: 'public-key' as const,
    alg,
  })),
  excludeCredentials: others.map(credential),
  authenticatorSelection: { userVerification: 'required' as const },
  attestation: 'none' as const,
  timeout: STATEMENT_MS,
});
const credential = (id: string) => ({ type: 'public-key' as const, id });

export const signOptions = (here: Here, by: string, challenge: string) => ({
  challenge,
  rpId: here.rpId,
  allowCredentials: [credential(by)],
  userVerification: 'required' as const,
  timeout: STATEMENT_MS,
});

const subjectOf = (c: Open) => `passkeys ${c.start.kind} ${c.id}`;

async function ask(
  here: Here,
  c: Open,
  statement: RegistrationStatement | Signed
): Promise<string> {
  const { id, random } = await askDevice(here.fyo, {
    statement,
    subject: subjectOf(c),
    approverCredential: here.who.approverCredential,
  });
  c.asked = { challenge: id, statement };
  return challengeFor(random, statement).toString('base64url');
}

async function askToCreate(
  here: Here,
  c: Open,
  chain: PasskeyChain
): Promise<Step> {
  const statement: RegistrationStatement = {
    v: 'passkey-registration-1',
    chain: c.chain,
    company: { ...here.company },
    rpId: here.rpId,
    addedFor: c.addedFor,
    deviceName: deviceNameOf(c),
    ...statementTimes(nowOf(here)),
  };
  const others = [...chain.passkeys.values()]
    .filter(
      (p) =>
        p.approverCredential === c.addedFor &&
        p.chain === c.chain &&
        !p.revokedAt
    )
    .map((p) => p.credentialId);
  const challenge = await ask(here, c, statement);
  return {
    ceremony: c.id,
    next: 'create',
    options: createOptions(here, c, challenge, others),
  };
}

async function askToSign(
  here: Here,
  c: Open,
  statement: Signed
): Promise<Step> {
  const challenge = await ask(here, c, statement);
  const options = signOptions(here, statement.passkey, challenge);
  return { ceremony: c.id, next: 'sign', options, statement };
}

/** Uses up the challenge; call it in the transaction that writes. */
async function answerTo<S extends RegistrationStatement | Signed>(
  here: Here,
  c: Open,
  isFor: (s: RegistrationStatement | Signed) => s is S
): Promise<{ statement: S; random: Buffer }> {
  const asked = c.asked;
  if (!asked || !isFor(asked.statement))
    throw refused('This was not what was asked for.', 'OTHER_STATEMENT');
  const { statement } = asked;
  // The device showed these; another company's page can't end it.
  if (
    statement.company.id !== here.company.id ||
    statement.company.name !== here.company.name ||
    statement.rpId !== here.rpId
  )
    throw refused(
      'The company or its address was changed meanwhile. Start again.',
      'COMPANY_CHANGED'
    );
  const random = await answered(
    here.fyo,
    asked.challenge,
    {
      statement,
      subject: subjectOf(c),
      approverCredential: here.who.approverCredential,
    },
    nowOf(here)
  );
  return { statement, random };
}
const isRegistration = (
  s: RegistrationStatement | Signed
): s is RegistrationStatement => s.v === 'passkey-registration-1';
const isSigned = (s: RegistrationStatement | Signed): s is Signed =>
  s.v !== 'passkey-registration-1';

const WORDS: Partial<Record<PasskeyRefusal, string>> = {
  OTHER_PASSKEY: 'Another passkey answered than the one that was asked.',
  NOT_VERIFIED_BY_DEVICE:
    "The device didn't check who holds it. Use its fingerprint, face or PIN.",
  BAD_KEY: 'This device makes a kind of passkey that Pacioli does not know.',
};
export function sureOf<T extends { ok: boolean }>(
  result: T | { ok: false; why: PasskeyRefusal }
): Extract<T, { ok: true }> {
  if (result.ok) return result as Extract<T, { ok: true }>;
  const { why } = result as { why: PasskeyRefusal };
  throw refused(
    WORDS[why] ?? "The device's answer doesn't fit what was asked.",
    why
  );
}

const WENT_BACK = 'COUNT_WENT_BACK';

/**
 * Runs what a passkey signs for. It is all undone when it is refused, but not
 * that there may be a copy of the passkey: nothing else ever says so.
 */
export async function noticingCopies<T>(
  { fyo, who }: Here,
  run: () => Promise<T>
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const { reason, passkey, seen, says } =
      (error as AgentToolError).details ?? {};
    if (reason === WENT_BACK) {
      const detail = { passkey, seen, says };
      const known = await fyo.db.getAllRaw('ApproverAction', {
        fields: ['name'],
        filters: {
          action: 'passkey_count_went_back',
          detail: JSON.stringify(detail),
        },
        limit: 1,
      });
      if (!known.length)
        await recordApproverAction(fyo, {
          action: 'passkey_count_went_back',
          approverId: who.approverId,
          approverKind: 'human',
          reason: 'There may be a copy of this passkey',
          detail,
        });
    }
    throw error;
  }
}

/** One of a company's passkeys signed: its count goes up, or it is refused. */
export async function countUse(
  fyo: Fyo,
  { name }: StoredPasskey,
  { signCount, backupState }: Extract<PasskeyResult, { ok: true }>
) {
  const table = ModelNameEnum.ApproverPasskey;
  const [row] = (await fyo.db.getAllRaw(table, {
    fields: ['signCount'],
    filters: { name },
  })) as { signCount: number | null }[];
  if (!countsUp(row?.signCount ?? 0, signCount))
    throw refused(
      'Pacioli has seen this passkey sign more often than this device says it has, so there may be a copy of it. Revoke it with another of your passkeys, or with the recovery code if it is your only one.',
      WENT_BACK,
      { passkey: name, seen: row?.signCount ?? 0, says: signCount }
    );
  if (signCount > 0)
    await fyo.db.updateOneWay(table, name, 'signCount', {
      signCount,
      backupState: Number(backupState),
    });
  else await fyo.db.update(table, { name, backupState });
}

/* ------------------------------------------------------------------ */
/* Who, and with what                                                  */
/* ------------------------------------------------------------------ */

function onlyOwner(here: Here) {
  if (here.who.approverCredential !== OWNERS_PASSKEY)
    throw refused('Only the owner can do this.', 'OWNER_ONLY');
}

async function soundChain(fyo: Fyo): Promise<PasskeyChain> {
  const chain = await readPasskeys(fyo);
  const { damaged } = await damageOf(fyo, chain);
  if (damaged) throw refused(damagedWords(damaged), damaged);
  if (chain.id === null)
    throw refused('This company has no passkey yet.', 'NO_PASSKEY');
  return chain;
}

/** The passkey `PK-…` of this person, the owner's if not said, to sign now. */
export function signerOf(
  here: Here,
  chain: PasskeyChain,
  name: string,
  { whose = OWNERS_PASSKEY, settles = false } = {}
): StoredPasskey {
  const no = (why: string) => refused(why, 'NOT_USABLE');
  const row = [...chain.passkeys.values()].find((p) => p.name === name);
  if (!row) throw no('This company has no such passkey.');
  if (row.approverCredential !== whose)
    throw no(
      whose === OWNERS_PASSKEY
        ? "This isn't one of the owner's passkeys, and only those can sign for that."
        : "This is another person's passkey."
    );
  if (row.rpId !== here.rpId)
    throw no(`This passkey was set up for ${row.rpId} and works only there.`);
  if (!maySign(chain, row.credentialId, nowOf(here).toISOString(), settles))
    throw no(
      row.revokedAt
        ? 'This passkey was revoked.'
        : "This passkey can't sign for that any more."
    );
  return row;
}

const common = (here: Here, chain: string, passkey: string) => ({
  chain,
  company: { ...here.company },
  rpId: here.rpId,
  approverCredential: OWNERS_PASSKEY,
  passkey,
  ...statementTimes(nowOf(here)),
});

const deviceNameOf = ({ start }: Open) =>
  'deviceName' in start ? start.deviceName : '';

/** A named approver's sign-in that ended gets no passkey. */
export async function stillSignsIn(fyo: Fyo, approverCredential: string) {
  if (approverCredential === OWNERS_PASSKEY) return;
  const [row] = await signInRows(fyo, approverCredential);
  const end = await signInEndOf(fyo, approverCredential);
  // Not FORBIDDEN: the owner may be the one who asks, for that person, and the
  // page takes a 403 for its own sign-in's end.
  if (!row || end?.revokedAt)
    throw refused('This sign-in has ended.', 'SIGN_IN_ENDED');
  if (end)
    throw refused(
      "This sign-in doesn't count any more: the owner's key hasn't signed it. Ask the owner for a new one.",
      'SIGN_IN_UNVERIFIED'
    );
}

/**
 * The recovery code in force, as somebody typed it. Wrong ones aren't slowed
 * down: nobody guesses 128 random bits, and whoever has the owner's key could
 * keep the owner waiting just when nothing else is left to them.
 */
export async function rightCode(here: Here, typed: unknown): Promise<Buffer> {
  const chain = await soundChain(here.fyo);
  const code = readCode(typed);
  if (!code)
    throw refused(
      'This is no recovery code. Check each letter and digit.',
      'NOT_A_CODE'
    );
  if (chain.codeTaken) throw refused(codeTakenWords, 'CODE_TAKEN');
  if (recoveryPublicKey(code, chain.id!) !== chain.code?.publicKey)
    throw refused("This isn't the recovery code in force.", 'OTHER_CODE');
  const { endsAt } = chain.code;
  if (endsAt !== null && !(nowOf(here).getTime() < Date.parse(endsAt)))
    throw refused('This recovery code was used and has ended.', 'CODE_ENDED');
  return code;
}

/* ------------------------------------------------------------------ */
/* The steps                                                           */
/* ------------------------------------------------------------------ */

/** The name on the device's row; the rest is checked where it is used. */
function named(start: Start): Start {
  if (!('deviceName' in start)) return start;
  const deviceName = String(start.deviceName ?? '')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
  // Invisible ones could make one name in the owner's list look like another.
  if (
    !deviceName ||
    deviceName.length > MAX_NAME ||
    /[\p{Cc}\p{Cf}]/u.test(deviceName)
  )
    throw refused(
      `Give this device a name of at most ${MAX_NAME} letters, without invisible ones.`,
      'DEVICE_NAME'
    );
  return { ...start, deviceName };
}

export async function startCeremony(here: Here, asked: Start): Promise<Step> {
  clearOld(here);
  // Issue 376: a copy has the books' chain, so a link made here would count
  // there. A revoked one only takes away.
  if (asked.kind !== 'revoke') refusePasskeyInCopy(await companyCopy(here.fyo));
  const { approverCredential: whose, approverId } = here.who;
  if (asked.kind !== 'add') onlyOwner(here);
  const start = named(asked);

  const c: Open = {
    id: randomBytes(16).toString('base64url'),
    start: start.kind === 'recover' ? { ...start, typed: '' } : start,
    whose,
    addedFor: whose,
    approverId,
    chain: '',
    until: nowOf(here).getTime() + CEREMONY_MS,
  };
  let step: Step;
  if (start.kind === 'first') {
    const chain = await readPasskeys(here.fyo);
    const { damaged, traces } = await damageOf(here.fyo, chain);
    if (damaged)
      throw refused(
        damagedWords(damaged),
        damaged,
        traces.length ? { traces } : {}
      );
    if (chain.id !== null)
      throw refused(
        'This company has passkeys. Add this one with one of them, or with the recovery code.',
        'PASSKEYS_EXIST'
      );
    step = showCode(c, randomBytes(16).toString('base64url'));
  } else if (start.kind === 'recover') {
    c.code = await rightCode(here, start.typed);
    const chain = await soundChain(here.fyo);
    c.chain = chain.id!;
    step = await askToCreate(here, c, chain);
  } else if (start.kind === 'settle') {
    step = await startToSettle(here, c, start);
  } else {
    const chain = await soundChain(here.fyo);
    c.chain = chain.id!;
    if (start.kind === 'add') {
      await stillSignsIn(here.fyo, whose);
      step = await askToCreate(here, c, chain);
    } else {
      const by = signerOf(here, chain, start.by);
      if (start.kind === 'revoke') {
        const revoked = [...chain.passkeys.values()].find(
          (p) => p.name === start.revoked
        );
        if (!revoked)
          throw refused('There is no such passkey.', 'NO_SUCH_PASSKEY');
        // Revoked by its row alone, it can still be signed for.
        if (revoked.revokedAt && !chain.halfRevoked.includes(revoked.name))
          throw refused('This passkey is revoked already.', 'REVOKED_ALREADY');
        // Issue 414 U3.2b: the device signs for what lapses with it.
        const { lapsesOfRevoke } = await import('./peopleLapse');
        step = await askToSign(here, c, {
          v: 'passkey-revoked-1',
          ...common(here, chain.id!, by.credentialId),
          follows: chain.head!,
          revoked: revoked.credentialId,
          lapses: await lapsesOfRevoke(here.fyo, revoked.credentialId),
        });
      } else {
        // It wouldn't work: nobody knows which code came last.
        if (start.kind === 'code' && chain.codeTaken)
          throw refused(damagedWords('CODE_TAKEN'), 'CODE_TAKEN');
        step = showCode(
          c,
          start.kind === 'code'
            ? chain.id!
            : randomBytes(16).toString('base64url')
        );
      }
    }
  }
  const all = ceremonies(here.fyo);
  const mine = [...all.values()].filter((o) => o.whose === whose);
  for (const old of mine.slice(0, Math.max(0, mine.length + 1 - OPEN_AT_ONCE)))
    end(here.fyo, old);
  all.set(c.id, c);
  return { ...step, ...(await onlyHere(here, start)) };
}

/** The one time that a code is shown. Only its public half is kept. */
function showCode(c: Open, chain: string): Step {
  const code = newCode();
  c.chain = chain;
  c.recoveryKey = recoveryPublicKey(code, chain);
  const shown = writeCode(code);
  code.fill(0);
  return { ceremony: c.id, next: 'type', code: shown };
}

async function startToSettle(
  here: Here,
  c: Open,
  start: Extract<Start, { kind: 'settle' }>
): Promise<Step> {
  const chain = await readPasskeys(here.fyo);
  const fork: Fork | null = chain.fork;
  const kept = fork?.branches.find((b) => b.first === start.kept);
  if (!fork || !kept)
    throw refused('There is no such branch to keep.', 'NO_FORK');
  const by = signerOf(here, chain, start.by, { settles: true });
  c.chain = chain.id!;
  return askToSign(here, c, {
    v: 'passkey-fork-settled-1',
    ...common(here, chain.id!, by.credentialId),
    follows: kept.head,
    forkAt: fork.at!,
    kept: kept.first,
    setAside: fork.branches.map((b) => b.first).filter((b) => b !== kept.first),
  });
}

/** The code, typed back from the paper. */
export async function typedBack(
  here: Here,
  id: string,
  typed: unknown
): Promise<Step> {
  const c = find(here, id);
  if (!c.recoveryKey || c.typedBack)
    throw refused('This was not what was asked for.', 'OTHER_STATEMENT');
  const code = readCode(typed);
  const right = code && recoveryPublicKey(code, c.chain) === c.recoveryKey;
  code?.fill(0);
  if (!right)
    throw refused("This isn't the code that was shown.", 'OTHER_CODE');
  let step: Step;
  if (c.start.kind === 'code') {
    const chain = await soundChain(here.fyo);
    const by = signerOf(here, chain, c.start.by);
    const times = common(here, c.chain, by.credentialId);
    step = await askToSign(here, c, {
      v: 'recovery-code-1',
      ...times,
      follows: chain.head!,
      recoveryKey: c.recoveryKey,
      endedKey: chain.code!.publicKey,
      endedAt: times.issuedAt,
    });
  } else step = await askToCreate(here, c, await readPasskeys(here.fyo));
  c.typedBack = true;
  return step;
}

/** The device made a passkey. It doesn't count yet, but with the code. */
export async function created(
  here: Here,
  id: string,
  registration: PasskeyRegistration
): Promise<Step> {
  const c = find(here, id);
  let chain: PasskeyChain | null = null;
  const made = await withDbTransaction(here.fyo, async () => {
    const { statement, random } = await answerTo(here, c, isRegistration);
    const result = sureOf<RegistrationResult>(
      checkRegistration(registration, {
        random,
        statement,
        origin: here.origin,
        rpId: here.rpId,
      })
    );
    const known = await readPasskeys(here.fyo);
    if (known.passkeys.has(result.key.credentialId))
      throw refused('This passkey is registered already.', 'PASSKEY_KNOWN');
    if (c.start.kind === 'recover')
      chain = await registerWithCode(here, c, result, statement, known);
    return result;
  });
  if (chain) {
    end(here.fyo, c);
    await keepPasskeys(here.fyo);
    return { ceremony: c.id, next: 'done', chain };
  }
  c.made = made;
  c.asked = undefined;
  if (c.start.kind === 'first') return askForFirst(here, c, null);
  if (c.start.kind === 'chain') {
    const known = await soundChain(here.fyo);
    const by = signerOf(here, known, c.start.by);
    // Issue 414 U3.2b (339177b3): a chain of its own confirms nobody yet, so
    // what everybody confirmed approved lapses; the device signs for it.
    const { lapsesOfNewChain } = await import('./peopleLapse');
    return askToSign(here, c, {
      v: 'passkey-chain-1',
      ...common(here, known.id!, by.credentialId),
      follows: known.head!,
      nextChain: c.chain,
      ...newOne(made.key),
      lapses: await lapsesOfNewChain(here.fyo),
    });
  }
  c.check = drawNumber(here.fyo);
  return { ceremony: c.id, next: 'wait', check: c.check };
}

const newOne = ({ credentialId, publicKey, algorithm }: PasskeyKey) => ({
  newPasskey: credentialId,
  publicKey,
  algorithm,
});

/**
 * Shown on both devices, so that the owner lets in the one in their hand. The
 * server draws it when the passkey is made, never one that waits already, and
 * takes nothing from what the device sent: whoever has the owner's key sees
 * the number of the owner's own device here, and could make keys until one
 * gives the same.
 */
function drawNumber(fyo: Fyo): string {
  const waiting = [...ceremonies(fyo).values()].map((c) => c.check);
  for (;;) {
    const check = String(randomInt(1_000_000))
      .padStart(6, '0')
      .replace(/^.../, '$& ');
    if (!waiting.includes(check)) return check;
  }
}

const askForFirst = async (here: Here, c: Open, follows: string | null) => {
  const { credentialId, publicKey, algorithm } = c.made!.key;
  return askToSign(here, c, {
    v: 'passkey-first-1',
    ...common(here, c.chain, credentialId),
    follows,
    publicKey,
    algorithm,
    recoveryKey: c.recoveryKey!,
    rules: await rulesHead(here.fyo),
  });
};

const newRow = (
  here: Here,
  c: Open,
  { key, backupEligible, backupState, signCount }: Made,
  addedWith: NewPasskey['addedWith'],
  addedAt: string
): NewPasskey => ({
  ...key,
  approverCredential: c.addedFor,
  chain: c.chain,
  rpId: here.rpId,
  backupEligible,
  backupState,
  signCount,
  deviceName: deviceNameOf(c),
  addedAt,
  addedWith,
});
const actOf = (here: Here, c: Open) => ({
  approverId: here.who.approverId,
  reason: REASONS[c.start.kind],
});

function registerWithCode(
  here: Here,
  c: Open,
  made: Made,
  asked: RegistrationStatement,
  known: PasskeyChain
): Promise<PasskeyChain> {
  const at = nowOf(here).toISOString();
  const statement: RecoveredPasskeyStatement = {
    v: 'passkey-recovered-1',
    follows: known.head!,
    recoveryKey: recoveryPublicKey(c.code!, c.chain),
    chain: c.chain,
    rpId: here.rpId,
    ...newOne(made.key),
    registrationHash: statementHash(asked).toString('hex'),
    at,
  };
  const signature = signWithCode(c.code!, c.chain, statement);
  const row = newRow(here, c, made, 'code', at);
  return addPasskey(here.fyo, actOf(here, c), row, { statement, signature });
}

/** The passkeys that wait for the owner, each with its number. */
export function waitingPasskeys(here: Here) {
  onlyOwner(here);
  clearOld(here);
  return [...ceremonies(here.fyo).values()]
    .filter((c) => c.start.kind === 'add' && c.made)
    .map((c) => ({
      ceremony: c.id,
      deviceName: deviceNameOf(c),
      addedFor: c.addedFor,
      approverId: c.approverId,
      check: c.check!,
      backupEligible: c.made!.backupEligible,
      until: new Date(c.until).toISOString(),
    }));
}

/** The owner lets a waiting passkey in, with one of theirs that counts. */
export async function letIn(here: Here, id: string, by: string): Promise<Step> {
  onlyOwner(here);
  clearOld(here);
  const c = ceremonies(here.fyo).get(id);
  if (!c?.made || c.start.kind !== 'add')
    throw refused(ENDED, 'CEREMONY_ENDED');
  await stillSignsIn(here.fyo, c.addedFor);
  const chain = await soundChain(here.fyo);
  const signer = signerOf(here, chain, by);
  c.whose = here.who.approverCredential;
  return askToSign(here, c, {
    v: 'passkey-added-1',
    ...common(here, chain.id!, signer.credentialId),
    follows: chain.head!,
    ...newOne(c.made.key),
    addedFor: c.addedFor,
  });
}

/** The device's signature on what it was asked. */
export async function signed(
  here: Here,
  id: string,
  answer: unknown
): Promise<Step> {
  const c = find(here, id);
  const assertion = assertionOf(answer);
  let before: Open['before'];
  const chain = await noticingCopies(here, () =>
    withDbTransaction(here.fyo, async () => {
      const { statement, random } = await answerTo(here, c, isSigned);
      const known = await readPasskeys(here.fyo);
      const own = statement.v === 'passkey-first-1';
      const by = own ? undefined : known.passkeys.get(statement.passkey);
      const key = own ? c.made!.key : by;
      if (!key) throw refused(NOT_AMONG, 'NOT_USABLE');
      const result = sureOf<PasskeyResult>(
        checkAssertion(assertion, {
          key,
          random,
          statement,
          origin: here.origin,
          rpId: here.rpId,
        })
      );
      if (by) await countUse(here.fyo, by, result);
      const act = actOf(here, c);
      const add = (
        addedWith: NewPasskey['addedWith'],
        proof: PasskeyProof,
        made = c.made!
      ) =>
        addPasskey(
          here.fyo,
          act,
          newRow(here, c, made, addedWith, nowOf(here).toISOString()),
          proof
        );
      switch (statement.v) {
        case 'passkey-chain-1':
          before = { statement, assertion };
          return null;
        case 'passkey-first-1': {
          // A version saved since would lie between it and the passkeys,
          // and need one that wasn't there.
          if (
            canonical(statement.rules) !== canonical(await rulesHead(here.fyo))
          )
            throw refused(
              'The approval rules were changed meanwhile. Start again.',
              'RULES_CHANGED'
            );
          // It has signed twice by now.
          const made = { ...c.made!, signCount: result.signCount };
          return c.before
            ? add('chain', { statement, assertion, before: c.before }, made)
            : add('first', { statement, assertion }, made);
        }
        case 'passkey-added-1':
          await stillSignsIn(here.fyo, c.addedFor);
          return add('passkey', { statement, assertion });
        default:
          return recordPasskeyAct(here.fyo, act, statement, assertion);
      }
    })
  );
  if (!chain) {
    c.before = before;
    const follows = statementHash(before!.statement).toString('hex');
    return askForFirst(here, c, follows);
  }
  end(here.fyo, c);
  await keepPasskeys(here.fyo);
  return {
    ceremony: c.id,
    next: 'done',
    chain,
    ...(await onlyHere(here, c.start)),
  };
}
