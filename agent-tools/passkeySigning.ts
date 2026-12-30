/**
 * Issue 360: a statement that one of the person's passkeys signs, and what is
 * done with it: an approval (passkeyDecisions.ts), its withdrawal
 * and what is said of its money later (passkeyWithdrawals.ts), a change of a setting or of the rules
 * (passkeyChanges.ts).
 *
 * What the device signs is built here on the server and kept until the answer
 * comes. The answer, the passkey's count and the act are one transaction.
 * Only the listener's routes call this, in the company's queue.
 */
import { randomBytes } from 'crypto';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  countUse,
  ENDED,
  Here,
  noticingCopies,
  nowOf,
  signOptions,
  stillSignsIn,
  sureOf,
} from './passkeyCeremonies';
import { PasskeyChain, usable } from './passkeyChain';
import { challengeFor, checkAssertion, PasskeyResult } from './passkeyCheck';
import type { PasskeyColumns } from './passkeyDecision';
import {
  answered,
  askDevice,
  assertionOf,
  readPasskeys,
  refused,
} from './passkeys';
import type {
  ChangeStatement,
  DecisionStatement,
  MoneyLaterStatement,
  WithdrawalStatement,
} from './passkeyStatements';
import { canonical } from './store';

interface Asked<S> {
  challenge: string;
  statement: S;
  whose: string;
}

export function signing<
  S extends
    | DecisionStatement
    | ChangeStatement
    | WithdrawalStatement
    | MoneyLaterStatement
>(subjectOf: (statement: S) => string) {
  const open = new WeakMap<Fyo, Map<string, Asked<S>>>();
  const askedOn = (fyo: Fyo) => {
    const all = open.get(fyo) ?? new Map<string, Asked<S>>();
    open.set(fyo, all);
    return all;
  };

  async function ask(here: Here, statement: S) {
    const { fyo, who } = here;
    const { id: challenge, random } = await askDevice(fyo, {
      statement,
      subject: subjectOf(statement),
      approverCredential: who.approverCredential,
    });
    const all = askedOn(fyo);
    const now = nowOf(here).getTime();
    for (const [k, a] of all)
      if (!(now <= Date.parse(a.statement.expiresAt))) all.delete(k);
    const ceremony = randomBytes(16).toString('base64url');
    all.set(ceremony, { challenge, statement, whose: who.approverCredential });
    return {
      ceremony,
      statement,
      options: signOptions(
        here,
        statement.passkey,
        challengeFor(random, statement).toString('base64url')
      ),
    };
  }

  /** Runs `act` if the device signed exactly what was asked, and once. */
  async function finish<T>(
    here: Here,
    ceremony: string,
    answer: unknown,
    act: (signed: {
      statement: S;
      columns: PasskeyColumns;
      chain: PasskeyChain;
    }) => Promise<T>
  ): Promise<T> {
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
    const done = await noticingCopies(here, () =>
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
        return act({
          statement,
          chain,
          columns: {
            passkey: statement.passkey,
            passkeyStatement: canonical(statement),
            passkeyAssertion: JSON.stringify(assertion),
          },
        });
      })
    );
    askedOn(fyo).delete(ceremony);
    return done;
  }

  /** What was asked can't be answered any more: it has to be asked again. */
  const end = (fyo: Fyo, ceremony: string) =>
    void askedOn(fyo).delete(ceremony);

  return { ask, finish, end };
}
