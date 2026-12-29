/**
 * Issue 360, part 5: what the owner's key opened alone, confirmed with a
 * passkey once the company has one.
 *
 * A change is the request itself, stored as it came (`ApproverChange`), and
 * nothing is changed yet. On the person's own device, on the listener's page,
 * their passkey signs it, and then the same route runs the same request: so
 * there is no second way to write any setting, and none that a route added
 * later could forget. Each time it is first tried and undone, which says what
 * it would record, and that is signed too. If the real run records anything
 * else, because something changed meanwhile, nothing is kept.
 *
 * Whoever may make a change confirms it with their own passkey: the owner's
 * with the owner's, a named approver's with theirs.
 */
import type { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { clearPostedReadingCaches } from 'models/baseModels/Invoice/Invoice';
import { withDbTransaction } from 'models/dbTransaction';
import type { SignedOnDevice } from './approvalRules';
import { passkeyRequired } from './approvalPages';
import { CONFIRM_APPROVAL_RULES, keepConfirmed } from './approvalRules';
import type { ApproverWho } from './approverHttp';
import { credentialOf } from './approverHttp';
import { AgentToolError } from './errors';
import { inOneTurn } from './invoke';
import {
  Here,
  nowOf,
  rightCode,
  signerOf,
  stillSignsIn,
} from './passkeyCeremonies';
import { OWNERS_PASSKEY, usable } from './passkeyChain';
import { damagedWords, readPasskeys, refused } from './passkeys';
import { signing } from './passkeySigning';
import { ChangeStatement, statementTimes } from './passkeyStatements';
import { RULES_MEMBER, VersionToSign } from './passkeyVersion';
import { undone } from './postingTrial';
import { RecordedAct, whatIsRecorded } from './recordedAct';
import { approvalOrigin, recordApproverAction } from './selfApproval';
import type { SignedRequest } from './signedRequest';
import {
  forget,
  handsOut,
  keep,
  keptFor,
  madeAhead,
  signedDigest,
} from './keptSecrets';
import type { KeptSecret } from './keptSecrets';
import { canonical } from './store';

const TABLE = 'ApproverChange';
/** A proposal that nobody confirmed ends by itself. */
export const CHANGE_MS = 24 * 3_600_000;
/** Whoever has the owner's key can propose; more than these say nothing. */
const WAITING_AT_MOST = 50;

/** A request as it came: its path, and its body with who asks and why. */
export interface AsAsked {
  method: string;
  path: string;
  body: Record<string, unknown>;
}
export interface Answer {
  status: number;
  payload: unknown;
}
/** The server's: runs the request by its own route, as this person's. */
export type Perform = (asked: AsAsked, as: SignedRequest) => Promise<Answer>;

/** What a change does, by a try that is undone. */
interface Tried {
  answer: Answer;
  /** What it records; null: it wasn't tried (`untried`). */
  does: RecordedAct[] | null;
  /** The next version of the approval rules, if it makes one. */
  version: VersionToSign | null;
  /** It wrote something, whether or not it recorded it as an act. */
  wrote: boolean;
}

class Undo extends Error {}

/**
 * Requests that do more than write to the company file: a try couldn't be
 * undone. The device shows the request itself, as for every change.
 */
const UNTRIED = new Set([
  // Gives the new sign-in's token out, and lets it in at once.
  'POST /api/approvals/credentials',
  // Issue 414: the same with a passphrase, for a new viewer or one who is here.
  'POST /api/users',
  'POST /api/users/:id/passphrase',
  // Issue 414: what ended with it is kept beside the company file as well.
  'POST /api/owner-account',
  // Kept beside the company file as well.
  'POST /api/agent-access/always',
  // Issue 376: the same, and it ends what else is signed.
  'POST /api/company-copy/change',
  'POST /api/company-copy/books',
]);
const isTried = ({ method, path }: AsAsked) =>
  !UNTRIED.has(
    `${method} ${path
      .replace(/\/+$/, '')
      .replace(/^(\/api\/users\/)[^/]+/, '$1:id')}`
  );

async function tryIt(
  fyo: Fyo,
  asked: AsAsked,
  who: ApproverWho,
  at: string,
  perform: Perform
): Promise<Tried> {
  if (!isTried(asked))
    return {
      answer: { status: 200, payload: null },
      does: null,
      version: null,
      wrote: false,
    };
  const tried: { version: VersionToSign | null } = { version: null };
  const passkey: SignedOnDevice = {
    at,
    sign: (v) => {
      tried.version = v;
      throw new Undo('only tried');
    },
  };
  let found: { result: Answer; does: RecordedAct[] } | null = null;
  let wrote = false;
  try {
    await undone(
      fyo,
      async () => {
        const before = await fyo.db.rowsWritten();
        found = await whatIsRecorded(
          () => perform(asked, { who, passkey }),
          at
        );
        wrote = (await fyo.db.rowsWritten()) !== before;
      },
      'Nothing was changed.'
    );
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
  }
  const { result, does } = found!;
  // It stopped at the signature, so everything before it was in order.
  return tried.version
    ? { answer: { status: 200, payload: null }, does: null, ...tried, wrote }
    : { answer: result, does, version: null, wrote };
}

/**
 * Whether the try is the whole answer: refused, or with nothing to change.
 *
 * What the route says of itself isn't enough: four settings said "unchanged"
 * though they had recorded an act, so the owner read "Recorded", and the try
 * had been undone. So whatever recorded or wrote anything waits for the
 * passkey, like every other change. The device shows what it does.
 */
const nothingToDo = ({ answer, does, wrote }: Tried) =>
  answer.status >= 400 ||
  ((answer.payload as { changed?: unknown } | null)?.changed === false &&
    !does?.length &&
    !wrote);

interface ChangeRow {
  name: string;
  route: string;
  member: string;
  new: string;
  reason: string;
  proposedBy: string;
  proposedAt: string;
  status: string;
  decidedAt: string | null;
}
const FIELDS = [
  'name',
  'route',
  'member',
  'new',
  'reason',
  'proposedBy',
  'proposedAt',
  'status',
  'decidedAt',
];
const lapsed = (row: ChangeRow, now: Date) =>
  !(now.getTime() < Date.parse(row.proposedAt) + CHANGE_MS);

async function rowsWaiting(fyo: Fyo, now: Date): Promise<ChangeRow[]> {
  const rows = (await fyo.db.getAllRaw(TABLE, {
    fields: FIELDS,
    filters: { status: 'pending' },
    orderBy: 'name',
    order: 'asc',
  })) as unknown as ChangeRow[];
  return rows.filter((r) => !r.decidedAt && !lapsed(r, now));
}

/** The request as it is stored, and signed. */
const askedOf = (row: ChangeRow): AsAsked => {
  const [method, path] = row.route.split(' ');
  return {
    method,
    path,
    body: JSON.parse(row.new) as Record<string, unknown>,
  };
};

/** What names the one who asks, and why: those have their own places. */
const WHO = ['approverId', 'approverKind', 'reason'];
const memberOf = (asked: AsAsked) => {
  const members = Object.keys(asked.body).filter((k) => !WHO.includes(k));
  return members.sort().join(', ') || asked.path.split('/').pop()!;
};

/** Whether this person has a passkey here that counts now. */
async function assertCanConfirm(fyo: Fyo, credential: string, now: Date) {
  const chain = await readPasskeys(fyo);
  const [broken] = chain.broken;
  if (broken) throw refused(damagedWords(broken), broken);
  const can = [...chain.passkeys.values()].some(
    (p) =>
      p.approverCredential === credential &&
      !!usable(chain, p.credentialId, now.toISOString())
  );
  if (can) return;
  throw passkeyRequired(
    credential === 'owner'
      ? "This company has passkeys, so this is confirmed with the owner's passkey. This company file has none that counts. Nothing was saved."
      : 'This company has passkeys, so whoever changes this confirms it with their own, and you have none here. Ask the owner to add yours. Nothing was saved.',
    { reason: 'NO_PASSKEY' }
  );
}

export interface ProposedChange {
  change: string;
  /** Not saved yet: whoever reads only `success` has to see it. */
  waitsFor: 'passkey';
  message: string;
  /** Where the person confirms it, on their own device. */
  confirmOn: string | null;
  expiresAt: string;
  does: RecordedAct[] | null;
}

/**
 * Stores a request for its passkey, unless it would be refused or would
 * change nothing: then that is the answer, as without passkeys.
 */
export async function proposeChange(
  fyo: Fyo,
  asked: AsAsked,
  who: ApproverWho,
  perform: Perform,
  now = new Date()
): Promise<ProposedChange | { answer: Answer }> {
  return inOneTurn(async () => {
    const credential = credentialOf(who);
    await assertCanConfirm(fyo, credential, now);
    const tried = await tryIt(fyo, asked, who, now.toISOString(), perform);
    if (nothingToDo(tried)) return { answer: tried.answer };
    const { does } = tried;

    const row = {
      route: `${asked.method} ${asked.path}`,
      member: memberOf(asked),
      new: canonical(asked.body),
      reason: String(asked.body.reason ?? '') || '-',
      proposedBy: credential,
    };
    const waiting = await rowsWaiting(fyo, now);
    // The same request sent again waits once.
    const same = waiting.find((r) =>
      (['route', 'new', 'proposedBy'] as const).every((k) => r[k] === row[k])
    );
    // Issue 414 U3.2b (the Lead, 29 Dec 19:52Z): one waiting passphrase per
    // person. A new press takes the older one away, so it can never give a
    // second passphrase later.
    const older = ONE_WAITS.test(row.route)
      ? waiting.filter((r) => r.route === row.route && r !== same)
      : [];
    // Each person's own, so nobody can fill up somebody else's.
    const mine = waiting.filter(
      (r) => r.proposedBy === credential && !older.includes(r)
    ).length;
    if (!same && mine >= WAITING_AT_MOST)
      throw refused(
        `${mine} changes wait for your passkey already. Confirm or discard those first; one that isn't confirmed ends after a day.`,
        'TOO_MANY_CHANGES'
      );
    await endWaiting(
      fyo,
      older,
      asked.body,
      'The same button was pressed again.',
      now
    );
    const name = same?.name ?? (await nextName(fyo));
    const proposedAt = same?.proposedAt ?? now.toISOString();
    const confirmOn = await approvalOrigin(fyo);
    const expiresAt = new Date(
      Date.parse(proposedAt) + CHANGE_MS
    ).toISOString();
    if (!same)
      await fyo.doc
        .getNewDoc(
          TABLE,
          { ...row, name, proposedAt, status: 'pending' } as DocValueMap,
          false
        )
        .sync();
    return {
      change: name,
      waitsFor: 'passkey' as const,
      message: confirmOn
        ? `Nothing has changed yet. Confirm ${name} with your passkey, on your own device at ${confirmOn}, before ${expiresAt.slice(
            0,
            16
          )}Z. Otherwise it ends.`
        : `Nothing has changed yet. ${name} waits for your passkey, but no address for the approval pages is set. The owner sets one first.`,
      confirmOn,
      expiresAt,
      does,
    };
  });
}

async function nextName(fyo: Fyo): Promise<string> {
  const [last] = (await fyo.db.getAllRaw(TABLE, {
    fields: ['name'],
    orderBy: 'name',
    order: 'desc',
    limit: 1,
  })) as { name: string }[];
  const n = Number(/^CHG-(\d+)$/.exec(last?.name ?? '')?.[1] ?? 0) + 1;
  return `CHG-${String(n).padStart(6, '0')}`;
}

/**
 * What waits, for whoever signed in: their own, which only they confirm. The
 * owner sees the others' too, to discard them.
 */
export async function changesWaiting(
  fyo: Fyo,
  credential: string,
  now = new Date()
) {
  return (await rowsWaiting(fyo, now))
    .filter((r) => [r.proposedBy, OWNERS_PASSKEY].includes(credential))
    .map((row) => ({
      change: row.name,
      proposedBy: row.proposedBy,
      route: row.route,
      member: row.member,
      reason: row.reason,
      proposedAt: row.proposedAt,
      expiresAt: new Date(Date.parse(row.proposedAt) + CHANGE_MS).toISOString(),
    }));
}

/**
 * Ends changes that wait: one's own, and the owner anybody's. It only
 * refuses, so it needs no passkey; whoever still wants one asks again.
 */
export async function discardChanges(
  fyo: Fyo,
  which: string[] | 'all',
  credential: string,
  act: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  },
  now = new Date()
): Promise<{ discarded: string[] }> {
  return inOneTurn(() =>
    withDbTransaction(fyo, async () => {
      const rows = (await rowsWaiting(fyo, now)).filter(
        (r) => credential === OWNERS_PASSKEY || r.proposedBy === credential
      );
      const wanted =
        which === 'all' ? rows : rows.filter((r) => which.includes(r.name));
      const gone =
        which === 'all'
          ? []
          : which.filter((id) => !rows.some((r) => r.name === id));
      if (gone.length) throw notWaiting(gone.join(', '));
      for (const { name } of wanted) forget(fyo, name);
      for (const { name } of wanted)
        await fyo.db.updateOneWay(TABLE, name, 'decidedAt', {
          decidedAt: now.toISOString(),
          status: 'discarded',
        });
      if (wanted.length)
        await recordApproverAction(fyo, {
          action: 'passkey_change_discarded',
          ...act,
          detail: {
            changes: wanted.map(({ name, route, member, proposedBy }) => ({
              change: name,
              route,
              member,
              proposedBy,
            })),
          },
        });
      return { discarded: wanted.map((r) => r.name) };
    })
  );
}
const notWaiting = (id: string) =>
  refused(
    `${id} doesn't wait for a passkey: it was confirmed or discarded, or it ended after a day.`,
    'NOT_PENDING'
  );
