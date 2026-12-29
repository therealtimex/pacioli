/**
 * Issue 360, part 3: the passkeys of an open company file: read, and written
 * one link at a time (passkeyChain.ts says which count).
 *
 * Only the ceremonies on the listener call what writes here. Whatever they
 * checked, a link is written, read back from the file with all the others,
 * and undone unless it holds there. So what is written is what a later
 * reader takes, by the same code.
 */
import { randomBytes } from 'crypto';
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { QueryFilter } from 'utils/db/types';
import { AgentToolError, AgentToolErrorCode } from './errors';
import { needVersion, PASSKEYS_NEED } from './needVersion';
import {
  ACTION_OF,
  ActStatement,
  inForce,
  KeptChain,
  PasskeyChain,
  passkeyChain,
  PasskeyProof,
  StoredAct,
  StoredPasskey,
  usable,
} from './passkeyChain';
import {
  fromBase64url,
  PasskeyAssertion,
  PasskeyKey,
  statementHash,
} from './passkeyCheck';
import { passkeysBeside } from './passkeyMemory';
import { STATEMENT_MS } from './passkeyStatements';
import { nextActionId } from './selfApproval';

const SETTINGS = ModelNameEnum.AccountingSettings;
const ACTIONS = 'ApproverAction';

const LINKS = new Set(Object.values(ACTION_OF));
/** The action that records how a passkey was added. */
const ADDED: Record<string, string> = {
  first: 'passkey_first',
  chain: 'passkey_new_chain',
  passkey: 'passkey_add',
  code: 'passkey_recovered',
};

async function keptChain(fyo: Fyo): Promise<KeptChain> {
  const rows = (await fyo.db.getSingleValues(
    { fieldname: 'passkeyChainId', parent: SETTINGS },
    { fieldname: 'recoveryPublicKey', parent: SETTINGS }
  )) as { fieldname: string; value: unknown }[];
  const value = (fieldname: string) => {
    const v = rows.find((r) => r.fieldname === fieldname)?.value;
    return v ? String(v) : null;
  };
  return {
    chainId: value('passkeyChainId'),
    recoveryPublicKey: value('recoveryPublicKey'),
  };
}

/** The rows of the chain, and what the settings say of it. */
export async function chainRows(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.ApproverPasskey, {
    fields: [
      'name',
      'credentialId',
      'approverCredential',
      'chain',
      'rpId',
      'publicKey',
      'algorithm',
      'addedAt',
      'addedWith',
      'addProof',
      'revokedAt',
    ],
  })) as unknown as StoredPasskey[];
  const found = new Map<string, Record<string, string | null>>();
  // Not all of them: a company has one for everything its approvers did.
  for (const filters of [
    { action: ['in', [...LINKS]] },
    { passkeyStatement: ['!=', ''] },
  ] as QueryFilter[])
    for (const a of (await fyo.db.getAllRaw(ACTIONS, {
      fields: ['name', 'action', 'passkeyStatement', 'passkeyAssertion'],
      filters,
    })) as Record<string, string | null>[])
      found.set(a.name!, a);
  const signed = [...found.values()];
  // By what was signed or by the label, whichever says so; and one that
  // can't be read, since nobody knows what it was.
  const isLink = (statement: string) => {
    try {
      const v = (JSON.parse(statement) as { v?: unknown } | null)?.v;
      return typeof v !== 'string' || Object.keys(ACTION_OF).includes(v);
    } catch {
      return true;
    }
  };
  const acts: StoredAct[] = signed
    .filter(
      (a) =>
        LINKS.has(String(a.action)) ||
        (a.passkeyStatement && isLink(a.passkeyStatement))
    )
    .map((a) => ({
      actionId: a.name!,
      action: String(a.action),
      statement: a.passkeyStatement ?? '',
      assertion: a.passkeyAssertion ?? '',
    }));
  return { passkeys: rows, acts, kept: await keptChain(fyo) };
}

/**
 * The chain as the file has it now. It throws when a table can't be read:
 * then nothing opens, and a caller must not take that for "no passkeys".
 */
