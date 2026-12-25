/**
 * Issue 360, part 4: approving with a passkey, on the approver's own device.
 *
 * As the other ceremonies (passkeyCeremonies.ts): only the listener's routes
 * call this, in the company's queue, and what the device signs is built here.
 * The device's answer, its count and the decision are one transaction. The
 * decision itself is made where every other one is (`decideApproval`,
 * `decideBatch`), with all of its checks, and signed with the approver key
 * too. Then it is read back as the posting gate will read it.
 */
import { withDbTransaction } from 'models/dbTransaction';
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import {
  ApprovalRecord,
  decideApproval,
  getApproval,
  requireApproverToken,
  rulesOfDecision,
} from './approvals';
import { BatchRecord, decideBatch, getBatch } from './batches';
import { AgentToolError } from './errors';
import {
  countUse,
  ENDED,
  Here,
  noticingCopies,
  nowOf,
  signerOf,
  signOptions,
  stillSignsIn,
  sureOf,
} from './passkeyCeremonies';
import { usable } from './passkeyChain';
import { challengeFor, checkAssertion, PasskeyResult } from './passkeyCheck';
import { approvedPart, passkeyOfDecision } from './passkeyDecision';
import {
  answered,
  askDevice,
  assertionOf,
  damagedWords,
  readPasskeys,
  refused,
} from './passkeys';
import { DecisionStatement, statementTimes } from './passkeyStatements';
import { rulesInForce, whatWasApproved } from './ruleJudgement';
import { canonical } from './store';

interface Asked {
  challenge: string;
  statement: DecisionStatement;
  whose: string;
}

const open = new WeakMap<Fyo, Map<string, Asked>>();
const askedOn = (fyo: Fyo) => {
  const all = open.get(fyo) ?? new Map<string, Asked>();
  open.set(fyo, all);
  return all;
};

const isBatch = (id: string) => id.startsWith('APB-');
const recordOf = async (
  fyo: Fyo,
  id: string
): Promise<ApprovalRecord | BatchRecord> => {
  const record = isBatch(id)
    ? await getBatch(fyo, id)
    : await getApproval(fyo, id);
  if (!record)
    throw new AgentToolError('NOT_FOUND', `Approval "${id}" does not exist`, {
      field: 'id',
    });
  return record;
};

const subjectOf = (s: DecisionStatement) => `approve ${s.approval}`;

/** What the person's device is asked to sign. `by`: which passkey, `PK-…`. */
export async function startDecision(
  here: Here,
  { id, by, reason }: { id: string; by: string; reason: string }
) {
  const { fyo, who } = here;
  await stillSignsIn(fyo, who.approverCredential);
  const record = await recordOf(fyo, id);
  if (record.status !== 'pending')
    throw refused(`${id} isn't waiting for a decision.`, 'NOT_PENDING');
  const approved = approvedPart(await whatWasApproved(fyo, record));
  if (!approved)
    throw new AgentToolError(
      'PASSKEY_REQUIRED',
      `What ${id} posts wasn't stored when it was asked for, so no passkey can sign it. Nothing was approved. Ask for approval again.`,
      { field: 'id', reason: 'NO_STORED_POSTING' }
    );
  const chain = await readPasskeys(fyo);
  const [broken] = chain.broken;
  if (broken) throw refused(damagedWords(broken), broken);
  const now = nowOf(here);
  const key = signerOf(here, chain, by, { whose: who.approverCredential });

  const rules = rulesOfDecision(await rulesInForce(fyo));
  const statement: DecisionStatement = {
    v: 'passkey-decision-1',
    chain: chain.id!,
    company: { ...here.company },
    rpId: here.rpId,
    approverCredential: who.approverCredential,
    passkey: key.credentialId,
    ...statementTimes(now),
    approval: id,
    decision: 'approve',
    reason,
    rulesVersion: rules.rulesVersion ?? null,
    rulesHash: rules.rulesHash ?? null,
    ...approved,
  };
  const { id: challenge, random } = await askDevice(fyo, {
    statement,
    subject: subjectOf(statement),
    approverCredential: who.approverCredential,
  });

  const all = askedOn(fyo);
  for (const [k, a] of all)
    if (!(now.getTime() <= Date.parse(a.statement.expiresAt))) all.delete(k);
  const ceremony = randomBytes(16).toString('base64url');
  all.set(ceremony, { challenge, statement, whose: who.approverCredential });
  return {
    ceremony,
    statement,
    options: signOptions(
      here,
      key.credentialId,
      challengeFor(random, statement).toString('base64url')
    ),
  };
}

/** Approves it, if the device signed exactly what was asked. */
export async function finishDecision(
  here: Here,
  ceremony: string,
  answer: unknown
): Promise<ApprovalRecord | BatchRecord> {
  const { fyo, who } = here;
  const asked = askedOn(fyo).get(ceremony);
  if (!asked || asked.whose !== who.approverCredential)
    throw refused(ENDED, 'CEREMONY_ENDED');
  const { statement } = asked;
  if (
    statement.company.id !== here.company.id ||
    statement.company.name !== here.company.name ||
    statement.rpId !== here.rpId
  )
    throw refused(
      'The company or its address was changed meanwhile. Start again.',
      'COMPANY_CHANGED'
    );

  const assertion = assertionOf(answer);
  const record = await noticingCopies(here, () =>
    withDbTransaction(fyo, async () => {
      await stillSignsIn(fyo, who.approverCredential);
      const now = nowOf(here);
      const random = await answered(
        fyo,
        asked.challenge,
        {
          statement,
          subject: subjectOf(statement),
          approverCredential: who.approverCredential,
        },
        now
      );
      const chain = await readPasskeys(fyo);
      const key = usable(chain, statement.passkey, now.toISOString());
      if (!key) throw refused('This passkey was revoked.', 'NOT_USABLE');
      const result = sureOf<PasskeyResult>(
        checkAssertion(assertion, {
          key,
          random,
          statement,
          origin: here.origin,
          rpId: here.rpId,
        })
      );
      await countUse(fyo, key, result);

      const id = statement.approval;
      const input = {
        decision: 'approve' as const,
        approverId: who.approverId,
        approverKind: 'human' as const,
        reason: statement.reason,
      };
      const token = requireApproverToken(fyo);
      const signed = {
        passkey: statement.passkey,
        passkeyStatement: canonical(statement),
        passkeyAssertion: JSON.stringify(assertion),
      };
      const credential = who.approverCredential;
      if (isBatch(id))
        await decideBatch(fyo, id, input, token, credential, signed);
      else await decideApproval(fyo, id, input, token, credential, signed);

      const decided = await recordOf(fyo, id);
      const holds = passkeyOfDecision(
        chain,
        decided,
        await whatWasApproved(fyo, decided)
      );
      if (decided.status !== 'approved' || !holds.ok)
        throw refused(
          'What was signed is not what would be approved now: the request or the approval rules were changed meanwhile. Start again.',
          'CHANGED_MEANWHILE'
        );
      return decided;
    })
  );
  askedOn(fyo).delete(ceremony);
  return record;
}