/** core-dev's D4: the secret that the device signed for is gone. */
const secretGone = (id: string) =>
  refused(
    `${id} can't be finished any more: Pacioli was restarted, or the change was asked on another device since, and what it would hand out was never kept. Discard it and ask again.`,
    'NOT_PENDING'
  );

const renames = ({ action, detail }: RecordedAct) =>
  action === 'set_approval_address' &&
  !!(detail.to as { rpId?: unknown } | undefined)?.rpId;

const changes = signing<ChangeStatement>((s) => `change ${s.change}`);

async function waitingRow(
  fyo: Fyo,
  id: string,
  credential: string,
  now: Date
): Promise<ChangeRow> {
  const row = (await rowsWaiting(fyo, now)).find((r) => r.name === id);
  if (!row) throw notWaiting(id);
  if (row.proposedBy !== credential)
    throw refused('Somebody else asked for this change.', 'NOT_YOURS');
  return row;
}

/** What the person's device is asked to sign. `by`: which passkey, `PK-…`. */
export async function startChange(
  here: Here,
  {
    id,
    by,
    typed,
  }: {
    id: string;
    by: string;
    /** The recovery code, for a new name of the address. */
    typed?: unknown;
  },
  who: ApproverWho,
  perform: Perform
) {
  const { fyo } = here;
  return inOneTurn(async () => {
    await stillSignsIn(fyo, here.who.approverCredential);
    const row = await waitingRow(
      fyo,
      id,
      here.who.approverCredential,
      nowOf(here)
    );
    const chain = await readPasskeys(fyo);
    const [broken] = chain.broken;
    if (broken) throw refused(damagedWords(broken), broken);
    const key = signerOf(here, chain, by, {
      whose: here.who.approverCredential,
    });
    const times = statementTimes(nowOf(here));
    const asked = askedOf(row);
    const tried = await tryIt(fyo, asked, who, times.issuedAt, perform);
    if (nothingToDo(tried)) return { answer: tried.answer };
    const { does, version } = tried;
    // Under another name no passkey works, and only the code registers one
    // there. So whoever moves it shows that they have it; it isn't used up.
    if (does?.some(renames)) (await rightCode(here, typed)).fill(0);
    // core-dev's D4: made now, so that the passkey signs for this very one.
    const kept = handsOut(asked) ? await madeAhead(asked, fyo) : null;
    const statement: ChangeStatement = {
      v: 'passkey-change-1',
      chain: chain.id!,
      company: { ...here.company },
      rpId: here.rpId,
      approverCredential: here.who.approverCredential,
      passkey: key.credentialId,
      ...times,
      change: row.name,
      route: row.route,
      proposedBy: row.proposedBy,
      ...(version
        ? { ...version, member: RULES_MEMBER }
        : {
            member: row.member,
            old: null,
            new: asked.body,
            reason: row.reason,
            does,
          }),
      ...(kept ? { secret: signedDigest(kept) } : {}),
    };
    const asking = await changes.ask(here, statement);
    if (kept)
      keep(here.fyo, row.name, kept, Date.parse(row.proposedAt) + CHANGE_MS);
    return asking;
  });
}