export async function readPasskeys(fyo: Fyo): Promise<PasskeyChain> {
  const { passkeys, acts, kept } = await chainRows(fyo);
  return passkeyChain(passkeys, acts, kept);
}

const lastChecked = new WeakMap<Fyo, { rows: string; chain: PasskeyChain }>();

/**
 * The same, for each document of a batch. The rows are read every time, and
 * what their signatures say is taken again only while all of them are the
 * same. Nobody may change what it returns.
 */
export async function readPasskeysAgain(
  fyo: Fyo
): Promise<Readonly<PasskeyChain>> {
  const { passkeys, acts, kept } = await chainRows(fyo);
  const rows = JSON.stringify([passkeys, acts, kept]);
  let last = lastChecked.get(fyo);
  if (last?.rows !== rows) {
    last = { rows, chain: passkeyChain(passkeys, acts, kept) };
    lastChecked.set(fyo, last);
  }
  return last.chain;
}

/** The links that the actions recorded with the passkeys they added. */
export async function recordedLinks(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ACTIONS, {
    fields: ['detail'],
    filters: { action: ['in', Object.values(ADDED)] },
  })) as { detail: string | null }[];
  return new Set(
    rows.flatMap(({ detail }) => {
      try {
        const { link } = JSON.parse(detail ?? '') as { link?: unknown };
        return typeof link === 'string' ? [link] : [];
      } catch {
        return [];
      }
    })
  );
}

type Trace = [schemaName: string, filters: QueryFilter];

/**
 * What a passkey leaves beside the chain, where it signed or was named. The
 * columns have an index each; `>` is what finds a text by one, `!=` isn't.
 */
const RULES_TRACES: Trace[] = [
  // Rules that ask for one were saved with one, whatever is left of it.
  [ModelNameEnum.ApprovalRuleSet, { rules: ['like', '%"passkey":true%'] }],
  ...signedIn(ModelNameEnum.ApprovalRuleSet),
];
const OTHER_TRACES: Trace[] = [
  ...signedIn('AgentApproval'),
  ...signedIn('AgentApprovalBatch'),
  // For the list of traces: any row of it is a passkey left already.
  ...signedIn('ApproverChange'),
  ...signedIn(ACTIONS),
  [ACTIONS, { action: ['in', Object.values(ADDED)] }],
];
function signedIn(schemaName: string): Trace[] {
  return ['passkey', 'passkeyStatement', 'passkeyAssertion'].map((field) => [
    schemaName,
    { [field]: ['>', ''] },
  ]);
}

/**
 * What names a passkey, for a file whose chain is empty: then a chain was
 * taken out, and no first passkey may start another. One invented column is
 * enough; the way back is the last good backup, as for a damaged row.
 */
export async function passkeyTraces(
  fyo: Fyo
): Promise<{ schemaName: string; name: string }[]> {
  const found = new Map<string, { schemaName: string; name: string }>();
  for (const [schemaName, filters] of [...OTHER_TRACES, ...RULES_TRACES])
    for (const { name } of (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters,
    })) as { name: string }[])
      found.set(`${schemaName} ${name}`, { schemaName, name });
  return [...found.values()];
}

async function anyOf(fyo: Fyo, traces: Trace[]): Promise<boolean> {
  for (const [schemaName, filters] of traces) {
    const [field] = Object.keys(filters);
    const rows = await fyo.db.getAllRaw(schemaName, {
      fields: [field],
      filters,
      orderBy: field,
      limit: 1,
    });
    if (rows.length) return true;
  }
  return false;
}

/** Whether the file holds a passkey, or anything that one left. */
export const anyPasskeyIn = async (fyo: Fyo): Promise<boolean> =>
  (await passkeysKept(fyo)) || (await anyOf(fyo, RULES_TRACES));

/**
 * The same, beside the rules' own rows, which their reader looks at itself:
 * one that it is only trying out says nothing. Somebody may have emptied the
 * passkeys' tables and left what they signed, so that counts as well.
 */
