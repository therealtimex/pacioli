/**
 * Issue 268, rule 8: withdrawing an approval with a passkey, on the person's
 * own device. As the approval itself (passkeyDecisions.ts): what the device
 * signs is built here, names the act and each document with what was said of
 * it, and is done in the transaction that takes the device's answer.
 *
 * What the withdrawal is of is worked out again when the device has answered:
 * if a document posted meanwhile, nothing is withdrawn and the answer says so.
 */
import { requireApproverToken } from './approvals';
import { AgentToolError } from './errors';
import { Here, nowOf, signerOf, stillSignsIn } from './passkeyCeremonies';
import { damagedWords, readPasskeys, refused } from './passkeys';
import { signing } from './passkeySigning';
import type {
  MoneyLaterStatement,
  WithdrawalStatement,
} from './passkeyStatements';
import { statementTimes } from './passkeyStatements';
import { canonical } from './store';
import type { Withdrawn } from './withdraw';
import { meantBy, reasonOf, withdrawApproval } from './withdraw';
import type { AnswerInput, WithdrawalAnswer } from './withdrawalAnswers';
import { answerWithdrawal, meantAnswer } from './withdrawalAnswers';
import type { Said, SaidLater } from './withdrawSaid';

const withdrawals = signing<WithdrawalStatement>(
  (s) => `withdraw ${s.approval}`
);

/** What every statement says of who signs it, where and until when. */
async function signedBy(here: Here, by: string) {
  const { fyo, who } = here;
  const chain = await readPasskeys(fyo);
  const [broken] = chain.broken;
  if (broken) throw refused(damagedWords(broken), broken);
  const now = nowOf(here);
  const key = signerOf(here, chain, by, { whose: who.approverCredential });
  return {
    chain: chain.id!,
    company: { ...here.company },
    rpId: here.rpId,
    approverCredential: who.approverCredential,
    passkey: key.credentialId,
    ...statementTimes(now),
  };
}

/** What the person's device is asked to sign. `by`: which passkey, `PK-…`. */
export async function startWithdrawal(
  here: Here,
  { id, by, said }: { id: string; by: string; said: Said }
) {
  const { fyo, who } = here;
  await stillSignsIn(fyo, who.approverCredential);
  const reason = reasonOf(said);
  const input = {
    ...said,
    reason,
    approverId: who.approverId,
    approverKind: 'human' as const,
  };
  const meant = await meantBy(
    fyo,
    id,
    input,
    who.approverCredential,
    requireApproverToken(fyo)
  );
  if ('same' in meant)
    throw new AgentToolError(
      'CONFLICT',
      `Approval ${id} was withdrawn already, for this reason. Nothing more was done.`,
      { field: 'id', reason: 'ALREADY_WITHDRAWN', approvalId: id }
    );
  return withdrawals.ask(here, {
    v: 'passkey-withdrawal-1',
    ...(await signedBy(here, by)),
    approval: id,
    decision: 'withdraw',
    action: meant.read.action,
    documents: meant.documents,
    reason,
    ...(here.browser ? { approverDevice: here.browser } : {}),
  });
}

/** Withdraws it, if the device signed exactly what was asked. */
export function finishWithdrawal(
  here: Here,
  ceremony: string,
  answer: unknown
): Promise<Withdrawn> {
  const { fyo, who } = here;
  return withdrawals.finish(
    here,
    ceremony,
    answer,
    async ({ statement, columns }) => {
      const done = await withdrawApproval(
        fyo,
        statement.approval,
        {
          approverId: who.approverId,
          approverKind: 'human',
          reason: statement.reason,
          documents: statement.documents,
        },
        who.approverCredential,
        columns,
        here.browser ?? null
      );
      const { documents, action } = done.withdrawal;
      if (
        done.replayed ||
        action !== statement.action ||
        canonical(documents) !== canonical(statement.documents)
      )
        throw refused(
          'What was signed is not what would be withdrawn now: the approval or its documents were changed meanwhile. Start again.',
          'CHANGED_MEANWHILE'
        );
      return done;
    }
  );
}

const answers = signing<MoneyLaterStatement>(
  (s) => `money ${s.withdrawal} ${s.document.schemaName} ${s.document.name}`
);

/** The later answer about its money (withdrawalAnswers.ts), to be signed. */
export async function startMoneyLater(
  here: Here,
  { id, by, said }: { id: string; by: string; said: SaidLater }
) {
  const { fyo, who } = here;
  await stillSignsIn(fyo, who.approverCredential);
  const { withdrawal, ...rest } = said;
  const meant = await meantAnswer(
    fyo,
    withdrawal,
    {
      ...rest,
      approval: id,
      approverId: who.approverId,
      approverKind: 'human',
    },
    who.approverCredential
  );
  if ('same' in meant)
    throw new AgentToolError(
      'CONFLICT',
      `This was said already of ${rest.document.name}. Nothing more was done.`,
      { field: 'money', reason: 'ALREADY_SAID', approvalId: id }
    );
  const { document, money, on, payments } = meant.detail;
  return answers.ask(here, {
    v: 'passkey-withdrawal-money-1',
    ...(await signedBy(here, by)),
    approval: id,
    decision: 'money',
    withdrawal,
    document,
    money,
    ...(on ? { on } : {}),
    ...(payments ? { payments } : {}),
    ...(here.browser ? { approverDevice: here.browser } : {}),
  });
}

/** Records it, if the device signed exactly what was asked. */
export function finishMoneyLater(
  here: Here,
  ceremony: string,
  answer: unknown
): Promise<WithdrawalAnswer> {
  const { fyo, who } = here;
  return answers.finish(
    here,
    ceremony,
    answer,
    async ({ statement, columns }) => {
      const { approval, withdrawal, document, money, on, payments } = statement;
      const input: AnswerInput = {
        approverId: who.approverId,
        approverKind: 'human',
        ...{ approval, document, money, on, payments },
      };
      const done = await answerWithdrawal(
        fyo,
        withdrawal,
        input,
        who.approverCredential,
        columns,
        here.browser ?? null
      );
      if (done.replayed)
        throw refused(
          'This was said already, meanwhile. Nothing more was done.',
          'CHANGED_MEANWHILE'
        );
      return done.answer;
    }
  );
}
