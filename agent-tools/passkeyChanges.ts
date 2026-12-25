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
import { withDbTransaction } from 'models/dbTransaction';
import type { SignedOnDevice } from './approvalRules';
import { keepConfirmed } from './approvalRules';
import type { ApproverWho } from './approverHttp';
import { credentialOf } from './approverHttp';
import { AgentToolError } from './errors';
import { inOneTurn } from './invoke';
import { Here, nowOf, signerOf, stillSignsIn } from './passkeyCeremonies';
import { usable } from './passkeyChain';
import { damagedWords, readPasskeys, refused } from './passkeys';
import { signing } from './passkeySigning';
import { ChangeStatement, statementTimes } from './passkeyStatements';
import { RULES_MEMBER, VersionToSign } from './passkeyVersion';
import { RecordedAct, whatIsRecorded } from './recordedAct';
import { approvalOrigin, recordApproverAction } from './selfApproval';
import type { SignedRequest } from './signedRequest';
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
}

class Undo extends Error {}

/**
 * Requests that do more than write to the company file: a try couldn't be
 * undone. The device shows the request itself, as for every change.
 */
const UNTRIED = new Set([
  // Gives the new sign-in's token out, and lets it in at once.
  'POST /api/approvals/credentials',
  // Kept beside the company file as well.
  'POST /api/agent-access/always',
]);
const isTried = ({ method, path }: AsAsked) =>
  !UNTRIED.has(`${method} ${path.replace(/\/+$/, '')}`);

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
  try {
    await withDbTransaction(fyo, async () => {
      found = await whatIsRecorded(() => perform(asked, { who, passkey }));
      throw new Undo('only tried');
    });
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
  }
  const { result, does } = found!;
  // It stopped at the signature, so everything before it was in order.
  return tried.version
    ? { answer: { status: 200, payload: null }, does: null, ...tried }
    : { answer: result, does, version: null };
}

const saysUnchanged = (payload: unknown) =>
  (payload as { changed?: unknown } | null)?.changed === false;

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
  throw new AgentToolError(
    'PASSKEY_REQUIRED',
    credential === 'owner'
      ? "This company has passkeys, so this is confirmed with the owner's passkey. This company file has none that counts. Nothing was saved."
      : 'This company has passkeys, so whoever changes this confirms it with their own, and you have none here. Ask the owner to add yours. Nothing was saved.',
    { reason: 'NO_PASSKEY' }
  );
}

export interface ProposedChange {
  change: string;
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
    const { answer, does } = await tryIt(
      fyo,
      asked,
      who,
      now.toISOString(),
      perform
    );
    if (answer.status >= 400 || saysUnchanged(answer.payload))
      return { answer };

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
    if (!same && waiting.length >= WAITING_AT_MOST)
      throw refused(
        `${waiting.length} changes wait for a passkey already. Confirm those first; one that isn't confirmed ends after a day.`,
        'TOO_MANY_CHANGES'
      );
    const name = same?.name ?? (await nextName(fyo));
    const proposedAt = same?.proposedAt ?? now.toISOString();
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
      confirmOn: await approvalOrigin(fyo),
      expiresAt: new Date(Date.parse(proposedAt) + CHANGE_MS).toISOString(),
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

/** What waits, for whoever signed in: only they can confirm theirs. */
export async function changesWaiting(
  fyo: Fyo,
  credential: string,
  now = new Date()
) {
  return (await rowsWaiting(fyo, now))
    .filter((r) => r.proposedBy === credential)
    .map(({ name, route, member, reason, proposedAt }) => ({
      change: name,
      route,
      member,
      reason,
      proposedAt,
      expiresAt: new Date(Date.parse(proposedAt) + CHANGE_MS).toISOString(),
    }));
}

const changes = signing<ChangeStatement>((s) => `change ${s.change}`);

async function waitingRow(here: Here, id: string): Promise<ChangeRow> {
  const row = (await rowsWaiting(here.fyo, nowOf(here))).find(
    (r) => r.name === id
  );
  if (!row)
    throw refused(
      `${id} doesn't wait for a passkey: it was confirmed, or it ended after a day.`,
      'NOT_PENDING'
    );
  if (row.proposedBy !== here.who.approverCredential)
    throw refused('Somebody else asked for this change.', 'NOT_YOURS');
  return row;
}

/** What the person's device is asked to sign. `by`: which passkey, `PK-…`. */
export async function startChange(
  here: Here,
  { id, by }: { id: string; by: string },
  who: ApproverWho,
  perform: Perform
) {
  const { fyo } = here;
  return inOneTurn(async () => {
    await stillSignsIn(fyo, here.who.approverCredential);
    const row = await waitingRow(here, id);
    const chain = await readPasskeys(fyo);
    const [broken] = chain.broken;
    if (broken) throw refused(damagedWords(broken), broken);
    const key = signerOf(here, chain, by, {
      whose: here.who.approverCredential,
    });
    const times = statementTimes(nowOf(here));
    const asked = askedOf(row);
    const { answer, does, version } = await tryIt(
      fyo,
      asked,
      who,
      times.issuedAt,
      perform
    );
    if (answer.status >= 400 || saysUnchanged(answer.payload))
      return { answer };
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
    };
    return changes.ask(here, statement);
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
    const done = await changes
      .finish(here, ceremony, answer, async ({ statement, columns }) => {
        const row = await waitingRow(here, statement.change);
        const at = statement.issuedAt;
        // All of it is undone together if the request is refused after all.
        const first = await fyo.db.updateOneWay(TABLE, row.name, 'decidedAt', {
          decidedAt: at,
          status: 'confirmed',
          ...(columns as unknown as Record<string, string>),
        });
        if (!first) throw refused('This was confirmed already.', 'NOT_PENDING');
        let asSigned = false;
        const { result, does } = await whatIsRecorded(() =>
          perform(askedOf(row), {
            who,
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
                asSigned = true;
                return columns;
              },
            },
          })
        );
        if (result.status >= 400) throw new Refused(result);
        if (statement.does) assertSame(does, statement.does);
        // A version of the rules was signed, and none was made.
        if (statement.payloadHash) assertSame(asSigned, true);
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
        if (error instanceof Refused) return error.answer;
        throw error;
      });
    // Within the transaction the copy beside the file couldn't be written.
    if (done.status < 400) await keepConfirmed(fyo);
    return done;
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