export async function passkeysKept(fyo: Fyo): Promise<boolean> {
  const { chainId, recoveryPublicKey } = await keptChain(fyo);
  if (chainId || recoveryPublicKey) return true;
  for (const schemaName of [ModelNameEnum.ApproverPasskey, 'ApproverChange'])
    if (await fyo.db.count(schemaName)) return true;
  return await anyOf(fyo, OTHER_TRACES);
}

/** The page goes by the reason; a web server in front by the status. */
const NOT_ALLOWED: Record<string, AgentToolErrorCode> = {
  OWNER_ONLY: 'OWNER_ONLY',
};
export const refused = (message: string, reason: string, detail: object = {}) =>
  new AgentToolError(
    NOT_ALLOWED[reason] ?? 'CONFLICT',
    `${message} Nothing was saved.`,
    { reason, ...detail }
  );

export const NOT_AMONG =
  "This passkey was revoked, or isn't among this company's passkeys any more.";

export const WAY_BACK =
  "Put it back from the copy of the passkeys on the owner's page, or use the last good backup of the company file.";
export const codeTakenWords = `A newer recovery code was made, and its record was changed or damaged. So this code registers nothing. ${WAY_BACK}`;
export const damagedWords = (why: string) =>
  why === 'FORK'
    ? "The record of the passkeys in this company file goes on in two ways from one point. The owner says on the owner's page which one stays."
    : why === 'OLDER_FILE'
    ? 'This company file has no passkey, but the copy beside it shows that there were some. The file is probably an older one. Put the right company file back.'
    : `The record of the passkeys in this company file was changed or damaged. ${WAY_BACK}`;

/**
 * Why nothing can be added to this chain. Beside what is left of a chain
 * there is no first passkey: whoever is refused at a fork could damage the
 * first row and start anew. The same beside an older file: the copy of the
 * passkeys says that there were some.
 */
export async function damageOf(fyo: Fyo, chain: PasskeyChain) {
  const traces = chain.id === null ? await passkeyTraces(fyo) : [];
  const damaged =
    chain.broken[0] ??
    (traces.length || (chain.id === null && chain.changed.length)
      ? 'NO_FIRST'
      : chain.id === null && passkeysBeside()
      ? 'OLDER_FILE'
      : null);
  return { damaged, traces };
}

/**
 * A fork makes every passkey unusable, but one from before it settles it:
 * unless its row says that it was revoked, also when no signed revoke does.
 */
export function maySign(
  chain: PasskeyChain,
  by: string,
  now: string,
  settles: boolean
) {
  if (!settles) return !!usable(chain, by, now);
  const row = chain.passkeys.get(by);
  return !!row && !!chain.fork?.settledBy.includes(by) && inForce(row, now);
}

/** Writes one link by `write`, and keeps it only if it holds in the file. */
async function link(
  fyo: Fyo,
  what: {
    /** This link's own statement: the next one follows it. */
    statement: object;
    follows: string | null;
    /** The credential id of the passkey that signed for it, if one did. */
    by?: string;
    byCode?: boolean;
    /** A fork is what this link settles. */
    settles?: boolean;
  },
  write: (actionId: string, before: PasskeyChain) => Promise<string>
): Promise<PasskeyChain> {
  return withDbTransaction(fyo, async () => {
    // Issue 414 U3.2b: who the owner's passkeys confirm, before this link.
    const lapse = await import('./peopleLapse');
    const confirmed = await lapse.confirmedNow(fyo);
    const before = await readPasskeys(fyo);
    const { damaged, traces } = await damageOf(fyo, before);
    const ends = what.settles
      ? before.fork?.branches.map((b) => b.head) ?? []
      : damaged
      ? []
      : [before.head];
    if (!ends.includes(what.follows))
      throw refused(
        damaged
          ? damagedWords(damaged)
          : 'Another change of the passkeys came in between. Start again.',
        damaged ?? 'PASSKEYS_CHANGED',
        traces.length ? { traces: traces.slice(0, 20) } : {}
      );
    if (what.byCode && before.codeTaken)
      throw refused(codeTakenWords, 'CODE_TAKEN');
    const now = new Date().toISOString();
    if (what.by && !maySign(before, what.by, now, !!what.settles))
      throw refused(NOT_AMONG, 'NOT_USABLE');
    const id = await write(await nextActionId(fyo), before);
    const { id: chainId, code } = await readPasskeys(fyo);
    await fyo.db.update(SETTINGS, {
      passkeyChainId: chainId,
      recoveryPublicKey: code?.publicKey ?? null,
    });
    const after = await readPasskeys(fyo);
    const head = statementHash(what.statement).toString('hex');
    if (
      after.broken.length ||
      after.changed.includes(id) ||
      after.head !== head
    )
      throw refused("This passkey's signature doesn't hold.", 'NOT_A_LINK');
    await lapse.lapseLost(fyo, confirmed, what.statement, id);
    await needVersion(fyo, PASSKEYS_NEED);
    await fyo.singles.AccountingSettings?.load();
    return after;
  });
}