/** Makes the change, if the device signed exactly what it does now. */
export async function finishChange(
  here: Here,
  ceremony: string,
  answer: unknown,
  who: ApproverWho,
  perform: Perform
): Promise<Answer> {
  const { fyo } = here;
  return inOneTurn(async () => {
    let rulesSigned = false;
    let rulesConfirmed = false;
    /** core-dev's D4: handed out with this answer only, then forgotten. */
    let handedOut: string | null = null;
    /** Issue 414 U3.2b: the change being confirmed, if it gets that far. */
    let confirming: ChangeRow | null = null;
    const done = await changes
      .finish(here, ceremony, answer, async ({ statement, columns }) => {
        const row = await waitingRow(
          fyo,
          statement.change,
          here.who.approverCredential,
          nowOf(here)
        );
        confirming = row;
        const at = statement.issuedAt;
        const asked = askedOf(row);
        // core-dev's D4: only the secret that the device signed for.
        let secret: KeptSecret | null = null;
        if (handsOut(asked)) {
          secret = keptFor(
            fyo,
            row.name,
            statement.secret,
            nowOf(here).getTime()
          );
          if (!secret) throw secretGone(row.name);
          handedOut = row.name;
        }
        // All of it is undone together if the request is refused after all.
        const first = await fyo.db.updateOneWay(TABLE, row.name, 'decidedAt', {
          decidedAt: at,
          status: 'confirmed',
          ...(columns as unknown as Record<string, string>),
        });
        if (!first) throw refused('This was confirmed already.', 'NOT_PENDING');
        const { result, does } = await whatIsRecorded(
          () =>
            perform(asked, {
              who,
              ...(secret ? { secret } : {}),
              passkey: {
                at,
                sign: (v) => {
                  assertSame(v, {
                    old: statement.old,
                    new: statement.new,
                    reason: statement.reason,
                    prevHash: statement.prevHash,
                    payloadHash: statement.payloadHash,
                  });
                  rulesSigned = true;
                  return columns;
                },
              },
            }),
          at
        );
        if (result.status >= 400) throw new Refused(result);
        if (statement.does) assertSame(does, statement.does);
        // A version of the rules was signed, and none was made.
        if (statement.payloadHash) assertSame(rulesSigned, true);
        // On another computer the version stays as it is, so none is signed.
        rulesConfirmed = does.some((d) => d.action === CONFIRM_APPROVAL_RULES);
        // Last, so that the request's own actions are numbered as when tried.
        await recordApproverAction(fyo, {
          action: 'passkey_change',
          approverId: here.who.approverId,
          approverKind: 'human',
          reason: row.reason,
          detail: { change: row.name, route: row.route, member: row.member },
        });
        return result;
      })
      .catch((error: unknown) => {
        // What it read of posted invoices while it was written (issue 384).
        clearPostedReadingCaches();
        if (error instanceof Refused) return error.answer;
        throw error;
      })
      .finally(() => {
        // Taken or refused: a new ceremony makes a new one.
        if (handedOut) forget(fyo, handedOut);
      });
    // Within the transaction the copy beside the file couldn't be written. Only
    // where the owner saved or confirmed the rules: while the file is older than
    // they are, no version verifies, or they came to another computer, any
    // other change would confirm them without a word.
    if (done.status < 400 && (rulesSigned || rulesConfirmed))
      await keepConfirmed(fyo);
    // Issue 414 U3.2b (the Lead, 29 Dec 19:52Z): its list is fixed, so a
    // change refused because what lapses changed is over: pressed again on
    // Users, a new one names the list as it is.
    const reason = (done.payload as { details?: { reason?: unknown } } | null)
      ?.details?.reason;
    const row = confirming as ChangeRow | null;
    if (done.status === 409 && reason === LAPSES_CHANGED && row)
      await endWaiting(
        fyo,
        [row],
        askedOf(row).body,
        'What would lapse with it changed.',
        nowOf(here)
      );
    return done;
  });
}

