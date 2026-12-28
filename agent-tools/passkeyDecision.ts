/**
 * Issue 360, part 4: whether the passkey that a decision names signed exactly
 * this decision: this approval, this content, this posting, these rules.
 *
 * The statement is built again from the decision's row and has to be the
 * stored one, letter by letter. Only the company's id and name, the chain,
 * the passkeys' name and the two times are taken from what was signed: the
 * passkey's own row says whether chain and name are right, the decision's
 * time whether it was in time, and what the company was called is a record.
 *
 * It is one of two signatures. The approver key signs the decision as before,
 * and in it the passkey and the SHA-256 of its statement (`passkeySigned`),
 * so neither can be put beside another decision's.
 */
import type { ApprovalAction } from './approvals';
import { checkStoredAssertion, sha256 } from './passkeyCheck';
import { PasskeyChain, usable, usableThen } from './passkeyChain';
import {
  DecisionStatement,
  postingSigned,
  signedInTime,
} from './passkeyStatements';
import { canonical } from './store';

/** As a decision's row has them. */
export interface PasskeyColumns {
  /** The credential id. */
  passkey: string | null;
  /** As it was signed, in its canonical form. */
  passkeyStatement: string | null;
  /** JSON: a `PasskeyAssertion`. */
  passkeyAssertion: string | null;
}

export const NO_PASSKEY_COLUMNS: PasskeyColumns = {
  passkey: null,
  passkeyStatement: null,
  passkeyAssertion: null,
};

export const passkeyColumnsOf = (
  row: Record<string, unknown>
): PasskeyColumns => ({
  passkey: (row.passkey as string) || null,
  passkeyStatement: (row.passkeyStatement as string) || null,
  passkeyAssertion: (row.passkeyAssertion as string) || null,
});

/**
 * What the approver key signs of it. A decision without a passkey signs byte
 * for byte as before.
 */
export const passkeySigned = (a: Partial<PasskeyColumns>) =>
  a.passkey || a.passkeyStatement
    ? {
        passkey: a.passkey ?? null,
        passkeyStatement: sha256(a.passkeyStatement ?? '').toString('hex'),
      }
    : {};

/** What was approved: one document as it was asked for, or a whole batch. */
export type WhatWasApproved =
  | { action: ApprovalAction; contentHash: string; postingHash: string | null }
  | { batchHash: string; allPostings: boolean };

/** The decision's own part of a statement; null: no passkey can sign it. */
export function approvedPart(what: WhatWasApproved) {
  if ('batchHash' in what)
    return what.allPostings
      ? { action: 'submit' as const, batchHash: what.batchHash }
      : null;
  const { action, contentHash, postingHash } = what;
  const posting = postingSigned(action, postingHash);
  return posting ? { action, contentHash, posting } : null;
}

export interface DecisionToCheck extends PasskeyColumns {
  id: string;
  /** Null for the owner's key. */
  approverCredential: string | null;
  /** Issue 414: the browser it was decided in, if by password. */
  approverDevice?: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  rulesVersion: number | null;
  rulesHash: string | null;
}

export type NoPasskey =
  /** Decided without one. */
  | 'NO_PASSKEY'
  /** What it posts wasn't stored when it was asked for. */
  | 'NO_STORED_POSTING'
  /** Signed, but for something else, or not by this passkey. */
  | 'OTHER_STATEMENT'
  /** Revoked by then, another person's, or one that doesn't count. */
  | 'NOT_USABLE'
  /** After the decision: what isn't posted yet is asked for again. */
  | 'REVOKED_SINCE'
  /** Nothing opens until the owner has looked at the passkeys. */
  | 'PASSKEYS_DAMAGED';

export type PasskeyOfDecision =
  | { ok: true; deviceBound: boolean }
  | { ok: false; why: NoPasskey };

const no = (why: NoPasskey): PasskeyOfDecision => ({ ok: false, why });

function statementIn(json: string): DecisionStatement | null {
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as DecisionStatement) : null;
  } catch {
    return null;
  }
}

/**
 * `posted`: it has posted already, so what counts is whether the passkey held
 * when it was decided, and not that it was revoked, or the passkeys started
 * anew, since. Never for what is still to post.
 */
export function passkeyOfDecision(
  chain: PasskeyChain,
  d: DecisionToCheck,
  what: WhatWasApproved,
  { posted = false } = {}
): PasskeyOfDecision {
  const approved = approvedPart(what);
  if (!approved) return no('NO_STORED_POSTING');
  const { passkey, passkeyStatement, passkeyAssertion, decidedAt } = d;
  if (!passkey || !passkeyStatement || !passkeyAssertion || !decidedAt)
    return no('NO_PASSKEY');
  if (chain.broken.length) return no('PASSKEYS_DAMAGED');

  const said = statementIn(passkeyStatement);
  if (!said) return no('OTHER_STATEMENT');
  const approverCredential = d.approverCredential ?? 'owner';
  const statement: DecisionStatement = {
    v: 'passkey-decision-1',
    chain: said.chain,
    company: said.company,
    rpId: said.rpId,
    approverCredential,
    passkey,
    issuedAt: said.issuedAt,
    expiresAt: said.expiresAt,
    approval: d.id,
    decision: 'approve',
    reason: d.decisionReason ?? '',
    rulesVersion: d.rulesVersion,
    rulesHash: d.rulesHash,
    ...(d.approverDevice ? { approverDevice: d.approverDevice } : {}),
    ...approved,
  };
  if (canonical(statement) !== passkeyStatement) return no('OTHER_STATEMENT');

  const key = (posted ? usableThen : usable)(chain, passkey, decidedAt);
  if (
    !key ||
    key.approverCredential !== approverCredential ||
    key.chain !== statement.chain ||
    key.rpId !== statement.rpId
  )
    return no('NOT_USABLE');
  // Both times are in the file: "signed before the revoke" can't be told.
  if (key.revokedAt && !posted) return no('REVOKED_SINCE');
  if (!signedInTime(statement, decidedAt)) return no('OTHER_STATEMENT');
  const result = checkStoredAssertion(statementIn(passkeyAssertion), {
    key,
    statement,
    rpId: key.rpId,
  });
  return result.ok
    ? { ok: true, deviceBound: !result.backupEligible }
    : no('OTHER_STATEMENT');
}