/** Who did it, for the record; the signature says who may. */
export interface PasskeyAct {
  approverId: string;
  reason: string;
}

const record = (
  fyo: Fyo,
  name: string,
  act: PasskeyAct,
  action: string,
  detail: Record<string, unknown>,
  signed: Record<string, string> = {}
) =>
  fyo.doc
    .getNewDoc(
      ACTIONS,
      {
        name,
        action,
        approverId: act.approverId,
        approverKind: 'human',
        reason: act.reason,
        detail: JSON.stringify(detail),
        ...signed,
      } as DocValueMap,
      false
    )
    .sync();

export interface NewPasskey extends PasskeyKey {
  approverCredential: string;
  chain: string;
  rpId: string;
  backupEligible: boolean;
  backupState: boolean;
  signCount: number;
  deviceName: string;
  addedAt: string;
  addedWith: 'first' | 'chain' | 'passkey' | 'code';
}

const LONGEST_PART = 8192;

/** What the device answered: these four texts, whatever else was sent. */
export function assertionOf(answer: unknown): PasskeyAssertion {
  const part = (name: keyof PasskeyAssertion) => {
    const v = (answer as Record<string, unknown> | null)?.[name];
    if (typeof v === 'string' && v.length <= LONGEST_PART) return v;
    throw refused(
      "The device's answer can't be read. Start again.",
      'OTHER_STATEMENT'
    );
  };
  return {
    credentialId: part('credentialId'),
    authenticatorData: part('authenticatorData'),
    clientDataJSON: part('clientDataJSON'),
    signature: part('signature'),
  };
}

/** A new passkey, with the signature that lets it in. */
export async function addPasskey(
  fyo: Fyo,
  act: PasskeyAct,
  passkey: NewPasskey,
  proof: PasskeyProof
): Promise<PasskeyChain> {
  const { follows } =
    'before' in proof ? proof.before.statement : proof.statement;
  const by =
    'before' in proof
      ? proof.before.statement.passkey
      : proof.statement.v === 'passkey-added-1'
      ? proof.statement.passkey
      : undefined;
  const byCode = proof.statement.v === 'passkey-recovered-1';
  const what = { statement: proof.statement, follows, by, byCode };
  return link(fyo, what, async (actionId) => {
    const name = `PK-${randomBytes(8).toString('hex')}`;
    await fyo.doc
      .getNewDoc(
        ModelNameEnum.ApproverPasskey,
        {
          ...passkey,
          name,
          actionId,
          addedBy: act.approverId,
          addProof: JSON.stringify(proof),
        } as unknown as DocValueMap,
        false
      )
      .sync();
    await record(fyo, actionId, act, ADDED[passkey.addedWith], {
      passkey: name,
      // What names the newest link when its row is damaged (passkeyRepair.ts).
      link: statementHash(proof.statement).toString('hex'),
      device: passkey.deviceName,
      credential: passkey.approverCredential,
    });
    return name;
  });
}

