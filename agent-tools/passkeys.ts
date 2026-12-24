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
import { AgentToolError } from './errors';
import { needVersion, PASSKEYS_NEED } from './needVersion';
import {
  ActStatement,
  KeptChain,
  PasskeyChain,
  passkeyChain,
  PasskeyProof,
  StoredAct,
  StoredPasskey,
} from './passkeyChain';
import {
  fromBase64url,
  PasskeyAssertion,
  PasskeyKey,
  statementHash,
} from './passkeyCheck';
import { STATEMENT_MS } from './passkeyStatements';
import { nextActionId } from './selfApproval';

const SETTINGS = ModelNameEnum.AccountingSettings;
const ACTIONS = 'ApproverAction';

/** The actions that are links, by what their statement says it is. */
const ACT_OF: Record<ActStatement['v'], string> = {
  'recovery-code-1': 'recovery_code_new',
  'passkey-revoked-1': 'passkey_revoke',
  'passkey-fork-settled-1': 'passkey_fork_settle',
};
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

/**
 * The chain as the file has it now. It throws when a table can't be read:
 * then nothing opens, and a caller must not take that for "no passkeys".
 */
export async function readPasskeys(fyo: Fyo): Promise<PasskeyChain> {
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
  const signed = (await fyo.db.getAllRaw(ACTIONS, {
    fields: ['name', 'passkeyStatement', 'passkeyAssertion'],
  })) as Record<string, string | null>[];
  // By what was signed: the action's own name is only a label.
  const isLink = (statement: string) => {
    try {
      const { v } = JSON.parse(statement) as { v?: string };
      return Object.prototype.hasOwnProperty.call(ACT_OF, String(v));
    } catch {
      return false;
    }
  };
  const acts: StoredAct[] = signed
    .filter((a) => a.passkeyStatement && isLink(a.passkeyStatement))
    .map((a) => ({
      actionId: a.name!,
      statement: a.passkeyStatement!,
      assertion: a.passkeyAssertion ?? '',
    }));
  return passkeyChain(rows, acts, await keptChain(fyo));
}

const refused = (message: string, reason: string) =>
  new AgentToolError('CONFLICT', `${message} Nothing was saved.`, { reason });

/** Writes one link by `write`, and keeps it only if it holds in the file. */
async function link(
  fyo: Fyo,
  statement: object & { follows: string | null },
  /** A fork is what this link settles. */
  settles: boolean,
  write: (actionId: string) => Promise<string>
): Promise<PasskeyChain> {
  return withDbTransaction(fyo, async () => {
    const before = await readPasskeys(fyo);
    // Beside what is left of a chain there is no first passkey: whoever is
    // refused at a fork could damage the first row and start anew.
    const damaged =
      before.broken[0] ??
      (before.id === null && before.changed.length ? 'NO_FIRST' : null);
    const ends = settles
      ? before.fork?.branches.map((b) => b.head) ?? []
      : damaged
      ? []
      : [before.head];
    if (!ends.includes(statement.follows))
      throw refused(
        damaged
          ? 'The record of the passkeys in this company file was changed or damaged.'
          : 'Another change of the passkeys came in between. Start again.',
        damaged ?? 'PASSKEYS_CHANGED'
      );
    const id = await write(await nextActionId(fyo));
    const { id: chainId, code } = await readPasskeys(fyo);
    await fyo.db.update(SETTINGS, {
      passkeyChainId: chainId,
      recoveryPublicKey: code?.publicKey ?? null,
    });
    const after = await readPasskeys(fyo);
    if (after.broken.length || after.changed.includes(id))
      throw refused("This passkey's signature doesn't hold.", 'NOT_A_LINK');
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

/** A new passkey, with the signature that lets it in. */
export async function addPasskey(
  fyo: Fyo,
  act: PasskeyAct,
  passkey: NewPasskey,
  proof: PasskeyProof
): Promise<PasskeyChain> {
  const { statement } = 'before' in proof ? proof.before : proof;
  return link(fyo, statement, false, async (actionId) => {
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
  const settles = statement.v === 'passkey-fork-settled-1';
  return link(fyo, statement, settles, async (actionId) => {
    let detail = {};
    if (statement.v === 'passkey-revoked-1') {
      const [row] = (await fyo.db.getAllRaw(ModelNameEnum.ApproverPasskey, {
        fields: ['name', 'deviceName'],
        filters: { credentialId: statement.revoked },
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
      if (!set) throw refused('This passkey was revoked before.', 'REVOKED');
    }
    await record(fyo, actionId, act, ACT_OF[statement.v], detail, {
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