/** Routes of which one change waits at a time, per path (its person). */
const ONE_WAITS = /^POST \/api\/users\/[^/]+\/passphrase$/;
/** Issue 414 U3.2b: what lapses with it changed, so it is over. */
const LAPSES_CHANGED = 'LAPSES_CHANGED';

/** Ends waiting changes that can never be confirmed rightly, recorded. */
async function endWaiting(
  fyo: Fyo,
  rows: { name: string; route: string; member: string; proposedBy: string }[],
  body: Record<string, unknown>,
  reason: string,
  now: Date
) {
  if (!rows.length) return;
  for (const { name } of rows) {
    forget(fyo, name);
    await fyo.db.updateOneWay(TABLE, name, 'decidedAt', {
      decidedAt: now.toISOString(),
      status: 'discarded',
    });
  }
  await recordApproverAction(fyo, {
    action: 'passkey_change_discarded',
    approverId: String(body.approverId ?? OWNERS_PASSKEY),
    approverKind: body.approverKind === 'delegate' ? 'delegate' : 'human',
    reason,
    detail: {
      changes: rows.map(({ name, route, member, proposedBy }) => ({
        change: name,
        route,
        member,
        proposedBy,
      })),
    },
  });
}

/** The route refused it: its own answer, and nothing is kept. */
class Refused extends Error {
  constructor(readonly answer: Answer) {
    super('refused');
  }
}

function assertSame(now: unknown, signed: unknown) {
  if (canonical(now) === canonical(signed)) return;
  throw refused(
    'What was signed is not what this would change now: something was changed meanwhile. Start again.',
    'CHANGED_MEANWHILE'
  );
}
