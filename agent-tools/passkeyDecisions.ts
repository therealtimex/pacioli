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
import type { Fyo } from 'fyo';
import {
  ApprovalRecord,
  decideApproval,
  getApproval,
  requireApproverToken,
  rulesOfDecision,
} from './approvals';
import { BatchRecord, decideBatch, getBatch } from './batches';
import { decidedWith } from './asking/beside';
import { AgentToolError } from './errors';
import { assertNotesShown, FromReader } from './notesShown';
import { Here, nowOf, signerOf, stillSignsIn } from './passkeyCeremonies';
import { approvedPart, passkeyOfDecision } from './passkeyDecision';
import { damagedWords, readPasskeys, refused } from './passkeys';
import { signing } from './passkeySigning';
import { DecisionStatement, statementTimes } from './passkeyStatements';
import { rulesInForce, whatWasApproved } from './ruleJudgement';

const isBatch = (id: string) => id.startsWith('APB-');
const NO_PAGE: FromReader = { page: false };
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

const decisions = signing<DecisionStatement>((s) => `approve ${s.approval}`);

/** What the person's device is asked to sign. `by`: which passkey, `PK-…`. */
export async function startDecision(
  here: Here,
  {
    id,
    by,
    reason,
    notes = NO_PAGE,
  }: { id: string; by: string; reason: string; notes?: FromReader }
) {
  const { fyo, who } = here;
  await stillSignsIn(fyo, who.approverCredential);
  const record = await recordOf(fyo, id);
  if (record.status !== 'pending')
    throw refused(`${id} isn't waiting for a decision.`, 'NOT_PENDING');
  // Task small75: before the device is asked for anything.
  await assertNotesShown(fyo, id, notes);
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
    ...(here.browser ? { approverDevice: here.browser } : {}),
    ...approved,
  };
  return decisions.ask(here, statement);
}

/** Approves it, if the device signed exactly what was asked. */
export async function finishDecision(
  here: Here,
  ceremony: string,
  answer: unknown,
  // Issue 310: the answers their page showed; not part of what is signed.
  shown?: number[] | null,
  // Task small75: the notes it showed; the page's routes always say so.
  notes: FromReader = NO_PAGE
): Promise<ApprovalRecord | BatchRecord> {
  const { fyo, who } = here;
  let othersNow = false;
  const done = decisions.finish(
    here,
    ceremony,
    answer,
    async ({ statement, columns, chain }) => {
      const id = statement.approval;
      const input = {
        decision: 'approve' as const,
        approverId: who.approverId,
        approverKind: 'human' as const,
        reason: statement.reason,
      };
      const token = requireApproverToken(fyo);
      const credential = who.approverCredential;
      const browser = here.browser ?? null;
      await decidedWith<{ replayed: boolean }>(
        fyo,
        id,
        { by: credential, shown },
        true,
        async () => {
          // Task small75: once more, as the device takes its time. Refused,
          // this transaction takes back the answer and its count.
          await assertNotesShown(fyo, id, notes).catch((error) => {
            othersNow = true;
            throw error;
          });
          return isBatch(id)
            ? decideBatch(fyo, id, input, token, credential, columns, browser)
            : decideApproval(
                fyo,
                id,
                input,
                token,
                credential,
                columns,
                browser
              );
        }
      );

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
    }
  );
  // Core-dev: the same signature must not go through with a newer mark. Who
  // read the new notes signs again.
  return done.finally(() => {
    if (othersNow) decisions.end(fyo, ceremony);
  });
}