/** A new recovery code, a revoke, or a fork that is settled. */
export async function recordPasskeyAct(
  fyo: Fyo,
  act: PasskeyAct,
  statement: ActStatement,
  assertion: PasskeyAssertion
): Promise<PasskeyChain> {
  const what = {
    statement,
    follows: statement.follows,
    by: statement.passkey,
    settles: statement.v === 'passkey-fork-settled-1',
  };
  return link(fyo, what, async (actionId, before) => {
    let detail = {};
    if (statement.v === 'passkey-revoked-1') {
      // The one that counts, not another row with the same credential.
      const name = before.passkeys.get(statement.revoked)?.name ?? '';
      const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApproverPasskey, {
        fields: ['name', 'deviceName'],
        filters: { name },
      })) as { name: string; deviceName: string }[];
      detail = { passkey: row?.name, device: row?.deviceName };
      const set =
        row &&
        (await fyo.db.updateOneWay(
          ModelNameEnum.ApproverPasskey,
          row.name,
          'revokedAt',
          { revokedAt: statement.issuedAt, revokedBy: act.approverId }
        ));
      // Revoked in its row alone: now it is signed for as well.
      if (!set && !before.halfRevoked.includes(name))
        throw refused(
          "This passkey isn't in the company file, or was revoked before.",
          'REVOKED'
        );
    }
    await record(fyo, actionId, act, ACTION_OF[statement.v], detail, {
      passkey: statement.passkey,
      passkeyStatement: JSON.stringify(statement),
      passkeyAssertion: JSON.stringify(assertion),
    });
    return actionId;
  });
}

/* ------------------------------------------------------------------ */
/* What was asked of a device                                          */
/* ------------------------------------------------------------------ */

/** Asks for a signature on `statement`: the random half of the challenge. */
export async function askDevice(
  fyo: Fyo,
  asked: {
    statement: { expiresAt: string };
    subject: string;
    approverCredential: string;
  }
): Promise<{ id: string; random: Buffer }> {
  const random = randomBytes(32);
  const id = `PKC-${randomBytes(8).toString('hex')}`;
  await clearOld(fyo);
  await fyo.doc
    .getNewDoc(
      ModelNameEnum.PasskeyChallenge,
      {
        name: id,
        challenge: random.toString('base64url'),
        statementHash: statementHash(asked.statement).toString('hex'),
        subject: asked.subject,
        approverCredential: asked.approverCredential,
        expiresAt: asked.statement.expiresAt,
      },
      false
    )
    .sync();
  return { id, random };
}

/**
 * The random half of a challenge that was asked for exactly this, for this
 * sign-in, in time and not answered yet. It is used up here: call it in the
 * transaction that writes what was signed, so that both hold or neither.
 */
export async function answered(
  fyo: Fyo,
  id: string,
  given: { statement: object; subject: string; approverCredential: string },
  now = new Date()
): Promise<Buffer> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.PasskeyChallenge, {
    fields: [
      'challenge',
      'statementHash',
      'subject',
      'approverCredential',
      'expiresAt',
    ],
    filters: { name: id },
  })) as Record<string, string>[];
  const random = row && fromBase64url(row.challenge);
  if (
    !random ||
    row.statementHash !== statementHash(given.statement).toString('hex') ||
    row.subject !== given.subject ||
    row.approverCredential !== given.approverCredential
  )
    throw refused('This was not what was asked for.', 'OTHER_STATEMENT');
  if (!(now.getTime() <= Date.parse(row.expiresAt)))
    throw refused(
      `The ${STATEMENT_MS / 60_000} minutes to sign are over. Start again.`,
      'CHALLENGE_EXPIRED'
    );
  const first = await fyo.db.updateOneWay(
    ModelNameEnum.PasskeyChallenge,
    id,
    'usedAt',
    { usedAt: now.toISOString() }
  );
  if (!first) throw refused('This was signed already.', 'CHALLENGE_USED');
  return random;
}

/** A used one stays for a day, so that a second answer is told what it is. */
async function clearOld(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PasskeyChallenge, {
    fields: ['name', 'expiresAt'],
  })) as { name: string; expiresAt: string }[];
  const limit = Date.now() - 24 * 3_600_000;
  for (const { name, expiresAt } of rows)
    if (!(Date.parse(expiresAt) > limit))
      await fyo.db.delete(ModelNameEnum.PasskeyChallenge, name);
}
